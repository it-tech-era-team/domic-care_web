import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "user") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const supabase = createServerSupabaseClient();

    const { data: bookings, error } = await supabase
      .from("bookings")
      .select(`
        id,
        caregiver_id,
        start_date,
        end_date,
        status,
        payment_status,
        payment_intent_id,
        total_amount,
        currency,
        location,
        completion_requested_at,
        family_approved_at,
        family_dispute_reason,
        created_at,
        services ( name ),
        caregiver_profiles (
          profiles ( full_name, avatar_url )
        )
      `)
      .eq("user_id", user.id)
      .in("payment_status", ["paid", "transferred", "payout_pending", "refunded", "failed"])
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const items = (bookings || []).map((b: any) => {
      const cgProf = Array.isArray(b.caregiver_profiles) ? b.caregiver_profiles[0] : b.caregiver_profiles;
      const cgUser = cgProf ? (Array.isArray(cgProf.profiles) ? cgProf.profiles[0] : cgProf.profiles) : null;
      const serviceName = (Array.isArray(b.services) ? b.services[0]?.name : b.services?.name) || "Care Service";

      return {
        bookingId: b.id,
        caregiverId: b.caregiver_id,
        caregiverName: cgUser?.full_name || "Caregiver",
        caregiverAvatar: cgUser?.avatar_url || null,
        serviceName,
        startDate: b.start_date,
        endDate: b.end_date,
        location: b.location,
        bookingStatus: b.status,
        paymentStatus: b.payment_status,
        paymentIntentId: b.payment_intent_id,
        totalAmount: Number(b.total_amount || 0),
        currency: "EUR",
        completionRequestedAt: b.completion_requested_at,
        familyApprovedAt: b.family_approved_at,
        familyDisputeReason: b.family_dispute_reason,
        needsCompletionApproval: b.status === "awaiting_family_approval",
        createdAt: b.created_at,
      };
    });

    const totalPaidEUR = items
      .filter((i) => i.paymentStatus !== "refunded" && i.paymentStatus !== "failed")
      .reduce((acc, i) => acc + i.totalAmount, 0);

    return NextResponse.json({
      currency: "EUR",
      totalPaidEUR: Number(totalPaidEUR.toFixed(2)),
      totalPaidUSD: Number(totalPaidEUR.toFixed(2)),
      pendingApprovalsCount: items.filter((i) => i.needsCompletionApproval).length,
      payments: items,
    });
  } catch (err: any) {
    console.error("[GET /api/user/payments]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
