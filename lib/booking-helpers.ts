export const VALID_DB_BOOKING_STATUSES = [
  "pending",
  "awaiting_payment",
  "accepted",
  "awaiting_family_approval",
  "rejected",
  "completed",
  "cancelled",
] as const;

export const COMMITTED_BOOKING_STATUSES = [
  "awaiting_payment",
  "accepted",
] as const;

export type CommittedBookingStatus = (typeof COMMITTED_BOOKING_STATUSES)[number];

export interface TimeSlotBooking {
  id: string;
  start_date: string;
  end_date: string;
  status?: string | null;
}

/**
 * Half-open interval overlap check: [startA, endA) overlaps [startB, endB)
 * iff startA < endB && endA > startB.
 * Back-to-back touching slots (e.g. 19:00-20:00 and 20:00-21:00) do NOT overlap.
 */
export function hasTimeRangeOverlap(
  startA: string | Date,
  endA: string | Date,
  startB: string | Date,
  endB: string | Date
): boolean {
  const aStart = startA instanceof Date ? startA.getTime() : new Date(startA).getTime();
  const aEnd = endA instanceof Date ? endA.getTime() : new Date(endA).getTime();
  const bStart = startB instanceof Date ? startB.getTime() : new Date(startB).getTime();
  const bEnd = endB instanceof Date ? endB.getTime() : new Date(endB).getTime();

  if ([aStart, aEnd, bStart, bEnd].some((t) => Number.isNaN(t))) {
    return false;
  }
  if (aEnd <= aStart || bEnd <= bStart) {
    return false;
  }

  return aStart < bEnd && aEnd > bStart;
}

/**
 * Finds the first committed booking that overlaps with the candidate time slot.
 * Ignores the candidate itself and ignores non-committed statuses (pending/rejected/cancelled/completed).
 */
export function findOverlappingBooking<T extends TimeSlotBooking>(
  candidate: { id?: string; start_date: string; end_date: string },
  existingBookings: T[]
): T | null {
  const committedSet = new Set<string>(COMMITTED_BOOKING_STATUSES);

  for (const existing of existingBookings) {
    if (candidate.id && existing.id === candidate.id) continue;
    const normalizedStatus = (existing.status || "").trim().toLowerCase();
    if (!normalizedStatus || !committedSet.has(normalizedStatus)) continue;
    if (
      hasTimeRangeOverlap(
        candidate.start_date,
        candidate.end_date,
        existing.start_date,
        existing.end_date
      )
    ) {
      return existing;
    }
  }

  return null;
}

/**
 * Detects whether a chat message payload is an image attachment (data URI or image/storage URL).
 */
export function isChatImageMessage(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const text = raw.trim();
  if (!text) return false;

  const lower = text.toLowerCase();
  if (lower.startsWith("data:image/") || lower.startsWith("data:application/")) {
    return true;
  }

  if (lower.startsWith("http://") || lower.startsWith("https://")) {
    if (lower.includes("/storage/v1/object/public/")) {
      return true;
    }
    const withoutQuery = lower.split("?")[0].split("#")[0];
    if (/\.(jpg|jpeg|png|webp|gif|heic|heif)$/.test(withoutQuery)) {
      return true;
    }
  }

  return false;
}

/**
 * Formats conversation list preview text so raw Supabase Storage URLs never leak into the UI.
 */
export function formatChatPreview(
  lastMessage: string | null | undefined,
  lastMessageSenderId?: string | null,
  currentUserId?: string | null
): string {
  const text = (lastMessage || "").trim();
  if (!text) return "No messages yet.";

  if (isChatImageMessage(text)) {
    if (lastMessageSenderId && currentUserId && lastMessageSenderId === currentUserId) {
      return "📷 You sent an image";
    }
    return "📷 Sent you an image";
  }

  return text;
}
