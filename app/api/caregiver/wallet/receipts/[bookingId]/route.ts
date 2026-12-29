import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import { computeReconciledCaregiverNetCents } from "@/lib/wallet-service";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  try {
    const user = await verifyRequestSession(req);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { bookingId } = await params;
    const supabase = createServerSupabaseClient();

    const { data: booking, error: bErr } = await supabase
      .from("bookings")
      .select(`
        id,
        user_id,
        caregiver_id,
        start_date,
        end_date,
        status,
        payment_status,
        payment_intent_id,
        transfer_id,
        total_amount,
        platform_fee,
        stripe_fee,
        caregiver_payout,
        penalty_status,
        penalty_bps,
        penalty_amount_cents,
        penalty_reason,
        currency,
        family_approved_at,
        services ( name ),
        profiles!bookings_user_id_fkey ( full_name, email ),
        caregiver_profiles (
          profiles ( full_name, email )
        )
      `)
      .eq("id", bookingId)
      .single();

    if (bErr || !booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }

    const isOwnerCaregiver = user.role === "caregiver" && booking.caregiver_id === user.id;
    const isOwnerFamily = user.role === "user" && booking.user_id === user.id;
    const isAdmin = user.role === "admin";

    if (!isOwnerCaregiver && !isOwnerFamily && !isAdmin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { data: earning } = await supabase
      .from("caregiver_earnings")
      .select("*")
      .eq("booking_id", bookingId)
      .maybeSingle();

    const { data: transfer } = await supabase
      .from("stripe_transfers")
      .select("*")
      .eq("booking_id", bookingId)
      .maybeSingle();

    const isTransferred = Boolean(transfer?.stripe_transfer_id || booking.transfer_id);
    const { data: latestPayout } = isTransferred
      ? await supabase
          .from("stripe_payouts")
          .select("*")
          .eq("caregiver_id", booking.caregiver_id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : { data: null };

    const b = booking as any;
    const serviceName = (Array.isArray(b.services) ? b.services[0]?.name : b.services?.name) || "Care Service";
    const familyName = (Array.isArray(b.profiles) ? b.profiles[0]?.full_name : b.profiles?.full_name) || "Client";
    const cgProf = Array.isArray(b.caregiver_profiles) ? b.caregiver_profiles[0] : b.caregiver_profiles;
    const cgUser = cgProf ? (Array.isArray(cgProf.profiles) ? cgProf.profiles[0] : cgProf.profiles) : null;

    const reconciled = computeReconciledCaregiverNetCents(earning, booking);

    return NextResponse.json({
      receipt: {
        issuer: "DomiCare Marketplace Receipt",
        bookingId: booking.id,
        serviceName,
        familyName,
        caregiverName: cgUser?.full_name || "Caregiver",
        paymentDate: earning?.created_at || booking.start_date,
        familyApprovedAt: booking.family_approved_at,
        currency: "EUR",
        grossAmountCents: reconciled.grossAmountCents,
        platformFeeCents: reconciled.platformFeeCents,
        stripeFeeCents: reconciled.stripeFeeCents,
        feeBearer: earning?.fee_bearer ?? "caregiver",
        baseCaregiverEarningsCents: reconciled.baseNetCents,
        penaltyAmountCents: reconciled.appliedPenaltyCents,
        penaltyBps: Number(booking.penalty_bps || 0),
        penaltyStatus: booking.penalty_status || "none",
        penaltyReason: booking.penalty_reason || earning?.penalty_reason || "",
        netCaregiverEarningsCents: reconciled.finalNetCents,
        paymentIntentId: earning?.payment_intent_id || booking.payment_intent_id,
        chargeId: earning?.charge_id || null,
        balanceTransactionId: earning?.balance_transaction_id || null,
        transferId: transfer?.stripe_transfer_id || booking.transfer_id || null,
        transferStatus: transfer?.status || (booking.transfer_id ? "created" : "pending"),
        payoutId: isTransferred ? latestPayout?.stripe_payout_id || null : null,
        payoutStatus: isTransferred ? latestPayout?.status || "in_connect_balance" : "not_transferred_yet",
        stripeReceiptUrl: earning?.receipt_url || null,
      },
    });
  } catch (err: any) {
    console.error("[GET /api/caregiver/wallet/receipts/[bookingId]]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
