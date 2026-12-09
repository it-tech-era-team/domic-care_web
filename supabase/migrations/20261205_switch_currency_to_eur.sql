-- ============================================================================
-- DomiCare Currency Switch: USD ($) -> EUR (€)
-- Sets column defaults, platform_settings policy, and existing rows to EUR/eur.
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'currency') THEN
    ALTER TABLE public.bookings ALTER COLUMN currency SET DEFAULT 'EUR';
    UPDATE public.bookings SET currency = 'EUR' WHERE UPPER(COALESCE(currency, 'USD')) = 'USD';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'caregiver_stripe_accounts' AND column_name = 'default_currency') THEN
    ALTER TABLE public.caregiver_stripe_accounts ALTER COLUMN default_currency SET DEFAULT 'eur';
    UPDATE public.caregiver_stripe_accounts SET default_currency = 'eur' WHERE LOWER(COALESCE(default_currency, 'usd')) = 'usd';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'caregiver_earnings' AND column_name = 'currency') THEN
    ALTER TABLE public.caregiver_earnings ALTER COLUMN currency SET DEFAULT 'eur';
    UPDATE public.caregiver_earnings SET currency = 'eur' WHERE LOWER(COALESCE(currency, 'usd')) = 'usd';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stripe_transfers' AND column_name = 'currency') THEN
    ALTER TABLE public.stripe_transfers ALTER COLUMN currency SET DEFAULT 'eur';
    UPDATE public.stripe_transfers SET currency = 'eur' WHERE LOWER(COALESCE(currency, 'usd')) = 'usd';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stripe_payouts' AND column_name = 'currency') THEN
    ALTER TABLE public.stripe_payouts ALTER COLUMN currency SET DEFAULT 'eur';
    UPDATE public.stripe_payouts SET currency = 'eur' WHERE LOWER(COALESCE(currency, 'usd')) = 'usd';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'caregiver_wallet_transactions' AND column_name = 'currency') THEN
    ALTER TABLE public.caregiver_wallet_transactions ALTER COLUMN currency SET DEFAULT 'eur';
    UPDATE public.caregiver_wallet_transactions SET currency = 'eur' WHERE LOWER(COALESCE(currency, 'usd')) = 'usd';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'platform_settings') THEN
    UPDATE public.platform_settings
    SET value = jsonb_set(value, '{currency}', '"eur"'::jsonb, true),
        updated_at = NOW()
    WHERE key = 'wallet_policy';
  END IF;
END $$;
