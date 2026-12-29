import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSessionDetails, setAuthCookies } from "@/lib/supabase-auth";
import {
  getWalletPolicy,
  backfillMissingStripeFees,
  syncCaregiverStripePayouts,
  deriveEffectiveEarningStatus,
  computeSettledCaregiverIds,
  computeReconciledCaregiverNetCents,
} from "@/lib/wallet-service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { user, refreshedTokens } = await verifyRequestSessionDetails(req, { allowRefresh: true });
    if (!user) {
      return NextResponse.json({ error: "Session expired. Please log in again." }, { status: 401 });
    }
    if (user.role !== "admin") {
      return NextResponse.json({ error: "Forbidden: Admin access required" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    const supabase = createServerSupabaseClient();
    const policy = await getWalletPolicy();

    // Sync any automatic/missed Stripe Connect payouts for connected caregivers first
    const { data: connectAccountsPre } = await supabase
      .from("caregiver_stripe_accounts")
      .select("caregiver_id, stripe_account_id");
    await Promise.all(
      (connectAccountsPre || [])
        .filter((ca: any) => ca.stripe_account_id)
        .map((ca: any) => syncCaregiverStripePayouts(ca.caregiver_id, ca.stripe_account_id))
    );

    // Fetch all financial datasets
    const [
      { data: earnings },
      { data: transfers },
      { data: payouts },
      { data: connectAccounts },
      { data: caregivers },
      { data: bookings },
    ] = await Promise.all([
      supabase.from("caregiver_earnings").select("*").order("created_at", { ascending: false }),
      supabase.from("stripe_transfers").select("*").order("created_at", { ascending: false }),
      supabase.from("stripe_payouts").select("*").order("created_at", { ascending: false }),
      supabase.from("caregiver_stripe_accounts").select("*"),
      supabase
        .from("caregiver_profiles")
        .select("id, approval_status, profiles ( full_name, email )"),
      supabase
        .from("bookings")
        .select(`
          id, user_id, caregiver_id, status, payment_status, total_amount, platform_fee, stripe_fee, caregiver_payout, penalty_status, penalty_amount_cents, family_approved_at, completion_requested_at, created_at,
          services ( name ),
          profiles!bookings_user_id_fkey ( full_name, email ),
          caregiver_profiles ( profiles ( full_name, email ) )
        `)
        .order("created_at", { ascending: false })
        .limit(200),
    ]);

    // Backfill real Stripe fees for any zero-fee paid earnings
    await backfillMissingStripeFees(earnings || []);

    const feeByBookingId = new Map(
      (earnings || []).map((e) => [e.booking_id, Number(((e.stripe_fee_cents || 0) / 100).toFixed(2))])
    );
    const enrichedBookings = (bookings || []).map((b: any) => ({
      ...b,
      stripe_fee: Number(b.stripe_fee || 0) > 0 ? b.stripe_fee : (feeByBookingId.get(b.id) ?? 0),
    }));

    const inRange = (iso: string) => {
      const d = new Date(iso);
      if (from && d < new Date(from)) return false;
      if (to && d > new Date(`${to}T23:59:59`)) return false;
      return true;
    };

    const bookingMap = new Map((bookings || []).map((b: any) => [b.id, b]));
    const activeTransferBookingIds = new Set(
      (transfers || [])
        .filter((t) => t.status === "created" && t.booking_id)
        .map((t) => t.booking_id as string)
    );
    const settledCaregiverIds = computeSettledCaregiverIds(transfers, payouts);

    const enrichedEarnings = (earnings || []).map((e) => {
      const bookingRow = bookingMap.get(e.booking_id);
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

    const filteredEarnings = enrichedEarnings.filter((e) => inRange(e.created_at));
    const filteredTransfers = (transfers || []).filter((t) => inRange(t.created_at));
    const filteredPayouts = (payouts || []).filter((p) => inRange(p.created_at));
    const filteredBookings = enrichedBookings.filter((b: any) => inRange(b.created_at));

    const activeEarnings = filteredEarnings.filter(
      (e) => e.effective_status !== "refunded" && e.effective_status !== "disputed"
    );
    const refundedEarnings = filteredEarnings.filter((e) => e.effective_status === "refunded");

    const totalBookingRevenueCents = activeEarnings.reduce((s, e) => s + (e.gross_amount_cents || 0), 0);
    const totalPlatformCommissionCents = activeEarnings.reduce((s, e) => s + (e.platform_fee_cents || 0), 0);
    const totalCaregiverEarningsCents = activeEarnings.reduce((s, e) => s + (e.net_amount_cents || 0), 0);
    const totalStripeFeesCents = activeEarnings.reduce((s, e) => s + (e.stripe_fee_cents || 0), 0);
    const caregiverBorneStripeFeesCents = activeEarnings
      .filter((e) => e.fee_bearer !== "platform")
      .reduce((s, e) => s + (e.stripe_fee_cents || 0), 0);
    const platformBorneStripeFeesCents = activeEarnings
      .filter((e) => e.fee_bearer === "platform")
      .reduce((s, e) => s + (e.stripe_fee_cents || 0), 0);

    const totalTransfersCents = filteredTransfers
      .filter((t) => t.status === "created")
      .reduce((s, t) => s + ((t.amount_cents || 0) - (t.reversed_amount_cents || 0)), 0);

    const totalBankPayoutsCents = filteredPayouts
      .filter((p) => p.status === "paid")
      .reduce((s, p) => s + (p.amount_cents || 0), 0);

    const pendingPayoutsCents = filteredPayouts
      .filter((p) => p.status === "pending" || p.status === "in_transit")
      .reduce((s, p) => s + (p.amount_cents || 0), 0);

    const failedPayoutsCents = filteredPayouts
      .filter((p) => p.status === "failed" || p.status === "canceled")
      .reduce((s, p) => s + (p.amount_cents || 0), 0);

    const totalRefundsCents = refundedEarnings.reduce((s, e) => s + (e.gross_amount_cents || 0), 0);
    const totalPenaltiesAppliedCents = activeEarnings.reduce(
      (s, e) => s + Math.min(e.base_net_amount_cents || 0, e.applied_penalty_cents || 0),
      0
    );
    const netPlatformRevenueCents =
      totalPlatformCommissionCents + totalPenaltiesAppliedCents - platformBorneStripeFeesCents;
    // True escrow = active paid earnings that have NOT yet been transferred or paid out
    const activeEscrowCents = activeEarnings
      .filter((e) => e.effective_status === "pending" || e.effective_status === "eligible")
      .reduce((s, e) => s + (e.net_amount_cents || 0), 0);

    const expectedCaregiverNetCents =
      totalBookingRevenueCents -
      totalPlatformCommissionCents -
      caregiverBorneStripeFeesCents -
      totalPenaltiesAppliedCents;
    const caregiverNetVarianceCents = totalCaregiverEarningsCents - expectedCaregiverNetCents;

    // Build Caregiver Wallet Table using the exact same date filter and effective_status rules
    const connectMap = new Map((connectAccounts || []).map((c) => [c.caregiver_id, c]));
    const caregiverRows = (caregivers || []).map((cg: any) => {
      const prof = Array.isArray(cg.profiles) ? cg.profiles[0] : cg.profiles;
      const conn = connectMap.get(cg.id);
      const cgEarnings = filteredEarnings.filter((e) => e.caregiver_id === cg.id);
      const cgActiveEarnings = cgEarnings.filter(
        (e) => e.effective_status !== "refunded" && e.effective_status !== "disputed"
      );
      const cgTransfers = filteredTransfers.filter((t) => t.caregiver_id === cg.id && t.status === "created");
      const cgPayouts = filteredPayouts.filter((p) => p.caregiver_id === cg.id);

      const grossRevCents = cgActiveEarnings.reduce((s, e) => s + (e.gross_amount_cents || 0), 0);
      const totalEarnedCents = cgActiveEarnings.reduce((s, e) => s + (e.net_amount_cents || 0), 0);
      const pendingCents = cgActiveEarnings
        .filter((e) => e.effective_status === "pending" || e.effective_status === "eligible")
        .reduce((s, e) => s + (e.net_amount_cents || 0), 0);
      const paidOutCents = cgPayouts
        .filter((p) => p.status === "paid")
        .reduce((s, p) => s + (p.amount_cents || 0), 0);
      const inFlightCents = cgPayouts
        .filter((p) => p.status === "pending" || p.status === "in_transit")
        .reduce((s, p) => s + (p.amount_cents || 0), 0);
      const transferredCents = cgTransfers.reduce(
        (s, t) => s + ((t.amount_cents || 0) - (t.reversed_amount_cents || 0)),
        0
      );

      const cgLastPayout = cgPayouts
        .map((p) => p.created_at)
        .filter(Boolean)
        .sort()
        .reverse()[0] || null;
      const cgLastEarning = cgEarnings
        .map((e) => e.created_at)
        .filter(Boolean)
        .sort()
        .reverse()[0] || null;
      const lastActivityAt =
        cgLastPayout && cgLastEarning
          ? new Date(cgLastPayout) > new Date(cgLastEarning)
            ? cgLastPayout
            : cgLastEarning
          : cgLastPayout || cgLastEarning || null;

      return {
        caregiverId: cg.id,
        fullName: prof?.full_name || "Caregiver",
        email: prof?.email || "",
        stripeAccountId: conn?.stripe_account_id || null,
        onboardingStatus: conn?.onboarding_status || "not_started",
        payoutsEnabled: Boolean(conn?.payouts_enabled),
        totalJobs: cgActiveEarnings.length,
        totalRevenueCents: grossRevCents,
        totalEarningsCents: totalEarnedCents,
        pendingEarningsCents: pendingCents,
        totalWithdrawalsCents: paidOutCents,
        failedPayoutsCount: cgPayouts.filter((p) => p.status === "failed" || p.status === "canceled").length,
        availableBalanceCents: Math.max(0, transferredCents - paidOutCents - inFlightCents),
        lastPayoutAt: cgLastPayout,
        lastActivityAt,
      };
    });

    const response = NextResponse.json({
      currency: "EUR",
      appliedRange: { from: from || null, to: to || null },
      policy,
      overview: {
        totalBookingRevenueCents,
        totalPlatformCommissionCents,
        totalCaregiverEarningsCents,
        totalStripeFeesCents,
        totalTransfersCents,
        totalBankPayoutsCents,
        pendingPayoutsCents,
        failedPayoutsCents,
        totalRefundsCents,
        totalPenaltiesAppliedCents,
        netPlatformRevenueCents,
        activeEscrowCents,
        activeBookingsCount: activeEarnings.length,
        expectedCaregiverNetCents,
        caregiverNetVarianceCents,
      },
      caregivers: caregiverRows,
      recentBookings: filteredBookings,
      failedPayouts: filteredPayouts.filter((p) => p.status === "failed" || p.status === "canceled"),
      disputesAndRefunds: filteredEarnings.filter(
        (e) => e.effective_status === "refunded" || e.effective_status === "disputed"
      ),
    });

    if (refreshedTokens) {
      setAuthCookies(
        response,
        refreshedTokens.accessToken,
        refreshedTokens.refreshToken,
        refreshedTokens.role,
        refreshedTokens.expiresIn,
        req,
        refreshedTokens.sessionExpiresAt
      );
    }

    return response;
  } catch (err: any) {
    console.error("[GET /api/admin/wallet]", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
