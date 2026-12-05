import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import { createOrGetExpressAccount, createOnboardingAccountLink } from "@/lib/stripe";
import { syncCaregiverStripeAccountRecord } from "@/lib/wallet-service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "caregiver") {
      return NextResponse.json({ error: "Only caregivers can access bank details" }, { status: 403 });
    }

    const supabase = createServerSupabaseClient();
    const { data: connectAccount } = await supabase
      .from("caregiver_stripe_accounts")
      .select("*")
      .eq("caregiver_id", user.id)
      .maybeSingle();

    return NextResponse.json({
      bankDetails: {
        stripeAccountId: connectAccount?.stripe_account_id || null,
        onboardingStatus: connectAccount?.onboarding_status || "not_started",
        payoutsEnabled: Boolean(connectAccount?.payouts_enabled),
        chargesEnabled: Boolean(connectAccount?.charges_enabled),
        detailsSubmitted: Boolean(connectAccount?.details_submitted),
        requirementsCurrentlyDue: connectAccount?.requirements_currently_due || [],
      },
    });
  } catch (err) {
    console.error("[GET /api/stripe/caregiver-bank]", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * Legacy endpoint redirected to Stripe-hosted Express Onboarding (never stores raw bank/IBAN data).
 */
export async function POST(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "caregiver") {
      return NextResponse.json({ error: "Only caregivers can connect bank accounts" }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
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
      body.country
    );

    await syncCaregiverStripeAccountRecord(user.id, account);

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const link = await createOnboardingAccountLink(
      account.id,
      `${baseUrl}/caregiver/wallet?stripe_onboarding=return`,
      `${baseUrl}/caregiver/wallet?stripe_onboarding=refresh`
    );

    return NextResponse.json({
      success: true,
      onboardingUrl: link.url,
      stripeAccountId: account.id,
    });
  } catch (err: any) {
    console.error("[POST /api/stripe/caregiver-bank]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
