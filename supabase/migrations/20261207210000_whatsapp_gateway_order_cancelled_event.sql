-- ============================================================================
-- OPENWA WHATSAPP GATEWAY V3: NOTIFIKASI INTERAKTIF PEMBATALAN PESANAN
--
-- Menambahkan event ke-11 `order.cancelled` untuk pembeli ketika pesanan
-- dibatalkan (baik pembatalan langsung oleh pembeli maupun penutupan tagihan
-- kedaluwarsa), lengkap dengan keterangan pengembalian Saldo Ebrystore bila
-- sebelumnya ada saldo parsial yang terpakai.
-- ============================================================================

ALTER TABLE wa_private.config
  ADD COLUMN IF NOT EXISTS send_on_order_cancelled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS template_order_cancelled text NOT NULL DEFAULT E'*{Pesanan Dibatalkan|Pembatalan Pesanan Tercatat|Tagihan Pesanan Ditutup|Status Pesanan: Dibatalkan} · {{order_number}}*\n\n{Hai|Halo} {{buyer_name}}, {{cancel_intro}}\n\n{{status_note}}\n\n{Kalau kamu berubah pikiran atau ingin memilih produk lain, cek rinciannya kapan saja di:|Lihat detail riwayat pembatalan atau pesan kembali produk pilihanmu lewat tautan ini:|Detail status pesanan tetap tersimpan rapi di akunmu dan bisa dibuka melalui:|Jika tadi ingin mengganti pilihan varian dan memesan ulang, kamu bisa buka halaman pesanan di:}\n{{order_url}}';

CREATE OR REPLACE FUNCTION public.wa_read_config()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'schema_version', 3,
    'enabled', enabled,
    'activated_at', activated_at,
    'session_name', session_name,
    'session_id', session_id,
    'send_on_order_awaiting_payment', send_on_order_awaiting_payment,
    'send_on_order_cancelled', send_on_order_cancelled,
    'send_on_order_paid', send_on_order_paid,
    'send_on_digital_ready', send_on_digital_ready,
    'send_on_service_delivered', send_on_service_delivered,
    'send_on_seller_new_order', send_on_seller_new_order,
    'send_on_service_revision', send_on_service_revision,
    'send_on_order_completed', send_on_order_completed,
    'send_on_topup_paid', send_on_topup_paid,
    'send_on_po_quoted', send_on_po_quoted,
    'send_on_refund_completed', send_on_refund_completed,
    'send_credentials_in_wa', send_credentials_in_wa,
    'template_order_awaiting_payment', template_order_awaiting_payment,
    'template_order_cancelled', template_order_cancelled,
    'template_order_paid', template_order_paid,
    'template_digital_ready', template_digital_ready,
    'template_service_delivered', template_service_delivered,
    'template_seller_new_order', template_seller_new_order,
    'template_service_revision', template_service_revision,
    'template_order_completed', template_order_completed,
    'template_topup_paid', template_topup_paid,
    'template_po_quoted', template_po_quoted,
    'template_refund_completed', template_refund_completed,
    'updated_at', updated_at
  )
  FROM wa_private.config
  WHERE singleton = true;
$$;

REVOKE ALL ON FUNCTION public.wa_read_config() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_read_config() TO service_role;

-- Hapus signature 26-argumen v2 sebelum membuat signature 28-argumen v3 (cegah PGRST203)
DROP FUNCTION IF EXISTS public.wa_save_config(
  uuid, boolean, text, text, boolean,
  boolean, boolean, boolean, boolean,
  text, text, text,
  boolean, boolean, boolean, boolean, boolean, boolean, boolean,
  text, text, text, text, text, text, text
);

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
  _template_service_delivered text DEFAULT NULL,
  _send_on_order_awaiting_payment boolean DEFAULT NULL,
  _send_on_seller_new_order boolean DEFAULT NULL,
  _send_on_service_revision boolean DEFAULT NULL,
  _send_on_order_completed boolean DEFAULT NULL,
  _send_on_topup_paid boolean DEFAULT NULL,
  _send_on_po_quoted boolean DEFAULT NULL,
  _send_on_refund_completed boolean DEFAULT NULL,
  _template_order_awaiting_payment text DEFAULT NULL,
  _template_seller_new_order text DEFAULT NULL,
  _template_service_revision text DEFAULT NULL,
  _template_order_completed text DEFAULT NULL,
  _template_topup_paid text DEFAULT NULL,
  _template_po_quoted text DEFAULT NULL,
  _template_refund_completed text DEFAULT NULL,
  _send_on_order_cancelled boolean DEFAULT NULL,
  _template_order_cancelled text DEFAULT NULL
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
    send_on_order_awaiting_payment = COALESCE(_send_on_order_awaiting_payment, cur.send_on_order_awaiting_payment),
    send_on_order_cancelled = COALESCE(_send_on_order_cancelled, cur.send_on_order_cancelled),
    send_on_order_paid = COALESCE(_send_on_order_paid, cur.send_on_order_paid),
    send_on_digital_ready = COALESCE(_send_on_digital_ready, cur.send_on_digital_ready),
    send_on_service_delivered = COALESCE(_send_on_service_delivered, cur.send_on_service_delivered),
    send_on_seller_new_order = COALESCE(_send_on_seller_new_order, cur.send_on_seller_new_order),
    send_on_service_revision = COALESCE(_send_on_service_revision, cur.send_on_service_revision),
    send_on_order_completed = COALESCE(_send_on_order_completed, cur.send_on_order_completed),
    send_on_topup_paid = COALESCE(_send_on_topup_paid, cur.send_on_topup_paid),
    send_on_po_quoted = COALESCE(_send_on_po_quoted, cur.send_on_po_quoted),
    send_on_refund_completed = COALESCE(_send_on_refund_completed, cur.send_on_refund_completed),
    send_credentials_in_wa = COALESCE(_send_credentials_in_wa, cur.send_credentials_in_wa),
    template_order_awaiting_payment = COALESCE(NULLIF(trim(_template_order_awaiting_payment), ''), cur.template_order_awaiting_payment),
    template_order_cancelled = COALESCE(NULLIF(trim(_template_order_cancelled), ''), cur.template_order_cancelled),
    template_order_paid = COALESCE(NULLIF(trim(_template_order_paid), ''), cur.template_order_paid),
    template_digital_ready = COALESCE(NULLIF(trim(_template_digital_ready), ''), cur.template_digital_ready),
    template_service_delivered = COALESCE(NULLIF(trim(_template_service_delivered), ''), cur.template_service_delivered),
    template_seller_new_order = COALESCE(NULLIF(trim(_template_seller_new_order), ''), cur.template_seller_new_order),
    template_service_revision = COALESCE(NULLIF(trim(_template_service_revision), ''), cur.template_service_revision),
    template_order_completed = COALESCE(NULLIF(trim(_template_order_completed), ''), cur.template_order_completed),
    template_topup_paid = COALESCE(NULLIF(trim(_template_topup_paid), ''), cur.template_topup_paid),
    template_po_quoted = COALESCE(NULLIF(trim(_template_po_quoted), ''), cur.template_po_quoted),
    template_refund_completed = COALESCE(NULLIF(trim(_template_refund_completed), ''), cur.template_refund_completed),
    updated_at = now(),
    updated_by = _actor_id
  WHERE singleton = true;

  RETURN public.wa_read_config();
END;
$$;

REVOKE ALL ON FUNCTION public.wa_save_config(
  uuid, boolean, text, text, boolean,
  boolean, boolean, boolean, boolean,
  text, text, text,
  boolean, boolean, boolean, boolean, boolean, boolean, boolean,
  text, text, text, text, text, text, text,
  boolean, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.wa_save_config(
  uuid, boolean, text, text, boolean,
  boolean, boolean, boolean, boolean,
  text, text, text,
  boolean, boolean, boolean, boolean, boolean, boolean, boolean,
  text, text, text, text, text, text, text,
  boolean, text
) TO service_role;

ALTER TABLE public.wa_dispatch_log
  DROP CONSTRAINT IF EXISTS wa_dispatch_log_event_check;

ALTER TABLE public.wa_dispatch_log
  ADD CONSTRAINT wa_dispatch_log_event_check CHECK (
    event IN (
      'order.awaiting_payment',
      'order.cancelled',
      'order.paid',
      'digital.ready',
      'service.delivered',
      'seller.new_order',
      'service.revision_requested',
      'order.completed',
      'topup.paid',
      'po.quoted',
      'refund.completed'
    )
  );
