import test from "node:test";
import assert from "node:assert/strict";
import {
  isValidEmailFormat,
  resolveCanonicalOrigin,
  checkResetRateLimit,
  clearResetRateLimitForTests,
  validateAccountDeletionPreconditions,
  buildAnonymizedProfileUpdate,
} from "../lib/auth-security.ts";

test("isValidEmailFormat: accepts valid emails and rejects malformed values", () => {
  assert.equal(isValidEmailFormat("user@domiccare.com"), true);
  assert.equal(isValidEmailFormat("  Care.Giver+1@example.bg "), true);
  assert.equal(isValidEmailFormat("not-an-email"), false);
  assert.equal(isValidEmailFormat("user@localhost"), false);
  assert.equal(isValidEmailFormat(""), false);
  assert.equal(isValidEmailFormat(null), false);
});

test("resolveCanonicalOrigin: normalizes mobile, production, localhost, and rogue origins safely", () => {
  assert.equal(
    resolveCanonicalOrigin({
      reqOrigin: "https://domiccare.com/",
      appUrl: "https://domiccare.com",
    }),
    "https://domiccare.com"
  );
  assert.equal(
    resolveCanonicalOrigin({
      reqOrigin: "http://localhost:3000",
      appUrl: "https://domiccare.com",
    }),
    "http://localhost:3000"
  );
  // Mobile request with no Origin and unknown proxy host falls back to canonical appUrl
  assert.equal(
    resolveCanonicalOrigin({
      reqOrigin: null,
      headerHost: "internal-container:3000",
      headerProto: "http",
      appUrl: "https://domiccare.com",
    }),
    "https://domiccare.com"
  );
  // Rogue origin is rejected and falls back to canonical appUrl
  assert.equal(
    resolveCanonicalOrigin({
      reqOrigin: "https://evil-phishing.example",
      appUrl: "https://domiccare.com",
    }),
    "https://domiccare.com"
  );
});

test("checkResetRateLimit: allows up to 3 attempts in 15 min, blocks 4th, and resets after window", () => {
  clearResetRateLimitForTests();
  const base = 1_700_000_000_000;
  const r1 = checkResetRateLimit("User@Example.com", base);
  const r2 = checkResetRateLimit("user@example.com", base + 1000);
  const r3 = checkResetRateLimit("user@example.com", base + 2000);
  const r4 = checkResetRateLimit("user@example.com", base + 3000);

  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 2);
  assert.equal(r2.allowed, true);
  assert.equal(r3.allowed, true);
  assert.equal(r3.remaining, 0);
  assert.equal(r4.allowed, false);
  assert.ok(r4.retryAfterSeconds > 0);

  // After 15 minutes + 1s, should be allowed again
  const r5 = checkResetRateLimit("user@example.com", base + 15 * 60 * 1000 + 1000);
  assert.equal(r5.allowed, true);
});

test("validateAccountDeletionPreconditions: blocks admin, active bookings, missing password, and wrong OAuth phrase", () => {
  const adminRes = validateAccountDeletionPreconditions({
    role: "admin",
    hasActiveBookings: false,
    hasPasswordAuth: true,
    passwordProvided: "Secret123!",
  });
  assert.equal(adminRes.allowed, false);
  assert.equal(adminRes.statusCode, 403);
  assert.equal(adminRes.code, "ADMIN_DELETE_FORBIDDEN");

  const activeBookingRes = validateAccountDeletionPreconditions({
    role: "caregiver",
    hasActiveBookings: true,
    hasPasswordAuth: true,
    passwordProvided: "Secret123!",
  });
  assert.equal(activeBookingRes.allowed, false);
  assert.equal(activeBookingRes.statusCode, 409);
  assert.equal(activeBookingRes.code, "ACTIVE_BOOKINGS_EXIST");

  const missingPwRes = validateAccountDeletionPreconditions({
    role: "user",
    hasActiveBookings: false,
    hasPasswordAuth: true,
    passwordProvided: "",
  });
  assert.equal(missingPwRes.allowed, false);
  assert.equal(missingPwRes.statusCode, 400);
  assert.equal(missingPwRes.code, "PASSWORD_REQUIRED");

  const badOauthPhraseRes = validateAccountDeletionPreconditions({
    role: "user",
    hasActiveBookings: false,
    hasPasswordAuth: false,
    confirmationText: "remove",
  });
  assert.equal(badOauthPhraseRes.allowed, false);
  assert.equal(badOauthPhraseRes.statusCode, 400);
  assert.equal(badOauthPhraseRes.code, "CONFIRMATION_REQUIRED");

  const validOauthRes = validateAccountDeletionPreconditions({
    role: "user",
    hasActiveBookings: false,
    hasPasswordAuth: false,
    confirmationText: "delete",
  });
  assert.equal(validOauthRes.allowed, true);
  assert.equal(validOauthRes.statusCode, 200);
});

test("buildAnonymizedProfileUpdate: strips PII and produces tombstone email", () => {
  const payload = buildAnonymizedProfileUpdate("9d033374-abcd-1234-5678");
  assert.equal(payload.full_name, "Deleted User");
  assert.equal(payload.is_deleted, true);
  assert.equal(payload.account_status, "deleted");
  assert.equal(payload.phone, null);
  assert.equal(payload.avatar_url, null);
  assert.equal(payload.password_hash, null);
  assert.match(payload.email, /^deleted_[a-zA-Z0-9]+@deleted\.domiccare\.local$/);
});
