import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { requireAuth } from "@/lib/auth-guard";
import { computeReconciledCaregiverNetCents, getWalletPolicy } from "@/lib/wallet-service";
import { calculateBookingSplitCents } from "@/lib/stripe";
import { calculateNetAfterPenaltyCents, calculatePenaltyCents } from "@/lib/visit-tracking";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { errorResponse } = await requireAuth(req, ["admin"]);
    if (errorResponse) return errorResponse;

    const supabase = createServerSupabaseClient();
    const policy = await getWalletPolicy();

    const [{ data: bookings, error }, { data: earnings }] = await Promise.all([
      supabase
        .from("bookings")
        .select(`
          id,
          user_id,
          caregiver_id,
          service_id,
          start_date,
          end_date,
          location,
          status,
          payment_status,
          payment_intent_id,
          transfer_id,
          total_amount,
          platform_fee,
          stripe_fee,
          caregiver_payout,
          visit_status,
          en_route_at,
          checked_in_at,
          checked_out_at,
          visit_notes,
          late_minutes,
          family_thumbs_rating,
          family_dispute_reason,
          dispute_resolved_at,
          dispute_resolved_by,
          dispute_resolution_action,
          dispute_resolution_note,
          penalty_bps,
          penalty_amount_cents,
          penalty_reason,
          penalty_status,
          created_at,
          updated_at,
          services ( name ),
          profiles!bookings_user_id_fkey ( full_name, email, avatar_url ),
          caregiver_profiles (
            profiles ( full_name, email, avatar_url )
          )
        `)
        .or(
          "payment_status.eq.disputed,family_dispute_reason.not.is.null,penalty_status.in.(pending_review,applied,waived),dispute_resolved_at.not.is.null"
        )
        .order("updated_at", { ascending: false })
        .limit(200),
      supabase
        .from("caregiver_earnings")
        .select("booking_id, gross_amount_cents, platform_fee_cents, stripe_fee_cents, fee_bearer, net_amount_cents, penalty_amount_cents, status"),
    ]);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const earningByBooking = new Map((earnings || []).map((e: any) => [e.booking_id, e]));

    const issues = (bookings || []).map((b: any) => {
      const fam = Array.isArray(b.profiles) ? b.profiles[0] : b.profiles;
      const cgWrap = Array.isArray(b.caregiver_profiles)
        ? b.caregiver_profiles[0]
        : b.caregiver_profiles;
      const cg = cgWrap
        ? Array.isArray(cgWrap.profiles)
          ? cgWrap.profiles[0]
          : cgWrap.profiles
        : null;
      const serviceName =
        (Array.isArray(b.services) ? b.services[0]?.name : b.services?.name) || "Care Service";

      const earning = earningByBooking.get(b.id);
      const grossCents =
        earning?.gross_amount_cents ?? Math.round(Number(b.total_amount || 0) * 100);
      const fallbackSplit = calculateBookingSplitCents(
        grossCents,
        earning?.stripe_fee_cents ?? Math.round(Number(b.stripe_fee || 0) * 100),
        policy.stripe_fee_policy,
        policy.platform_fee_bps
      );
      const platformFeeCents = earning?.platform_fee_cents ?? fallbackSplit.platformFeeCents;
      const stripeFeeCents = earning?.stripe_fee_cents ?? fallbackSplit.stripeFeeCents;
      const reconciled = computeReconciledCaregiverNetCents(earning, b);
      const baseNetCents = earning ? reconciled.baseNetCents : fallbackSplit.caregiverNetCents;

      const effectivePenaltyBps =
        Number(b.penalty_bps || 0) > 0 ? Number(b.penalty_bps) : policy.penalty_bps;
      const penaltyAmountCents =
        Number(b.penalty_amount_cents || 0) > 0
          ? Number(b.penalty_amount_cents)
          : calculatePenaltyCents(grossCents, effectivePenaltyBps);
      const penalizedNetCents = calculateNetAfterPenaltyCents(baseNetCents, penaltyAmountCents);

      const isOpen =
        !b.dispute_resolved_at &&
        (b.payment_status === "disputed" || b.penalty_status === "pending_review") &&
        b.payment_status !== "transferred" &&
        b.payment_status !== "refunded";

      return {
        bookingId: b.id,
        status: b.status,
        paymentStatus: b.payment_status || "unpaid",
        serviceName,
        familyId: b.user_id,
        familyName: fam?.full_name || "Family",
        familyEmail: fam?.email || "",
        familyAvatar: fam?.avatar_url || "",
        caregiverId: b.caregiver_id,
        caregiverName: cg?.full_name || "Caregiver",
        caregiverEmail: cg?.email || "",
        caregiverAvatar: cg?.avatar_url || "",
        startDate: b.start_date,
        endDate: b.end_date,
        location: b.location || "",
        visitStatus: b.visit_status || "scheduled",
        enRouteAt: b.en_route_at || null,
        checkedInAt: b.checked_in_at || null,
        checkedOutAt: b.checked_out_at || null,
        visitNotes: b.visit_notes || "",
        lateMinutes: Number(b.late_minutes || 0),
        familyThumbsRating: b.family_thumbs_rating || null,
        familyDisputeReason: b.family_dispute_reason || "",
        penaltyBps: effectivePenaltyBps,
        penaltyAmountCents,
        penaltyReason: b.penalty_reason || "",
        penaltyStatus: b.penalty_status || "none",
        grossCents,
        platformFeeCents,
        stripeFeeCents,
        baseNetCents,
        penalizedNetCents,
        totalAmount: Number((grossCents / 100).toFixed(2)),
        transferId: b.transfer_id || null,
        paymentIntentId: b.payment_intent_id || null,
        disputeResolvedAt: b.dispute_resolved_at || null,
        disputeResolutionAction: b.dispute_resolution_action || null,
        disputeResolutionNote: b.dispute_resolution_note || "",
        isOpen,
        createdAt: b.created_at,
        updatedAt: b.updated_at,
      };
    });

    const openCount = issues.filter((i) => i.isOpen).length;
    const resolvedCount = issues.length - openCount;

    return NextResponse.json({
      success: true,
      openCount,
      resolvedCount,
      totalCount: issues.length,
      policy: {
        penaltyBps: policy.penalty_bps,
        lateGraceMinutes: policy.late_grace_minutes,
        platformFeeBps: policy.platform_fee_bps,
      },
      issues,
    });
  } catch (err: any) {
    console.error("[GET /api/admin/issues] Error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
