import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import {
  stripe,
  createExpressDashboardLoginLink,
  createOnboardingAccountLink,
} from "@/lib/stripe";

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
      .select("stripe_account_id, details_submitted")
      .eq("caregiver_id", user.id)
      .maybeSingle();

    if (!connectAcc?.stripe_account_id) {
      return NextResponse.json(
        { error: "No Stripe connected account found. Please connect your bank account first." },
        { status: 400 }
      );
    }

    const liveAcc = await stripe.accounts.retrieve(connectAcc.stripe_account_id);
    if (!liveAcc.details_submitted) {
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
      const onboardingLink = await createOnboardingAccountLink(
        connectAcc.stripe_account_id,
        `${baseUrl}/caregiver/wallet?stripe_onboarding=return`,
        `${baseUrl}/caregiver/wallet?stripe_onboarding=refresh`
      );
      return NextResponse.json({ url: onboardingLink.url, type: "onboarding" });
    }

    const loginLink = await createExpressDashboardLoginLink(connectAcc.stripe_account_id);
    return NextResponse.json({ url: loginLink.url, type: "express_dashboard" });
  } catch (err: any) {
    console.error("[POST /api/caregiver/wallet/bank-portal]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
