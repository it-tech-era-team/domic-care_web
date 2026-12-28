import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import { getWalletPolicy } from "@/lib/wallet-service";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const current = await getWalletPolicy();

    const nextPolicy = {
      platform_fee_bps: current.platform_fee_bps,
      stripe_fee_policy:
        body.stripe_fee_policy === "platform_absorbs" || body.stripe_fee_policy === "caregiver_bears"
          ? body.stripe_fee_policy
          : current.stripe_fee_policy,
      minimum_payout_cents:
        typeof body.minimum_payout_cents === "number" && body.minimum_payout_cents >= 100
          ? Math.round(body.minimum_payout_cents)
          : current.minimum_payout_cents,
      payout_schedule:
        body.payout_schedule === "manual" || body.payout_schedule === "daily"
          ? body.payout_schedule
          : current.payout_schedule,
      penalty_bps:
        typeof body.penalty_bps === "number" && body.penalty_bps >= 0 && body.penalty_bps <= 5000
          ? Math.round(body.penalty_bps)
          : current.penalty_bps,
      late_grace_minutes:
        typeof body.late_grace_minutes === "number" &&
        body.late_grace_minutes >= 0 &&
        body.late_grace_minutes <= 120
          ? Math.round(body.late_grace_minutes)
          : current.late_grace_minutes,
      currency: "eur",
    };

    const supabase = createServerSupabaseClient();
    const { error } = await supabase.from("platform_settings").upsert(
      {
        key: "wallet_policy",
        value: nextPolicy,
        updated_at: new Date().toISOString(),
        updated_by: user.id,
      },
      { onConflict: "key" }
    );

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, policy: nextPolicy });
  } catch (err: any) {
    console.error("[PATCH /api/admin/wallet/settings]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
