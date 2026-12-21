import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSessionDetails, setAuthCookies } from "@/lib/supabase-auth";
import {
  getWalletPolicy,
  backfillMissingStripeFees,
  syncCaregiverStripePayouts,
  deriveEffectiveEarningStatus,
  computeSettledCaregiverIds,
} from "@/lib/wallet-service";
import { stripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { user, refreshedTokens } = await verifyRequestSessionDetails(req, { allowRefresh: true });
    if (!user) {
      return NextResponse.json({ error: "Session expired. Please log in again." }, { status: 401 });
    }
    if (user.role !== "caregiver") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const supabase = createServerSupabaseClient();
    const policy = await getWalletPolicy();

    // 1. Stripe Connect account status (sync any automatic/missed Stripe payouts first)
    const { data: connectAccount } = await supabase
      .from("caregiver_stripe_accounts")
      .select("*")
      .eq("caregiver_id", user.id)
      .maybeSingle();

    if (connectAccount?.stripe_account_id) {
      await syncCaregiverStripePayouts(user.id, connectAccount.stripe_account_id);
    }

    // 2. Server-computed wallet summary via atomic RPC
    const { data: summaryRows } = await supabase.rpc("get_caregiver_wallet_summary", {
      p_caregiver_id: user.id,
    });
    const summary = Array.isArray(summaryRows) ? summaryRows[0] : summaryRows;

    // Sync live Stripe Connect balance when connected so available balance matches Stripe
    const resolvedSummary = summary || {
      total_earnings_cents: 0,
      available_balance_cents: 0,
      pending_earnings_cents: 0,
      processing_earnings_cents: 0,
      total_withdrawals_cents: 0,
      platform_fees_deducted_cents: 0,
      stripe_fees_deducted_cents: 0,
    };

    let stripeLiveBalance: { availableCents: number; pendingCents: number; currency: string; nextAvailableOn: string | null } = {
      availableCents: resolvedSummary.available_balance_cents || 0,
      pendingCents: 0,
      currency: "eur",
      nextAvailableOn: null,
    };

    if (connectAccount?.stripe_account_id && process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes("dummy")) {
      try {
        const liveBal = await stripe.balance.retrieve(
          {},
          { stripeAccount: connectAccount.stripe_account_id }
        );
        const eurAvail = liveBal.available.find((b) => b.currency.toLowerCase() === "eur");
        const activeAvail =
          eurAvail && eurAvail.amount > 0
            ? eurAvail
            : liveBal.available.find((b) => b.amount > 0) || eurAvail || liveBal.available[0];
        const eurPend = liveBal.pending.find((b) => b.currency.toLowerCase() === "eur");
        const activePend =
          eurPend && eurPend.amount > 0
            ? eurPend
            : liveBal.pending.find((b) => b.amount > 0) || eurPend || liveBal.pending[0];

        const detectedCurrency = (
          activePend?.currency ||
          activeAvail?.currency ||
          connectAccount.default_currency ||
          "eur"
        ).toLowerCase();

        let rawAvailableCents = activeAvail?.amount ?? 0;
        let rawPendingCents = activePend?.amount ?? 0;

        if (detectedCurrency !== "eur" && (rawAvailableCents > 0 || rawPendingCents > 0)) {
          const [{ data: xfers }, { data: earnRows }] = await Promise.all([
            supabase
              .from("stripe_transfers")
              .select("booking_id, amount_cents, currency")
              .eq("caregiver_id", user.id)
              .eq("status", "created"),
            supabase
              .from("caregiver_earnings")
              .select("booking_id, net_amount_cents")
              .eq("caregiver_id", user.id),
          ]);

          const earnMap = new Map((earnRows || []).map((e) => [e.booking_id, e.net_amount_cents || 0]));
          let totalEur = 0;
          let totalSettled = 0;
          for (const x of xfers || []) {
            if ((x.currency || "").toLowerCase() === detectedCurrency && (x.amount_cents || 0) > 0) {
              const eurVal = earnMap.get(x.booking_id) || 0;
              if (eurVal > 0) {
                totalEur += eurVal;
                totalSettled += x.amount_cents;
              }
            }
          }
          const eurPerSettled = totalSettled > 0 ? totalEur / totalSettled : 1;
          rawAvailableCents = Math.round(rawAvailableCents * eurPerSettled);
          rawPendingCents = Math.round(rawPendingCents * eurPerSettled);
        }

        let nextAvailableOn: string | null = null;
        if (rawPendingCents > 0) {
          try {
            const btxList = await stripe.balanceTransactions.list(
              { limit: 10 },
              { stripeAccount: connectAccount.stripe_account_id }
            );
            const pendingTxs = (btxList.data || [])
              .filter((t) => t.status === "pending" && typeof t.available_on === "number")
              .sort((a, b) => a.available_on - b.available_on);
            if (pendingTxs.length > 0) {
              nextAvailableOn = new Date(pendingTxs[0].available_on * 1000).toISOString();
            }
          } catch {}
        }

        stripeLiveBalance = {
          availableCents: rawAvailableCents,
          pendingCents: rawPendingCents,
          currency: "eur",
          nextAvailableOn,
        };

        resolvedSummary.available_balance_cents = rawAvailableCents;
        if (rawPendingCents > 0) {
          resolvedSummary.processing_earnings_cents = Math.max(
            resolvedSummary.processing_earnings_cents || 0,
            rawPendingCents
          );
        }
      } catch (balErr: any) {
        console.warn("[GET /api/caregiver/wallet] Live balance sync warning:", balErr?.message || balErr);
      }
    }

    // 3. Bookings + earnings breakdown (backfill any missing Stripe processing fees)
    const [{ data: earnings }, { data: transfers }, { data: payouts }] = await Promise.all([
      supabase
        .from("caregiver_earnings")
        .select(`
          *,
          bookings (
            id,
            start_date,
            end_date,
            status,
            payment_status,
            transfer_id,
            family_approved_at,
            completion_requested_at,
            services ( name ),
            profiles!bookings_user_id_fkey ( full_name, email )
          )
        `)
        .eq("caregiver_id", user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("stripe_transfers")
        .select("booking_id, caregiver_id, amount_cents, reversed_amount_cents, status")
        .eq("caregiver_id", user.id),
      supabase
        .from("stripe_payouts")
        .select("*")
        .eq("caregiver_id", user.id)
        .order("created_at", { ascending: false }),
    ]);

    await backfillMissingStripeFees(earnings || []);

    const activeTransferBookingIds = new Set(
      (transfers || [])
        .filter((t: any) => t.status === "created" && t.booking_id)
        .map((t: any) => t.booking_id as string)
    );
    const settledCaregiverIds = computeSettledCaregiverIds(transfers, payouts);

    const enrichedEarnings = (earnings || []).map((e: any) => {
      const reconciledNetCents =
        e.fee_bearer === "platform"
          ? Math.max(0, (e.gross_amount_cents || 0) - (e.platform_fee_cents || 0))
          : Math.max(0, (e.gross_amount_cents || 0) - (e.platform_fee_cents || 0) - (e.stripe_fee_cents || 0));
      return {
        ...e,
        net_amount_cents: reconciledNetCents,
        effective_status: deriveEffectiveEarningStatus(e, {
          activeTransferBookingIds,
          booking: Array.isArray(e.bookings) ? e.bookings[0] : e.bookings,
          settledCaregiverIds,
        }),
      };
    });

    const activeEarnings = enrichedEarnings.filter(
      (e: any) => e.effective_status !== "refunded" && e.effective_status !== "disputed"
    );

    resolvedSummary.total_earnings_cents = activeEarnings.reduce(
      (sum: number, e: any) => sum + (e.net_amount_cents || 0),
      0
    );
    resolvedSummary.pending_earnings_cents = activeEarnings
      .filter((e: any) => e.effective_status === "pending" || e.effective_status === "eligible")
      .reduce((sum: number, e: any) => sum + (e.net_amount_cents || 0), 0);
    resolvedSummary.platform_fees_deducted_cents = activeEarnings.reduce(
      (sum: number, e: any) => sum + (e.platform_fee_cents || 0),
      0
    );
    resolvedSummary.stripe_fees_deducted_cents = activeEarnings.reduce(
      (sum: number, e: any) => sum + (e.stripe_fee_cents || 0),
      0
    );

    const paidWithdrawalsCents = (payouts || [])
      .filter((p: any) => p.status === "paid")
      .reduce((sum: number, p: any) => sum + (p.amount_cents || 0), 0);
    const inTransitPayoutsCents = (payouts || [])
      .filter((p: any) => p.status === "pending" || p.status === "in_transit")
      .reduce((sum: number, p: any) => sum + (p.amount_cents || 0), 0);

    resolvedSummary.total_withdrawals_cents = paidWithdrawalsCents;
    resolvedSummary.processing_earnings_cents = Math.max(
      stripeLiveBalance.pendingCents || 0,
      inTransitPayoutsCents
    );

    // 5. Append-only transaction history
    const { data: transactions } = await supabase
      .from("caregiver_wallet_transactions")
      .select("*")
      .eq("caregiver_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100);

    const response = NextResponse.json({
      currency: "EUR",
      policy,
      summary: {
        ...resolvedSummary,
        in_transit_payouts_cents: inTransitPayoutsCents,
      },
      stripeLiveBalance,
      connectAccount: connectAccount || {
        onboarding_status: "not_started",
        charges_enabled: false,
        payouts_enabled: false,
        details_submitted: false,
        requirements_currently_due: [],
        requirements_eventually_due: [],
        disabled_reason: null,
      },
      earnings: enrichedEarnings,
      payouts: payouts || [],
      transactions: transactions || [],
    });

    if (refreshedTokens) {
      setAuthCookies(
        response,
        refreshedTokens.accessToken,
        refreshedTokens.refreshToken,
        refreshedTokens.role,
        refreshedTokens.expiresIn,
        req,
        refreshedTokens.sessionExpiresAt
      );
    }

    return response;
  } catch (err: any) {
    console.error("[GET /api/caregiver/wallet]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
