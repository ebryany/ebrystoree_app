-- ============================================================================
-- WA COMMERCE: DUKUNGAN PILIHAN MODEL 9ROUTER KHUSUS WA CS (`ai_model`)
--
-- Prinsip Security by Design:
--   1. Mengizinkan nama model 9Router aman termasuk suffix jendela konteks
--      seperti `cx/gpt-6-luna[1m]` (strict regex allowlist).
--   2. Akses tetap terbatas pada `service_role` + pengecekan `settings.manage`.
--   3. Additive & 100% kompatibel mundur dengan `wa_save_commerce_config`.
-- ============================================================================

ALTER TABLE wa_private.commerce_config
  ADD COLUMN IF NOT EXISTS ai_model text
  CHECK (ai_model IS NULL OR ai_model ~ '^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{1,100}$');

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

CREATE OR REPLACE FUNCTION public.wa_set_commerce_ai_model(
  _actor_id uuid,
  _ai_model text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean text;
BEGIN
  IF _actor_id IS NULL OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_clean := NULLIF(trim(COALESCE(_ai_model, '')), '');
  IF v_clean IS NOT NULL AND v_clean !~ '^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{1,100}$' THEN
    RAISE EXCEPTION 'INVALID_AI_MODEL';
  END IF;

  UPDATE wa_private.commerce_config
  SET
    ai_model = v_clean,
    updated_at = now(),
    updated_by = _actor_id
  WHERE singleton = true;

  RETURN public.wa_read_commerce_config();
END;
$$;

REVOKE ALL ON FUNCTION public.wa_read_commerce_config() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_read_commerce_config() TO service_role;

REVOKE ALL ON FUNCTION public.wa_set_commerce_ai_model(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_set_commerce_ai_model(uuid, text) TO service_role;
