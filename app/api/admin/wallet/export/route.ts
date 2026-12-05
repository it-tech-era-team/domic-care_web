import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";

export const dynamic = "force-dynamic";

const csvEscape = (val: unknown) => {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

export async function GET(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const caregiverId = searchParams.get("caregiverId");
    const bookingId = searchParams.get("bookingId");
    const paymentStatus = searchParams.get("paymentStatus");
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    const supabase = createServerSupabaseClient();
    let query = supabase
      .from("caregiver_earnings")
      .select(`
        *,
        bookings ( id, start_date, status, payment_status, services ( name ), profiles!bookings_user_id_fkey ( full_name ) ),
        caregiver_profiles ( profiles ( full_name, email ) )
      `)
      .order("created_at", { ascending: false });

    if (caregiverId) query = query.eq("caregiver_id", caregiverId);
    if (bookingId) query = query.eq("booking_id", bookingId);
    if (from) query = query.gte("created_at", from);
    if (to) query = query.lte("created_at", `${to}T23:59:59`);

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const rows = (data || []).filter((r: any) => {
      if (paymentStatus && r.bookings?.payment_status !== paymentStatus && r.status !== paymentStatus) {
        return false;
      }
      return true;
    });

    const header = [
      "Booking ID",
      "Caregiver",
      "Caregiver Email",
      "Family",
      "Service",
      "Gross (USD)",
      "Platform Commission 12% (USD)",
      "Stripe Fee (USD)",
      "Fee Bearer",
      "Caregiver Net (USD)",
      "Earning Status",
      "PaymentIntent ID",
      "Transfer ID",
      "Created At",
    ];

    const lines = [header.map(csvEscape).join(",")];
    for (const r of rows as any[]) {
      const cgProf = Array.isArray(r.caregiver_profiles) ? r.caregiver_profiles[0] : r.caregiver_profiles;
      const cgUser = cgProf ? (Array.isArray(cgProf.profiles) ? cgProf.profiles[0] : cgProf.profiles) : null;
      const fam = Array.isArray(r.bookings?.profiles) ? r.bookings.profiles[0] : r.bookings?.profiles;
      const svc = Array.isArray(r.bookings?.services) ? r.bookings.services[0] : r.bookings?.services;

      lines.push(
        [
          r.booking_id,
          cgUser?.full_name || "",
          cgUser?.email || "",
          fam?.full_name || "",
          svc?.name || "",
          ((r.gross_amount_cents || 0) / 100).toFixed(2),
          ((r.platform_fee_cents || 0) / 100).toFixed(2),
          ((r.stripe_fee_cents || 0) / 100).toFixed(2),
          r.fee_bearer || "caregiver",
          ((r.net_amount_cents || 0) / 100).toFixed(2),
          r.status,
          r.payment_intent_id || "",
          r.transfer_id || "",
          r.created_at,
        ]
          .map(csvEscape)
          .join(",")
      );
    }

    return new NextResponse(lines.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="domicare-financial-report-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  } catch (err: any) {
    console.error("[GET /api/admin/wallet/export]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
