import Stripe from "stripe";

// Read Stripe secret key. If missing at build time, supply a dummy key format so Stripe() does not crash during Next.js static evaluation.
const stripeSecretKey =
  process.env.STRIPE_SECRET_KEY || "sk_test_dummy_key_for_build_environment_only_123456789";

if (!process.env.STRIPE_SECRET_KEY) {
  console.warn("STRIPE_SECRET_KEY is missing from environment variables.");
}

export const stripe = new Stripe(stripeSecretKey, {
  typescript: true,
});

export const PLATFORM_FEE_BPS = 1200; // 12.00% Platform Commission
export const PLATFORM_FEE_PERCENTAGE = 0.12;
export const DEFAULT_MINIMUM_PAYOUT_CENTS = 5000; // €50.00 EUR
export const SETTLEMENT_CURRENCY = "eur";

export type StripeFeePolicy = "caregiver_bears" | "platform_absorbs";

export type ConnectOnboardingStatus =
  | "not_started"
  | "onboarding_pending"
  | "verification_pending"
  | "action_required"
  | "verified"
  | "restricted"
  | "disabled";

export interface BookingSplitCentsResult {
  grossAmountCents: number;
  platformFeeCents: number;
  stripeFeeCents: number;
  caregiverNetCents: number;
  feeBearer: "caregiver" | "platform";
  currency: "eur";
}

/**
 * Pure integer-cent financial split calculation (EUR cents only, zero floating-point math).
 */
export function calculateBookingSplitCents(
  grossAmountCents: number,
  stripeFeeCents: number = 0,
  feePolicy: StripeFeePolicy = "caregiver_bears",
  platformFeeBps: number = PLATFORM_FEE_BPS
): BookingSplitCentsResult {
  const safeGross = Math.max(0, Math.round(grossAmountCents));
  const safeStripeFee = Math.max(0, Math.round(stripeFeeCents));
  const platformFeeCents = Math.round((safeGross * platformFeeBps) / 10000);
  const feeBearer = feePolicy === "caregiver_bears" ? "caregiver" : "platform";

  const rawNet =
    feeBearer === "caregiver"
      ? safeGross - platformFeeCents - safeStripeFee
      : safeGross - platformFeeCents;

  return {
    grossAmountCents: safeGross,
    platformFeeCents,
    stripeFeeCents: safeStripeFee,
    caregiverNetCents: Math.max(0, rawNet),
    feeBearer,
    currency: "eur",
  };
}

/**
 * Backward-compatible EUR booking split helper (uses integer cents internally).
 */
export function calculateBookingSplit(totalAmountUSD: number) {
  const split = calculateBookingSplitCents(Math.round(totalAmountUSD * 100), 0, "caregiver_bears");
  const totalRounded = Number((split.grossAmountCents / 100).toFixed(2));
  const platformFeeRounded = Number((split.platformFeeCents / 100).toFixed(2));
  const caregiverPayoutRounded = Number((split.caregiverNetCents / 100).toFixed(2));

  return {
    totalAmountUSD: totalRounded,
    platformFeeUSD: platformFeeRounded,
    caregiverPayoutUSD: caregiverPayoutRounded,
    // Legacy aliases
    totalAmountEUR: totalRounded,
    platformFeeEUR: platformFeeRounded,
    caregiverPayoutEUR: caregiverPayoutRounded,
    totalCents: split.grossAmountCents,
    platformFeeCents: split.platformFeeCents,
    caregiverPayoutCents: split.caregiverNetCents,
  };
}

/**
 * Creates or returns an Express Stripe Connected Account (global, no country lock-in).
 * Never collects or stores raw bank/IBAN credentials.
 */
export async function createOrGetExpressAccount(
  caregiverId: string,
  email: string,
  fullName: string,
  existingAccountId?: string | null,
  country?: string | null
): Promise<Stripe.Account> {
  if (existingAccountId) {
    return await stripe.accounts.retrieve(existingAccountId);
  }

  const createParams: Stripe.AccountCreateParams = {
    type: "express",
    email: email || `caregiver_${caregiverId.slice(0, 8)}@domicare.com`,
    capabilities: {
      transfers: { requested: true },
    },
    business_type: "individual",
    business_profile: {
      mcc: "8099",
      product_description: "In-home caregiving and personal care services on DomiCare",
    },
    settings: {
      payouts: {
        schedule: {
          interval: "daily",
        },
      },
    },
    metadata: {
      caregiver_id: caregiverId,
      caregiver_name: fullName || "Caregiver",
      platform: "domicare",
    },
  };

  if (country && country.trim().length === 2) {
    createParams.country = country.trim().toUpperCase();
  }

  return await stripe.accounts.create(createParams);
}

/**
 * Generates a Stripe-hosted onboarding link for Express Connect accounts.
 */
export async function createOnboardingAccountLink(
  stripeAccountId: string,
  returnUrl: string,
  refreshUrl: string
) {
  return await stripe.accountLinks.create({
    account: stripeAccountId,
    return_url: returnUrl,
    refresh_url: refreshUrl,
    type: "account_onboarding",
  });
}

/**
 * Generates a Stripe-hosted Express Dashboard login link so caregivers can manage bank details & payouts.
 */
export async function createExpressDashboardLoginLink(stripeAccountId: string) {
  return await stripe.accounts.createLoginLink(stripeAccountId);
}

export interface SyncedConnectStatus {
  onboardingStatus: ConnectOnboardingStatus;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  country: string | null;
  defaultCurrency: string;
  requirementsCurrentlyDue: string[];
  requirementsEventuallyDue: string[];
  disabledReason: string | null;
  payoutScheduleInterval: string;
}

/**
 * Maps a Stripe Account object into DomiCare's 8-state verification & payout status model.
 */
export function mapStripeAccountStatus(account: Stripe.Account): SyncedConnectStatus {
  const currentlyDue = account.requirements?.currently_due || [];
  const eventuallyDue = account.requirements?.eventually_due || [];
  const disabledReason = account.requirements?.disabled_reason || null;
  const payoutsEnabled = Boolean(account.payouts_enabled);
  const chargesEnabled = Boolean(account.charges_enabled);
  const detailsSubmitted = Boolean(account.details_submitted);

  let onboardingStatus: ConnectOnboardingStatus = "onboarding_pending";

  if (disabledReason && disabledReason.startsWith("rejected.")) {
    onboardingStatus = "disabled";
  } else if (disabledReason) {
    onboardingStatus = "restricted";
  } else if (payoutsEnabled && currentlyDue.length === 0) {
    onboardingStatus = "verified";
  } else if (currentlyDue.length > 0 && detailsSubmitted) {
    onboardingStatus = "action_required";
  } else if (detailsSubmitted && !payoutsEnabled) {
    onboardingStatus = "verification_pending";
  } else {
    onboardingStatus = "onboarding_pending";
  }

  return {
    onboardingStatus,
    chargesEnabled,
    payoutsEnabled,
    detailsSubmitted,
    country: account.country || null,
    defaultCurrency: (account.default_currency || "eur").toLowerCase(),
    requirementsCurrentlyDue: currentlyDue,
    requirementsEventuallyDue: eventuallyDue,
    disabledReason,
    payoutScheduleInterval: account.settings?.payouts?.schedule?.interval || "daily",
  };
}

export interface MappedPayoutFailure {
  friendlyMessage: string;
  isRetryable: boolean;
  requiresBankUpdate: boolean;
}

/**
 * Maps Stripe payout failure codes into clear caregiver-facing guidance and retry eligibility.
 */
export function mapStripePayoutFailure(
  failureCode?: string | null,
  failureMessage?: string | null
): MappedPayoutFailure {
  const code = (failureCode || "").toLowerCase();

  switch (code) {
    case "account_closed":
      return {
        friendlyMessage:
          "Your payout could not be completed because the destination bank account is closed. Please connect an active account.",
        isRetryable: false,
        requiresBankUpdate: true,
      };
    case "invalid_account_number":
    case "no_account":
    case "bank_ownership_changed":
      return {
        friendlyMessage:
          "Your bank account details could not be verified. Please update your bank information.",
        isRetryable: false,
        requiresBankUpdate: true,
      };
    case "insufficient_funds":
      return {
        friendlyMessage:
          "Your payout is waiting because sufficient funds are not currently available.",
        isRetryable: true,
        requiresBankUpdate: false,
      };
    case "bank_account_restricted":
    case "debit_not_authorized":
    case "declined":
      return {
        friendlyMessage:
          "Your bank rejected this payment. Please check your bank account or contact your bank.",
        isRetryable: false,
        requiresBankUpdate: true,
      };
    case "invalid_currency":
    case "unsupported_card":
      return {
        friendlyMessage:
          "This payout cannot be processed using the selected currency. Please contact support.",
        isRetryable: false,
        requiresBankUpdate: true,
      };
    case "could_not_process":
      return {
        friendlyMessage:
          "Stripe could not process this payout temporarily. You can retry the payout.",
        isRetryable: true,
        requiresBankUpdate: false,
      };
    default:
      return {
        friendlyMessage:
          failureMessage && !failureMessage.toLowerCase().includes("something went wrong")
            ? `Your payout could not be completed: ${failureMessage}`
            : "Your payout could not be completed. Please review your bank account details or contact support.",
        isRetryable: false,
        requiresBankUpdate: true,
      };
  }
}

/**
 * Executes an idempotent Stripe Transfer in EUR cents to the caregiver's Express account.
 */
export async function transferPayoutToCaregiver({
  caregiverStripeAccountId,
  paymentIntentId,
  payoutAmountCents,
  payoutAmountUSD,
  bookingId,
  idempotencyKey,
}: {
  caregiverStripeAccountId: string;
  paymentIntentId?: string | null;
  payoutAmountCents?: number;
  payoutAmountUSD?: number;
  bookingId: string;
  idempotencyKey?: string;
}): Promise<Stripe.Transfer> {
  let sourceChargeId: string | undefined = undefined;
  let transferCurrency: string = SETTLEMENT_CURRENCY;
  let transferAmountCents =
    typeof payoutAmountCents === "number"
      ? Math.round(payoutAmountCents)
      : Math.round((payoutAmountUSD ?? 0) * 100);

  if (transferAmountCents <= 0) {
    throw new Error("Transfer amount must be greater than 0 cents.");
  }

  if (paymentIntentId && !paymentIntentId.startsWith("pi_sandbox_") && !paymentIntentId.startsWith("pi_mock_")) {
    try {
      const pi = await stripe.paymentIntents.retrieve(paymentIntentId, {
        expand: ["latest_charge.balance_transaction"],
      });
      const latestCharge =
        pi.latest_charge && typeof pi.latest_charge !== "string" ? pi.latest_charge : null;
      const chargeId = latestCharge?.id || (typeof pi.latest_charge === "string" ? pi.latest_charge : undefined);

      if (chargeId) {
        sourceChargeId = chargeId;
        const bt =
          latestCharge?.balance_transaction && typeof latestCharge.balance_transaction !== "string"
            ? latestCharge.balance_transaction
            : null;
        if (bt && bt.currency) {
          transferCurrency = bt.currency.toLowerCase();
          if (transferCurrency !== SETTLEMENT_CURRENCY && (pi.amount_received || pi.amount) > 0) {
            const ratio = transferAmountCents / (pi.amount_received || pi.amount);
            transferAmountCents = Math.min(bt.net, Math.max(1, Math.round(bt.amount * ratio)));
          }
        }
      }
    } catch (err: any) {
      console.warn("[Stripe Transfer] PaymentIntent inspect warning:", err?.message || err);
    }
  }

  const transferParams: Stripe.TransferCreateParams = {
    amount: transferAmountCents,
    currency: transferCurrency,
    destination: caregiverStripeAccountId,
    transfer_group: bookingId,
    description: `DomiCare Caregiver Earnings for Booking ${bookingId.slice(0, 8)}`,
    metadata: {
      booking_id: bookingId,
      eur_net_cents: String(
        typeof payoutAmountCents === "number"
          ? Math.round(payoutAmountCents)
          : Math.round((payoutAmountUSD ?? 0) * 100)
      ),
    },
  };

  if (sourceChargeId) {
    transferParams.source_transaction = sourceChargeId;
  }

  return await stripe.transfers.create(transferParams, {
    idempotencyKey: idempotencyKey
      ? `${idempotencyKey}_${transferCurrency}`
      : `transfer_booking_${bookingId}_${transferCurrency}`,
  });
}
