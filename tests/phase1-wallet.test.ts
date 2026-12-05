import test from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import {
  calculateBookingSplitCents,
  calculateBookingSplit,
  mapStripeAccountStatus,
  mapStripePayoutFailure,
} from "../lib/stripe.ts";

test("calculateBookingSplitCents: caregiver_bears deducts 12% commission + exact Stripe fee in EUR cents", () => {
  const split = calculateBookingSplitCents(10000, 320, "caregiver_bears");
  assert.equal(split.grossAmountCents, 10000);
  assert.equal(split.platformFeeCents, 1200);
  assert.equal(split.stripeFeeCents, 320);
  assert.equal(split.caregiverNetCents, 8480);
  assert.equal(split.feeBearer, "caregiver");
  assert.equal(split.currency, "eur");
});

test("calculateBookingSplitCents: platform_absorbs does not deduct Stripe fee from caregiver", () => {
  const split = calculateBookingSplitCents(20000, 350, "platform_absorbs");
  assert.equal(split.grossAmountCents, 20000);
  assert.equal(split.platformFeeCents, 2400);
  assert.equal(split.stripeFeeCents, 350);
  assert.equal(split.caregiverNetCents, 17600);
  assert.equal(split.feeBearer, "platform");
});

test("calculateBookingSplitCents: handles odd cents without negative net or floating-point drift", () => {
  const split = calculateBookingSplitCents(3333, 127, "caregiver_bears");
  assert.equal(split.platformFeeCents, 400); // Math.round(3333 * 0.12) = 400
  assert.equal(split.caregiverNetCents, 2806); // 3333 - 400 - 127
});

test("calculateBookingSplit: backward-compatible EUR split uses exact integer cents", () => {
  const legacy = calculateBookingSplit(100);
  assert.equal(legacy.totalAmountEUR, 100);
  assert.equal(legacy.platformFeeEUR, 12);
  assert.equal(legacy.caregiverPayoutEUR, 88);
  assert.equal(legacy.totalCents, 10000);
});

test("mapStripeAccountStatus: maps all Connect verification states accurately", () => {
  const makeAccount = (overrides: Partial<Stripe.Account>): Stripe.Account =>
    ({
      id: "acct_test",
      object: "account",
      type: "express",
      country: "DE",
      default_currency: "eur",
      charges_enabled: false,
      payouts_enabled: false,
      details_submitted: false,
      requirements: {
        currently_due: [],
        eventually_due: [],
        disabled_reason: null,
      },
      ...overrides,
    } as Stripe.Account);

  assert.equal(mapStripeAccountStatus(makeAccount({})).onboardingStatus, "onboarding_pending");

  assert.equal(
    mapStripeAccountStatus(makeAccount({ details_submitted: true, payouts_enabled: false }))
      .onboardingStatus,
    "verification_pending"
  );

  assert.equal(
    mapStripeAccountStatus(
      makeAccount({
        details_submitted: true,
        requirements: { currently_due: ["external_account"], eventually_due: [], disabled_reason: null } as any,
      })
    ).onboardingStatus,
    "action_required"
  );

  assert.equal(
    mapStripeAccountStatus(makeAccount({ details_submitted: true, payouts_enabled: true }))
      .onboardingStatus,
    "verified"
  );

  assert.equal(
    mapStripeAccountStatus(
      makeAccount({
        requirements: { currently_due: [], eventually_due: [], disabled_reason: "requirements.past_due" } as any,
      })
    ).onboardingStatus,
    "restricted"
  );

  assert.equal(
    mapStripeAccountStatus(
      makeAccount({
        requirements: { currently_due: [], eventually_due: [], disabled_reason: "rejected.fraud" } as any,
      })
    ).onboardingStatus,
    "disabled"
  );
});

test("mapStripePayoutFailure: maps Stripe failure codes to actionable messages and retry flags", () => {
  const closed = mapStripePayoutFailure("account_closed");
  assert.equal(closed.isRetryable, false);
  assert.equal(closed.requiresBankUpdate, true);
  assert.match(closed.friendlyMessage, /closed/i);

  const insufficient = mapStripePayoutFailure("insufficient_funds");
  assert.equal(insufficient.isRetryable, true);
  assert.equal(insufficient.requiresBankUpdate, false);
  assert.match(insufficient.friendlyMessage, /not currently available/i);

  const invalid = mapStripePayoutFailure("invalid_account_number");
  assert.equal(invalid.isRetryable, false);
  assert.equal(invalid.requiresBankUpdate, true);

  const generic = mapStripePayoutFailure("unknown_code", "Something went wrong");
  assert.ok(!generic.friendlyMessage.toLowerCase().includes("something went wrong"));
});
