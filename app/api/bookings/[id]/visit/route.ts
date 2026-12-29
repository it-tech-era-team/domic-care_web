import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { requireAuth } from "@/lib/auth-guard";
import { apiError } from "@/lib/api-response";
import {
  computeReconciledCaregiverNetCents,
  getWalletPolicy,
  notifyAdminsFinancialAlert,
} from "@/lib/wallet-service";
import {
  VisitAction,
  calculateLateMinutes,
  calculatePenaltyCents,
  canTransitionVisitStatus,
} from "@/lib/visit-tracking";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user, errorResponse } = await requireAuth(req, ["caregiver", "admin"]);
    if (errorResponse) return errorResponse;

    const { id: bookingId } = await params;
    const body = await req.json().catch(() => ({}));
    const action = body?.action as VisitAction;
    const visitNotes =
      typeof body?.visitNotes === "string" ? body.visitNotes.trim().slice(0, 2000) : "";

    if (!["en_route", "check_in", "check_out"].includes(action)) {
      return apiError(
        "VALIDATION_ERROR",
        "Visit action must be 'en_route', 'check_in', or 'check_out'.",
        400
      );
    }

    const supabase = createServerSupabaseClient();
    const { data: booking, error: fetchErr } = await supabase
      .from("bookings")
      .select(
        "id, user_id, caregiver_id, status, payment_status, start_date, end_date, total_amount, visit_status, visit_notes, penalty_status"
      )
      .eq("id", bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      return apiError("NOT_FOUND", "Booking not found.", 404);
    }

    if (user.role !== "admin" && booking.caregiver_id !== user.id) {
      return apiError("FORBIDDEN", "Only the assigned caregiver can update visit status.", 403);
    }

    if (booking.status !== "accepted") {
      return apiError(
        "INVALID_BOOKING_STATE",
        "Visit tracking is only available for confirmed active bookings.",
        400
      );
    }

    const transition = canTransitionVisitStatus(booking.visit_status, action);
    if (!transition.allowed || !transition.nextStatus) {
      return apiError("INVALID_VISIT_TRANSITION", transition.error || "Invalid visit transition.", 409);
    }

    const nowIso = new Date().toISOString();
    const updatePayload: Record<string, any> = {
      visit_status: transition.nextStatus,
      updated_at: nowIso,
    };

    let notifTitle = "Care Visit Update";
    let notifMessage = "";

    if (action === "en_route") {
      updatePayload.en_route_at = nowIso;
      notifTitle = "Caregiver En Route";
      notifMessage = `${user.fullName || "Your caregiver"} is on the way to your care location.`;
    } else if (action === "check_in") {
      updatePayload.checked_in_at = nowIso;
      const policy = await getWalletPolicy();
      const { lateMinutes, isLateBeyondGrace } = calculateLateMinutes(
        booking.start_date,
        nowIso,
        policy.late_grace_minutes
      );
      updatePayload.late_minutes = lateMinutes;

      if (isLateBeyondGrace && policy.penalty_bps > 0) {
        const grossCents = Math.round(Number(booking.total_amount || 0) * 100);
        const penaltyCents = calculatePenaltyCents(grossCents, policy.penalty_bps);
        updatePayload.penalty_bps = policy.penalty_bps;
        updatePayload.penalty_amount_cents = penaltyCents;
        updatePayload.penalty_status = "pending_review";
        updatePayload.penalty_reason = `Late check-in (${lateMinutes} min after scheduled start; grace period ${policy.late_grace_minutes} min).`;

        await notifyAdminsFinancialAlert(
          "Late Caregiver Check-In Flagged",
          `Booking ${booking.id}: caregiver checked in ${lateMinutes} min late. Proposed ${(policy.penalty_bps / 100).toFixed(0)}% penalty (€${(penaltyCents / 100).toFixed(2)}) pending review.`
        );
      }

      notifTitle = "Caregiver Checked In";
      notifMessage =
        lateMinutes > 0
          ? `${user.fullName || "Your caregiver"} has checked in and started the visit (${lateMinutes} min after scheduled start).`
          : `${user.fullName || "Your caregiver"} has checked in and started your care visit.`;
    } else if (action === "check_out") {
      updatePayload.checked_out_at = nowIso;
      updatePayload.visit_notes = visitNotes || booking.visit_notes || "";
      updatePayload.status = "awaiting_family_approval";
      updatePayload.completion_requested_at = nowIso;

      notifTitle = "Visit Completed — Approval Needed";
      notifMessage = visitNotes
        ? `${user.fullName || "Your caregiver"} checked out with handover notes. Please review and approve completion.`
        : `${user.fullName || "Your caregiver"} has checked out and completed the visit. Please review and approve.`;
    }

    const { data: updated, error: updateErr } = await supabase
      .from("bookings")
      .update(updatePayload)
      .eq("id", bookingId)
      .select("*")
      .single();

    if (updateErr || !updated) {
      return apiError("UPDATE_FAILED", "Could not update visit tracking state.", 500, updateErr);
    }

    await supabase.from("notifications").insert({
      user_id: booking.user_id,
      title: notifTitle,
      message: notifMessage,
      type: "booking_update",
      is_read: false,
    });

    return NextResponse.json({
      success: true,
      visitStatus: updated.visit_status,
      status: updated.status,
      lateMinutes: updated.late_minutes || 0,
      penaltyStatus: updated.penalty_status || "none",
      penaltyAmountCents: updated.penalty_amount_cents || 0,
      booking: updated,
    });
  } catch (err: any) {
    console.error("[POST /api/bookings/[id]/visit]", err);
    return apiError("INTERNAL_ERROR", "Unable to update visit status.", 500, err);
  }
}

/**
 * PATCH — Admin applies or waives a flagged caregiver penalty on a booking.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user, errorResponse } = await requireAuth(req, ["admin"]);
    if (errorResponse) return errorResponse;

    const { id: bookingId } = await params;
    const body = await req.json().catch(() => ({}));
    const decision = body?.decision === "apply" || body?.decision === "waive" ? body.decision : null;

    if (!decision) {
      return apiError("VALIDATION_ERROR", "Decision must be 'apply' or 'waive'.", 400);
    }

    const supabase = createServerSupabaseClient();
    const [{ data: booking }, { data: existingEarning }] = await Promise.all([
      supabase
        .from("bookings")
        .select("id, caregiver_id, total_amount, platform_fee, stripe_fee, caregiver_payout, penalty_bps, penalty_reason")
        .eq("id", bookingId)
        .maybeSingle(),
      supabase
        .from("caregiver_earnings")
        .select("id, gross_amount_cents, platform_fee_cents, stripe_fee_cents, fee_bearer, net_amount_cents, penalty_amount_cents")
        .eq("booking_id", bookingId)
        .maybeSingle(),
    ]);

    if (!booking) {
      return apiError("NOT_FOUND", "Booking not found.", 404);
    }

    const policy = await getWalletPolicy();
    const effectiveBps =
      typeof body?.penaltyBps === "number" && body.penaltyBps >= 0 && body.penaltyBps <= 10000
        ? Math.round(body.penaltyBps)
        : booking.penalty_bps || policy.penalty_bps;

    const grossCents = Math.round(Number(booking.total_amount || 0) * 100);
    const penaltyCents = decision === "apply" ? calculatePenaltyCents(grossCents, effectiveBps) : 0;
    const reasonText =
      typeof body?.reason === "string" && body.reason.trim()
        ? body.reason.trim().slice(0, 500)
        : booking.penalty_reason || (decision === "apply" ? "Admin applied service penalty." : "Penalty waived by admin.");

    const nextStatus = decision === "apply" ? "applied" : "waived";
    const nowIso = new Date().toISOString();
    const reconciled = computeReconciledCaregiverNetCents(existingEarning, {
      ...booking,
      penalty_status: nextStatus,
      penalty_amount_cents: penaltyCents,
    });

    await supabase
      .from("bookings")
      .update({
        caregiver_payout: Number((reconciled.finalNetCents / 100).toFixed(2)),
        penalty_bps: decision === "apply" ? effectiveBps : 0,
        penalty_amount_cents: penaltyCents,
        penalty_reason: reasonText,
        penalty_status: nextStatus,
        updated_at: nowIso,
      })
      .eq("id", bookingId);

    // Mirror penalty & adjusted net into caregiver_earnings row if it exists
    await supabase
      .from("caregiver_earnings")
      .update({
        net_amount_cents: reconciled.finalNetCents,
        penalty_amount_cents: penaltyCents,
        penalty_reason: decision === "apply" ? reasonText : "",
        updated_at: nowIso,
      })
      .eq("booking_id", bookingId);

    await supabase.from("admin_logs").insert({
      admin_id: user.id,
      action: decision === "apply" ? "apply_caregiver_penalty" : "waive_caregiver_penalty",
      target_id: bookingId,
      target_name: `Booking #${bookingId.slice(0, 8)} (${decision === "apply" ? `€${(penaltyCents / 100).toFixed(2)}` : "waived"})`,
    });

    return NextResponse.json({
      success: true,
      penaltyStatus: nextStatus,
      penaltyBps: decision === "apply" ? effectiveBps : 0,
      penaltyAmountCents: penaltyCents,
      penaltyReason: reasonText,
    });
  } catch (err: any) {
    console.error("[PATCH /api/bookings/[id]/visit]", err);
    return apiError("INTERNAL_ERROR", "Unable to update penalty decision.", 500, err);
  }
}
