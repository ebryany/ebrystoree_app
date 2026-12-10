-- ============================================================================
-- WA COMMERCE: BOT MENU INTERAKTIF PERSISTEN & SELF-CANCEL ORDER BELUM DIBAYAR
--
-- Prinsip Security by Design & Multi-Worker Safe:
--   1. State navigasi menu disimpan di PostgreSQL (`wa_cs_sessions.menu_state_json`)
--      agar 100% konsisten lintas `ebrystore` (3000) dan `ebrystore-worker2` (3001).
--   2. Mode bot default `menu_only` (100% deterministik, 0 token AI), dapat diubah
--      kapan saja ke `hybrid` atau `ai_only` oleh admin berizin `settings.manage`.
--   3. `cancel_wa_guest_unpaid_order` bersifat `service_role` only, memverifikasi
--      kepemilikan lewat `wa_cs_orders.phone_digits` (anti-IDOR), mengunci baris
--      `orders` (`FOR UPDATE`), dan HANYA mengizinkan pembatalan saat status masih
--      `awaiting_payment`.
-- ============================================================================

ALTER TABLE wa_private.commerce_config
  ADD COLUMN IF NOT EXISTS bot_mode text NOT NULL DEFAULT 'menu_only'
  CHECK (bot_mode IN ('menu_only', 'hybrid', 'ai_only'));

ALTER TABLE wa_private.commerce_config
  ADD COLUMN IF NOT EXISTS menu_welcome_text text NOT NULL DEFAULT '';

ALTER TABLE public.wa_cs_sessions
  ADD COLUMN IF NOT EXISTS menu_state_json jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.wa_read_commerce_config()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'enabled', enabled,
    'cs_session_name', cs_session_name,
    'cs_session_id', cs_session_id,
    'webhook_id', webhook_id,
    'webhook_url', webhook_url,
    'send_product_preview_images', send_product_preview_images,
    'allow_wa_digital_checkout', allow_wa_digital_checkout,
    'allow_wa_service_guidance', allow_wa_service_guidance,
    'debounce_ms', debounce_ms,
    'human_takeover_mute_minutes', human_takeover_mute_minutes,
    'max_replies_per_hour', max_replies_per_hour,
    'brand_notes', brand_notes,
    'ai_model', ai_model,
    'bot_mode', bot_mode,
    'menu_welcome_text', menu_welcome_text,
    'social_receipt_enabled', social_receipt_enabled,
    'social_receipt_mode', social_receipt_mode,
    'social_receipt_format', social_receipt_format,
    'social_receipt_daily_limit', social_receipt_daily_limit,
    'social_receipt_min_interval_minutes', social_receipt_min_interval_minutes,
    'social_receipt_exclude_academic', social_receipt_exclude_academic,
    'social_receipt_also_save_testimonial', social_receipt_also_save_testimonial,
    'composio_instagram_account_id', composio_instagram_account_id,
    'composio_instagram_username', composio_instagram_username,
    'updated_at', updated_at
  )
  FROM wa_private.commerce_config
  WHERE singleton = true;
$$;

CREATE OR REPLACE FUNCTION public.wa_set_commerce_bot_mode(
  _actor_id uuid,
  _bot_mode text,
  _menu_welcome_text text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mode text;
BEGIN
  IF _actor_id IS NULL OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_mode := lower(trim(COALESCE(_bot_mode, '')));
  IF v_mode NOT IN ('menu_only', 'hybrid', 'ai_only') THEN
    RAISE EXCEPTION 'INVALID_BOT_MODE';
  END IF;

  UPDATE wa_private.commerce_config
  SET
    bot_mode = v_mode,
    menu_welcome_text = CASE
      WHEN _menu_welcome_text IS NOT NULL THEN left(trim(_menu_welcome_text), 800)
      ELSE menu_welcome_text
    END,
    updated_at = now(),
    updated_by = _actor_id
  WHERE singleton = true;

  RETURN public.wa_read_commerce_config();
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_wa_guest_unpaid_order(
  _order_id uuid,
  _phone_digits text,
  _reason text DEFAULT 'Dibatalkan pembeli lewat menu WhatsApp'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean_phone text;
  v_wa_order public.wa_cs_orders;
  v_order public.orders;
  v_reason text;
BEGIN
  IF _order_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ORDER_ID';
  END IF;

  v_clean_phone := regexp_replace(COALESCE(_phone_digits, ''), '[^0-9]', '', 'g');
  IF length(v_clean_phone) < 9 OR length(v_clean_phone) > 16 THEN
    RAISE EXCEPTION 'INVALID_PHONE';
  END IF;

  SELECT * INTO v_wa_order
    FROM public.wa_cs_orders
   WHERE order_id = _order_id
     AND phone_digits = v_clean_phone;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND';
  END IF;

  SELECT * INTO v_order
    FROM public.orders
   WHERE id = _order_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND';
  END IF;

  IF v_order.status = 'cancelled' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_cancelled', true,
      'order_id', v_order.id,
      'order_number', v_order.order_number,
      'status', 'cancelled'
    );
  END IF;

  IF v_order.status <> 'awaiting_payment' THEN
    RAISE EXCEPTION 'ORDER_NOT_CANCELLABLE';
  END IF;

  v_reason := COALESCE(NULLIF(left(trim(COALESCE(_reason, '')), 240), ''), 'Dibatalkan pembeli lewat menu WhatsApp');

  UPDATE public.orders
     SET status = 'cancelled',
         cancelled_at = now(),
         cancellation_reason = v_reason,
         updated_at = now()
   WHERE id = v_order.id;

  UPDATE public.payments
     SET status = 'cancelled',
         updated_at = now()
   WHERE order_id = v_order.id
     AND status IN ('draft', 'pending', 'waiting_payment');

  UPDATE public.invoices
     SET status = 'cancelled',
         updated_at = now()
   WHERE order_id = v_order.id
     AND status IN ('draft', 'issued');

  INSERT INTO public.order_status_histories
    (order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES
    (v_order.id, 'awaiting_payment', 'cancelled', v_order.user_id, 'customer', v_reason);

  INSERT INTO public.audit_logs
    (actor_id, actor_role, action, entity_type, entity_id, after_json)
  VALUES
    (v_order.user_id, 'wa_guest', 'order.cancel.wa_menu', 'order', v_order.id,
     jsonb_build_object('order_number', v_order.order_number, 'reason', v_reason));

  RETURN jsonb_build_object(
    'ok', true,
    'already_cancelled', false,
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'status', 'cancelled'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.wa_read_commerce_config() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_read_commerce_config() TO service_role;

REVOKE ALL ON FUNCTION public.wa_set_commerce_bot_mode(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_set_commerce_bot_mode(uuid, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.cancel_wa_guest_unpaid_order(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_wa_guest_unpaid_order(uuid, text, text) TO service_role;
