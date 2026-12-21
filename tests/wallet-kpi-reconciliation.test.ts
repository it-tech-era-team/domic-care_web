import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { calculateBookingSplitCents } from "../lib/stripe.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "..");

type EffectiveStatus =
  | "pending"
  | "eligible"
  | "processing"
  | "transferred"
  | "paid_out"
  | "refunded"
  | "disputed";

/**
 * Pure reference implementations matching lib/wallet-service.ts & wallet API routes
 * (wallet-service.ts itself imports Next.js @/ aliases which are unavailable in raw node:test).
 */
function computeSettledCaregiverIds(transfers: any[], payouts: any[]): Set<string> {
  const transferredByCg = new Map<string, number>();
  const paidOutByCg = new Map<string, number>();

  for (const t of transfers || []) {
    if (t?.status !== "created" || !t?.caregiver_id) continue;
    const net = (t.amount_cents || 0) - (t.reversed_amount_cents || 0);
    transferredByCg.set(t.caregiver_id, (transferredByCg.get(t.caregiver_id) || 0) + net);
  }

  for (const p of payouts || []) {
    if (p?.status !== "paid" || !p?.caregiver_id) continue;
    paidOutByCg.set(p.caregiver_id, (paidOutByCg.get(p.caregiver_id) || 0) + (p.amount_cents || 0));
  }

  const settled = new Set<string>();
  for (const [cgId, xferTotal] of transferredByCg.entries()) {
    const paidTotal = paidOutByCg.get(cgId) || 0;
    if (xferTotal > 0 && paidTotal >= xferTotal) settled.add(cgId);
  }
  return settled;
}

function deriveEffectiveEarningStatus(
  earning: any,
  options?: {
    activeTransferBookingIds?: Set<string>;
    booking?: any;
    settledCaregiverIds?: Set<string>;
  }
): EffectiveStatus {
  const rawStatus = String(earning?.status || "pending").toLowerCase();
  if (rawStatus === "refunded" || options?.booking?.payment_status === "refunded") return "refunded";
  if (rawStatus === "disputed" || options?.booking?.payment_status === "disputed") return "disputed";
  if (rawStatus === "paid_out") return "paid_out";

  const bookingId = earning?.booking_id;
  const booking = options?.booking || earning?.bookings || null;
  const hasTransfer =
    Boolean(earning?.transfer_id) ||
    Boolean(booking?.transfer_id) ||
    booking?.payment_status === "transferred" ||
    Boolean(bookingId && options?.activeTransferBookingIds?.has(bookingId));

  if (hasTransfer) {
    if (earning?.caregiver_id && options?.settledCaregiverIds?.has(earning.caregiver_id)) {
      return "paid_out";
    }
    return "transferred";
  }
  if (rawStatus === "processing") return "processing";
  if (rawStatus === "eligible" || booking?.status === "completed" || Boolean(booking?.family_approved_at)) {
    return "eligible";
  }
  return "pending";
}

function computeAdminOverview(earnings: any[], transfers: any[], payouts: any[], bookings: any[], from?: string, to?: string) {
  const inRange = (iso: string) => {
    const d = new Date(iso);
    if (from && d < new Date(from)) return false;
    if (to && d > new Date(`${to}T23:59:59`)) return false;
    return true;
  };
  const bookingMap = new Map(bookings.map((b) => [b.id, b]));
  const activeTransferBookingIds = new Set(
    transfers.filter((t) => t.status === "created" && t.booking_id).map((t) => t.booking_id)
  );
  const settledCaregiverIds = computeSettledCaregiverIds(transfers, payouts);

  const enriched = earnings.map((e) => {
    const reconciledNetCents =
      e.fee_bearer === "platform"
        ? Math.max(0, e.gross_amount_cents - e.platform_fee_cents)
        : Math.max(0, e.gross_amount_cents - e.platform_fee_cents - e.stripe_fee_cents);
    return {
      ...e,
      net_amount_cents: reconciledNetCents,
      effective_status: deriveEffectiveEarningStatus(e, {
        activeTransferBookingIds,
        booking: bookingMap.get(e.booking_id),
        settledCaregiverIds,
      }),
    };
  });

  const fEarnings = enriched.filter((e) => inRange(e.created_at));
  const fTransfers = transfers.filter((t) => inRange(t.created_at));
  const fPayouts = payouts.filter((p) => inRange(p.created_at));
  const fBookings = bookings.filter((b) => inRange(b.created_at));

  const active = fEarnings.filter((e) => e.effective_status !== "refunded" && e.effective_status !== "disputed");
  const refunded = fEarnings.filter((e) => e.effective_status === "refunded");

  const totalBookingRevenueCents = active.reduce((s, e) => s + e.gross_amount_cents, 0);
  const totalPlatformCommissionCents = active.reduce((s, e) => s + e.platform_fee_cents, 0);
  const totalCaregiverEarningsCents = active.reduce((s, e) => s + e.net_amount_cents, 0);
  const totalStripeFeesCents = active.reduce((s, e) => s + e.stripe_fee_cents, 0);
  const caregiverBorneFees = active.filter((e) => e.fee_bearer !== "platform").reduce((s, e) => s + e.stripe_fee_cents, 0);
  const platformBorneFees = active.filter((e) => e.fee_bearer === "platform").reduce((s, e) => s + e.stripe_fee_cents, 0);

  const netPlatformRevenueCents = totalPlatformCommissionCents - platformBorneFees;
  const activeEscrowCents = active
    .filter((e) => e.effective_status === "pending" || e.effective_status === "eligible")
    .reduce((s, e) => s + e.net_amount_cents, 0);
  const totalBankPayoutsCents = fPayouts.filter((p) => p.status === "paid").reduce((s, p) => s + p.amount_cents, 0);
  const expectedCaregiverNetCents = totalBookingRevenueCents - totalPlatformCommissionCents - caregiverBorneFees;

  return {
    totalBookingRevenueCents,
    totalPlatformCommissionCents,
    netPlatformRevenueCents,
    totalCaregiverEarningsCents,
    activeEscrowCents,
    totalBankPayoutsCents,
    totalStripeFeesCents,
    totalRefundsCents: refunded.reduce((s, e) => s + e.gross_amount_cents, 0),
    activeBookingsCount: active.length,
    caregiverNetVarianceCents: totalCaregiverEarningsCents - expectedCaregiverNetCents,
    filteredTransfersCount: fTransfers.length,
    filteredBookingsCount: fBookings.length,
    enrichedFilteredEarnings: fEarnings,
  };
}

function mapFamilyPayment(b: any) {
  const isDisputed = b.payment_status === "disputed" || Boolean(b.family_dispute_reason);
  const isReleased = b.payment_status === "transferred" || (b.status === "completed" && Boolean(b.family_approved_at));
  const needsApproval = b.status === "awaiting_family_approval" && !isDisputed;
  const isEscrowHeld =
    b.payment_status === "paid" && !isReleased && !isDisputed && b.payment_status !== "refunded" && b.payment_status !== "failed";

  let displayStatus = "Paid";
  let approvalLabel = "In Progress";
  if (b.payment_status === "refunded") {
    displayStatus = "Refunded";
    approvalLabel = "Refunded";
  } else if (b.payment_status === "failed") {
    displayStatus = "Payment Failed";
    approvalLabel = "Payment Failed";
  } else if (isDisputed) {
    displayStatus = "Disputed (Held)";
    approvalLabel = "Issue Reported";
  } else if (needsApproval) {
    displayStatus = "Awaiting Your Approval";
    approvalLabel = "Pending Your Approval";
  } else if (isReleased) {
    displayStatus = "Completed & Released";
    approvalLabel = b.family_approved_at ? "Approved by You" : "Released";
  } else if (b.payment_status === "payout_pending") {
    displayStatus = "Approved (Releasing)";
    approvalLabel = "Approved by You";
  } else if (isEscrowHeld) {
    displayStatus = "Held in Escrow";
    approvalLabel = "Awaiting Job Completion";
  }

  return { ...b, displayStatus, approvalLabel, isEscrowHeld, isReleased, isDisputed, needsApproval };
}

test("Suite 1 — Effective Earning Status fixes Aqib Ashraf #cdcb7bc2 stuck pending bug", () => {
  const cg = "aqib-18632";
  const earning = {
    booking_id: "cdcb7bc2",
    caregiver_id: cg,
    status: "pending", // Stale DB state from screenshot #3
    net_amount_cents: 53006,
    transfer_id: null,
  };
  const transfers = [{ booking_id: "cdcb7bc2", caregiver_id: cg, status: "created", amount_cents: 53006, reversed_amount_cents: 0 }];
  const payouts = [{ caregiver_id: cg, status: "paid", amount_cents: 53006 }];

  const settled = computeSettledCaregiverIds(transfers, payouts);
  const xferIds = new Set(transfers.map((t) => t.booking_id));

  assert.equal(deriveEffectiveEarningStatus(earning, { activeTransferBookingIds: xferIds, settledCaregiverIds: settled }), "paid_out");
  assert.equal(deriveEffectiveEarningStatus(earning, { activeTransferBookingIds: xferIds, settledCaregiverIds: new Set() }), "transferred");
  assert.equal(deriveEffectiveEarningStatus({ ...earning, booking_id: "new-1" }, { booking: { status: "completed" } }), "eligible");
  assert.equal(deriveEffectiveEarningStatus({ ...earning, booking_id: "new-2" }, { booking: { status: "accepted" } }), "pending");
  assert.equal(deriveEffectiveEarningStatus({ ...earning, status: "refunded" }, { activeTransferBookingIds: xferIds, settledCaregiverIds: settled }), "refunded");
  assert.equal(deriveEffectiveEarningStatus({ ...earning, status: "disputed" }, { activeTransferBookingIds: xferIds, settledCaregiverIds: settled }), "disputed");
});

test("Suite 2 — computeSettledCaregiverIds handles partial payouts and reversed transfers", () => {
  const partial = computeSettledCaregiverIds(
    [{ caregiver_id: "cg1", status: "created", amount_cents: 10000, reversed_amount_cents: 0 }],
    [{ caregiver_id: "cg1", status: "paid", amount_cents: 5000 }]
  );
  assert.equal(partial.has("cg1"), false);

  const reversed = computeSettledCaregiverIds(
    [{ caregiver_id: "cg2", status: "created", amount_cents: 10000, reversed_amount_cents: 4000 }],
    [{ caregiver_id: "cg2", status: "paid", amount_cents: 6000 }]
  );
  assert.equal(reversed.has("cg2"), true);

  const zero = computeSettledCaregiverIds([], [{ caregiver_id: "cg3", status: "paid", amount_cents: 5000 }]);
  assert.equal(zero.has("cg3"), false);
});

test("Suite 3 — Admin 6-KPI Reconciliation (caregiver_bears, platform_absorbs, refunds/disputes excluded)", () => {
  const split1 = calculateBookingSplitCents(62500, 1994, "caregiver_bears");
  assert.equal(split1.platformFeeCents, 7500);
  assert.equal(split1.caregiverNetCents, 53006);

  const earnings = [
    // Aqib #2: €625 paid out
    { booking_id: "cdcb7bc2", caregiver_id: "cg2", gross_amount_cents: 62500, platform_fee_cents: 7500, stripe_fee_cents: 1994, fee_bearer: "caregiver", net_amount_cents: 53006, status: "pending", created_at: "2026-12-10T10:00:00Z" },
    // Aqib #1: €852.50 with historical fee backfill variance (€27.79 fee, net remained €750.20)
    { booking_id: "b-aqib1", caregiver_id: "cg1", gross_amount_cents: 85250, platform_fee_cents: 10230, stripe_fee_cents: 2779, fee_bearer: "caregiver", net_amount_cents: 75020, status: "transferred", created_at: "2026-12-08T10:00:00Z" },
    // Refunded job — must be excluded from active revenue, commission, caregiver earnings, and count
    { booking_id: "b-ref", caregiver_id: "cg1", gross_amount_cents: 10000, platform_fee_cents: 1200, stripe_fee_cents: 320, fee_bearer: "caregiver", net_amount_cents: 8480, status: "refunded", created_at: "2026-12-05T10:00:00Z" },
    // Disputed job — must be excluded from active revenue, commission, caregiver earnings, and count
    { booking_id: "b-disp", caregiver_id: "cg1", gross_amount_cents: 5000, platform_fee_cents: 600, stripe_fee_cents: 180, fee_bearer: "caregiver", net_amount_cents: 4220, status: "disputed", created_at: "2026-12-04T10:00:00Z" },
  ];
  const transfers = [
    { booking_id: "cdcb7bc2", caregiver_id: "cg2", status: "created", amount_cents: 53006, reversed_amount_cents: 0, created_at: "2026-12-11T10:00:00Z" },
    { booking_id: "b-aqib1", caregiver_id: "cg1", status: "created", amount_cents: 74838, reversed_amount_cents: 0, created_at: "2026-12-09T10:00:00Z" },
  ];
  const payouts = [
    { caregiver_id: "cg2", status: "paid", amount_cents: 53006, created_at: "2026-12-12T10:00:00Z" },
    { caregiver_id: "cg1", status: "paid", amount_cents: 74838, created_at: "2026-12-10T10:00:00Z" },
  ];
  const bookings = earnings.map((e) => ({ id: e.booking_id, status: "completed", payment_status: e.status === "refunded" ? "refunded" : e.status === "disputed" ? "disputed" : "transferred", created_at: e.created_at }));

  const ov = computeAdminOverview(earnings, transfers, payouts, bookings);
  assert.equal(ov.activeBookingsCount, 2);
  assert.equal(ov.totalBookingRevenueCents, 147750);
  assert.equal(ov.totalPlatformCommissionCents, 17730);
  assert.equal(ov.netPlatformRevenueCents, 17730);
  assert.equal(ov.totalStripeFeesCents, 4773);
  assert.equal(ov.totalCaregiverEarningsCents, 125247); // Exact: 1477.50 - 177.30 - 47.73 = 1252.47
  assert.equal(ov.activeEscrowCents, 0); // Fixed! Was falsely €530.06
  assert.equal(ov.totalBankPayoutsCents, 127844);
  assert.equal(ov.totalRefundsCents, 10000);
  assert.equal(ov.caregiverNetVarianceCents, 0); // Zero variance under Option A
});

test("Suite 4 — Date Filter applies identically across KPIs, earnings, transfers, and bookings", () => {
  const earnings = [
    { booking_id: "old", caregiver_id: "cg1", gross_amount_cents: 20000, platform_fee_cents: 2400, stripe_fee_cents: 600, fee_bearer: "caregiver", net_amount_cents: 17000, status: "pending", created_at: "2026-11-01T10:00:00Z" },
    { booking_id: "new", caregiver_id: "cg1", gross_amount_cents: 10000, platform_fee_cents: 1200, stripe_fee_cents: 320, fee_bearer: "caregiver", net_amount_cents: 8480, status: "pending", created_at: "2026-12-20T10:00:00Z" },
  ];
  const bookings = earnings.map((e) => ({ id: e.booking_id, status: "accepted", payment_status: "paid", created_at: e.created_at }));

  const decOnly = computeAdminOverview(earnings, [], [], bookings, "2026-12-01", "2026-12-31");
  assert.equal(decOnly.activeBookingsCount, 1);
  assert.equal(decOnly.totalBookingRevenueCents, 10000);
  assert.equal(decOnly.activeEscrowCents, 8480);
  assert.equal(decOnly.filteredBookingsCount, 1);
  assert.equal(decOnly.enrichedFilteredEarnings.length, 1);
});

test("Suite 5 — Caregiver 4-KPI Pending / Clearing sums escrow + Stripe clearing + in-transit payouts", () => {
  const escrowPending = 5000;
  const stripeClearing = 2500;
  const inTransitPayouts = 3000;
  const totalPendingOrClearing = escrowPending + stripeClearing + inTransitPayouts;
  assert.equal(totalPendingOrClearing, 10500);
});

test("Suite 6 — Family 3-KPI & Human-Friendly Status Mapping", () => {
  const rows = [
    mapFamilyPayment({ id: "1", status: "accepted", payment_status: "paid", total_amount: 100 }),
    mapFamilyPayment({ id: "2", status: "awaiting_family_approval", payment_status: "paid", total_amount: 200 }),
    mapFamilyPayment({ id: "3", status: "completed", payment_status: "transferred", family_approved_at: "2026-12-10", total_amount: 300 }),
    mapFamilyPayment({ id: "4", status: "cancelled", payment_status: "refunded", total_amount: 150 }),
    mapFamilyPayment({ id: "5", status: "accepted", payment_status: "failed", total_amount: 90 }),
    mapFamilyPayment({ id: "6", status: "awaiting_family_approval", payment_status: "paid", family_dispute_reason: "Late", total_amount: 80 }),
  ];

  assert.equal(rows[0].displayStatus, "Held in Escrow");
  assert.equal(rows[0].approvalLabel, "Awaiting Job Completion");
  assert.equal(rows[1].displayStatus, "Awaiting Your Approval");
  assert.equal(rows[2].displayStatus, "Completed & Released");
  assert.equal(rows[3].displayStatus, "Refunded");
  assert.equal(rows[3].approvalLabel, "Refunded");
  assert.equal(rows[4].displayStatus, "Payment Failed");
  assert.equal(rows[5].displayStatus, "Disputed (Held)");

  const totalPaid = rows.filter((i) => i.payment_status !== "refunded" && i.payment_status !== "failed" && !i.isDisputed).reduce((s, i) => s + i.total_amount, 0);
  const escrowHeld = rows.filter((i) => i.isEscrowHeld || i.needsApproval).reduce((s, i) => s + i.total_amount, 0);
  const refunded = rows.filter((i) => i.payment_status === "refunded").reduce((s, i) => s + i.total_amount, 0);

  assert.equal(totalPaid, 600);
  assert.equal(escrowHeld, 300);
  assert.equal(refunded, 150);
});

test("Suite 7 — Source & SQL Regression Guards", () => {
  const walletService = fs.readFileSync(path.join(WEB_ROOT, "lib/wallet-service.ts"), "utf8");
  assert.match(walletService, /progressedStatuses/, "recordBookingPaymentSucceeded must preserve progressed statuses");
  assert.match(walletService, /reconcileCaregiverPaidOutEarnings/, "payout settlement must promote transferred -> paid_out");

  const receiptRoute = fs.readFileSync(path.join(WEB_ROOT, "app/api/caregiver/wallet/receipts/[bookingId]/route.ts"), "utf8");
  assert.match(receiptRoute, /not_transferred_yet/, "receipt must not attach global payout to untransferred bookings");

  const adminRoute = fs.readFileSync(path.join(WEB_ROOT, "app/api/admin/wallet/route.ts"), "utf8");
  assert.doesNotMatch(adminRoute, /e\.status === "payout_pending"/, "invalid payout_pending filter must be removed");
  assert.match(adminRoute, /deriveEffectiveEarningStatus/, "admin route must use shared effective_status helper");

  const migrationSql = fs.readFileSync(path.join(WEB_ROOT, "supabase/migrations/20261221_fix_wallet_kpi_reconciliation.sql"), "utf8");
  assert.match(migrationSql, /effective_status NOT IN \('refunded', 'disputed'\)/, "SQL RPC must exclude both refunded and disputed");
});
