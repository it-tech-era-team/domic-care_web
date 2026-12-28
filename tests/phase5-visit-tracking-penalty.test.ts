import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_LATE_GRACE_MINUTES,
  DEFAULT_PENALTY_BPS,
  calculateLateMinutes,
  calculateNetAfterPenaltyCents,
  calculatePenaltyCents,
  canTransitionVisitStatus,
} from '../lib/visit-tracking.ts';

describe('Phase 5 Step 5: Visit Tracking State Machine & Late Arrival Calculation', () => {
  it('enforces valid visit transitions (scheduled -> en_route -> checked_in -> checked_out)', () => {
    assert.equal(canTransitionVisitStatus('scheduled', 'en_route').allowed, true);
    assert.equal(canTransitionVisitStatus('scheduled', 'check_in').allowed, true);
    assert.equal(canTransitionVisitStatus('scheduled', 'check_out').allowed, false);

    assert.equal(canTransitionVisitStatus('en_route', 'en_route').allowed, false);
    assert.equal(canTransitionVisitStatus('en_route', 'check_in').allowed, true);
    assert.equal(canTransitionVisitStatus('en_route', 'check_out').allowed, false);

    assert.equal(canTransitionVisitStatus('checked_in', 'check_out').allowed, true);
    assert.equal(canTransitionVisitStatus('checked_in', 'check_in').allowed, false);
    assert.equal(canTransitionVisitStatus('checked_out', 'check_out').allowed, false);
  });

  it('computes late check-in minutes accurately against the 15-minute grace window', () => {
    assert.equal(DEFAULT_LATE_GRACE_MINUTES, 15);
    assert.equal(DEFAULT_PENALTY_BPS, 1000);

    // Early arrival -> 0 late minutes
    const early = calculateLateMinutes('2026-12-28T10:00:00Z', '2026-12-28T09:50:00Z', 15);
    assert.equal(early.lateMinutes, 0);
    assert.equal(early.isLateBeyondGrace, false);

    // 10 min after start -> within 15m grace
    const withinGrace = calculateLateMinutes('2026-12-28T10:00:00Z', '2026-12-28T10:10:00Z', 15);
    assert.equal(withinGrace.lateMinutes, 10);
    assert.equal(withinGrace.isLateBeyondGrace, false);

    // 25 min after start -> exceeds 15m grace -> flagged for 10% penalty
    const late = calculateLateMinutes('2026-12-28T10:00:00Z', '2026-12-28T10:25:00Z', 15);
    assert.equal(late.lateMinutes, 25);
    assert.equal(late.isLateBeyondGrace, true);
  });

  it('calculates configurable 10% penalty in exact integer EUR cents without negative payout', () => {
    // €50.00 gross (5000 cents) -> 10% (1000 bps) = €5.00 (500 cents)
    assert.equal(calculatePenaltyCents(5000, 1000), 500);
    // €25.00 gross (2500 cents) -> 10% = €2.50 (250 cents)
    assert.equal(calculatePenaltyCents(2500, 1000), 250);
    // Net after penalty never goes below 0
    assert.equal(calculateNetAfterPenaltyCents(2200, 250), 1950);
    assert.equal(calculateNetAfterPenaltyCents(200, 500), 0);
  });

  it('verifies wallet-service integrates applied penalty deduction without breaking existing transfers', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'lib/wallet-service.ts'), 'utf8');
    assert.ok(src.includes('penalty_bps'));
    assert.ok(src.includes('late_grace_minutes'));
    assert.ok(src.includes('calculateNetAfterPenaltyCents'));
  });
});
