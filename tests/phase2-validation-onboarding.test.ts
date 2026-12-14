import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateEmail,
  validatePasswordStrength,
  normalizePhoneE164,
  isValidE164,
  sanitizeCaregiverOnboardingFields,
  COUNTRY_CALLING_CODES,
} from '../lib/validation.ts';

describe('Phase 2: Email Validation', () => {
  it('accepts valid email addresses and trims/normalizes', () => {
    assert.equal(validateEmail('maria.ivanova@domiccare.com').valid, true);
    assert.equal(validateEmail('user+tag@sub.example.bg').valid, true);
  });

  it('rejects malformed or empty emails', () => {
    assert.equal(validateEmail('').valid, false);
    assert.equal(validateEmail('plainaddress').valid, false);
    assert.equal(validateEmail('user@localhost').valid, false);
    assert.equal(validateEmail('user@.com').valid, false);
    assert.equal(validateEmail('user name@example.com').valid, false);
  });
});

describe('Phase 2: Strong Password Policy', () => {
  it('accepts strong passwords meeting all rules', () => {
    const res = validatePasswordStrength('DomicCare#2026');
    assert.equal(res.valid, true);
    assert.equal(res.rules.minLength, true);
    assert.equal(res.rules.hasUpper, true);
    assert.equal(res.rules.hasLower, true);
    assert.equal(res.rules.hasNumber, true);
    assert.equal(res.rules.hasSpecial, true);
  });

  it('rejects weak passwords and identifies failing rules', () => {
    const shortPw = validatePasswordStrength('Ab1!');
    assert.equal(shortPw.valid, false);
    assert.equal(shortPw.rules.minLength, false);

    const noUpper = validatePasswordStrength('domiccare#2026');
    assert.equal(noUpper.valid, false);
    assert.equal(noUpper.rules.hasUpper, false);

    const noNumber = validatePasswordStrength('DomicCare#Pass');
    assert.equal(noNumber.valid, false);
    assert.equal(noNumber.rules.hasNumber, false);

    const noSpecial = validatePasswordStrength('DomicCare2026');
    assert.equal(noSpecial.valid, false);
    assert.equal(noSpecial.rules.hasSpecial, false);
  });
});

describe('Phase 2: International Phone E.164 Normalization', () => {
  it('normalizes national numbers with dial code into E.164', () => {
    const bg = normalizePhoneE164('0888 123 456', '+359');
    assert.equal(bg.valid, true);
    assert.equal(bg.e164, '+359888123456');

    const uk = normalizePhoneE164('07700 900123', '+44');
    assert.equal(uk.valid, true);
    assert.equal(uk.e164, '+447700900123');
  });

  it('preserves already-prefixed international E.164 numbers', () => {
    const already = normalizePhoneE164('+49 170 1234567', '+359');
    assert.equal(already.valid, true);
    assert.equal(already.e164, '+491701234567');
  });

  it('rejects invalid/short phone numbers', () => {
    assert.equal(normalizePhoneE164('123', '+359').valid, false);
    assert.equal(isValidE164('0888123456'), false);
    assert.equal(isValidE164('+359888123456'), true);
    assert.ok(COUNTRY_CALLING_CODES.some((c) => c.code === 'BG' && c.dialCode === '+359'));
  });
});

describe('Phase 2: Caregiver Onboarding Fields Sanitization', () => {
  it('sanitizes and deduplicates jobTitle, languagesSpoken, serviceLocation, preferredWorkingHours', () => {
    const sanitized = sanitizeCaregiverOnboardingFields({
      jobTitle: '  Nursing Assistant  ',
      languagesSpoken: ['Bulgarian', 'English', 'Bulgarian', '  ', 'German'],
      serviceLocation: '  Sofia Center & Lozenets  ',
      preferredWorkingHours: '  Morning (07:00 - 13:00)  ',
    });

    assert.equal(sanitized.job_title, 'Nursing Assistant');
    assert.deepEqual(sanitized.languages_spoken, ['Bulgarian', 'English', 'German']);
    assert.equal(sanitized.service_location, 'Sofia Center & Lozenets');
    assert.equal(sanitized.preferred_working_hours, 'Morning (07:00 - 13:00)');
  });

  it('defaults empty jobTitle to Caregiver and handles missing arrays', () => {
    const sanitized = sanitizeCaregiverOnboardingFields({});
    assert.equal(sanitized.job_title, 'Caregiver');
    assert.deepEqual(sanitized.languages_spoken, []);
    assert.equal(sanitized.service_location, '');
    assert.equal(sanitized.preferred_working_hours, '');
  });
});
