import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { requireAuth } from "@/lib/auth-guard";
import { apiError } from "@/lib/api-response";
import {
  executeCaregiverTransferForBooking,
  getWalletPolicy,
} from "@/lib/wallet-service";
import { calculatePenaltyCents } from "@/lib/visit-tracking";

type ResolutionAction =
  | "apply_penalty_and_release"
  | "waive_and_release";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user, errorResponse } = await requireAuth(req, ["admin"]);
    if (errorResponse) return errorResponse;

    const { id: bookingId } = await params;
    const body = await req.json().catch(() => ({}));
    const action = body?.action as ResolutionAction;
    const note =
      typeof body?.note === "string" ? body.note.trim().slice(0, 1000) : "";

    let customPenaltyBps: number | null = null;
    if (body?.penaltyPercent !== undefined && body?.penaltyPercent !== null && body?.penaltyPercent !== "") {
      const pct = Number(body.penaltyPercent);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        return apiError(
          "VALIDATION_ERROR",
          "Custom penalty percentage must be a number between 0 and 100.",
          400
        );
      }
      customPenaltyBps = Math.round(pct * 100);
    } else if (body?.penaltyBps !== undefined && body?.penaltyBps !== null) {
      const bps = Number(body.penaltyBps);
      if (!Number.isFinite(bps) || bps < 0 || bps > 10000) {
        return apiError(
          "VALIDATION_ERROR",
          "Custom penalty basis points must be between 0 and 10000.",
          400
        );
      }
      customPenaltyBps = Math.round(bps);
    }

    if (
      !["apply_penalty_and_release", "waive_and_release"].includes(
        action
      )
    ) {
      return apiError(
        "VALIDATION_ERROR",
        "Action must be 'apply_penalty_and_release' or 'waive_and_release'.",
        400
      );
    }

    const supabase = createServerSupabaseClient();
    const { data: booking, error: fetchErr } = await supabase
      .from("bookings")
      .select(
        "id, user_id, caregiver_id, status, payment_status, payment_intent_id, transfer_id, total_amount, penalty_bps, penalty_amount_cents, penalty_reason, penalty_status, dispute_resolved_at"
      )
      .eq("id", bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      return apiError("NOT_FOUND", "Booking not found.", 404);
    }

    if (booking.payment_status === "transferred" || booking.payment_status === "refunded") {
      return apiError(
        "ALREADY_SETTLED",
        `This booking is already finalized (${booking.payment_status}).`,
        409
      );
    }

    const nowIso = new Date().toISOString();
    const policy = await getWalletPolicy();
    const grossCents = Math.round(Number(booking.total_amount || 0) * 100);
    const defaultPenaltyBps =
      Number(booking.penalty_bps || 0) > 0 ? Number(booking.penalty_bps) : policy.penalty_bps;
    const effectivePenaltyBps = customPenaltyBps !== null ? customPenaltyBps : defaultPenaltyBps;
    const pctDisplay = Number((effectivePenaltyBps / 100).toFixed(2)).toString();

    if (action === "apply_penalty_and_release") {
      const penaltyCents =
        customPenaltyBps !== null
          ? calculatePenaltyCents(grossCents, effectivePenaltyBps)
          : Number(booking.penalty_amount_cents || 0) > 0
          ? Number(booking.penalty_amount_cents)
          : calculatePenaltyCents(grossCents, effectivePenaltyBps);
      const penaltyReason =
        note ||
        booking.penalty_reason ||
        `Admin applied ${pctDisplay}% penalty after issue review.`;

      const { error: updErr } = await supabase
        .from("bookings")
        .update({
          status: "completed",
          payment_status: "paid",
          penalty_bps: effectivePenaltyBps,
          penalty_amount_cents: penaltyCents,
          penalty_status: penaltyCents > 0 ? "applied" : "waived",
          penalty_reason: penaltyReason,
          dispute_resolved_at: nowIso,
          dispute_resolved_by: user.id,
          dispute_resolution_action: action,
          dispute_resolution_note: note || penaltyReason,
          family_approved_at: nowIso,
          family_approved_by: user.id,
          updated_at: nowIso,
        })
        .eq("id", bookingId);

      if (updErr) {
        return apiError("DATABASE_ERROR", updErr.message, 500);
      }

      await supabase
        .from("caregiver_earnings")
        .update({
          penalty_amount_cents: penaltyCents,
          penalty_reason: penaltyReason,
          updated_at: nowIso,
        })
        .eq("booking_id", bookingId);

      const transferResult = await executeCaregiverTransferForBooking(bookingId);

      await supabase.from("notifications").insert([
        {
          user_id: booking.user_id,
          title: "Reported Issue Resolved",
          message: `Admin reviewed your reported issue and applied a ${pctDisplay}% penalty (€${(penaltyCents / 100).toFixed(2)}) before releasing the remaining caregiver payout.${note ? ` Note: ${note}` : ""}`,
          type: "booking_update",
          is_read: false,
        },
        {
          user_id: booking.caregiver_id,
          title: "Dispute Resolved — Penalty Applied",
          message: `Admin applied a ${pctDisplay}% penalty (€${(penaltyCents / 100).toFixed(2)}) on booking #${bookingId.slice(0, 8)} and released your adjusted payout.${note ? ` Note: ${note}` : ""}`,
          type: "booking_update",
          is_read: false,
        },
      ]);

      await supabase.from("admin_logs").insert({
        admin_id: user.id,
        action: "resolve_dispute_apply_penalty",
        target_id: bookingId,
        details: `Applied €${(penaltyCents / 100).toFixed(2)} penalty (${pctDisplay}%) and released payout. ${note}`,
      });

      return NextResponse.json({
        success: true,
        action,
        penaltyBps: effectivePenaltyBps,
        penaltyAmountCents: penaltyCents,
        transferResult,
      });
    }

    if (action === "waive_and_release") {
      const { error: updErr } = await supabase
        .from("bookings")
        .update({
          status: "completed",
          payment_status: "paid",
          penalty_amount_cents: 0,
          penalty_status: "waived",
          dispute_resolved_at: nowIso,
          dispute_resolved_by: user.id,
          dispute_resolution_action: action,
          dispute_resolution_note: note || "Penalty waived by Admin; full caregiver payout released.",
          family_approved_at: nowIso,
          family_approved_by: user.id,
          updated_at: nowIso,
        })
        .eq("id", bookingId);

      if (updErr) {
        return apiError("DATABASE_ERROR", updErr.message, 500);
      }

      await supabase
        .from("caregiver_earnings")
        .update({
          penalty_amount_cents: 0,
          penalty_reason: "",
          updated_at: nowIso,
        })
        .eq("booking_id", bookingId);

      const transferResult = await executeCaregiverTransferForBooking(bookingId);

      await supabase.from("notifications").insert([
        {
          user_id: booking.user_id,
          title: "Reported Issue Resolved",
          message: `Admin reviewed booking #${bookingId.slice(0, 8)} and closed the report with no penalty.${note ? ` Note: ${note}` : ""}`,
          type: "booking_update",
          is_read: false,
        },
        {
          user_id: booking.caregiver_id,
          title: "Dispute Resolved — Full Payout Released",
          message: `Admin waived the penalty on booking #${bookingId.slice(0, 8)} and released your full payout.${note ? ` Note: ${note}` : ""}`,
          type: "booking_update",
          is_read: false,
        },
      ]);

      await supabase.from("admin_logs").insert({
        admin_id: user.id,
        action: "resolve_dispute_waive_penalty",
        target_id: bookingId,
        details: `Waived penalty and released full caregiver payout. ${note}`,
      });

      return NextResponse.json({
        success: true,
        action,
        penaltyAmountCents: 0,
        transferResult,
      });
    }

    return apiError(
      "VALIDATION_ERROR",
      "Unsupported resolution action.",
      400
    );
  } catch (err: any) {
    console.error("[POST /api/admin/issues/[id]/resolve] Error:", err);
    return apiError("INTERNAL_ERROR", err?.message || "Failed to resolve issue.", 500);
  }
}
