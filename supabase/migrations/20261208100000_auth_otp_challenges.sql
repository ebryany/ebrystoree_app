-- Two-channel registration OTP challenges (Email SMTP & WhatsApp OpenWA)
-- Security by Design:
-- 1. Never stores plaintext OTP code or user password; only salted SHA-256/HMAC hash.
-- 2. Strict fail-closed RLS: zero access for anon/authenticated; service_role only.
-- 3. Partial indexes keep active lookups and expiry cleanup O(log n).

CREATE TABLE IF NOT EXISTS public.auth_otp_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose text NOT NULL CHECK (purpose IN ('register')),
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  destination text NOT NULL CHECK (length(destination) BETWEEN 3 AND 180),
  code_salt text NOT NULL CHECK (length(code_salt) >= 16),
  code_hash text NOT NULL CHECK (length(code_hash) >= 32),
  full_name text NOT NULL CHECK (length(full_name) BETWEEN 2 AND 120),
  secondary_email text NULL CHECK (secondary_email IS NULL OR length(secondary_email) BETWEEN 3 AND 180),
  ip_address text NULL,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz NULL,
  revoked_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.auth_otp_challenges IS
  'Tantangan verifikasi OTP 6 digit untuk pendaftaran akun via Email SMTP atau WhatsApp Gateway (hanya service_role, tanpa plaintext OTP atau password).';

CREATE INDEX IF NOT EXISTS idx_auth_otp_challenges_active_dest
  ON public.auth_otp_challenges (channel, destination, created_at DESC)
  WHERE consumed_at IS NULL AND revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_auth_otp_challenges_expires_at
  ON public.auth_otp_challenges (expires_at)
  WHERE consumed_at IS NULL AND revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_phone_lookup
  ON public.profiles (phone)
  WHERE phone IS NOT NULL;

ALTER TABLE public.auth_otp_challenges ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.auth_otp_challenges FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.auth_otp_challenges TO service_role;

CREATE OR REPLACE FUNCTION public.cleanup_expired_auth_otp_challenges()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer := 0;
BEGIN
  DELETE FROM public.auth_otp_challenges
  WHERE expires_at < now() - interval '24 hours'
     OR (consumed_at IS NOT NULL AND consumed_at < now() - interval '24 hours')
     OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '24 hours');
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_auth_otp_challenges() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_auth_otp_challenges() TO service_role;
