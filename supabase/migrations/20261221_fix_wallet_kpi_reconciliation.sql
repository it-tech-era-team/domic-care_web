-- ============================================================================
-- DomiCare Wallet KPI & Ledger Reconciliation Migration
-- Fixes:
--   1. get_caregiver_wallet_summary RPC derives effective earning status from
--      stripe_transfers & bookings so already-transferred/paid-out bookings
--      never show up in pending_earnings_cents.
--   2. Consistent exclusion of 'refunded' and 'disputed' across all sums.
--   3. One-time idempotent repair for caregiver_earnings stuck in 'pending'/'eligible'.
-- ============================================================================

-- 1. One-time repair: promote earnings that already have an active Stripe transfer
UPDATE public.caregiver_earnings ce
SET
  status = 'transferred',
  transfer_id = COALESCE(ce.transfer_id, st.stripe_transfer_id, b.transfer_id),
  updated_at = NOW()
FROM public.bookings b
LEFT JOIN public.stripe_transfers st
  ON st.booking_id = b.id
  AND st.status = 'created'
WHERE ce.booking_id = b.id
  AND ce.status IN ('pending', 'eligible')
  AND (
    st.stripe_transfer_id IS NOT NULL
    OR b.transfer_id IS NOT NULL
    OR b.payment_status = 'transferred'
  );

-- 2. One-time repair: promote 'transferred' earnings to 'paid_out' for caregivers
--    whose total paid payouts cover their total transferred amount.
WITH cg_totals AS (
  SELECT
    st.caregiver_id,
    COALESCE(SUM(st.amount_cents - st.reversed_amount_cents), 0) AS transferred_cents,
    COALESCE((
      SELECT SUM(sp.amount_cents)
      FROM public.stripe_payouts sp
      WHERE sp.caregiver_id = st.caregiver_id AND sp.status = 'paid'
    ), 0) AS paid_out_cents
  FROM public.stripe_transfers st
  WHERE st.status = 'created'
  GROUP BY st.caregiver_id
)
UPDATE public.caregiver_earnings ce
SET
  status = 'paid_out',
  updated_at = NOW()
FROM cg_totals ct
WHERE ce.caregiver_id = ct.caregiver_id
  AND ce.status = 'transferred'
  AND ct.transferred_cents > 0
  AND ct.paid_out_cents >= ct.transferred_cents;

-- 2b. One-time repair (Option A): recompute net_amount_cents strictly from
--     gross - platform_fee - caregiver-borne stripe_fee so KPIs reconcile to €0.00 variance.
UPDATE public.caregiver_earnings
SET
  net_amount_cents = CASE
    WHEN fee_bearer = 'platform' THEN GREATEST(0, gross_amount_cents - platform_fee_cents)
    ELSE GREATEST(0, gross_amount_cents - platform_fee_cents - stripe_fee_cents)
  END,
  updated_at = NOW()
WHERE net_amount_cents <> CASE
  WHEN fee_bearer = 'platform' THEN GREATEST(0, gross_amount_cents - platform_fee_cents)
  ELSE GREATEST(0, gross_amount_cents - platform_fee_cents - stripe_fee_cents)
END;

UPDATE public.bookings b
SET
  caregiver_payout = ROUND(ce.net_amount_cents::numeric / 100, 2),
  updated_at = NOW()
FROM public.caregiver_earnings ce
WHERE ce.booking_id = b.id
  AND COALESCE(b.caregiver_payout, 0) <> ROUND(ce.net_amount_cents::numeric / 100, 2);

-- 3. Replace get_caregiver_wallet_summary RPC with transfer-aware logic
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
  WITH effective_earnings AS (
    SELECT
      ce.net_amount_cents,
      ce.platform_fee_cents,
      ce.stripe_fee_cents,
      CASE
        WHEN ce.status IN ('refunded', 'disputed') THEN ce.status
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
    COALESCE(SUM(CASE WHEN effective_status NOT IN ('refunded', 'disputed') THEN net_amount_cents ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN effective_status IN ('pending', 'eligible') THEN net_amount_cents ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN effective_status = 'processing' THEN net_amount_cents ELSE 0 END), 0),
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
