-- ============================================================================
-- DomicCare Phase 6 — Release OAuth Identities for Self-Deleted Accounts
-- Eliminates "User is banned" errors on re-login and allows clean re-signup
-- while preserving anonymized profiles & historical booking/payout audit integrity.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.release_deleted_auth_identities(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Safety guard: ONLY operate on accounts explicitly marked self-deleted in public.profiles
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = p_user_id
      AND (is_deleted = true OR account_status = 'deleted')
  ) THEN
    RAISE EXCEPTION 'Target user is not marked as deleted.';
  END IF;

  -- Unlink all OAuth/email identities (frees Google sub so user can sign up fresh)
  DELETE FROM auth.identities WHERE user_id = p_user_id;

  -- Clear ban flag so Supabase GoTrue never returns "User is banned" for this tombstoned row
  -- (Account remains permanently locked because email is anonymized & password is randomized)
  UPDATE auth.users
  SET banned_until = NULL,
      updated_at = NOW()
  WHERE id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.release_deleted_auth_identities(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_deleted_auth_identities(uuid) TO service_role;

-- One-time idempotent cleanup for any ALREADY self-deleted accounts currently stuck as "banned"
DELETE FROM auth.identities
WHERE user_id IN (
  SELECT id FROM public.profiles WHERE is_deleted = true OR account_status = 'deleted'
);

UPDATE auth.users
SET banned_until = NULL,
    updated_at = NOW()
WHERE id IN (
  SELECT id FROM public.profiles WHERE is_deleted = true OR account_status = 'deleted'
);
