export const DEFAULT_PENALTY_BPS = 1000; // 10%
export const DEFAULT_LATE_GRACE_MINUTES = 15;

export const VISIT_STATUSES = [
  "scheduled",
  "en_route",
  "checked_in",
  "checked_out",
] as const;

export type VisitStatus = (typeof VISIT_STATUSES)[number];
export type VisitAction = "en_route" | "check_in" | "check_out";

export function canTransitionVisitStatus(
  currentStatus: string | null | undefined,
  action: VisitAction
): { allowed: boolean; nextStatus?: VisitStatus; error?: string } {
  const current = (currentStatus || "scheduled").toLowerCase();

  if (action === "en_route") {
    if (current === "scheduled") {
      return { allowed: true, nextStatus: "en_route" };
    }
    return { allowed: false, error: "Visit is already en route or started." };
  }

  if (action === "check_in") {
    if (current === "scheduled" || current === "en_route") {
      return { allowed: true, nextStatus: "checked_in" };
    }
    return { allowed: false, error: "Caregiver has already checked in for this visit." };
  }

  if (action === "check_out") {
    if (current === "checked_in") {
      return { allowed: true, nextStatus: "checked_out" };
    }
    return {
      allowed: false,
      error: "Please check in to start the visit before checking out.",
    };
  }

  return { allowed: false, error: "Unsupported visit action." };
}

export function calculateLateMinutes(
  scheduledStartIso: string | null | undefined,
  checkedInIso: string | null | undefined,
  graceMinutes: number = DEFAULT_LATE_GRACE_MINUTES
): { lateMinutes: number; isLateBeyondGrace: boolean } {
  if (!scheduledStartIso || !checkedInIso) {
    return { lateMinutes: 0, isLateBeyondGrace: false };
  }
  const startMs = new Date(scheduledStartIso).getTime();
  const checkInMs = new Date(checkedInIso).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(checkInMs)) {
    return { lateMinutes: 0, isLateBeyondGrace: false };
  }
  const diffMinutes = Math.floor((checkInMs - startMs) / 60000);
  const lateMinutes = Math.max(0, diffMinutes);
  const safeGrace = Math.max(0, Math.floor(graceMinutes));
  return {
    lateMinutes,
    isLateBeyondGrace: lateMinutes > safeGrace,
  };
}

export function calculatePenaltyCents(
  grossAmountCents: number,
  penaltyBps: number = DEFAULT_PENALTY_BPS
): number {
  const safeGross = Math.max(0, Math.round(grossAmountCents));
  const safeBps = Math.min(10000, Math.max(0, Math.round(penaltyBps)));
  return Math.round((safeGross * safeBps) / 10000);
}

export function calculateNetAfterPenaltyCents(
  netBeforePenaltyCents: number,
  penaltyAmountCents: number
): number {
  return Math.max(0, Math.round(netBeforePenaltyCents) - Math.max(0, Math.round(penaltyAmountCents)));
}

export interface ReconciledCaregiverNet {
  grossAmountCents: number;
  platformFeeCents: number;
  stripeFeeCents: number;
  baseNetCents: number;
  appliedPenaltyCents: number;
  finalNetCents: number;
}

/**
 * Single source of truth for a caregiver earning's net payout in EUR cents.
 * Always derives baseNetCents from gross - platform_fee - caregiver-borne stripe_fee
 * and subtracts appliedPenaltyCents ONLY when penalty_status === 'applied' (or when
 * no booking row is provided and earning.penalty_amount_cents > 0), preventing
 * double-deduction and stale pre-penalty wallet totals.
 */
export function computeReconciledCaregiverNetCents(
  earning: {
    gross_amount_cents?: number | null;
    platform_fee_cents?: number | null;
    stripe_fee_cents?: number | null;
    fee_bearer?: string | null;
    net_amount_cents?: number | null;
    penalty_amount_cents?: number | null;
  } | null | undefined,
  booking?: {
    total_amount?: number | string | null;
    platform_fee?: number | string | null;
    stripe_fee?: number | string | null;
    caregiver_payout?: number | string | null;
    penalty_status?: string | null;
    penalty_amount_cents?: number | null;
  } | null
): ReconciledCaregiverNet {
  const grossAmountCents = Math.max(
    0,
    Math.round(
      earning?.gross_amount_cents !== undefined && earning?.gross_amount_cents !== null
        ? Number(earning.gross_amount_cents)
        : Number(booking?.total_amount || 0) * 100
    )
  );
  const platformFeeCents = Math.max(
    0,
    Math.round(
      earning?.platform_fee_cents !== undefined && earning?.platform_fee_cents !== null
        ? Number(earning.platform_fee_cents)
        : Number(booking?.platform_fee || 0) * 100
    )
  );
  const stripeFeeCents = Math.max(
    0,
    Math.round(
      earning?.stripe_fee_cents !== undefined && earning?.stripe_fee_cents !== null
        ? Number(earning.stripe_fee_cents)
        : Number(booking?.stripe_fee || 0) * 100
    )
  );

  let baseNetCents: number;
  if (earning && earning.gross_amount_cents !== undefined && earning.gross_amount_cents !== null) {
    baseNetCents =
      earning.fee_bearer === "platform"
        ? Math.max(0, grossAmountCents - platformFeeCents)
        : Math.max(0, grossAmountCents - platformFeeCents - stripeFeeCents);
  } else if (booking && grossAmountCents > 0 && (platformFeeCents > 0 || stripeFeeCents > 0)) {
    baseNetCents = Math.max(0, grossAmountCents - platformFeeCents - stripeFeeCents);
  } else {
    baseNetCents = Math.max(
      0,
      Math.round(
        earning?.net_amount_cents !== undefined && earning?.net_amount_cents !== null
          ? Number(earning.net_amount_cents)
          : Number(booking?.caregiver_payout || 0) * 100
      )
    );
  }

  let appliedPenaltyCents = 0;
  const penaltyStatus = booking?.penalty_status ? String(booking.penalty_status).toLowerCase() : null;
  if (penaltyStatus === "applied") {
    appliedPenaltyCents = Math.max(
      0,
      Math.round(Number(booking?.penalty_amount_cents ?? earning?.penalty_amount_cents ?? 0))
    );
  } else if (penaltyStatus === null) {
    appliedPenaltyCents = Math.max(0, Math.round(Number(earning?.penalty_amount_cents ?? 0)));
  }

  const finalNetCents = calculateNetAfterPenaltyCents(baseNetCents, appliedPenaltyCents);

  return {
    grossAmountCents,
    platformFeeCents,
    stripeFeeCents,
    baseNetCents,
    appliedPenaltyCents,
    finalNetCents,
  };
}
