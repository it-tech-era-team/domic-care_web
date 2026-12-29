import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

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
});
