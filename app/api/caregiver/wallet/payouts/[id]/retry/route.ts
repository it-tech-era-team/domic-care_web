import { NextRequest, NextResponse } from "next/server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import { requestOrRetryCaregiverPayout } from "@/lib/wallet-service";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "caregiver") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { id: payoutId } = await params;
    const payout = await requestOrRetryCaregiverPayout({
      caregiverId: user.id,
      retryPayoutRowId: payoutId,
    });

    return NextResponse.json({ success: true, payout });
  } catch (err: any) {
    console.error("[POST /api/caregiver/wallet/payouts/[id]/retry]", err);
    return NextResponse.json({ error: err?.message || "Payout retry failed" }, { status: 400 });
  }
}
