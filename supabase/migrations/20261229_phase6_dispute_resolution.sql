-- ============================================================================
-- DomicCare Phase 6 — Reported Issues & Admin Dispute Resolution Audit Columns
-- Idempotent, additive, 100% backward-compatible Postgres migration
-- ============================================================================

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS dispute_resolved_at timestamptz,
  ADD COLUMN IF NOT EXISTS dispute_resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS dispute_resolution_action text,
  ADD COLUMN IF NOT EXISTS dispute_resolution_note text NOT NULL DEFAULT '';

-- Partial index for fast Admin "Reported Issues" queue lookups (only disputed / pending-review rows)
CREATE INDEX IF NOT EXISTS idx_bookings_admin_reported_issues
  ON public.bookings (updated_at DESC)
  WHERE payment_status = 'disputed'
     OR family_dispute_reason IS NOT NULL
     OR penalty_status IN ('pending_review', 'applied');
