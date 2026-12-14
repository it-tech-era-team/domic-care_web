import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateVerificationDocuments,
  normalizePhoneE164,
} from '../lib/validation.ts';

describe('Phase 3: Mandatory Verification Documents (Strict AND: ID + Supporting)', () => {
  it('rejects empty document lists and reports both ID and supporting missing', () => {
    const res = validateVerificationDocuments([]);
    assert.equal(res.valid, false);
    assert.equal(res.hasIdDocument, false);
    assert.equal(res.hasSupportingDocument, false);
    assert.deepEqual(res.missing, ['id', 'supporting']);
    assert.ok(res.error?.toLowerCase().includes('both'));
  });

  it('rejects ID Card alone without a Supporting Document', () => {
    const res = validateVerificationDocuments([
      { document_type: 'CNIC / Identity Card' },
    ]);
    assert.equal(res.valid, false);
    assert.equal(res.hasIdDocument, true);
    assert.equal(res.hasSupportingDocument, false);
    assert.deepEqual(res.missing, ['supporting']);
  });

  it('rejects Supporting Documents alone without an ID Card', () => {
    const res = validateVerificationDocuments([
      { type: 'Nursing License' },
      { type: 'Care Certificate' },
    ]);
    assert.equal(res.valid, false);
    assert.equal(res.hasIdDocument, false);
    assert.equal(res.hasSupportingDocument, true);
    assert.deepEqual(res.missing, ['id']);
  });

  it('passes when BOTH Government ID Card AND at least 1 Supporting Document are present', () => {
    const res1 = validateVerificationDocuments([
      { document_type: 'CNIC / Identity Card' },
      { document_type: 'Nursing License' },
    ]);
    assert.equal(res1.valid, true);
    assert.equal(res1.hasIdDocument, true);
    assert.equal(res1.hasSupportingDocument, true);
    assert.deepEqual(res1.missing, []);

    const res2 = validateVerificationDocuments([
      { type: 'National ID / Passport' },
      { type: 'Degree / Diploma' },
    ]);
    assert.equal(res2.valid, true);
  });
});

describe('Phase 3: Profile E.164 Phone Update Normalization', () => {
  it('accepts existing E.164 numbers and normalizes 00-prefixed international numbers', () => {
    assert.equal(normalizePhoneE164('+359888123456').e164, '+359888123456');
    assert.equal(normalizePhoneE164('00447700900123').e164, '+447700900123');
    assert.equal(normalizePhoneE164('00447700900123').valid, true);
  });

  it('rejects empty or non-numeric phone strings', () => {
    assert.equal(normalizePhoneE164('').valid, false);
    assert.equal(normalizePhoneE164('abc').valid, false);
  });
});
