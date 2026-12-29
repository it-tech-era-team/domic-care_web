import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";

import {
  backfillMissingStripeFees,
  syncCaregiverStripePayouts,
  deriveEffectiveEarningStatus,
  computeSettledCaregiverIds,
  computeReconciledCaregiverNetCents,
} from "@/lib/wallet-service";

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

    // Sync payouts first so status & totals match live Stripe Connect
    const { data: connectPre } = await supabase
      .from("caregiver_stripe_accounts")
      .select("stripe_account_id")
      .eq("caregiver_id", caregiverId)
      .maybeSingle();
    if (connectPre?.stripe_account_id) {
      await syncCaregiverStripePayouts(caregiverId, connectPre.stripe_account_id);
    }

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
        .select("*, bookings ( id, start_date, status, payment_status, transfer_id, family_approved_at, penalty_status, penalty_amount_cents, services ( name ), profiles!bookings_user_id_fkey ( full_name ) )")
        .eq("caregiver_id", caregiverId)
        .order("created_at", { ascending: false }),
      supabase.from("stripe_transfers").select("*").eq("caregiver_id", caregiverId).order("created_at", { ascending: false }),
      supabase.from("stripe_payouts").select("*").eq("caregiver_id", caregiverId).order("created_at", { ascending: false }),
      supabase.from("caregiver_wallet_transactions").select("*").eq("caregiver_id", caregiverId).order("created_at", { ascending: false }).limit(100),
    ]);

    if (!profile) {
      return NextResponse.json({ error: "Caregiver not found" }, { status: 404 });
    }

    await backfillMissingStripeFees(earnings || []);

    const activeTransferBookingIds = new Set(
      (transfers || [])
        .filter((t) => t.status === "created" && t.booking_id)
        .map((t) => t.booking_id as string)
    );
    const settledCaregiverIds = computeSettledCaregiverIds(transfers, payouts);

    const enrichedEarnings = (earnings || []).map((e: any) => {
      const bookingRow = Array.isArray(e.bookings) ? e.bookings[0] : e.bookings;
      const reconciled = computeReconciledCaregiverNetCents(e, bookingRow);
      return {
        ...e,
        base_net_amount_cents: reconciled.baseNetCents,
        applied_penalty_cents: reconciled.appliedPenaltyCents,
        penalty_amount_cents: reconciled.appliedPenaltyCents,
        net_amount_cents: reconciled.finalNetCents,
        effective_status: deriveEffectiveEarningStatus(e, {
          activeTransferBookingIds,
          booking: bookingRow,
          settledCaregiverIds,
        }),
      };
    });

    const activeEarnings = enrichedEarnings.filter(
      (e: any) => e.effective_status !== "refunded" && e.effective_status !== "disputed"
    );
    const pendingEarningsCents = activeEarnings
      .filter((e: any) => e.effective_status === "pending" || e.effective_status === "eligible")
      .reduce((s: number, e: any) => s + (e.net_amount_cents || 0), 0);
    const transferredCents = (transfers || [])
      .filter((t: any) => t.status === "created")
      .reduce((s: number, t: any) => s + ((t.amount_cents || 0) - (t.reversed_amount_cents || 0)), 0);
    const paidOutCents = (payouts || [])
      .filter((p: any) => p.status === "paid")
      .reduce((s: number, p: any) => s + (p.amount_cents || 0), 0);
    const inFlightCents = (payouts || [])
      .filter((p: any) => p.status === "pending" || p.status === "in_transit")
      .reduce((s: number, p: any) => s + (p.amount_cents || 0), 0);
    const failedPayoutsCount = (payouts || []).filter(
      (p: any) => p.status === "failed" || p.status === "canceled"
    ).length;

    const rawSummary = Array.isArray(summaryRows) ? summaryRows[0] : summaryRows;
    const summary = {
      total_earnings_cents: activeEarnings.reduce((s: number, e: any) => s + (e.net_amount_cents || 0), 0),
      available_balance_cents: Math.max(0, transferredCents - paidOutCents - inFlightCents),
      pending_earnings_cents: pendingEarningsCents,
      processing_earnings_cents: inFlightCents,
      total_withdrawals_cents: paidOutCents,
      platform_fees_deducted_cents: activeEarnings.reduce((s: number, e: any) => s + (e.platform_fee_cents || 0), 0),
      stripe_fees_deducted_cents: activeEarnings.reduce((s: number, e: any) => s + (e.stripe_fee_cents || 0), 0),
      failed_payouts_count: failedPayoutsCount,
      rpc_total_earnings_cents: rawSummary?.total_earnings_cents ?? 0,
    };

    return NextResponse.json({
      currency: "EUR",
      caregiver: profile,
      connectAccount: connectAccount || { onboarding_status: "not_started", payouts_enabled: false },
      summary,
      earnings: enrichedEarnings,
      transfers: transfers || [],
      payouts: payouts || [],
      transactions: transactions || [],
    });
  } catch (err: any) {
    console.error("[GET /api/admin/wallet/caregivers/[id]]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
