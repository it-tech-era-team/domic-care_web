import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALLOWED_DELETION_REASONS,
  OTP_EXPIRY_SECONDS,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_SECONDS,
  generateResetToken,
  generateSixDigitOtp,
  getRemainingCooldownSeconds,
  hashSecret,
  isOtpExpired,
  isValidOtpFormat,
  sanitizeDeletionReasons,
  timingSafeHashMatch,
} from '../lib/password-reset-otp.ts';

describe('Phase 5 Step 2: 6-Digit Email OTP Helpers', () => {
  it('enforces exact 2-minute resend cooldown, 10-minute expiry, and 5 max attempts', () => {
    assert.equal(OTP_RESEND_COOLDOWN_SECONDS, 120);
    assert.equal(OTP_EXPIRY_SECONDS, 600);
    assert.equal(OTP_MAX_ATTEMPTS, 5);
  });

  it('generates strictly 6-digit numeric OTPs and unique 64-char hex reset tokens', () => {
    for (let i = 0; i < 20; i++) {
      const otp = generateSixDigitOtp();
      assert.match(otp, /^\d{6}$/);
      assert.equal(isValidOtpFormat(otp), true);
    }
    const t1 = generateResetToken();
    const t2 = generateResetToken();
    assert.equal(t1.length, 64);
    assert.notEqual(t1, t2);
  });

  it('validates OTP format and performs timing-safe SHA-256 hash matching', () => {
    assert.equal(isValidOtpFormat('123456'), true);
    assert.equal(isValidOtpFormat('12345'), false);
    assert.equal(isValidOtpFormat('1234567'), false);
    assert.equal(isValidOtpFormat('12ab56'), false);
    assert.equal(isValidOtpFormat(null), false);

    const hashed = hashSecret('482910');
    assert.equal(timingSafeHashMatch('482910', hashed), true);
    assert.equal(timingSafeHashMatch('482911', hashed), false);
    assert.equal(timingSafeHashMatch('', hashed), false);
  });

  it('calculates remaining 2-minute cooldown and expiry accurately', () => {
    const now = 1_700_000_000_000;
    const futureCooldown = new Date(now + 85_400).toISOString();
    assert.equal(getRemainingCooldownSeconds(futureCooldown, now), 86);
    assert.equal(getRemainingCooldownSeconds(new Date(now - 1000).toISOString(), now), 0);

    assert.equal(isOtpExpired(new Date(now + 10_000).toISOString(), now), false);
    assert.equal(isOtpExpired(new Date(now - 1).toISOString(), now), true);
    assert.equal(isOtpExpired(null, now), true);
  });
});

describe('Phase 5 Step 2: Account Deletion Reasons & Security Contracts', () => {
  it('sanitizes allowed deletion reasons, enforces No reason exclusivity, and trims otherReason', () => {
    assert.equal(ALLOWED_DELETION_REASONS.length, 5);

    const multi = sanitizeDeletionReasons(
      [
        "I don't want to use DomicCare anymore",
        'DomicCare is too expensive',
        'Something else',
        'Injected unknown reason',
      ],
      '   Need more caregivers in Varna   '
    );
    assert.deepEqual(multi.reasons, [
      "I don't want to use DomicCare anymore",
      'DomicCare is too expensive',
      'Something else',
    ]);
    assert.equal(multi.otherReason, 'Need more caregivers in Varna');

    // "No reason" overrides other selections and clears otherReason
    const noReason = sanitizeDeletionReasons(
      ['DomicCare is too expensive', 'No reason'],
      'Should be ignored'
    );
    assert.deepEqual(noReason.reasons, ['No reason']);
    assert.equal(noReason.otherReason, '');
  });

  it('verifies account deletion sends confirmation email and uses clearAuthCookies', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'app/api/account/delete/route.ts'),
      'utf8'
    );
    assert.ok(src.includes('sendAccountDeletionConfirmationEmail'));
    assert.ok(src.includes('account_deletion_feedback'));
    assert.ok(src.includes('clearAuthCookies(response, req)'));
  });

  it('verifies reset-password requires verified resetToken/session and removes raw-email bypass', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'app/api/auth/reset-password/route.ts'),
      'utf8'
    );
    assert.ok(src.includes('password_reset_otps'));
    assert.ok(src.includes('reset_token_hash'));
    assert.ok(!src.includes('admin.listUsers()'), 'Insecure raw-email lookup bypass must be removed');
  });
});
