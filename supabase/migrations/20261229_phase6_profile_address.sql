-- ============================================================================
-- DomicCare Phase 6 — Family / User Profile Primary Care Address Column
-- Idempotent, additive, 100% backward-compatible Postgres migration
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS address text NOT NULL DEFAULT '';
