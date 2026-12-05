import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { id: caregiverId } = await params;
    const supabase = createServerSupabaseClient();

    const [
      { data: profile },
      { data: connectAccount },
      { data: summaryRows },
      { data: earnings },
      { data: transfers },
      { data: payouts },
      { data: transactions },
    ] = await Promise.all([
      supabase
        .from("caregiver_profiles")
        .select("id, hourly_rate, approval_status, profiles ( full_name, email, avatar_url )")
        .eq("id", caregiverId)
        .single(),
      supabase.from("caregiver_stripe_accounts").select("*").eq("caregiver_id", caregiverId).maybeSingle(),
      supabase.rpc("get_caregiver_wallet_summary", { p_caregiver_id: caregiverId }),
      supabase
        .from("caregiver_earnings")
        .select("*, bookings ( id, start_date, status, payment_status, services ( name ), profiles!bookings_user_id_fkey ( full_name ) )")
        .eq("caregiver_id", caregiverId)
        .order("created_at", { ascending: false }),
      supabase.from("stripe_transfers").select("*").eq("caregiver_id", caregiverId).order("created_at", { ascending: false }),
      supabase.from("stripe_payouts").select("*").eq("caregiver_id", caregiverId).order("created_at", { ascending: false }),
      supabase.from("caregiver_wallet_transactions").select("*").eq("caregiver_id", caregiverId).order("created_at", { ascending: false }).limit(100),
    ]);

    if (!profile) {
      return NextResponse.json({ error: "Caregiver not found" }, { status: 404 });
    }

    return NextResponse.json({
      currency: "USD",
      caregiver: profile,
      connectAccount: connectAccount || { onboarding_status: "not_started", payouts_enabled: false },
      summary: Array.isArray(summaryRows) ? summaryRows[0] : summaryRows,
      earnings: earnings || [],
      transfers: transfers || [],
      payouts: payouts || [],
      transactions: transactions || [],
    });
  } catch (err: any) {
    console.error("[GET /api/admin/wallet/caregivers/[id]]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
