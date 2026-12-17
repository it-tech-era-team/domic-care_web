import test from "node:test";
import assert from "node:assert/strict";
import { calculatePricing } from "../lib/currency.ts";
import { calculateBookingSplitCents } from "../lib/stripe.ts";
import {
  VALID_DB_BOOKING_STATUSES,
  COMMITTED_BOOKING_STATUSES,
  hasTimeRangeOverlap,
  findOverlappingBooking,
  isChatImageMessage,
  formatChatPreview,
} from "../lib/booking-helpers.ts";

test("calculatePricing: family pays exact hours * hourlyRate (0% fee on family), 12% deducted from caregiver", () => {
  const oneHour = calculatePricing(1, 25);
  assert.equal(oneHour.totalAmount, 25);
  assert.equal(oneHour.platformFee, 3);
  assert.equal(oneHour.caregiverPayout, 22);

  const threeHours = calculatePricing(3, 25);
  assert.equal(threeHours.totalAmount, 75);
  assert.equal(threeHours.platformFee, 9);
  assert.equal(threeHours.caregiverPayout, 66);
});

test("calculateBookingSplitCents: deducts 12% commission and Stripe fee from €25 gross on caregiver side", () => {
  const split = calculateBookingSplitCents(2500, 98, "caregiver_bears");
  assert.equal(split.grossAmountCents, 2500);
  assert.equal(split.platformFeeCents, 300);
  assert.equal(split.stripeFeeCents, 98);
  assert.equal(split.caregiverNetCents, 2102);
});

test("hasTimeRangeOverlap: detects overlapping slots and permits back-to-back touching slots", () => {
  // Exact same slot: 19:00 - 22:00
  assert.equal(
    hasTimeRangeOverlap(
      "2026-12-17T19:00:00.000Z",
      "2026-12-17T22:00:00.000Z",
      "2026-12-17T19:00:00.000Z",
      "2026-12-17T22:00:00.000Z"
    ),
    true
  );

  // Partial overlap: 19:00 - 22:00 vs 21:00 - 23:00
  assert.equal(
    hasTimeRangeOverlap(
      "2026-12-17T19:00:00.000Z",
      "2026-12-17T22:00:00.000Z",
      "2026-12-17T21:00:00.000Z",
      "2026-12-17T23:00:00.000Z"
    ),
    true
  );

  // Contained overlap: 19:00 - 22:00 vs 20:00 - 21:00
  assert.equal(
    hasTimeRangeOverlap(
      "2026-12-17T19:00:00.000Z",
      "2026-12-17T22:00:00.000Z",
      "2026-12-17T20:00:00.000Z",
      "2026-12-17T21:00:00.000Z"
    ),
    true
  );

  // Back-to-back touching slots: 19:00 - 20:00 and 20:00 - 21:00 (ALLOWED)
  assert.equal(
    hasTimeRangeOverlap(
      "2026-12-17T19:00:00.000Z",
      "2026-12-17T20:00:00.000Z",
      "2026-12-17T20:00:00.000Z",
      "2026-12-17T21:00:00.000Z"
    ),
    false
  );

  // Different day same hours (ALLOWED)
  assert.equal(
    hasTimeRangeOverlap(
      "2026-12-17T19:00:00.000Z",
      "2026-12-17T22:00:00.000Z",
      "2026-12-18T19:00:00.000Z",
      "2026-12-18T22:00:00.000Z"
    ),
    false
  );
});

test("findOverlappingBooking: blocks overlapping committed bookings and ignores cancelled/rejected/pending/self", () => {
  const candidate = {
    id: "booking-2",
    start_date: "2026-12-17T19:00:00.000Z",
    end_date: "2026-12-17T22:00:00.000Z",
  };

  // Non-committed statuses do not block
  const ignored = findOverlappingBooking(candidate, [
    { id: "booking-2", start_date: candidate.start_date, end_date: candidate.end_date, status: "awaiting_payment" },
    { id: "b-cancelled", start_date: candidate.start_date, end_date: candidate.end_date, status: "cancelled" },
    { id: "b-rejected", start_date: candidate.start_date, end_date: candidate.end_date, status: "rejected" },
    { id: "b-pending", start_date: candidate.start_date, end_date: candidate.end_date, status: "pending" },
    { id: "b-completed", start_date: candidate.start_date, end_date: candidate.end_date, status: "completed" },
  ]);
  assert.equal(ignored, null);

  // Committed awaiting_payment / accepted / in_progress blocks
  const conflict = findOverlappingBooking(candidate, [
    { id: "booking-1", start_date: "2026-12-17T20:00:00.000Z", end_date: "2026-12-17T23:00:00.000Z", status: "awaiting_payment" },
  ]);
  assert.equal(conflict?.id, "booking-1");

  // Full 2-pending-requests workflow:
  // 1) Both pending -> accepting first succeeds (null conflict)
  const req1 = { id: "req-1", start_date: "2026-12-18T10:00:00.000Z", end_date: "2026-12-18T12:00:00.000Z", status: "pending" };
  const req2 = { id: "req-2", start_date: "2026-12-18T10:00:00.000Z", end_date: "2026-12-18T12:00:00.000Z", status: "pending" };
  assert.equal(findOverlappingBooking(req1, [req1, req2]), null);
  assert.equal(findOverlappingBooking(req2, [req1, req2]), null);

  // 2) Once req1 is accepted (awaiting_payment), req2 is blocked
  const req1Accepted = { ...req1, status: "awaiting_payment" };
  assert.equal(findOverlappingBooking(req2, [req1Accepted, req2])?.id, "req-1");

  // 3) Once unpaid req1 is cancelled/released, req2 can be accepted again
  const req1Cancelled = { ...req1, status: "cancelled" };
  assert.equal(findOverlappingBooking(req2, [req1Cancelled, req2]), null);

  // 4) Empty/null status is ignored safely; normalized uppercase status is caught
  assert.equal(findOverlappingBooking(req2, [{ ...req1, status: null }]), null);
  assert.equal(findOverlappingBooking(req2, [{ ...req1, status: " AWAITING_PAYMENT " }])?.id, "req-1");

  // 5) Every committed status sent to Postgres MUST be a valid booking_status enum value
  const validSet = new Set<string>(VALID_DB_BOOKING_STATUSES);
  for (const s of COMMITTED_BOOKING_STATUSES) {
    assert.equal(validSet.has(s), true, `Invalid Postgres booking_status enum value: ${s}`);
  }
});

test("isChatImageMessage & formatChatPreview: replaces Supabase Storage URLs and base64 images cleanly", () => {
  const supaUrl =
    "https://dpwbdevzssxprdaedggk.supabase.co/storage/v1/object/public/chat-attachments/user1/photo_123.jpg";
  assert.equal(isChatImageMessage(supaUrl), true);
  assert.equal(isChatImageMessage("data:image/png;base64,iVBORw0KGgo="), true);
  assert.equal(isChatImageMessage("https://cdn.example.com/pic.webp?token=xyz"), true);
  assert.equal(isChatImageMessage("Hello, see you at 7pm"), false);
  assert.equal(isChatImageMessage(""), false);

  assert.equal(formatChatPreview(supaUrl, "other-user", "me-user"), "📷 Sent you an image");
  assert.equal(formatChatPreview(supaUrl, "me-user", "me-user"), "📷 You sent an image");
  assert.equal(formatChatPreview("Hello there", "other-user", "me-user"), "Hello there");
  assert.equal(formatChatPreview("", "other-user", "me-user"), "No messages yet.");
});
