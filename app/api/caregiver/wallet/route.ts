import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import { getWalletPolicy } from "@/lib/wallet-service";
import { stripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "caregiver") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const supabase = createServerSupabaseClient();
    const policy = await getWalletPolicy();

    // 1. Server-computed wallet summary via atomic RPC
    const { data: summaryRows } = await supabase.rpc("get_caregiver_wallet_summary", {
      p_caregiver_id: user.id,
    });
    const summary = Array.isArray(summaryRows) ? summaryRows[0] : summaryRows;

    // 2. Stripe Connect account status
    const { data: connectAccount } = await supabase
      .from("caregiver_stripe_accounts")
      .select("*")
      .eq("caregiver_id", user.id)
      .maybeSingle();

    // Sync live Stripe Connect balance when connected so available balance matches Stripe
    const resolvedSummary = summary || {
      total_earnings_cents: 0,
      available_balance_cents: 0,
      pending_earnings_cents: 0,
      processing_earnings_cents: 0,
      total_withdrawals_cents: 0,
      platform_fees_deducted_cents: 0,
      stripe_fees_deducted_cents: 0,
    };

    let stripeLiveBalance: { availableCents: number; pendingCents: number; currency: string } = {
      availableCents: resolvedSummary.available_balance_cents || 0,
      pendingCents: 0,
      currency: "usd",
    };

    if (connectAccount?.stripe_account_id && process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes("dummy")) {
      try {
        const liveBal = await stripe.balance.retrieve(
          {},
          { stripeAccount: connectAccount.stripe_account_id }
        );
        const usdAvail = liveBal.available.find((b) => b.currency.toLowerCase() === "usd");
        const activeAvail =
          usdAvail && usdAvail.amount > 0
            ? usdAvail
            : liveBal.available.find((b) => b.amount > 0) || usdAvail || liveBal.available[0];
        const usdPend = liveBal.pending.find((b) => b.currency.toLowerCase() === "usd");
        const activePend =
          usdPend && usdPend.amount > 0
            ? usdPend
            : liveBal.pending.find((b) => b.amount > 0) || usdPend || liveBal.pending[0];

        const detectedCurrency = (
          activePend?.currency ||
          activeAvail?.currency ||
          connectAccount.default_currency ||
          "usd"
        ).toLowerCase();

        let rawAvailableCents = activeAvail?.amount ?? 0;
        let rawPendingCents = activePend?.amount ?? 0;

        if (detectedCurrency !== "usd" && (rawAvailableCents > 0 || rawPendingCents > 0)) {
          const [{ data: xfers }, { data: earnRows }] = await Promise.all([
            supabase
              .from("stripe_transfers")
              .select("booking_id, amount_cents, currency")
              .eq("caregiver_id", user.id)
              .eq("status", "created"),
            supabase
              .from("caregiver_earnings")
              .select("booking_id, net_amount_cents")
              .eq("caregiver_id", user.id),
          ]);

          const earnMap = new Map((earnRows || []).map((e) => [e.booking_id, e.net_amount_cents || 0]));
          let totalUsd = 0;
          let totalSettled = 0;
          for (const x of xfers || []) {
            if ((x.currency || "").toLowerCase() === detectedCurrency && (x.amount_cents || 0) > 0) {
              const usdVal = earnMap.get(x.booking_id) || 0;
              if (usdVal > 0) {
                totalUsd += usdVal;
                totalSettled += x.amount_cents;
              }
            }
          }
          const usdPerSettled = totalSettled > 0 ? totalUsd / totalSettled : 1.08;
          rawAvailableCents = Math.round(rawAvailableCents * usdPerSettled);
          rawPendingCents = Math.round(rawPendingCents * usdPerSettled);
        }

        stripeLiveBalance = {
          availableCents: rawAvailableCents,
          pendingCents: rawPendingCents,
          currency: "usd",
        };

        resolvedSummary.available_balance_cents = rawAvailableCents;
        if (rawPendingCents > 0) {
          resolvedSummary.processing_earnings_cents = Math.max(
            resolvedSummary.processing_earnings_cents || 0,
            rawPendingCents
          );
        }
      } catch (balErr: any) {
        console.warn("[GET /api/caregiver/wallet] Live balance sync warning:", balErr?.message || balErr);
      }
    }

    // 3. Bookings + earnings breakdown
    const { data: earnings } = await supabase
      .from("caregiver_earnings")
      .select(`
        *,
        bookings (
          id,
          start_date,
          end_date,
          status,
          payment_status,
          family_approved_at,
          completion_requested_at,
          services ( name ),
          profiles!bookings_user_id_fkey ( full_name, email )
        )
      `)
      .eq("caregiver_id", user.id)
      .order("created_at", { ascending: false });

    // 4. Payouts (including failed payouts with friendly messages & retry eligibility)
    const { data: payouts } = await supabase
      .from("stripe_payouts")
      .select("*")
      .eq("caregiver_id", user.id)
      .order("created_at", { ascending: false });

    // 5. Append-only transaction history
    const { data: transactions } = await supabase
      .from("caregiver_wallet_transactions")
      .select("*")
      .eq("caregiver_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100);

    return NextResponse.json({
      currency: "USD",
      policy,
      summary: resolvedSummary,
      stripeLiveBalance,
      connectAccount: connectAccount || {
        onboarding_status: "not_started",
        charges_enabled: false,
        payouts_enabled: false,
        details_submitted: false,
        requirements_currently_due: [],
        requirements_eventually_due: [],
        disabled_reason: null,
      },
      earnings: earnings || [],
      payouts: payouts || [],
      transactions: transactions || [],
    });
  } catch (err: any) {
    console.error("[GET /api/caregiver/wallet]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
