-- ============================================================================
-- EBRYSTORE SOC REAL-TIME CONTROLS & IP BLOCKLIST MIGRATION
--
-- Additive migration (tidak mengubah/menghapus tabel lama):
--   1. public.security_ip_blocks    : Daftar blokir IP aktif (sync ke src/server.ts & opsional Cloudflare)
--   2. public.security_soc_settings : Pengaturan DDoS radar, Honeypot, Telegram alert, HIBP, security.txt, lockdown
--
-- Keamanan:
--   - RLS aktif + default-deny untuk anon & authenticated (hanya service_role / server functions SOC)
--   - Tidak menyimpan secret (bot token & API key tetap wajib di environment server)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.security_ip_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address text NOT NULL UNIQUE,
  reason text NOT NULL DEFAULT 'Manual SOC block',
  source text NOT NULL DEFAULT 'soc_manual'
    CHECK (source IN ('soc_manual', 'honeypot_auto', 'ddos_auto')),
  blocked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  cloudflare_rule_id text,
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  hit_count integer NOT NULL DEFAULT 0,
  last_hit_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_security_ip_blocks_active
  ON public.security_ip_blocks (is_active, expires_at);

ALTER TABLE public.security_ip_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.security_ip_blocks FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.security_ip_blocks TO service_role;

CREATE TABLE IF NOT EXISTS public.security_soc_settings (
  id text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  ddos_rps_warn integer NOT NULL DEFAULT 25 CHECK (ddos_rps_warn BETWEEN 5 AND 5000),
  ddos_rps_critical integer NOT NULL DEFAULT 60 CHECK (ddos_rps_critical BETWEEN 10 AND 20000),
  ddos_ip_burst_10s integer NOT NULL DEFAULT 80 CHECK (ddos_ip_burst_10s BETWEEN 10 AND 5000),
  honeypot_enabled boolean NOT NULL DEFAULT true,
  honeypot_auto_block boolean NOT NULL DEFAULT false,
  freeze_registration boolean NOT NULL DEFAULT false,
  hibp_password_check_enabled boolean NOT NULL DEFAULT true,
  telegram_alerts_enabled boolean NOT NULL DEFAULT false,
  telegram_min_severity text NOT NULL DEFAULT 'HIGH'
    CHECK (telegram_min_severity IN ('MEDIUM', 'HIGH', 'CRITICAL')),
  telegram_chat_id text,
  security_txt_contact text NOT NULL DEFAULT 'mailto:security@ebrystore.my.id',
  security_txt_policy_url text NOT NULL DEFAULT 'https://app.ebrystore.my.id/kebijakan-privasi',
  security_txt_preferred_languages text NOT NULL DEFAULT 'id, en',
  security_txt_canonical text NOT NULL DEFAULT 'https://app.ebrystore.my.id/.well-known/security.txt',
  security_txt_expires_at timestamptz NOT NULL DEFAULT (now() + interval '180 days'),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.security_soc_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.security_soc_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.security_soc_settings TO service_role;

INSERT INTO public.security_soc_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- Publikasikan perubahan security_ip_blocks ke Supabase Realtime (aman bila sudah terdaftar)
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.security_ip_blocks;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;
