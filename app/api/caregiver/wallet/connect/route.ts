import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import { createOrGetExpressAccount, createOnboardingAccountLink } from "@/lib/stripe";
import { syncCaregiverStripeAccountRecord } from "@/lib/wallet-service";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "caregiver") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const country = typeof body.country === "string" ? body.country : undefined;
    const supabase = createServerSupabaseClient();

    const { data: existing } = await supabase
      .from("caregiver_stripe_accounts")
      .select("stripe_account_id")
      .eq("caregiver_id", user.id)
      .maybeSingle();

    const account = await createOrGetExpressAccount(
      user.id,
      user.email,
      user.fullName,
      existing?.stripe_account_id,
      country
    );

    const synced = await syncCaregiverStripeAccountRecord(user.id, account);

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const returnUrl = `${baseUrl}/caregiver/wallet?stripe_onboarding=return`;
    const refreshUrl = `${baseUrl}/caregiver/wallet?stripe_onboarding=refresh`;

    const link = await createOnboardingAccountLink(account.id, returnUrl, refreshUrl);

    return NextResponse.json({
      stripeAccountId: account.id,
      onboardingUrl: link.url,
      expiresAt: link.expires_at,
      status: synced,
    });
  } catch (err: any) {
    console.error("[POST /api/caregiver/wallet/connect]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
