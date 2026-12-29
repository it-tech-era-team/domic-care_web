import Stripe from "stripe";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import {
  stripe,
  PLATFORM_FEE_BPS,
  DEFAULT_MINIMUM_PAYOUT_CENTS,
  SETTLEMENT_CURRENCY,
  StripeFeePolicy,
  calculateBookingSplitCents,
  mapStripeAccountStatus,
  mapStripePayoutFailure,
  transferPayoutToCaregiver,
} from "@/lib/stripe";

import {
  DEFAULT_LATE_GRACE_MINUTES,
  DEFAULT_PENALTY_BPS,
  calculateNetAfterPenaltyCents,
  computeReconciledCaregiverNetCents,
  type ReconciledCaregiverNet,
} from "@/lib/visit-tracking";

export { computeReconciledCaregiverNetCents };
export type { ReconciledCaregiverNet };

export interface WalletPolicy {
  platform_fee_bps: number;
  stripe_fee_policy: StripeFeePolicy;
  minimum_payout_cents: number;
  payout_schedule: "daily" | "manual";
  penalty_bps: number;
  late_grace_minutes: number;
  currency: "eur";
}

export type EffectiveEarningStatus =
  | "pending"
  | "eligible"
  | "processing"
  | "transferred"
  | "paid_out"
  | "refunded"
  | "disputed";

/**
 * Single source of truth for deriving an earning row's real lifecycle status
 * from earnings, transfers, payouts, and booking state so an already-transferred
 * or already-paid-out booking can never show up as PENDING / Escrow Held.
 */
export function deriveEffectiveEarningStatus(
  earning: any,
  options?: {
    activeTransferBookingIds?: Set<string>;
    booking?: any;
    settledCaregiverIds?: Set<string>;
  }
): EffectiveEarningStatus {
  const rawStatus = String(earning?.status || "pending").toLowerCase();
  if (rawStatus === "refunded" || options?.booking?.payment_status === "refunded") {
    return "refunded";
  }
  if (rawStatus === "disputed" || options?.booking?.payment_status === "disputed") {
    return "disputed";
  }
  if (rawStatus === "paid_out") {
    return "paid_out";
  }

  const bookingId = earning?.booking_id;
  const booking = options?.booking || earning?.bookings || null;
  const hasTransfer =
    Boolean(earning?.transfer_id) ||
    Boolean(booking?.transfer_id) ||
    booking?.payment_status === "transferred" ||
    Boolean(bookingId && options?.activeTransferBookingIds?.has(bookingId));

  if (hasTransfer) {
    if (earning?.caregiver_id && options?.settledCaregiverIds?.has(earning.caregiver_id)) {
      return "paid_out";
    }
    return "transferred";
  }

  if (rawStatus === "processing") {
    return "processing";
  }

  if (
    rawStatus === "eligible" ||
    booking?.status === "completed" ||
    Boolean(booking?.family_approved_at)
  ) {
    return "eligible";
  }

  return "pending";
}

/**
 * Computes the set of caregiver IDs whose paid Stripe payouts fully cover
 * their net created transfers (so their transferred earnings are safely 'paid_out').
 */
export function computeSettledCaregiverIds(
  transfers: any[] | null | undefined,
  payouts: any[] | null | undefined
): Set<string> {
  const transferredByCg = new Map<string, number>();
  const paidOutByCg = new Map<string, number>();

  for (const t of transfers || []) {
    if (t?.status !== "created" || !t?.caregiver_id) continue;
    const net = (t.amount_cents || 0) - (t.reversed_amount_cents || 0);
    transferredByCg.set(t.caregiver_id, (transferredByCg.get(t.caregiver_id) || 0) + net);
  }

  for (const p of payouts || []) {
    if (p?.status !== "paid" || !p?.caregiver_id) continue;
    paidOutByCg.set(p.caregiver_id, (paidOutByCg.get(p.caregiver_id) || 0) + (p.amount_cents || 0));
  }

  const settled = new Set<string>();
  for (const [cgId, xferTotal] of transferredByCg.entries()) {
    const paidTotal = paidOutByCg.get(cgId) || 0;
    if (xferTotal > 0 && paidTotal >= xferTotal) {
      settled.add(cgId);
    }
  }
  return settled;
}

/**
 * Promotes a caregiver's 'transferred' earnings rows to 'paid_out' once paid
 * bank payouts cover all active transfers. Idempotent and safe to call on sync/webhook.
 */
export async function reconcileCaregiverPaidOutEarnings(caregiverId: string): Promise<void> {
  try {
    const supabase = createServerSupabaseClient();
    const [{ data: transfers }, { data: payouts }] = await Promise.all([
      supabase
        .from("stripe_transfers")
        .select("booking_id, caregiver_id, stripe_transfer_id, amount_cents, reversed_amount_cents, status")
        .eq("caregiver_id", caregiverId)
        .eq("status", "created"),
      supabase
        .from("stripe_payouts")
        .select("caregiver_id, amount_cents, status")
        .eq("caregiver_id", caregiverId)
        .eq("status", "paid"),
    ]);

    // First ensure any earning whose booking already has an active transfer is not stuck in pending/eligible
    for (const t of transfers || []) {
      if (t.booking_id && t.stripe_transfer_id) {
        await supabase
          .from("caregiver_earnings")
          .update({
            status: "transferred",
            transfer_id: t.stripe_transfer_id,
            updated_at: new Date().toISOString(),
          })
          .eq("booking_id", t.booking_id)
          .in("status", ["pending", "eligible"]);
      }
    }

    const settled = computeSettledCaregiverIds(transfers, payouts);
    if (settled.has(caregiverId)) {
      await supabase
        .from("caregiver_earnings")
        .update({ status: "paid_out", updated_at: new Date().toISOString() })
        .eq("caregiver_id", caregiverId)
        .eq("status", "transferred");
    }
  } catch (err: any) {
    console.warn("[reconcileCaregiverPaidOutEarnings] warning:", err?.message || err);
  }
}

export async function getWalletPolicy(): Promise<WalletPolicy> {
  const supabase = createServerSupabaseClient();
  const { data } = await supabase
    .from("platform_settings")
    .select("value")
    .eq("key", "wallet_policy")
    .maybeSingle();

  const v = (data?.value || {}) as Partial<WalletPolicy>;
  return {
    platform_fee_bps: typeof v.platform_fee_bps === "number" ? v.platform_fee_bps : PLATFORM_FEE_BPS,
    stripe_fee_policy:
      v.stripe_fee_policy === "platform_absorbs" ? "platform_absorbs" : "caregiver_bears",
    minimum_payout_cents:
      typeof v.minimum_payout_cents === "number"
        ? v.minimum_payout_cents
        : DEFAULT_MINIMUM_PAYOUT_CENTS,
    payout_schedule: v.payout_schedule === "manual" ? "manual" : "daily",
    penalty_bps:
      typeof v.penalty_bps === "number" && v.penalty_bps >= 0 && v.penalty_bps <= 5000
        ? Math.round(v.penalty_bps)
        : DEFAULT_PENALTY_BPS,
    late_grace_minutes:
      typeof v.late_grace_minutes === "number" && v.late_grace_minutes >= 0 && v.late_grace_minutes <= 120
        ? Math.round(v.late_grace_minutes)
        : DEFAULT_LATE_GRACE_MINUTES,
    currency: "eur",
  };
}

/**
 * Notify all active Admin users of critical financial events (failed payouts, restricted accounts, disputes).
 */
export async function notifyAdminsFinancialAlert(
  title: string,
  message: string
): Promise<void> {
  try {
    const supabase = createServerSupabaseClient();
    const { data: admins } = await supabase
      .from("profiles")
      .select("id")
      .eq("role", "admin")
      .eq("is_deleted", false);

    if (!admins || admins.length === 0) return;

    await supabase.from("notifications").insert(
      admins.map((admin) => ({
        user_id: admin.id,
        title,
        message,
        type: "financial_alert",
        is_read: false,
      }))
    );
  } catch (err) {
    console.error("[notifyAdminsFinancialAlert] Error:", err);
  }
}

/**
 * Syncs a Stripe Connected Account's live status into caregiver_stripe_accounts & caregiver_profiles.
 */
export async function syncCaregiverStripeAccountRecord(
  caregiverId: string,
  account: Stripe.Account
) {
  const supabase = createServerSupabaseClient();
  const mapped = mapStripeAccountStatus(account);

  const { error: upsertErr } = await supabase
    .from("caregiver_stripe_accounts")
    .upsert(
      {
        caregiver_id: caregiverId,
        stripe_account_id: account.id,
        account_type: account.type || "express",
        country: mapped.country,
        default_currency: mapped.defaultCurrency,
        onboarding_status: mapped.onboardingStatus,
        charges_enabled: mapped.chargesEnabled,
        payouts_enabled: mapped.payoutsEnabled,
        details_submitted: mapped.detailsSubmitted,
        requirements_currently_due: mapped.requirementsCurrentlyDue,
        requirements_eventually_due: mapped.requirementsEventuallyDue,
        disabled_reason: mapped.disabledReason,
        payout_schedule_interval: mapped.payoutScheduleInterval,
        last_synced_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "caregiver_id" }
    );

  if (upsertErr) {
    console.error("[syncCaregiverStripeAccountRecord] upsert error:", upsertErr);
  }

  await supabase
    .from("caregiver_profiles")
    .update({
      stripe_account_id: account.id,
      payouts_enabled: mapped.payoutsEnabled,
      updated_at: new Date().toISOString(),
    })
    .eq("id", caregiverId);

  if (mapped.onboardingStatus === "restricted" || mapped.onboardingStatus === "disabled") {
    await notifyAdminsFinancialAlert(
      "Caregiver Stripe Account Restricted",
      `Caregiver ${caregiverId} Stripe account (${account.id}) is ${mapped.onboardingStatus}. Reason: ${
        mapped.disabledReason || "Verification required"
      }.`
    );
  }

  return mapped;
}

async function resolveStripeChargeAndFee(
  paymentIntentId: string,
  chargeId?: string | null,
  maxAttempts: number = 3
): Promise<{
  pi: Stripe.PaymentIntent;
  resolvedChargeId: string | null;
  balanceTxn: Stripe.BalanceTransaction | null;
  receiptUrl: string | null;
}> {
  let lastPi!: Stripe.PaymentIntent;
  let resolvedChargeId: string | null = chargeId || null;
  let balanceTxn: Stripe.BalanceTransaction | null = null;
  let receiptUrl: string | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId, {
      expand: ["latest_charge.balance_transaction"],
    });
    lastPi = pi;

    const latestCharge =
      pi.latest_charge && typeof pi.latest_charge !== "string" ? pi.latest_charge : null;
    resolvedChargeId =
      chargeId || latestCharge?.id || (typeof pi.latest_charge === "string" ? pi.latest_charge : null);
    receiptUrl = latestCharge?.receipt_url ?? receiptUrl;

    if (latestCharge?.balance_transaction && typeof latestCharge.balance_transaction !== "string") {
      balanceTxn = latestCharge.balance_transaction;
    } else if (typeof latestCharge?.balance_transaction === "string") {
      try {
        balanceTxn = await stripe.balanceTransactions.retrieve(latestCharge.balance_transaction);
      } catch {}
    } else if (resolvedChargeId) {
      try {
        const ch = await stripe.charges.retrieve(resolvedChargeId, {
          expand: ["balance_transaction"],
        });
        receiptUrl = ch.receipt_url ?? receiptUrl;
        if (ch.balance_transaction && typeof ch.balance_transaction !== "string") {
          balanceTxn = ch.balance_transaction;
        } else if (typeof ch.balance_transaction === "string") {
          balanceTxn = await stripe.balanceTransactions.retrieve(ch.balance_transaction);
        }
      } catch {}
    }

    if (balanceTxn && typeof balanceTxn.fee === "number" && balanceTxn.fee > 0) {
      break;
    }

    if (attempt < maxAttempts - 1) {
      await new Promise((r) => setTimeout(r, 700));
    }
  }

  return { pi: lastPi, resolvedChargeId, balanceTxn, receiptUrl };
}

/**
 * Backfills real Stripe processing fees from BalanceTransaction for any earning row
 * that was initially saved with stripe_fee_cents === 0 before Stripe attached the balance_transaction.
 */
export async function backfillMissingStripeFees(earnings: any[]): Promise<void> {
  if (!earnings || earnings.length === 0) return;
  if (!process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY.includes("dummy")) return;

  const missing = earnings
    .filter(
      (e) =>
        (e.stripe_fee_cents === 0 || e.stripe_fee_cents === null) &&
        typeof e.payment_intent_id === "string" &&
        e.payment_intent_id.startsWith("pi_") &&
        !e.payment_intent_id.startsWith("pi_sandbox_") &&
        !e.payment_intent_id.startsWith("pi_mock_")
    )
    .slice(0, 10);

  if (missing.length === 0) return;

  const supabase = createServerSupabaseClient();

  await Promise.all(
    missing.map(async (row) => {
      try {
        const { resolvedChargeId, balanceTxn, receiptUrl } = await resolveStripeChargeAndFee(
          row.payment_intent_id,
          row.charge_id,
          1
        );
        const feeCents = balanceTxn?.fee ?? 0;
        if (feeCents <= 0) return;

        row.stripe_fee_cents = feeCents;
        row.balance_transaction_id = balanceTxn?.id ?? row.balance_transaction_id;
        row.receipt_url = receiptUrl ?? row.receipt_url;

        const updatePayload: Record<string, any> = {
          stripe_fee_cents: feeCents,
          charge_id: resolvedChargeId ?? row.charge_id,
          balance_transaction_id: balanceTxn?.id ?? row.balance_transaction_id,
          receipt_url: receiptUrl ?? row.receipt_url,
          updated_at: new Date().toISOString(),
        };

        // Always keep net_amount_cents strictly reconciled with gross - 12% - caregiver-borne Stripe fee - applied penalty
        const split = calculateBookingSplitCents(
          row.gross_amount_cents || 0,
          feeCents,
          row.fee_bearer === "platform" ? "platform_absorbs" : "caregiver_bears"
        );
        const appliedPenaltyCents = Math.max(0, Math.round(Number(row.penalty_amount_cents || 0)));
        const reconciledNetCents = calculateNetAfterPenaltyCents(
          split.caregiverNetCents,
          appliedPenaltyCents
        );
        row.net_amount_cents = reconciledNetCents;
        updatePayload.net_amount_cents = reconciledNetCents;

        await supabase.from("caregiver_earnings").update(updatePayload).eq("id", row.id);
        await supabase
          .from("bookings")
          .update({
            stripe_fee: Number((feeCents / 100).toFixed(2)),
            caregiver_payout: Number((reconciledNetCents / 100).toFixed(2)),
            updated_at: new Date().toISOString(),
          })
          .eq("id", row.booking_id);
      } catch (err: any) {
        console.warn("[backfillMissingStripeFees] warning for", row.booking_id, err?.message || err);
      }
    })
  );
}

/**
 * Records a confirmed booking payment in caregiver_earnings and append-only ledger.
 * Uses Stripe BalanceTransaction for exact processing fee in EUR cents.
 */
export async function recordBookingPaymentSucceeded({
  bookingId,
  paymentIntentId,
  chargeId,
}: {
  bookingId: string;
  paymentIntentId: string;
  chargeId?: string | null;
}) {
  const supabase = createServerSupabaseClient();
  const { data: booking, error: bookingErr } = await supabase
    .from("bookings")
    .select("id, user_id, caregiver_id, total_amount, status, payment_status, payment_intent_id, penalty_status, penalty_amount_cents")
    .eq("id", bookingId)
    .single();

  if (bookingErr || !booking) {
    throw new Error(`Booking ${bookingId} not found for payment ledger recording.`);
  }

  const { pi, resolvedChargeId, balanceTxn, receiptUrl } = await resolveStripeChargeAndFee(
    paymentIntentId,
    chargeId,
    3
  );

  if (pi.status !== "succeeded") {
    throw new Error(`PaymentIntent ${paymentIntentId} is in status '${pi.status}', not 'succeeded'.`);
  }

  const grossAmountCents = pi.amount_received || pi.amount || Math.round(Number(booking.total_amount || 0) * 100);
  const stripeFeeCents = balanceTxn?.fee ?? 0;
  const balanceTxnId = balanceTxn?.id ?? null;

  const policy = await getWalletPolicy();
  const split = calculateBookingSplitCents(
    grossAmountCents,
    stripeFeeCents,
    policy.stripe_fee_policy,
    policy.platform_fee_bps
  );

  // Preserve progressed lifecycle status and any applied penalty so duplicate webhooks never regress state
  const [{ data: existingEarning }, { data: existingActiveTransfer }] = await Promise.all([
    supabase
      .from("caregiver_earnings")
      .select("status, transfer_id, penalty_amount_cents")
      .eq("booking_id", booking.id)
      .maybeSingle(),
    supabase
      .from("stripe_transfers")
      .select("stripe_transfer_id")
      .eq("booking_id", booking.id)
      .eq("status", "created")
      .maybeSingle(),
  ]);

  const progressedStatuses = new Set(["transferred", "paid_out", "refunded", "disputed", "processing", "eligible"]);
  const resolvedTransferId =
    existingActiveTransfer?.stripe_transfer_id || existingEarning?.transfer_id || null;
  const resolvedStatus =
    existingEarning?.status && progressedStatuses.has(existingEarning.status)
      ? existingEarning.status
      : resolvedTransferId || booking.payment_status === "transferred"
      ? "transferred"
      : "pending";

  const existingAppliedPenaltyCents =
    booking.penalty_status === "applied"
      ? Math.max(0, Math.round(Number(booking.penalty_amount_cents ?? existingEarning?.penalty_amount_cents ?? 0)))
      : 0;
  const effectiveNetCents = calculateNetAfterPenaltyCents(
    split.caregiverNetCents,
    existingAppliedPenaltyCents
  );

  // Upsert caregiver_earnings idempotently on booking_id
  const { data: earning, error: earningErr } = await supabase
    .from("caregiver_earnings")
    .upsert(
      {
        booking_id: booking.id,
        caregiver_id: booking.caregiver_id,
        currency: SETTLEMENT_CURRENCY,
        gross_amount_cents: split.grossAmountCents,
        platform_fee_cents: split.platformFeeCents,
        stripe_fee_cents: split.stripeFeeCents,
        fee_bearer: split.feeBearer,
        net_amount_cents: effectiveNetCents,
        status: resolvedStatus,
        payment_intent_id: paymentIntentId,
        charge_id: resolvedChargeId,
        balance_transaction_id: balanceTxnId,
        transfer_id: resolvedTransferId,
        receipt_url: receiptUrl,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "booking_id" }
    )
    .select("*")
    .single();

  if (earningErr) {
    throw new Error(`Failed to upsert caregiver_earnings: ${earningErr.message}`);
  }

  // Append-only ledger entries (deduplicated by unique index on stripe_reference_id + type)
  const ledgerRows = [
    {
      caregiver_id: booking.caregiver_id,
      booking_id: booking.id,
      earning_id: earning.id,
      type: "earning",
      direction: "credit",
      amount_cents: split.grossAmountCents,
      currency: SETTLEMENT_CURRENCY,
      status: "completed",
      stripe_reference_id: paymentIntentId,
      description: `Booking payment received for #${booking.id.slice(0, 8)}`,
    },
    {
      caregiver_id: booking.caregiver_id,
      booking_id: booking.id,
      earning_id: earning.id,
      type: "platform_fee",
      direction: "debit",
      amount_cents: split.platformFeeCents,
      currency: SETTLEMENT_CURRENCY,
      status: "completed",
      stripe_reference_id: paymentIntentId,
      description: `DomiCare 12% platform commission for #${booking.id.slice(0, 8)}`,
    },
  ];

  if (split.feeBearer === "caregiver" && split.stripeFeeCents > 0) {
    ledgerRows.push({
      caregiver_id: booking.caregiver_id,
      booking_id: booking.id,
      earning_id: earning.id,
      type: "stripe_fee",
      direction: "debit",
      amount_cents: split.stripeFeeCents,
      currency: SETTLEMENT_CURRENCY,
      status: "completed",
      stripe_reference_id: balanceTxnId || paymentIntentId,
      description: `Stripe processing fee for #${booking.id.slice(0, 8)}`,
    });
  }

  for (const row of ledgerRows) {
    await supabase.from("caregiver_wallet_transactions").insert(row);
  }

  // Update bookings summary columns (keep backward compatibility)
  const bookingUpdate: Record<string, any> = {
    payment_intent_id: paymentIntentId,
    total_amount: Number((split.grossAmountCents / 100).toFixed(2)),
    platform_fee: Number((split.platformFeeCents / 100).toFixed(2)),
    stripe_fee: Number((split.stripeFeeCents / 100).toFixed(2)),
    caregiver_payout: Number((effectiveNetCents / 100).toFixed(2)),
    currency: "EUR",
    updated_at: new Date().toISOString(),
  };

  if (booking.payment_status !== "transferred") {
    bookingUpdate.payment_status = "paid";
  }
  if (booking.status === "awaiting_payment" || booking.status === "pending") {
    bookingUpdate.status = "accepted";
  }

  await supabase.from("bookings").update(bookingUpdate).eq("id", booking.id);

  return { earning, split };
}

/**
 * Executes automatic Stripe Transfer after Family approves job completion.
 * Enforces connected account payout eligibility and prevents duplicate transfers.
 */
export async function executeCaregiverTransferForBooking(bookingId: string) {
  const supabase = createServerSupabaseClient();

  const { data: booking, error: bErr } = await supabase
    .from("bookings")
    .select(
      "id, caregiver_id, payment_intent_id, payment_status, transfer_id, total_amount, platform_fee, stripe_fee, caregiver_payout, penalty_status, penalty_amount_cents"
    )
    .eq("id", bookingId)
    .single();

  if (bErr || !booking) {
    throw new Error(`Booking ${bookingId} not found.`);
  }

  if (booking.payment_status === "transferred" && booking.transfer_id) {
    await supabase
      .from("caregiver_earnings")
      .update({
        status: "transferred",
        transfer_id: booking.transfer_id,
        updated_at: new Date().toISOString(),
      })
      .eq("booking_id", bookingId)
      .in("status", ["pending", "eligible", "disputed"]);
    return { alreadyTransferred: true, transferId: booking.transfer_id };
  }

  // Hard guard: never release caregiver funds while a reported issue or penalty review is open
  if (booking.payment_status === "disputed" || booking.penalty_status === "pending_review") {
    return {
      deferred: true,
      reason: "Booking has an open reported issue or pending penalty review. Admin resolution is required before payout release.",
    };
  }

  // Check for existing transfer record in DB
  const { data: existingTransfer } = await supabase
    .from("stripe_transfers")
    .select("*")
    .eq("booking_id", bookingId)
    .in("status", ["pending", "created"])
    .maybeSingle();

  if (existingTransfer) {
    await supabase
      .from("caregiver_earnings")
      .update({
        status: "transferred",
        transfer_id: existingTransfer.stripe_transfer_id,
        updated_at: new Date().toISOString(),
      })
      .eq("booking_id", bookingId)
      .in("status", ["pending", "eligible", "disputed"]);
    return { alreadyTransferred: true, transferId: existingTransfer.stripe_transfer_id };
  }

  // Check caregiver Stripe Connect eligibility
  const { data: connectAccount } = await supabase
    .from("caregiver_stripe_accounts")
    .select("stripe_account_id, payouts_enabled, onboarding_status")
    .eq("caregiver_id", booking.caregiver_id)
    .maybeSingle();

  const { data: earning } = await supabase
    .from("caregiver_earnings")
    .select("*")
    .eq("booking_id", bookingId)
    .maybeSingle();

  const reconciled = computeReconciledCaregiverNetCents(earning, booking);
  const netAmountCents = reconciled.finalNetCents;
  const nowIso = new Date().toISOString();

  // Keep persisted caregiver_earnings.net_amount_cents and bookings.caregiver_payout strictly synced with post-penalty net
  if (earning && (earning.net_amount_cents !== netAmountCents || earning.penalty_amount_cents !== reconciled.appliedPenaltyCents)) {
    await supabase
      .from("caregiver_earnings")
      .update({
        net_amount_cents: netAmountCents,
        penalty_amount_cents: reconciled.appliedPenaltyCents,
        updated_at: nowIso,
      })
      .eq("id", earning.id);
  }
  const reconciledPayoutEur = Number((netAmountCents / 100).toFixed(2));
  if (Number(booking.caregiver_payout || 0) !== reconciledPayoutEur) {
    await supabase
      .from("bookings")
      .update({
        caregiver_payout: reconciledPayoutEur,
        updated_at: nowIso,
      })
      .eq("id", bookingId);
  }

  // If an applied penalty absorbs 100% of caregiver net (€0.00 remaining), settle cleanly without calling Stripe transfers.create
  if (netAmountCents <= 0) {
    if (earning) {
      await supabase
        .from("caregiver_earnings")
        .update({
          status: "transferred",
          net_amount_cents: 0,
          penalty_amount_cents: reconciled.appliedPenaltyCents,
          updated_at: nowIso,
        })
        .eq("id", earning.id);
    }
    await supabase
      .from("bookings")
      .update({
        payment_status: "transferred",
        caregiver_payout: 0,
        updated_at: nowIso,
      })
      .eq("id", bookingId);

    return { alreadyTransferred: false, zeroNetTransfer: true, transferId: undefined, amountCents: 0 };
  }

  if (!connectAccount?.stripe_account_id || !connectAccount.payouts_enabled) {
    if (earning) {
      await supabase
        .from("caregiver_earnings")
        .update({
          status: "eligible",
          net_amount_cents: netAmountCents,
          penalty_amount_cents: reconciled.appliedPenaltyCents,
          updated_at: nowIso,
        })
        .eq("id", earning.id);
    }
    await supabase
      .from("bookings")
      .update({
        payment_status: "payout_pending",
        caregiver_payout: reconciledPayoutEur,
        updated_at: nowIso,
      })
      .eq("id", bookingId);

    return {
      deferred: true,
      reason: connectAccount?.stripe_account_id
        ? "Caregiver Stripe account verification/payouts not yet enabled."
        : "Caregiver has not connected a Stripe bank account yet.",
    };
  }

  try {
    const transfer = await transferPayoutToCaregiver({
      caregiverStripeAccountId: connectAccount.stripe_account_id,
      paymentIntentId: booking.payment_intent_id,
      payoutAmountCents: netAmountCents,
      bookingId,
      idempotencyKey: `transfer_booking_${bookingId}`,
    });

    const { data: transferRow } = await supabase
      .from("stripe_transfers")
      .upsert(
        {
          booking_id: bookingId,
          caregiver_id: booking.caregiver_id,
          stripe_transfer_id: transfer.id,
          source_charge_id: typeof transfer.source_transaction === "string" ? transfer.source_transaction : null,
          transfer_group: bookingId,
          amount_cents: transfer.amount,
          currency: transfer.currency,
          status: "created",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "stripe_transfer_id" }
      )
      .select("*")
      .single();

    if (earning) {
      await supabase
        .from("caregiver_earnings")
        .update({
          status: "transferred",
          transfer_id: transfer.id,
          updated_at: new Date().toISOString(),
        })
        .eq("id", earning.id);
    }

    await supabase.from("caregiver_wallet_transactions").insert({
      caregiver_id: booking.caregiver_id,
      booking_id: bookingId,
      earning_id: earning?.id || null,
      transfer_id: transferRow?.id || null,
      type: "transfer",
      direction: "credit",
      amount_cents: netAmountCents > 0 ? netAmountCents : transfer.amount,
      currency: SETTLEMENT_CURRENCY,
      status: "completed",
      stripe_reference_id: transfer.id,
      description: `Earnings transferred to Stripe Connect for #${bookingId.slice(0, 8)}`,
      metadata: {
        settled_amount_cents: transfer.amount,
        settled_currency: transfer.currency,
      },
    });

    await supabase
      .from("bookings")
      .update({
        payment_status: "transferred",
        transfer_id: transfer.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", bookingId);

    return { alreadyTransferred: false, transferId: transfer.id, amountCents: transfer.amount };
  } catch (err: any) {
    console.error("[executeCaregiverTransferForBooking] Transfer failed:", err?.message || err);
    if (earning) {
      await supabase
        .from("caregiver_earnings")
        .update({ status: "eligible", updated_at: new Date().toISOString() })
        .eq("id", earning.id);
    }
    await supabase
      .from("bookings")
      .update({ payment_status: "payout_pending", updated_at: new Date().toISOString() })
      .eq("id", bookingId);

    await notifyAdminsFinancialAlert(
      "Caregiver Transfer Failed",
      `Automatic transfer for booking ${bookingId} failed: ${err?.message || "Unknown Stripe error"}`
    );

    return { deferred: true, reason: err?.message || "Transfer failed" };
  }
}

/**
 * Triggers a manual payout or retries an eligible failed payout from the Caregiver's Express account.
 */
export async function requestOrRetryCaregiverPayout({
  caregiverId,
  retryPayoutRowId,
}: {
  caregiverId: string;
  retryPayoutRowId?: string;
}) {
  const supabase = createServerSupabaseClient();
  const policy = await getWalletPolicy();

  const { data: connectAcc } = await supabase
    .from("caregiver_stripe_accounts")
    .select("*")
    .eq("caregiver_id", caregiverId)
    .maybeSingle();

  if (!connectAcc?.stripe_account_id) {
    throw new Error("Please connect your bank account via Stripe before requesting a payout.");
  }

  // Refresh live account status
  const liveAccount = await stripe.accounts.retrieve(connectAcc.stripe_account_id);
  const synced = await syncCaregiverStripeAccountRecord(caregiverId, liveAccount);

  if (!synced.payoutsEnabled) {
    throw new Error(
      "Your Stripe account requires additional verification or bank updates before payouts can continue."
    );
  }

  let requestedAmountCents = 0;
  let retryOfPayoutId: string | null = null;

  if (retryPayoutRowId) {
    const { data: prevPayout, error: prevErr } = await supabase
      .from("stripe_payouts")
      .select("*")
      .eq("id", retryPayoutRowId)
      .eq("caregiver_id", caregiverId)
      .single();

    if (prevErr || !prevPayout) {
      throw new Error("Payout record not found.");
    }

    // Verify directly with Stripe that the previous payout did not actually succeed
    const livePrev = await stripe.payouts.retrieve(
      prevPayout.stripe_payout_id,
      {},
      { stripeAccount: connectAcc.stripe_account_id }
    );
    if (livePrev.status === "paid" || livePrev.status === "in_transit" || livePrev.status === "pending") {
      throw new Error(`Previous payout is currently '${livePrev.status}' and cannot be retried.`);
    }

    const mapped = mapStripePayoutFailure(livePrev.failure_code, livePrev.failure_message);
    if (!mapped.isRetryable && mapped.requiresBankUpdate) {
      throw new Error(mapped.friendlyMessage);
    }

    requestedAmountCents = prevPayout.amount_cents;
    retryOfPayoutId = prevPayout.id;
  }

  // Check connected account available balance (prefer EUR, fallback to account's primary currency)
  const balance = await stripe.balance.retrieve(
    {},
    { stripeAccount: connectAcc.stripe_account_id }
  );
  const eurEntry = balance.available.find((b) => b.currency.toLowerCase() === "eur");
  const primaryEntry =
    eurEntry && eurEntry.amount > 0
      ? eurEntry
      : balance.available.find((b) => b.amount > 0) || eurEntry || balance.available[0];
  const payoutCurrency = (primaryEntry?.currency || SETTLEMENT_CURRENCY).toLowerCase();
  const availableAmountCents = primaryEntry?.amount ?? 0;

  if (retryPayoutRowId) {
    if (availableAmountCents < requestedAmountCents) {
      throw new Error(
        "Your payout is waiting because sufficient funds are not currently available in your connected balance."
      );
    }
  } else {
    requestedAmountCents = availableAmountCents;
  }

  if (requestedAmountCents < policy.minimum_payout_cents) {
    throw new Error(
      `Minimum payout amount is €${(policy.minimum_payout_cents / 100).toFixed(
        2
      )}. Current available balance on Stripe: €${(availableAmountCents / 100).toFixed(2)}.`
    );
  }

  const idempotencyKey = retryOfPayoutId
    ? `retry_payout_${retryOfPayoutId}`
    : `manual_payout_${caregiverId}_${Math.floor(Date.now() / 15000)}`;

  const payout = await stripe.payouts.create(
    {
      amount: requestedAmountCents,
      currency: payoutCurrency,
      description: `DomiCare Caregiver Bank Payout`,
    },
    {
      stripeAccount: connectAcc.stripe_account_id,
      idempotencyKey,
    }
  );

  const { data: payoutRow } = await supabase
    .from("stripe_payouts")
    .upsert(
      {
        caregiver_id: caregiverId,
        stripe_account_id: connectAcc.stripe_account_id,
        stripe_payout_id: payout.id,
        amount_cents: payout.amount,
        currency: payout.currency,
        status: payout.status as any,
        method: payout.method || "standard",
        arrival_date: payout.arrival_date
          ? new Date(payout.arrival_date * 1000).toISOString()
          : null,
        retry_of_payout_id: retryOfPayoutId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "stripe_payout_id" }
    )
    .select("*")
    .single();

  await supabase.from("caregiver_wallet_transactions").insert({
    caregiver_id: caregiverId,
    payout_id: payoutRow?.id || null,
    type: "payout",
    direction: "debit",
    amount_cents: payout.amount,
    currency: SETTLEMENT_CURRENCY,
    status: payout.status === "paid" ? "completed" : "processing",
    stripe_reference_id: payout.id,
    description: `Bank payout initiated (€${(payout.amount / 100).toFixed(2)} EUR)`,
  });

  return payoutRow;
}

/**
 * Releases any family-approved ('completed' + unpaid/payout_pending) earnings once the caregiver's Stripe account is payout-enabled.
 */
export async function releaseEligibleCaregiverTransfers(caregiverId: string) {
  const supabase = createServerSupabaseClient();
  const { data: pendingBookings } = await supabase
    .from("bookings")
    .select("id")
    .eq("caregiver_id", caregiverId)
    .eq("status", "completed")
    .in("payment_status", ["paid", "payout_pending"])
    .neq("penalty_status", "pending_review")
    .is("transfer_id", null);

  if (!pendingBookings || pendingBookings.length === 0) return;

  for (const row of pendingBookings) {
    await executeCaregiverTransferForBooking(row.id);
  }
}

/**
 * Syncs payout status changes from webhooks (payout.created / updated / paid / failed).
 */
export async function upsertPayoutFromWebhook(
  stripeAccountId: string,
  payout: Stripe.Payout
) {
  const supabase = createServerSupabaseClient();
  const { data: connectAcc } = await supabase
    .from("caregiver_stripe_accounts")
    .select("caregiver_id")
    .eq("stripe_account_id", stripeAccountId)
    .maybeSingle();

  if (!connectAcc?.caregiver_id) return;
  const caregiverId = connectAcc.caregiver_id;

  const isFailed = payout.status === "failed" || payout.status === "canceled";
  const mappedFailure = isFailed
    ? mapStripePayoutFailure(payout.failure_code, payout.failure_message)
    : null;

  const { data: payoutRow } = await supabase
    .from("stripe_payouts")
    .upsert(
      {
        caregiver_id: caregiverId,
        stripe_account_id: stripeAccountId,
        stripe_payout_id: payout.id,
        amount_cents: payout.amount,
        currency: payout.currency,
        status: payout.status as any,
        method: payout.method || "standard",
        arrival_date: payout.arrival_date
          ? new Date(payout.arrival_date * 1000).toISOString()
          : null,
        failure_code: payout.failure_code || null,
        failure_message: payout.failure_message || null,
        friendly_failure_message: mappedFailure?.friendlyMessage || null,
        is_retryable: mappedFailure?.isRetryable || false,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "stripe_payout_id" }
    )
    .select("*")
    .single();

  if (payout.status === "paid") {
    await supabase
      .from("caregiver_wallet_transactions")
      .update({ status: "completed" })
      .eq("stripe_reference_id", payout.id)
      .eq("type", "payout");
    await reconcileCaregiverPaidOutEarnings(caregiverId);
  } else if (isFailed) {
    await supabase
      .from("caregiver_wallet_transactions")
      .update({
        status: "failed",
        failure_code: payout.failure_code || null,
        failure_message: mappedFailure?.friendlyMessage || null,
      })
      .eq("stripe_reference_id", payout.id)
      .eq("type", "payout");

    await supabase.from("caregiver_wallet_transactions").insert({
      caregiver_id: caregiverId,
      payout_id: payoutRow?.id || null,
      type: "payout_failure_reversal",
      direction: "credit",
      amount_cents: payout.amount,
      currency: SETTLEMENT_CURRENCY,
      status: "completed",
      stripe_reference_id: `${payout.id}_failed_rev`,
      failure_code: payout.failure_code || null,
      failure_message: mappedFailure?.friendlyMessage || null,
      description: `Payout failed (${payout.failure_code || "bank_error"}): funds returned to wallet balance`,
    });

    await supabase.from("notifications").insert({
      user_id: caregiverId,
      title: "Bank Payout Failed",
      message: mappedFailure?.friendlyMessage || "Your bank payout could not be completed.",
      type: "financial_alert",
      is_read: false,
    });

    await notifyAdminsFinancialAlert(
      "Caregiver Payout Failed",
      `Payout ${payout.id} (€${(payout.amount / 100).toFixed(2)}) for caregiver ${caregiverId} failed: ${
        payout.failure_code || payout.failure_message || "unknown"
      }`
    );
  }
}

/**
 * Pulls recent Stripe Connect payouts (including automatic daily payouts) directly from Stripe
 * into stripe_payouts and caregiver_wallet_transactions idempotently, so TOTAL WITHDRAWALS
 * and Transaction History stay accurate even if a Connect webhook was missed.
 */
export async function syncCaregiverStripePayouts(
  caregiverId: string,
  stripeAccountId: string
): Promise<number> {
  if (!stripeAccountId || !process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY.includes("dummy")) {
    return 0;
  }

  try {
    const supabase = createServerSupabaseClient();
    const list = await stripe.payouts.list({ limit: 25 }, { stripeAccount: stripeAccountId });
    if (!list.data || list.data.length === 0) return 0;

    let syncedCount = 0;
    for (const payout of list.data) {
      const isFailed = payout.status === "failed" || payout.status === "canceled";
      const mappedFailure = isFailed
        ? mapStripePayoutFailure(payout.failure_code, payout.failure_message)
        : null;

      const { data: payoutRow } = await supabase
        .from("stripe_payouts")
        .upsert(
          {
            caregiver_id: caregiverId,
            stripe_account_id: stripeAccountId,
            stripe_payout_id: payout.id,
            amount_cents: payout.amount,
            currency: (payout.currency || SETTLEMENT_CURRENCY).toLowerCase(),
            status: payout.status as any,
            method: payout.method || "standard",
            arrival_date: payout.arrival_date
              ? new Date(payout.arrival_date * 1000).toISOString()
              : null,
            failure_code: payout.failure_code || null,
            failure_message: payout.failure_message || null,
            friendly_failure_message: mappedFailure?.friendlyMessage || null,
            is_retryable: mappedFailure?.isRetryable || false,
            created_at: payout.created
              ? new Date(payout.created * 1000).toISOString()
              : new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "stripe_payout_id" }
        )
        .select("id")
        .maybeSingle();

      const txnStatus =
        payout.status === "paid"
          ? "completed"
          : isFailed
          ? "failed"
          : "processing";

      const { data: existingTxn } = await supabase
        .from("caregiver_wallet_transactions")
        .select("id, status")
        .eq("stripe_reference_id", payout.id)
        .eq("type", "payout")
        .maybeSingle();

      if (existingTxn) {
        if (existingTxn.status !== txnStatus) {
          await supabase
            .from("caregiver_wallet_transactions")
            .update({
              status: txnStatus,
              failure_code: payout.failure_code || null,
              failure_message: mappedFailure?.friendlyMessage || null,
            })
            .eq("id", existingTxn.id);
        }
      } else {
        await supabase.from("caregiver_wallet_transactions").insert({
          caregiver_id: caregiverId,
          payout_id: payoutRow?.id || null,
          type: "payout",
          direction: "debit",
          amount_cents: payout.amount,
          currency: (payout.currency || SETTLEMENT_CURRENCY).toLowerCase(),
          status: txnStatus,
          stripe_reference_id: payout.id,
          failure_code: payout.failure_code || null,
          failure_message: mappedFailure?.friendlyMessage || null,
          description: payout.automatic
            ? `Automatic bank payout via Stripe Connect (${payout.id})`
            : `Bank payout via Stripe Connect (${payout.id})`,
          created_at: payout.created
            ? new Date(payout.created * 1000).toISOString()
            : new Date().toISOString(),
        });
      }
      syncedCount++;
    }

    await reconcileCaregiverPaidOutEarnings(caregiverId);

    return syncedCount;
  } catch (err: any) {
    console.warn("[syncCaregiverStripePayouts] Could not sync Stripe payouts:", err?.message);
    return 0;
  }
}
