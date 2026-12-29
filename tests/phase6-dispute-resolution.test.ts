import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { computeReconciledCaregiverNetCents } from "../lib/visit-tracking.ts";

describe("Phase 6 Step 3: Reported Issue Lock & Admin Dispute Resolution Contracts", () => {
  it("transitions reported issues to payment_status='disputed' and blocks duplicate reporting", () => {
    const bookingPatch = fs.readFileSync(
      path.join(process.cwd(), "app/api/bookings/[id]/route.ts"),
      "utf8"
    );
    const bookingsGet = fs.readFileSync(
      path.join(process.cwd(), "app/api/bookings/route.ts"),
      "utf8"
    );

    assert.ok(bookingPatch.includes('updatePayload.payment_status = "disputed"'));
    assert.ok(bookingPatch.includes("if (isReportingIssue && isAlreadyDisputed)"));
    assert.ok(bookingPatch.includes("hasPendingPenaltyReview"));
    assert.ok(bookingsGet.includes("family_dispute_reason"));
    assert.ok(bookingsGet.includes("disputeResolutionAction"));
  });

  it("removes 'Release Payment' wording from Family UI and hides buttons once disputed", () => {
    const visitPanel = fs.readFileSync(
      path.join(process.cwd(), "components/VisitTrackingPanel.tsx"),
      "utf8"
    );
    const userBookings = fs.readFileSync(
      path.join(process.cwd(), "app/user/bookings/page.tsx"),
      "utf8"
    );
    const userPayments = fs.readFileSync(
      path.join(process.cwd(), "app/user/payments/page.tsx"),
      "utf8"
    );

    assert.ok(visitPanel.includes("Mark as Complete"));
    assert.ok(visitPanel.includes("Issue Reported — Under Admin Review"));
    assert.ok(visitPanel.includes("&& !isDisputed"));
    assert.ok(!userBookings.includes("Approve & Release Payment"));
    assert.ok(!userPayments.includes("Approve &amp; Release Payment"));
    assert.ok(userPayments.includes("Mark as Complete"));
  });

  it("provides Admin Reported Issues sidebar link, page, and 2-action payout resolution API (no Refund Family button)", () => {
    const sidebar = fs.readFileSync(path.join(process.cwd(), "components/Sidebar.tsx"), "utf8");
    const issuesPage = fs.readFileSync(
      path.join(process.cwd(), "app/admin/issues/page.tsx"),
      "utf8"
    );
    const resolveRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/admin/issues/[id]/resolve/route.ts"),
      "utf8"
    );
    const cgDashboard = fs.readFileSync(
      path.join(process.cwd(), "app/caregiver/dashboard/page.tsx"),
      "utf8"
    );
    const cgBookings = fs.readFileSync(
      path.join(process.cwd(), "app/caregiver/bookings/page.tsx"),
      "utf8"
    );

    assert.ok(sidebar.includes("/admin/issues"));
    assert.ok(issuesPage.includes("apply_penalty_and_release"));
    assert.ok(issuesPage.includes("waive_and_release"));
    assert.ok(!issuesPage.includes("Refund Family"));
    assert.ok(!resolveRoute.includes("refund_family"));
    assert.ok(resolveRoute.includes("executeCaregiverTransferForBooking"));
    assert.ok(cgDashboard.includes("VisitTrackingPanel"));
    assert.ok(cgBookings.includes("VisitTrackingPanel"));
    assert.ok(!cgBookings.includes("Mark Completed"));
  });

  it("supports custom per-case penaltyPercent (0-100%) on Admin Issues UI and resolution API", () => {
    const issuesPage = fs.readFileSync(
      path.join(process.cwd(), "app/admin/issues/page.tsx"),
      "utf8"
    );
    const resolveRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/admin/issues/[id]/resolve/route.ts"),
      "utf8"
    );

    assert.ok(issuesPage.includes("penaltyPercent:"));
    assert.ok(issuesPage.includes("Custom Penalty %"));
    assert.ok(resolveRoute.includes("body?.penaltyPercent"));
    assert.ok(resolveRoute.includes("customPenaltyBps = Math.round(pct * 100)"));
    assert.ok(resolveRoute.includes("calculatePenaltyCents(grossCents, effectivePenaltyBps)"));
  });

  it("reconciles caregiver net payout after 60% penalty without double-deduction and clamps 100% penalty to 0", () => {
    const baseEarning = {
      gross_amount_cents: 10000, // €100.00
      platform_fee_cents: 1200,  // €12.00 (12%)
      stripe_fee_cents: 295,     // €2.95
      fee_bearer: "caregiver",
      net_amount_cents: 8505,    // €85.05 pre-penalty
      penalty_amount_cents: 6000,
    };

    // Pending review: must NOT deduct penalty until admin explicitly applies it
    const pending = computeReconciledCaregiverNetCents(baseEarning, {
      penalty_status: "pending_review",
      penalty_amount_cents: 6000,
    });
    assert.equal(pending.baseNetCents, 8505);
    assert.equal(pending.appliedPenaltyCents, 0);
    assert.equal(pending.finalNetCents, 8505);

    // Admin applies 60% penalty (€60.00): net drops from €85.05 to €25.05
    const applied = computeReconciledCaregiverNetCents(baseEarning, {
      penalty_status: "applied",
      penalty_amount_cents: 6000,
    });
    assert.equal(applied.baseNetCents, 8505);
    assert.equal(applied.appliedPenaltyCents, 6000);
    assert.equal(applied.finalNetCents, 2505);

    // Re-running after net_amount_cents is already persisted as 2505 must NOT double-deduct
    const reRead = computeReconciledCaregiverNetCents(
      { ...baseEarning, net_amount_cents: 2505 },
      { penalty_status: "applied", penalty_amount_cents: 6000 }
    );
    assert.equal(reRead.baseNetCents, 8505);
    assert.equal(reRead.finalNetCents, 2505);

    // Admin waives penalty: full €85.05 restored
    const waived = computeReconciledCaregiverNetCents(
      { ...baseEarning, net_amount_cents: 2505, penalty_amount_cents: 0 },
      { penalty_status: "waived", penalty_amount_cents: 0 }
    );
    assert.equal(waived.appliedPenaltyCents, 0);
    assert.equal(waived.finalNetCents, 8505);

    // Admin applies 100% penalty (€100.00): net cleanly clamps to €0.00 (never negative)
    const fullPenalty = computeReconciledCaregiverNetCents(baseEarning, {
      penalty_status: "applied",
      penalty_amount_cents: 10000,
    });
    assert.equal(fullPenalty.finalNetCents, 0);
  });

  it("blocks transfers while disputed/pending_review and syncs penalty across wallet, receipt, and admin APIs", () => {
    const walletService = fs.readFileSync(
      path.join(process.cwd(), "lib/wallet-service.ts"),
      "utf8"
    );
    const cgWallet = fs.readFileSync(
      path.join(process.cwd(), "app/api/caregiver/wallet/route.ts"),
      "utf8"
    );
    const receiptRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/caregiver/wallet/receipts/[bookingId]/route.ts"),
      "utf8"
    );
    const adminWallet = fs.readFileSync(
      path.join(process.cwd(), "app/api/admin/wallet/route.ts"),
      "utf8"
    );
    const adminCgWallet = fs.readFileSync(
      path.join(process.cwd(), "app/api/admin/wallet/caregivers/[id]/route.ts"),
      "utf8"
    );
    const resolveRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/admin/issues/[id]/resolve/route.ts"),
      "utf8"
    );

    assert.ok(walletService.includes('booking.payment_status === "disputed" || booking.penalty_status === "pending_review"'));
    assert.ok(walletService.includes('.neq("penalty_status", "pending_review")'));
    assert.ok(walletService.includes("zeroNetTransfer: true"));
    assert.ok(cgWallet.includes("computeReconciledCaregiverNetCents"));
    assert.ok(cgWallet.includes("penalty_status"));
    assert.ok(receiptRoute.includes("computeReconciledCaregiverNetCents"));
    assert.ok(adminWallet.includes("computeReconciledCaregiverNetCents"));
    assert.ok(adminCgWallet.includes("computeReconciledCaregiverNetCents"));
    assert.ok(resolveRoute.includes('stripe_reference_id: `penalty_${bookingId}`'));
    assert.ok(resolveRoute.includes("net_amount_cents: finalNetCents"));
  });
});
