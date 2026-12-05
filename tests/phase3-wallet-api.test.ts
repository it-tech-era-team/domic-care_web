import test from "node:test";
import assert from "node:assert/strict";
import {
  stripe,
  calculateBookingSplitCents,
  mapStripeAccountStatus,
  mapStripePayoutFailure,
  DEFAULT_MINIMUM_PAYOUT_CENTS,
} from "../lib/stripe.ts";

test("Phase 3 Suite 1 — Integer-Cents Commission & Fee Policy", () => {
  const cgBears = calculateBookingSplitCents(15000, 465, "caregiver_bears");
  assert.equal(cgBears.platformFeeCents, 1800); // 12% of €150.00
  assert.equal(cgBears.caregiverNetCents, 12735); // €150 - €18 - €4.65 = €127.35

  const platAbsorbs = calculateBookingSplitCents(15000, 465, "platform_absorbs");
  assert.equal(platAbsorbs.platformFeeCents, 1800);
  assert.equal(platAbsorbs.caregiverNetCents, 13200);
});

test("Phase 3 Suite 2 — Stripe Webhook Signature Verification & Tamper Rejection", () => {
  const secret = "whsec_test_secret_1234567890";
  const payload = JSON.stringify({
    id: "evt_phase3_test_1",
    object: "event",
    type: "payment_intent.succeeded",
    data: { object: { id: "pi_test_123" } },
  });

  const validHeader = stripe.webhooks.generateTestHeaderString({
    payload,
    secret,
  });

  const verified = stripe.webhooks.constructEvent(payload, validHeader, secret);
  assert.equal(verified.id, "evt_phase3_test_1");
  assert.equal(verified.type, "payment_intent.succeeded");

  assert.throws(() => {
    stripe.webhooks.constructEvent(payload, "t=123,v1=tampered_signature", secret);
  });
});

test("Phase 3 Suite 3 — Minimum Payout Threshold & Failure Retry Rules", () => {
  assert.equal(DEFAULT_MINIMUM_PAYOUT_CENTS, 5000); // €50.00 minimum

  const closedBank = mapStripePayoutFailure("account_closed");
  assert.equal(closedBank.isRetryable, false);
  assert.equal(closedBank.requiresBankUpdate, true);
  assert.match(closedBank.friendlyMessage, /closed/i);

  const tempFail = mapStripePayoutFailure("could_not_process");
  assert.equal(tempFail.isRetryable, true);
  assert.equal(tempFail.requiresBankUpdate, false);

  const restricted = mapStripePayoutFailure("bank_account_restricted");
  assert.equal(restricted.isRetryable, false);
  assert.equal(restricted.requiresBankUpdate, true);
});

test("Phase 3 Suite 4 — Connect Account Status Transitions (Global, EUR)", () => {
  const pending = mapStripeAccountStatus({
    id: "acct_1",
    object: "account",
    type: "express",
    details_submitted: false,
    payouts_enabled: false,
    charges_enabled: false,
    requirements: { currently_due: ["individual.id_number"], eventually_due: [], disabled_reason: null },
  } as any);
  assert.equal(pending.onboardingStatus, "onboarding_pending");
  assert.equal(pending.payoutsEnabled, false);

  const verified = mapStripeAccountStatus({
    id: "acct_2",
    object: "account",
    type: "express",
    country: "DE",
    default_currency: "eur",
    details_submitted: true,
    payouts_enabled: true,
    charges_enabled: true,
    requirements: { currently_due: [], eventually_due: [], disabled_reason: null },
  } as any);
  assert.equal(verified.onboardingStatus, "verified");
  assert.equal(verified.country, "DE");
  assert.equal(verified.defaultCurrency, "eur");
});
