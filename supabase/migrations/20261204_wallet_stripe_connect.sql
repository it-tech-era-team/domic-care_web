-- ============================================================================
-- DomiCare Wallet & Stripe Connect Marketplace Payment System (Phase 1)
-- Currency: 100% USD (integer minor units / BIGINT cents)
-- Geography: Global (no country restriction)
-- Policy: 12% platform commission; caregiver bears Stripe processing fees
-- ============================================================================

-- 1. Extend booking_status enum with awaiting_family_approval
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'booking_status') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_enum
      WHERE enumtypid = 'public.booking_status'::regtype
        AND enumlabel = 'awaiting_family_approval'
    ) THEN
      ALTER TYPE public.booking_status ADD VALUE 'awaiting_family_approval';
    END IF;
  END IF;
END $$;

-- 2. Extend bookings table for family completion approval & Stripe fee tracking
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS completion_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS family_approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS family_approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS family_dispute_reason TEXT,
  ADD COLUMN IF NOT EXISTS stripe_fee DECIMAL(10, 2) DEFAULT 0;

-- Ensure currency defaults to USD on bookings
ALTER TABLE public.bookings ALTER COLUMN currency SET DEFAULT 'USD';

-- 3. Platform Financial Settings (configurable by Admin)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

INSERT INTO public.platform_settings (key, value)
VALUES (
  'wallet_policy',
  jsonb_build_object(
    'platform_fee_bps', 1200,
    'stripe_fee_policy', 'caregiver_bears',
    'minimum_payout_cents', 5000,
    'payout_schedule', 'daily',
    'currency', 'usd'
  )
)
ON CONFLICT (key) DO NOTHING;

-- 4. Caregiver Stripe Connected Accounts (no raw bank/IBAN credentials stored)
CREATE TABLE IF NOT EXISTS public.caregiver_stripe_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  caregiver_id UUID NOT NULL UNIQUE REFERENCES public.caregiver_profiles(id) ON DELETE CASCADE,
  stripe_account_id TEXT NOT NULL UNIQUE,
  account_type TEXT NOT NULL DEFAULT 'express',
  country TEXT,
  default_currency TEXT NOT NULL DEFAULT 'usd',
  onboarding_status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (onboarding_status IN (
      'not_started',
      'onboarding_pending',
      'verification_pending',
      'action_required',
      'verified',
      'restricted',
      'disabled'
    )),
  charges_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  payouts_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  details_submitted BOOLEAN NOT NULL DEFAULT FALSE,
  requirements_currently_due JSONB NOT NULL DEFAULT '[]'::jsonb,
  requirements_eventually_due JSONB NOT NULL DEFAULT '[]'::jsonb,
  disabled_reason TEXT,
  payout_schedule_interval TEXT NOT NULL DEFAULT 'daily',
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_caregiver_stripe_accounts_caregiver
  ON public.caregiver_stripe_accounts(caregiver_id);
CREATE INDEX IF NOT EXISTS idx_caregiver_stripe_accounts_stripe_id
  ON public.caregiver_stripe_accounts(stripe_account_id);
CREATE INDEX IF NOT EXISTS idx_caregiver_stripe_accounts_status
  ON public.caregiver_stripe_accounts(onboarding_status);

-- 5. Caregiver Earnings (one authoritative record per paid booking, integer cents)
CREATE TABLE IF NOT EXISTS public.caregiver_earnings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  caregiver_id UUID NOT NULL REFERENCES public.caregiver_profiles(id) ON DELETE CASCADE,
  currency TEXT NOT NULL DEFAULT 'usd',
  gross_amount_cents BIGINT NOT NULL CHECK (gross_amount_cents >= 0),
  platform_fee_cents BIGINT NOT NULL CHECK (platform_fee_cents >= 0),
  stripe_fee_cents BIGINT NOT NULL DEFAULT 0 CHECK (stripe_fee_cents >= 0),
  fee_bearer TEXT NOT NULL DEFAULT 'caregiver' CHECK (fee_bearer IN ('caregiver', 'platform')),
  net_amount_cents BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN (
      'pending',
      'eligible',
      'processing',
      'transferred',
      'paid_out',
      'refunded',
      'disputed'
    )),
  payment_intent_id TEXT,
  charge_id TEXT,
  balance_transaction_id TEXT,
  transfer_id TEXT,
  receipt_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_caregiver_earnings_caregiver
  ON public.caregiver_earnings(caregiver_id);
CREATE INDEX IF NOT EXISTS idx_caregiver_earnings_booking
  ON public.caregiver_earnings(booking_id);
CREATE INDEX IF NOT EXISTS idx_caregiver_earnings_status
  ON public.caregiver_earnings(status);
CREATE INDEX IF NOT EXISTS idx_caregiver_earnings_created_at
  ON public.caregiver_earnings(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_caregiver_earnings_pi
  ON public.caregiver_earnings(payment_intent_id);

-- 6. Stripe Transfers
CREATE TABLE IF NOT EXISTS public.stripe_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  caregiver_id UUID NOT NULL REFERENCES public.caregiver_profiles(id) ON DELETE CASCADE,
  stripe_transfer_id TEXT NOT NULL UNIQUE,
  source_charge_id TEXT,
  transfer_group TEXT,
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  reversed_amount_cents BIGINT NOT NULL DEFAULT 0 CHECK (reversed_amount_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'usd',
  status TEXT NOT NULL DEFAULT 'created'
    CHECK (status IN ('pending', 'created', 'reversed', 'failed')),
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_stripe_transfers_booking_active
  ON public.stripe_transfers(booking_id)
  WHERE status IN ('pending', 'created');
CREATE INDEX IF NOT EXISTS idx_stripe_transfers_caregiver
  ON public.stripe_transfers(caregiver_id);
CREATE INDEX IF NOT EXISTS idx_stripe_transfers_status
  ON public.stripe_transfers(status);

-- 7. Stripe Payouts (Bank Settlements from Connected Account)
CREATE TABLE IF NOT EXISTS public.stripe_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  caregiver_id UUID NOT NULL REFERENCES public.caregiver_profiles(id) ON DELETE CASCADE,
  stripe_account_id TEXT NOT NULL,
  stripe_payout_id TEXT NOT NULL UNIQUE,
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'usd',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_transit', 'paid', 'failed', 'canceled')),
  method TEXT DEFAULT 'standard',
  arrival_date TIMESTAMPTZ,
  destination_summary TEXT,
  failure_code TEXT,
  failure_message TEXT,
  friendly_failure_message TEXT,
  is_retryable BOOLEAN NOT NULL DEFAULT FALSE,
  retry_of_payout_id UUID REFERENCES public.stripe_payouts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stripe_payouts_caregiver
  ON public.stripe_payouts(caregiver_id);
CREATE INDEX IF NOT EXISTS idx_stripe_payouts_status
  ON public.stripe_payouts(status);
CREATE INDEX IF NOT EXISTS idx_stripe_payouts_created_at
  ON public.stripe_payouts(created_at DESC);

-- 8. Append-Only Caregiver Wallet Transactions Ledger
CREATE TABLE IF NOT EXISTS public.caregiver_wallet_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  caregiver_id UUID NOT NULL REFERENCES public.caregiver_profiles(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
  earning_id UUID REFERENCES public.caregiver_earnings(id) ON DELETE SET NULL,
  transfer_id UUID REFERENCES public.stripe_transfers(id) ON DELETE SET NULL,
  payout_id UUID REFERENCES public.stripe_payouts(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK (type IN (
    'earning',
    'platform_fee',
    'stripe_fee',
    'transfer',
    'payout',
    'payout_failure_reversal',
    'refund',
    'dispute',
    'adjustment'
  )),
  direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'usd',
  status TEXT NOT NULL DEFAULT 'completed'
    CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'reversed')),
  stripe_reference_id TEXT,
  description TEXT NOT NULL,
  failure_code TEXT,
  failure_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_txns_caregiver_created
  ON public.caregiver_wallet_transactions(caregiver_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_txns_booking
  ON public.caregiver_wallet_transactions(booking_id);
CREATE INDEX IF NOT EXISTS idx_wallet_txns_type_status
  ON public.caregiver_wallet_transactions(type, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_txns_unique_stripe_type
  ON public.caregiver_wallet_transactions(stripe_reference_id, type)
  WHERE stripe_reference_id IS NOT NULL;

-- 9. Stripe Webhook Events (Idempotency & Audit Trail)
CREATE TABLE IF NOT EXISTS public.stripe_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stripe_event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  account_id TEXT,
  processing_status TEXT NOT NULL DEFAULT 'received'
    CHECK (processing_status IN ('received', 'processed', 'failed', 'ignored')),
  error_message TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_stripe_webhook_events_type
  ON public.stripe_webhook_events(event_type);
CREATE INDEX IF NOT EXISTS idx_stripe_webhook_events_status
  ON public.stripe_webhook_events(processing_status);

-- 10. Atomic RPC: Server-Computed Caregiver Wallet Summary (in USD cents)
CREATE OR REPLACE FUNCTION public.get_caregiver_wallet_summary(p_caregiver_id UUID)
RETURNS TABLE (
  total_earnings_cents BIGINT,
  available_balance_cents BIGINT,
  pending_earnings_cents BIGINT,
  processing_earnings_cents BIGINT,
  total_withdrawals_cents BIGINT,
  platform_fees_deducted_cents BIGINT,
  stripe_fees_deducted_cents BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_earnings BIGINT := 0;
  v_pending_earnings BIGINT := 0;
  v_processing_earnings BIGINT := 0;
  v_transferred_total BIGINT := 0;
  v_paid_out_total BIGINT := 0;
  v_in_flight_payouts BIGINT := 0;
  v_platform_fees BIGINT := 0;
  v_stripe_fees BIGINT := 0;
BEGIN
  SELECT
    COALESCE(SUM(CASE WHEN status NOT IN ('refunded', 'disputed') THEN net_amount_cents ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status IN ('pending', 'eligible') THEN net_amount_cents ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status = 'processing' THEN net_amount_cents ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status NOT IN ('refunded', 'disputed') THEN platform_fee_cents ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status NOT IN ('refunded', 'disputed') THEN stripe_fee_cents ELSE 0 END), 0)
  INTO v_total_earnings, v_pending_earnings, v_processing_earnings, v_platform_fees, v_stripe_fees
  FROM public.caregiver_earnings
  WHERE caregiver_id = p_caregiver_id;

  SELECT COALESCE(SUM(amount_cents - reversed_amount_cents), 0)
  INTO v_transferred_total
  FROM public.stripe_transfers
  WHERE caregiver_id = p_caregiver_id
    AND status = 'created';

  SELECT
    COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_cents ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status IN ('pending', 'in_transit') THEN amount_cents ELSE 0 END), 0)
  INTO v_paid_out_total, v_in_flight_payouts
  FROM public.stripe_payouts
  WHERE caregiver_id = p_caregiver_id;

  RETURN QUERY SELECT
    v_total_earnings,
    GREATEST(0::BIGINT, v_transferred_total - v_paid_out_total - v_in_flight_payouts),
    v_pending_earnings,
    v_processing_earnings + v_in_flight_payouts,
    v_paid_out_total,
    v_platform_fees,
    v_stripe_fees;
END;
$$;

-- 11. Atomic RPC: Record Stripe Webhook Event if New
CREATE OR REPLACE FUNCTION public.record_stripe_event_if_new(
  p_stripe_event_id TEXT,
  p_event_type TEXT,
  p_account_id TEXT DEFAULT NULL,
  p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted UUID;
BEGIN
  INSERT INTO public.stripe_webhook_events (stripe_event_id, event_type, account_id, payload)
  VALUES (p_stripe_event_id, p_event_type, p_account_id, COALESCE(p_payload, '{}'::jsonb))
  ON CONFLICT (stripe_event_id) DO NOTHING
  RETURNING id INTO v_inserted;

  RETURN v_inserted IS NOT NULL;
END;
$$;

-- 12. Row Level Security (RLS)
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caregiver_stripe_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caregiver_earnings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stripe_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stripe_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caregiver_wallet_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stripe_webhook_events ENABLE ROW LEVEL SECURITY;

-- Caregivers can read only their own financial records; admins can read all
CREATE POLICY "Caregivers read own stripe account"
  ON public.caregiver_stripe_accounts FOR SELECT
  USING (auth.uid() = caregiver_id OR EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  ));

CREATE POLICY "Caregivers read own earnings"
  ON public.caregiver_earnings FOR SELECT
  USING (auth.uid() = caregiver_id OR EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  ));

CREATE POLICY "Caregivers read own transfers"
  ON public.stripe_transfers FOR SELECT
  USING (auth.uid() = caregiver_id OR EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  ));

CREATE POLICY "Caregivers read own payouts"
  ON public.stripe_payouts FOR SELECT
  USING (auth.uid() = caregiver_id OR EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  ));

CREATE POLICY "Caregivers read own wallet txns"
  ON public.caregiver_wallet_transactions FOR SELECT
  USING (auth.uid() = caregiver_id OR EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  ));

CREATE POLICY "Admins read platform settings"
  ON public.platform_settings FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  ));

CREATE POLICY "Admins read webhook events"
  ON public.stripe_webhook_events FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  ));
