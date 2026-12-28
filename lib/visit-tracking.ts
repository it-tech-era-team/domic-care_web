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
