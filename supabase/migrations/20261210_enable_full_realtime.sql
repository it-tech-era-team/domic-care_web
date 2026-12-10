-- ============================================================================
-- DomiCare Full Realtime Publication Migration
-- Idempotently enables Supabase Realtime (postgres_changes) on all core tables
-- so bookings, ratings/reviews, wallet/payments, messages, notifications, and
-- admin dashboards update live across every portal without page refreshes.
-- ============================================================================

DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'bookings',
    'notifications',
    'messages',
    'conversations',
    'reviews',
    'caregiver_profiles',
    'caregiver_documents',
    'caregiver_earnings',
    'stripe_transfers',
    'stripe_payouts',
    'caregiver_wallet_transactions',
    'profiles',
    'admin_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END IF;
  END LOOP;
END $$;
