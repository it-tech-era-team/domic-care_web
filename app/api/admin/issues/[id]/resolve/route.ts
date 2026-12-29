import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { requireAuth } from "@/lib/auth-guard";
import { apiError } from "@/lib/api-response";
import { stripe } from "@/lib/stripe";
import {
  executeCaregiverTransferForBooking,
  getWalletPolicy,
} from "@/lib/wallet-service";
import { calculatePenaltyCents } from "@/lib/visit-tracking";

type ResolutionAction =
  | "apply_penalty_and_release"
  | "waive_and_release"
  | "refund_family";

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

    if (
      !["apply_penalty_and_release", "waive_and_release", "refund_family"].includes(
        action
      )
    ) {
      return apiError(
        "VALIDATION_ERROR",
        "Action must be 'apply_penalty_and_release', 'waive_and_release', or 'refund_family'.",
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
    const effectivePenaltyBps =
      Number(booking.penalty_bps || 0) > 0 ? Number(booking.penalty_bps) : policy.penalty_bps;

    if (action === "apply_penalty_and_release") {
      const penaltyCents =
        Number(booking.penalty_amount_cents || 0) > 0
          ? Number(booking.penalty_amount_cents)
          : calculatePenaltyCents(grossCents, effectivePenaltyBps);
      const penaltyReason =
        note ||
        booking.penalty_reason ||
        `Admin applied ${(effectivePenaltyBps / 100).toFixed(0)}% penalty after issue review.`;

      const { error: updErr } = await supabase
        .from("bookings")
        .update({
          status: "completed",
          payment_status: "paid",
          penalty_bps: effectivePenaltyBps,
          penalty_amount_cents: penaltyCents,
          penalty_status: "applied",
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
          message: `Admin reviewed your reported issue and applied a ${(effectivePenaltyBps / 100).toFixed(0)}% penalty (€${(penaltyCents / 100).toFixed(2)}) before releasing the remaining caregiver payout.${note ? ` Note: ${note}` : ""}`,
          type: "booking_update",
          is_read: false,
        },
        {
          user_id: booking.caregiver_id,
          title: "Dispute Resolved — Penalty Applied",
          message: `Admin applied a ${(effectivePenaltyBps / 100).toFixed(0)}% penalty (€${(penaltyCents / 100).toFixed(2)}) on booking #${bookingId.slice(0, 8)} and released your adjusted payout.${note ? ` Note: ${note}` : ""}`,
          type: "booking_update",
          is_read: false,
        },
      ]);

      await supabase.from("admin_logs").insert({
        admin_id: user.id,
        action: "resolve_dispute_apply_penalty",
        target_id: bookingId,
        details: `Applied €${(penaltyCents / 100).toFixed(2)} penalty (${(effectivePenaltyBps / 100).toFixed(0)}%) and released payout. ${note}`,
      });

      return NextResponse.json({
        success: true,
        action,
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

    // action === "refund_family"
    let stripeRefundId: string | null = null;
    if (booking.payment_intent_id && !booking.payment_intent_id.startsWith("pi_mock_")) {
      try {
        const refund = await stripe.refunds.create(
          {
            payment_intent: booking.payment_intent_id,
            reason: "requested_by_customer",
            metadata: {
              booking_id: bookingId,
              resolved_by: user.id,
            },
          },
          { idempotencyKey: `refund_booking_${bookingId}` }
        );
        stripeRefundId = refund.id;
      } catch (refundErr: any) {
        const code = refundErr?.code || "";
        if (code !== "charge_already_refunded") {
          console.error("[POST /api/admin/issues/[id]/resolve] Stripe refund error:", refundErr);
          return apiError(
            "STRIPE_REFUND_FAILED",
            refundErr?.message || "Could not process Stripe refund.",
            502
          );
        }
      }
    }

    const { error: refundUpdErr } = await supabase
      .from("bookings")
      .update({
        status: "cancelled",
        payment_status: "refunded",
        penalty_status: "applied",
        dispute_resolved_at: nowIso,
        dispute_resolved_by: user.id,
        dispute_resolution_action: action,
        dispute_resolution_note: note || "Full payment refunded to family by Admin.",
        updated_at: nowIso,
      })
      .eq("id", bookingId);

    if (refundUpdErr) {
      return apiError("DATABASE_ERROR", refundUpdErr.message, 500);
    }

    await supabase
      .from("caregiver_earnings")
      .update({
        status: "reversed",
        updated_at: nowIso,
      })
      .eq("booking_id", bookingId);

    await supabase.from("notifications").insert([
      {
        user_id: booking.user_id,
        title: "Refund Issued",
        message: `Admin approved a full refund of €${Number(booking.total_amount || 0).toFixed(2)} for booking #${bookingId.slice(0, 8)}.${note ? ` Note: ${note}` : ""}`,
        type: "booking_update",
        is_read: false,
      },
      {
        user_id: booking.caregiver_id,
        title: "Booking Refunded After Dispute",
        message: `Admin refunded booking #${bookingId.slice(0, 8)} to the family following a reported issue; payout has been cancelled.${note ? ` Note: ${note}` : ""}`,
        type: "booking_update",
        is_read: false,
      },
    ]);

    await supabase.from("admin_logs").insert({
      admin_id: user.id,
      action: "resolve_dispute_refund_family",
      target_id: bookingId,
      details: `Refunded €${Number(booking.total_amount || 0).toFixed(2)} to family${stripeRefundId ? ` (${stripeRefundId})` : ""}. ${note}`,
    });

    return NextResponse.json({
      success: true,
      action,
      stripeRefundId,
    });
  } catch (err: any) {
    console.error("[POST /api/admin/issues/[id]/resolve] Error:", err);
    return apiError("INTERNAL_ERROR", err?.message || "Failed to resolve issue.", 500);
  }
}
