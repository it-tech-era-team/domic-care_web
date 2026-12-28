-- ============================================================================
-- DomicCare Phase 5 — Client Enhancements Database Migration
-- Covers:
--   1. Reusable Care Recipient Profiles (public.care_recipients)
--   2. Account Deletion Feedback Audit Log (public.account_deletion_feedback)
--   3. Forgot Password 6-Digit Email OTPs (public.password_reset_otps)
--   4. Visit Tracking (Check-In/Out, Handover Notes, Late Arrival) & Penalty
--      columns on public.bookings and public.caregiver_earnings
--   5. Admin-Configurable Penalty Policy (10% default, 15m late grace) in
--      public.platform_settings (wallet_policy)
-- 100% Idempotent & Backward-Compatible with existing Web & Mobile releases.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Care Recipient Profiles (Reusable per Family/Client account)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.care_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  relationship TEXT NOT NULL DEFAULT 'Family Member',
  age INTEGER CHECK (age IS NULL OR (age >= 0 AND age <= 130)),
  mobility_level TEXT NOT NULL DEFAULT 'independent'
    CHECK (mobility_level IN ('independent', 'assisted', 'wheelchair', 'bedridden')),
  medical_notes TEXT NOT NULL DEFAULT '',
  allergies TEXT NOT NULL DEFAULT '',
  emergency_contact_name TEXT NOT NULL DEFAULT '',
  emergency_contact_phone TEXT NOT NULL DEFAULT '',
  care_plan TEXT NOT NULL DEFAULT '',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_care_recipients_user_created
  ON public.care_recipients (user_id, created_at DESC);

ALTER TABLE public.care_recipients ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'care_recipients' AND policyname = 'care_recipients_select_own'
  ) THEN
    CREATE POLICY care_recipients_select_own
      ON public.care_recipients FOR SELECT
      TO authenticated
      USING ((SELECT auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'care_recipients' AND policyname = 'care_recipients_insert_own'
  ) THEN
    CREATE POLICY care_recipients_insert_own
      ON public.care_recipients FOR INSERT
      TO authenticated
      WITH CHECK ((SELECT auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'care_recipients' AND policyname = 'care_recipients_update_own'
  ) THEN
    CREATE POLICY care_recipients_update_own
      ON public.care_recipients FOR UPDATE
      TO authenticated
      USING ((SELECT auth.uid()) = user_id)
      WITH CHECK ((SELECT auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'care_recipients' AND policyname = 'care_recipients_delete_own'
  ) THEN
    CREATE POLICY care_recipients_delete_own
      ON public.care_recipients FOR DELETE
      TO authenticated
      USING ((SELECT auth.uid()) = user_id);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Account Deletion Feedback (Non-PII Exit Survey Audit Log)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.account_deletion_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  reasons TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  other_reason TEXT NOT NULL DEFAULT '',
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_deletion_feedback_deleted_at
  ON public.account_deletion_feedback (deleted_at DESC);

-- Strictly accessed via backend service role; block direct client access
ALTER TABLE public.account_deletion_feedback ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 3. Password Reset 6-Digit Email OTPs (Hashed, Single-Use, 2m Resend Cooldown)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.password_reset_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  otp_hash TEXT NOT NULL,
  reset_token_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  resend_available_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_email_created
  ON public.password_reset_otps (LOWER(email), created_at DESC);

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_active_token
  ON public.password_reset_otps (reset_token_hash)
  WHERE reset_token_hash IS NOT NULL AND used_at IS NULL;

-- Strictly accessed via backend service role; block direct client access
ALTER TABLE public.password_reset_otps ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 4. Extend public.bookings for Care Recipient Snapshot, Visit Tracking & Penalty
-- ----------------------------------------------------------------------------
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS care_recipient_id UUID REFERENCES public.care_recipients(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS care_recipient_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS visit_status TEXT NOT NULL DEFAULT 'scheduled',
  ADD COLUMN IF NOT EXISTS en_route_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checked_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS visit_notes TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS late_minutes INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS family_thumbs_rating TEXT,
  ADD COLUMN IF NOT EXISTS penalty_bps INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS penalty_amount_cents BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS penalty_reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS penalty_status TEXT NOT NULL DEFAULT 'none';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_visit_status_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_visit_status_check
      CHECK (visit_status IN ('scheduled', 'en_route', 'checked_in', 'checked_out'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_late_minutes_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_late_minutes_check
      CHECK (late_minutes >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_family_thumbs_rating_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_family_thumbs_rating_check
      CHECK (family_thumbs_rating IS NULL OR family_thumbs_rating IN ('like', 'dislike'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_penalty_bps_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_penalty_bps_check
      CHECK (penalty_bps >= 0 AND penalty_bps <= 10000);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_penalty_amount_cents_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_penalty_amount_cents_check
      CHECK (penalty_amount_cents >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_penalty_status_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_penalty_status_check
      CHECK (penalty_status IN ('none', 'pending_review', 'applied', 'waived'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_bookings_care_recipient_id
  ON public.bookings (care_recipient_id)
  WHERE care_recipient_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_penalty_status
  ON public.bookings (penalty_status)
  WHERE penalty_status <> 'none';

-- ----------------------------------------------------------------------------
-- 5. Extend public.caregiver_earnings for Penalty Accounting
-- ----------------------------------------------------------------------------
ALTER TABLE public.caregiver_earnings
  ADD COLUMN IF NOT EXISTS penalty_amount_cents BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS penalty_reason TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'caregiver_earnings_penalty_cents_check'
  ) THEN
    ALTER TABLE public.caregiver_earnings
      ADD CONSTRAINT caregiver_earnings_penalty_cents_check
      CHECK (penalty_amount_cents >= 0);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6. Merge Configurable Penalty Defaults into platform_settings (wallet_policy)
--    penalty_bps = 1000 (10%), late_grace_minutes = 15
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'platform_settings'
  ) THEN
    UPDATE public.platform_settings
    SET value = value || jsonb_build_object(
          'penalty_bps', COALESCE((value->>'penalty_bps')::int, 1000),
          'late_grace_minutes', COALESCE((value->>'late_grace_minutes')::int, 15)
        ),
        updated_at = NOW()
    WHERE key = 'wallet_policy';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 7. Enable Supabase Realtime on public.care_recipients (Idempotent)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'care_recipients'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.care_recipients;
  END IF;
END $$;
