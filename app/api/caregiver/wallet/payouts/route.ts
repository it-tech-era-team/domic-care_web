import { NextRequest, NextResponse } from "next/server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import { requestOrRetryCaregiverPayout } from "@/lib/wallet-service";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "caregiver") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const payout = await requestOrRetryCaregiverPayout({ caregiverId: user.id });
    return NextResponse.json({ success: true, payout });
  } catch (err: any) {
    console.error("[POST /api/caregiver/wallet/payouts]", err);
    return NextResponse.json({ error: err?.message || "Payout request failed" }, { status: 400 });
  }
}
