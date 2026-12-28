import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCareRecipientSnapshot,
  formatCareRecipientRow,
  validateAndSanitizeCareRecipient,
} from '../lib/care-recipient.ts';

describe('Phase 5 Step 4: Care Recipient Validation & Snapshots', () => {
  it('validates and sanitizes valid recipient profiles', () => {
    const res = validateAndSanitizeCareRecipient({
      fullName: '  Elena Georgieva  ',
      relationship: 'Mother',
      age: 79,
      mobilityLevel: 'wheelchair',
      allergies: 'Penicillin',
      medicalNotes: 'Mild hypertension',
      emergencyContactName: 'Ivan Georgiev',
      emergencyContactPhone: '+359888123456',
      carePlan: 'Morning walk and blood pressure check',
      isDefault: true,
    });

    assert.equal(res.valid, true);
    assert.equal(res.data?.fullName, 'Elena Georgieva');
    assert.equal(res.data?.age, 79);
    assert.equal(res.data?.mobilityLevel, 'wheelchair');
    assert.equal(res.data?.isDefault, true);
  });

  it('rejects invalid name and out-of-range age and falls back unknown mobility safely', () => {
    assert.equal(validateAndSanitizeCareRecipient({ fullName: 'A' }).valid, false);
    assert.equal(validateAndSanitizeCareRecipient({ fullName: 'Elena', age: 150 }).valid, false);
    assert.equal(validateAndSanitizeCareRecipient({ fullName: 'Elena', age: -5 }).valid, false);

    const safe = validateAndSanitizeCareRecipient({
      fullName: 'Georgi Petrov',
      mobilityLevel: 'unknown_level',
    });
    assert.equal(safe.valid, true);
    assert.equal(safe.data?.mobilityLevel, 'independent');
  });

  it('formats DB rows and creates immutable booking snapshots cleanly', () => {
    const formatted = formatCareRecipientRow({
      id: 'rec-1',
      user_id: 'u-1',
      full_name: 'Maria Dimitrova',
      relationship: 'Grandmother',
      age: 84,
      mobility_level: 'assisted',
      medical_notes: 'Diabetes Type 2',
      allergies: 'Peanuts',
      emergency_contact_name: 'Dr. Stoyanov',
      emergency_contact_phone: '+359881112233',
      care_plan: 'Insulin reminder at 08:00',
      is_default: true,
    });

    assert.equal(formatted.fullName, 'Maria Dimitrova');
    assert.equal(formatted.mobilityLevel, 'assisted');
    const snap = buildCareRecipientSnapshot(formatted);
    assert.equal(snap.id, 'rec-1');
    assert.equal(snap.allergies, 'Peanuts');
    assert.equal(snap.carePlan, 'Insulin reminder at 08:00');
  });
});
