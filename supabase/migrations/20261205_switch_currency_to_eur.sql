-- ============================================================================
-- DomiCare Currency Switch: USD ($) -> EUR (€)
-- Sets column defaults, platform_settings policy, and existing rows to EUR/eur.
-- ============================================================================

ALTER TABLE public.bookings
  ALTER COLUMN currency SET DEFAULT 'EUR';

ALTER TABLE public.caregiver_stripe_accounts
  ALTER COLUMN default_currency SET DEFAULT 'eur';

ALTER TABLE public.caregiver_wallets
  ALTER COLUMN currency SET DEFAULT 'eur';

ALTER TABLE public.wallet_ledger_entries
  ALTER COLUMN currency SET DEFAULT 'eur';

ALTER TABLE public.payout_records
  ALTER COLUMN currency SET DEFAULT 'eur';

UPDATE public.bookings
SET currency = 'EUR'
WHERE UPPER(COALESCE(currency, 'USD')) = 'USD';

UPDATE public.caregiver_stripe_accounts
SET default_currency = 'eur'
WHERE LOWER(COALESCE(default_currency, 'usd')) = 'usd';

UPDATE public.caregiver_wallets
SET currency = 'eur'
WHERE LOWER(COALESCE(currency, 'usd')) = 'usd';

UPDATE public.wallet_ledger_entries
SET currency = 'eur'
WHERE LOWER(COALESCE(currency, 'usd')) = 'usd';

UPDATE public.payout_records
SET currency = 'eur'
WHERE LOWER(COALESCE(currency, 'usd')) = 'usd';

UPDATE public.platform_settings
SET value = jsonb_set(value, '{currency}', '"eur"'::jsonb, true),
    updated_at = NOW()
WHERE key = 'wallet_policy';
