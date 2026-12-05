import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import { stripe, calculateBookingSplit } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "user") {
      return NextResponse.json({ error: "Only client users can create payment intents" }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const { bookingId } = body;

    if (!bookingId) {
      return NextResponse.json({ error: "Booking ID is required" }, { status: 400 });
    }

    const supabase = createServerSupabaseClient();

    // 1. Fetch booking & caregiver hourly rate / service info
    const { data: booking, error: fetchError } = await supabase
      .from("bookings")
      .select(`
        id,
        user_id,
        caregiver_id,
        status,
        start_date,
        end_date,
        total_amount,
        payment_status,
        payment_intent_id,
        caregiver_profiles (
          hourly_rate
        ),
        services (
          name
        )
      `)
      .eq("id", bookingId)
      .single();

    if (fetchError || !booking) {
      console.error("[POST /api/stripe/create-payment-intent] Booking fetch error:", fetchError);
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }

    if (booking.user_id !== user.id) {
      return NextResponse.json({ error: "Forbidden: You do not own this booking" }, { status: 403 });
    }

    if (!["awaiting_payment", "accepted", "pending"].includes(booking.status) || booking.payment_status === "paid") {
      return NextResponse.json({ error: `Cannot pay for booking with status: ${booking.status}` }, { status: 400 });
    }

    // 2. Determine price in EUR (if total_amount not yet calculated, compute based on duration & rate)
    let totalEUR = Number(booking.total_amount || 0);
    if (totalEUR <= 0) {
      const cgProf = Array.isArray(booking.caregiver_profiles)
        ? booking.caregiver_profiles[0]
        : booking.caregiver_profiles;
      const hourlyRate = Number(cgProf?.hourly_rate || 25);

      const start = new Date(booking.start_date).getTime();
      const end = new Date(booking.end_date).getTime();
      const hours = Math.max(1, Math.ceil((end - start) / (1000 * 60 * 60)));

      const totalCareSession = Number((hours * hourlyRate).toFixed(2));
      totalEUR = totalCareSession;
    }

    const split = calculateBookingSplit(totalEUR);

    // 3. Create or reuse real Stripe Payment Intent (strictly no sandbox/mock fallback)
    if (!process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY.includes("dummy")) {
      return NextResponse.json({ error: "Stripe is not configured on the server" }, { status: 500 });
    }

    let clientSecret = "";
    let paymentIntentId = booking.payment_intent_id;

    if (paymentIntentId && !paymentIntentId.startsWith("pi_mock_") && !paymentIntentId.startsWith("pi_sandbox_")) {
      try {
        const existingPI = await stripe.paymentIntents.retrieve(paymentIntentId);
        if (existingPI && existingPI.status !== "canceled") {
          clientSecret = existingPI.client_secret || "";
        }
      } catch (e) {
        console.warn("[Stripe] Existing PI retrieve failed:", e);
      }
    }

    if (!clientSecret) {
      const b = booking as any;
      const serviceName = (Array.isArray(b.services) ? b.services[0]?.name : b.services?.name) || "Care Service";

      const paymentIntent = await stripe.paymentIntents.create({
        amount: split.totalCents,
        currency: "eur",
        payment_method_types: ["card"],
        transfer_group: booking.id,
        description: `DomiCare Booking: ${serviceName} (${booking.id.slice(0, 8)})`,
        metadata: {
          booking_id: booking.id,
          user_id: user.id,
          caregiver_id: booking.caregiver_id,
          platform_fee_cents: String(split.platformFeeCents),
          caregiver_payout_cents: String(split.caregiverPayoutCents),
        },
      });

      paymentIntentId = paymentIntent.id;
      clientSecret = paymentIntent.client_secret || "";
    }

    if (!clientSecret || !paymentIntentId) {
      return NextResponse.json({ error: "Failed to initialize Stripe PaymentIntent" }, { status: 500 });
    }

    // 4. Update booking record in Supabase with payment calculation details
    await supabase
      .from("bookings")
      .update({
        payment_intent_id: paymentIntentId,
        total_amount: split.totalAmountUSD,
        platform_fee: split.platformFeeUSD,
        caregiver_payout: split.caregiverPayoutUSD,
        currency: "EUR",
        updated_at: new Date().toISOString(),
      })
      .eq("id", booking.id);

    return NextResponse.json({
      clientSecret,
      paymentIntentId,
      isSandbox: false,
      currency: "eur",
      totalAmountEUR: split.totalAmountEUR,
      platformFeeEUR: split.platformFeeEUR,
      caregiverPayoutEUR: split.caregiverPayoutEUR,
      totalAmountUSD: split.totalAmountUSD,
      platformFeeUSD: split.platformFeeUSD,
      caregiverPayoutUSD: split.caregiverPayoutUSD,
    });
  } catch (err: any) {
    console.error("[POST /api/stripe/create-payment-intent]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
