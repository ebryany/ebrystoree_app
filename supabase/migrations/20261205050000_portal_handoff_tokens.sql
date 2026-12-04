-- ============================================================================
-- EBRYSTORE ISOLATED PORTAL SUBDOMAIN HANDOFF TOKENS (ZERO-LEAK SSO)
--
-- Menyimpan kode handoff sekali-pakai berumur 30 detik (hash SHA-256 + ciphertext
-- AES-256-GCM) agar perpindahan antar-subdomain portal internal:
--   - dash-sysadmin.ebrystore.my.id     (Admin Cockpit & Social Admin)
--   - studio-sys.ebrystore.my.id        (Studio Promosi & Pertumbuhan)
--   - syssecurity-system.ebrystore.my.id (Security Monitoring SOC)
-- berlangsung mulus tanpa menaruh cookie wildcard di `.ebrystore.my.id` (mencegah
-- kebocoran cookie sesi ke domain apex Lovable `ebrystore.my.id`).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.portal_handoff_tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  portal_scope text NOT NULL CHECK (portal_scope IN ('admin', 'see')),
  target_host text NOT NULL,
  target_path text NOT NULL,
  ua_hash text NOT NULL,
  encrypted_session text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_portal_handoff_tokens_expires
  ON public.portal_handoff_tokens (expires_at);

ALTER TABLE public.portal_handoff_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.portal_handoff_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.portal_handoff_tokens TO service_role;
