import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import { stripe } from "@/lib/stripe";
import {
  syncCaregiverStripeAccountRecord,
  releaseEligibleCaregiverTransfers,
} from "@/lib/wallet-service";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "caregiver") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const supabase = createServerSupabaseClient();
    const { data: connectAcc } = await supabase
      .from("caregiver_stripe_accounts")
      .select("stripe_account_id")
      .eq("caregiver_id", user.id)
      .maybeSingle();

    if (!connectAcc?.stripe_account_id) {
      return NextResponse.json({ onboardingStatus: "not_started", payoutsEnabled: false });
    }

    const account = await stripe.accounts.retrieve(connectAcc.stripe_account_id);
    const synced = await syncCaregiverStripeAccountRecord(user.id, account);

    if (synced.payoutsEnabled) {
      await releaseEligibleCaregiverTransfers(user.id);
    }

    return NextResponse.json({ success: true, status: synced });
  } catch (err: any) {
    console.error("[POST /api/caregiver/wallet/sync]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
