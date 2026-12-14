-- ============================================================================
-- Phase 2: Caregiver Onboarding Fields & Normalized E.164 Phone Support
-- Idempotent migration adding Job Title, Languages Spoken, Service Location,
-- and Preferred Working Hours to public.caregiver_profiles.
-- ============================================================================

ALTER TABLE public.caregiver_profiles
  ADD COLUMN IF NOT EXISTS job_title TEXT DEFAULT 'Caregiver',
  ADD COLUMN IF NOT EXISTS languages_spoken TEXT[] DEFAULT ARRAY['English']::TEXT[],
  ADD COLUMN IF NOT EXISTS service_location TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS preferred_working_hours TEXT DEFAULT '';
