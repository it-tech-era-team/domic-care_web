-- ============================================================================
-- DomicCare Phase 6 — Wallet & Penalty Payout Reconciliation
-- 1. Repairs existing applied-penalty caregiver_earnings & bookings.caregiver_payout
-- 2. Backfills missing penalty adjustment debit rows in caregiver_wallet_transactions
-- 3. Updates get_caregiver_wallet_summary RPC to reflect applied penalties
-- ============================================================================

-- 1. One-time idempotent repair: sync caregiver_earnings.net_amount_cents with applied penalties
UPDATE public.caregiver_earnings ce
SET
  penalty_amount_cents = GREATEST(0, COALESCE(b.penalty_amount_cents, ce.penalty_amount_cents, 0)),
  net_amount_cents = GREATEST(
    0,
    (CASE
      WHEN ce.fee_bearer = 'platform' THEN GREATEST(0, ce.gross_amount_cents - ce.platform_fee_cents)
      ELSE GREATEST(0, ce.gross_amount_cents - ce.platform_fee_cents - ce.stripe_fee_cents)
    END) - GREATEST(0, COALESCE(b.penalty_amount_cents, ce.penalty_amount_cents, 0))
  ),
  updated_at = NOW()
FROM public.bookings b
WHERE ce.booking_id = b.id
  AND b.penalty_status = 'applied';

-- 2. Sync bookings.caregiver_payout with post-penalty caregiver_earnings.net_amount_cents
UPDATE public.bookings b
SET
  caregiver_payout = ROUND(ce.net_amount_cents::numeric / 100, 2),
  updated_at = NOW()
FROM public.caregiver_earnings ce
WHERE ce.booking_id = b.id
  AND b.penalty_status = 'applied'
  AND COALESCE(b.caregiver_payout, 0) <> ROUND(ce.net_amount_cents::numeric / 100, 2);

-- 3. Backfill missing penalty debit ledger entries for already-applied penalties (idempotent)
INSERT INTO public.caregiver_wallet_transactions (
  caregiver_id,
  booking_id,
  earning_id,
  type,
  direction,
  amount_cents,
  currency,
  status,
  stripe_reference_id,
  description,
  metadata
)
SELECT
  b.caregiver_id,
  b.id,
  ce.id,
  'adjustment',
  'debit',
  GREATEST(0, COALESCE(b.penalty_amount_cents, 0)),
  COALESCE(ce.currency, 'eur'),
  'completed',
  'penalty_' || b.id::text,
  'Admin penalty (' || ROUND(COALESCE(b.penalty_bps, 0)::numeric / 100, 2)::text || '%) applied on booking #' || LEFT(b.id::text, 8),
  jsonb_build_object(
    'penalty_bps', COALESCE(b.penalty_bps, 0),
    'penalty_reason', COALESCE(b.penalty_reason, '')
  )
FROM public.bookings b
LEFT JOIN public.caregiver_earnings ce ON ce.booking_id = b.id
WHERE b.penalty_status = 'applied'
  AND COALESCE(b.penalty_amount_cents, 0) > 0
  AND NOT EXISTS (
    SELECT 1
    FROM public.caregiver_wallet_transactions cwt
    WHERE cwt.stripe_reference_id = 'penalty_' || b.id::text
      AND cwt.type = 'adjustment'
  );

-- 4. Update get_caregiver_wallet_summary RPC to subtract applied penalties consistently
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
SET search_path = ''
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
  WITH effective_earnings AS (
    SELECT
      GREATEST(
        0::BIGINT,
        (CASE
          WHEN ce.fee_bearer = 'platform' THEN GREATEST(0::BIGINT, ce.gross_amount_cents - ce.platform_fee_cents)
          ELSE GREATEST(0::BIGINT, ce.gross_amount_cents - ce.platform_fee_cents - ce.stripe_fee_cents)
        END) - CASE
          WHEN b.penalty_status = 'applied' THEN GREATEST(0::BIGINT, COALESCE(b.penalty_amount_cents, ce.penalty_amount_cents, 0))
          ELSE 0::BIGINT
        END
      ) AS reconciled_net_cents,
      ce.platform_fee_cents,
      ce.stripe_fee_cents,
      CASE
        WHEN ce.status IN ('refunded', 'disputed') OR b.payment_status IN ('refunded', 'disputed') THEN COALESCE(NULLIF(b.payment_status, 'paid'), ce.status)
        WHEN ce.status = 'paid_out' THEN 'paid_out'
        WHEN ce.transfer_id IS NOT NULL
          OR b.transfer_id IS NOT NULL
          OR b.payment_status = 'transferred'
          OR EXISTS (
            SELECT 1 FROM public.stripe_transfers st
            WHERE st.booking_id = ce.booking_id AND st.status = 'created'
          ) THEN 'transferred'
        WHEN ce.status = 'processing' THEN 'processing'
        WHEN b.status = 'completed' OR b.family_approved_at IS NOT NULL THEN 'eligible'
        ELSE 'pending'
      END AS effective_status
    FROM public.caregiver_earnings ce
    LEFT JOIN public.bookings b ON b.id = ce.booking_id
    WHERE ce.caregiver_id = p_caregiver_id
  )
  SELECT
    COALESCE(SUM(CASE WHEN effective_status NOT IN ('refunded', 'disputed') THEN reconciled_net_cents ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN effective_status IN ('pending', 'eligible') THEN reconciled_net_cents ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN effective_status = 'processing' THEN reconciled_net_cents ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN effective_status NOT IN ('refunded', 'disputed') THEN platform_fee_cents ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN effective_status NOT IN ('refunded', 'disputed') THEN stripe_fee_cents ELSE 0 END), 0)
  INTO v_total_earnings, v_pending_earnings, v_processing_earnings, v_platform_fees, v_stripe_fees
  FROM effective_earnings;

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
