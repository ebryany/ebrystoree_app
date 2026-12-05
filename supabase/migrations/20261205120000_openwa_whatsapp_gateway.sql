-- ============================================================================
-- OPENWA WHATSAPP GATEWAY — KONFIGURASI PRIVAT, OUTBOX IDEMPOTEN & PREFERENSI
--
-- Prinsip keamanan:
--   1. Konfigurasi tersimpan di skema privat `wa_private` yang tidak dapat
--      dibaca langsung oleh role `anon` maupun `authenticated` lewat PostgREST.
--   2. Base URL & API key OpenWA tetap berada di env server VPS (zero SSRF).
--   3. Log pengiriman `public.wa_dispatch_log` idempoten (UNIQUE recipient +
--      event + entity), hanya menyimpan nomor ter-masking, dan TIDAK PERNAH
--      menyimpan plaintext password akun atau kode lisensi produk.
--   4. Kolom `activated_at` melindungi dari spam historis saat WA diaktifkan.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS wa_private;
REVOKE ALL ON SCHEMA wa_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA wa_private TO service_role;

CREATE TABLE IF NOT EXISTS wa_private.config (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  activated_at timestamptz NOT NULL DEFAULT now(),
  session_name text NOT NULL DEFAULT 'ebrystore-order'
    CHECK (session_name ~ '^[a-zA-Z0-9-]{3,50}$'),
  session_id text,
  send_on_order_paid boolean NOT NULL DEFAULT true,
  send_on_digital_ready boolean NOT NULL DEFAULT true,
  send_on_service_delivered boolean NOT NULL DEFAULT true,
  send_credentials_in_wa boolean NOT NULL DEFAULT true,
  template_order_paid text NOT NULL DEFAULT E'*Pembayaran Diterima - Ebrystore*\n\nHalo {{buyer_name}},\nPembayaran untuk pesanan *{{order_number}}* sudah kami terima.\n\nProduk: {{product_name}}\nTotal: {{total}}\n\n{{status_note}}\n\nPantau pesanan Anda di:\n{{order_url}}',
  template_digital_ready text NOT NULL DEFAULT E'*Produk Siap Diakses - Ebrystore*\n\nHalo {{buyer_name}},\nPesanan *{{order_number}}* untuk *{{product_name}}* sudah siap digunakan.\n\n{{delivery_content}}\n\nBuka detail & unduhan resmi di:\n{{order_url}}\n\nTerima kasih sudah berbelanja di Ebrystore.',
  template_service_delivered text NOT NULL DEFAULT E'*Hasil Jasa Sudah Dikirim - Ebrystore*\n\nHalo {{buyer_name}},\nSeller telah mengirim hasil pengerjaan untuk pesanan *{{order_number}}* (*{{product_name}}*).\n\nSilakan tinjau hasilnya di Dashboard Pesanan:\n{{order_url}}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id)
);

INSERT INTO wa_private.config (singleton)
VALUES (true)
ON CONFLICT (singleton) DO NOTHING;

REVOKE ALL ON ALL TABLES IN SCHEMA wa_private FROM PUBLIC, anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA wa_private TO service_role;

CREATE OR REPLACE FUNCTION public.wa_read_config()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'enabled', enabled,
    'activated_at', activated_at,
    'session_name', session_name,
    'session_id', session_id,
    'send_on_order_paid', send_on_order_paid,
    'send_on_digital_ready', send_on_digital_ready,
    'send_on_service_delivered', send_on_service_delivered,
    'send_credentials_in_wa', send_credentials_in_wa,
    'template_order_paid', template_order_paid,
    'template_digital_ready', template_digital_ready,
    'template_service_delivered', template_service_delivered,
    'updated_at', updated_at
  )
  FROM wa_private.config
  WHERE singleton = true;
$$;

CREATE OR REPLACE FUNCTION public.wa_save_config(
  _actor_id uuid,
  _enabled boolean DEFAULT NULL,
  _session_name text DEFAULT NULL,
  _session_id text DEFAULT NULL,
  _clear_session_id boolean DEFAULT false,
  _send_on_order_paid boolean DEFAULT NULL,
  _send_on_digital_ready boolean DEFAULT NULL,
  _send_on_service_delivered boolean DEFAULT NULL,
  _send_credentials_in_wa boolean DEFAULT NULL,
  _template_order_paid text DEFAULT NULL,
  _template_digital_ready text DEFAULT NULL,
  _template_service_delivered text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cur wa_private.config;
  next_enabled boolean;
  next_activated_at timestamptz;
BEGIN
  IF _actor_id IS NULL OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO cur FROM wa_private.config WHERE singleton = true FOR UPDATE;

  next_enabled := COALESCE(_enabled, cur.enabled);
  IF NOT cur.enabled AND next_enabled THEN
    next_activated_at := now();
  ELSE
    next_activated_at := cur.activated_at;
  END IF;

  UPDATE wa_private.config
  SET
    enabled = next_enabled,
    activated_at = next_activated_at,
    session_name = COALESCE(NULLIF(trim(_session_name), ''), cur.session_name),
    session_id = CASE
      WHEN COALESCE(_clear_session_id, false) THEN NULL
      WHEN _session_id IS NOT NULL THEN NULLIF(trim(_session_id), '')
      ELSE cur.session_id
    END,
    send_on_order_paid = COALESCE(_send_on_order_paid, cur.send_on_order_paid),
    send_on_digital_ready = COALESCE(_send_on_digital_ready, cur.send_on_digital_ready),
    send_on_service_delivered = COALESCE(_send_on_service_delivered, cur.send_on_service_delivered),
    send_credentials_in_wa = COALESCE(_send_credentials_in_wa, cur.send_credentials_in_wa),
    template_order_paid = COALESCE(NULLIF(trim(_template_order_paid), ''), cur.template_order_paid),
    template_digital_ready = COALESCE(NULLIF(trim(_template_digital_ready), ''), cur.template_digital_ready),
    template_service_delivered = COALESCE(NULLIF(trim(_template_service_delivered), ''), cur.template_service_delivered),
    updated_at = now(),
    updated_by = _actor_id
  WHERE singleton = true;

  RETURN public.wa_read_config();
END;
$$;

REVOKE ALL ON FUNCTION public.wa_read_config() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_read_config() TO service_role;

REVOKE ALL ON FUNCTION public.wa_save_config(
  uuid, boolean, text, text, boolean, boolean, boolean, boolean, boolean, text, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_save_config(
  uuid, boolean, text, text, boolean, boolean, boolean, boolean, boolean, text, text, text
) TO service_role;

-- ---------------------------------------------------------------------------
-- Log Pengiriman WhatsApp Idempoten (Zero Plaintext Secrets / Credentials)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wa_dispatch_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL,
  recipient_phone_masked text NOT NULL,
  event text NOT NULL CHECK (event IN ('order.paid', 'digital.ready', 'service.delivered')),
  entity_type text NOT NULL DEFAULT 'order',
  entity_id uuid NOT NULL,
  order_number text,
  template text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  provider_message_id text,
  error text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recipient_id, event, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_wa_dispatch_status
  ON public.wa_dispatch_log (status, created_at)
  WHERE status IN ('pending', 'failed');

CREATE INDEX IF NOT EXISTS idx_wa_dispatch_created
  ON public.wa_dispatch_log (created_at DESC);

DROP TRIGGER IF EXISTS wa_dispatch_set_updated_at ON public.wa_dispatch_log;
CREATE TRIGGER wa_dispatch_set_updated_at
  BEFORE UPDATE ON public.wa_dispatch_log
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.wa_dispatch_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wa_dispatch_select_staff ON public.wa_dispatch_log;
CREATE POLICY wa_dispatch_select_staff ON public.wa_dispatch_log
  FOR SELECT TO authenticated
  USING (
    public.has_permission(auth.uid(), 'settings.view')
    OR public.has_permission(auth.uid(), 'orders.view')
  );

REVOKE ALL ON public.wa_dispatch_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.wa_dispatch_log TO authenticated;
GRANT ALL ON public.wa_dispatch_log TO service_role;

-- ---------------------------------------------------------------------------
-- Preferensi Pengguna: Opt-In Pengiriman Transaksi & Produk via WhatsApp
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS whatsapp_notifications_enabled boolean NOT NULL DEFAULT true;
