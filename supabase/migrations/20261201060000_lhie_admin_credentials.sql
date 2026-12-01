ALTER TABLE lhie_private.control
  ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS api_key_enc text,
  ADD COLUMN IF NOT EXISTS api_key_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS api_key_updated_by uuid REFERENCES auth.users(id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'lhie_control_key_encrypted_chk'
      AND conrelid = 'lhie_private.control'::regclass
  ) THEN
    ALTER TABLE lhie_private.control
      ADD CONSTRAINT lhie_control_key_encrypted_chk CHECK (
        api_key_enc IS NULL
        OR api_key_enc ~ '^v1:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'lhie_control_enabled_requires_key_chk'
      AND conrelid = 'lhie_private.control'::regclass
  ) THEN
    ALTER TABLE lhie_private.control
      ADD CONSTRAINT lhie_control_enabled_requires_key_chk CHECK (
        NOT enabled OR api_key_enc IS NOT NULL
      );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.lhie_product_available(_product_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(m.available AND m.checked_at > now() - interval '5 minutes' AND NOT c.paused
    AND c.enabled AND c.api_key_enc IS NOT NULL
    AND p.delivery_mode = 'code' AND (p.store_id IS NULL OR s.is_platform AND s.status <> 'suspended')
    AND m.max_cost_idr <= LEAST(p.price, COALESCE(p.discount_price, p.price)) AND lhie_private.slot_open(p.id), false)
  FROM lhie_private.product_mapping m JOIN public.digital_products p ON p.id = m.product_id
  LEFT JOIN public.stores s ON s.id = p.store_id CROSS JOIN lhie_private.control c
  WHERE m.product_id = _product_id AND p.status = 'published' AND p.deleted_at IS NULL
    AND p.moderation_status = 'approved';
$$;
REVOKE ALL ON FUNCTION public.lhie_product_available(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lhie_product_available(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.lhie_save_credentials(
  _actor_id uuid,
  _api_key_enc text DEFAULT NULL,
  _enabled boolean DEFAULT NULL,
  _clear_key boolean DEFAULT false
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := _actor_id;
  c lhie_private.control;
  next_enabled boolean;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO c FROM lhie_private.control WHERE singleton FOR UPDATE;

  IF COALESCE(_clear_key, false) THEN
    IF NOT c.paused THEN RAISE EXCEPTION 'SUPPLIER_PAUSE_REQUIRED'; END IF;
    UPDATE lhie_private.control
      SET api_key_enc = NULL,
          enabled = false,
          paused = true,
          generation = gen_random_uuid(),
          api_key_updated_at = now(),
          api_key_updated_by = actor
      WHERE singleton;
    PERFORM lhie_private.audit_admin(
      actor,
      'supplier.lhie.key_clear',
      'supplier',
      NULL,
      jsonb_build_object('enabled', false)
    );
    RETURN;
  END IF;

  IF _api_key_enc IS NOT NULL THEN
    IF _api_key_enc !~ '^v1:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$' THEN
      RAISE EXCEPTION 'INVALID_SUPPLIER_CREDENTIALS';
    END IF;
    IF NOT c.paused THEN RAISE EXCEPTION 'SUPPLIER_PAUSE_REQUIRED'; END IF;
    next_enabled := COALESCE(_enabled, true);
    UPDATE lhie_private.control
      SET api_key_enc = _api_key_enc,
          enabled = next_enabled,
          paused = CASE WHEN NOT next_enabled THEN true ELSE paused END,
          generation = gen_random_uuid(),
          api_key_updated_at = now(),
          api_key_updated_by = actor
      WHERE singleton;
    PERFORM lhie_private.audit_admin(
      actor,
      'supplier.lhie.key_save',
      'supplier',
      NULL,
      jsonb_build_object('enabled', next_enabled, 'replaced', c.api_key_enc IS NOT NULL)
    );
    RETURN;
  END IF;

  IF _enabled IS NOT NULL THEN
    IF _enabled AND c.api_key_enc IS NULL THEN RAISE EXCEPTION 'SUPPLIER_KEY_REQUIRED'; END IF;
    UPDATE lhie_private.control
      SET enabled = _enabled,
          paused = CASE WHEN NOT _enabled THEN true ELSE paused END,
          generation = CASE WHEN enabled IS DISTINCT FROM _enabled THEN gen_random_uuid() ELSE generation END
      WHERE singleton;
    PERFORM lhie_private.audit_admin(
      actor,
      'supplier.lhie.connection_toggle',
      'supplier',
      NULL,
      jsonb_build_object('enabled', _enabled)
    );
    RETURN;
  END IF;

  RAISE EXCEPTION 'INVALID_SUPPLIER_CREDENTIALS';
END; $$;

CREATE OR REPLACE FUNCTION public.lhie_read_credentials() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'enabled', enabled,
    'api_key_enc', api_key_enc,
    'has_key', api_key_enc IS NOT NULL,
    'updated_at', api_key_updated_at
  )
  FROM lhie_private.control
  WHERE singleton;
$$;

REVOKE ALL ON FUNCTION public.lhie_save_credentials(uuid,text,boolean,boolean),
  public.lhie_read_credentials() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lhie_save_credentials(uuid,text,boolean,boolean),
  public.lhie_read_credentials() TO service_role;

CREATE OR REPLACE FUNCTION public.lhie_admin_config(
  _actor_id uuid,
  _paused boolean DEFAULT NULL,
  _product_id uuid DEFAULT NULL,
  _lhie_product_id text DEFAULT NULL,
  _max_cost_idr bigint DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := _actor_id;
  c lhie_private.control;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO c FROM lhie_private.control WHERE singleton FOR UPDATE;

  IF _paused IS NOT NULL THEN
    IF NOT _paused AND (NOT c.enabled OR c.api_key_enc IS NULL) THEN
      RAISE EXCEPTION 'SUPPLIER_KEY_REQUIRED';
    END IF;
    IF NOT _paused AND NOT EXISTS (
      SELECT 1 FROM lhie_private.product_mapping
      WHERE available AND checked_at > now() - interval '5 minutes'
    ) THEN
      RAISE EXCEPTION 'SUPPLIER_UNAVAILABLE';
    END IF;
    UPDATE lhie_private.control
      SET paused = _paused,
          generation = gen_random_uuid()
      WHERE singleton AND paused <> _paused;
    PERFORM lhie_private.audit_admin(
      actor,
      'supplier.lhie.pause',
      'supplier',
      NULL,
      jsonb_build_object('paused', _paused)
    );
  ELSE
    IF _max_cost_idr IS NULL OR _max_cost_idr <= 0 OR NOT EXISTS (
      SELECT 1 FROM public.digital_products p LEFT JOIN public.stores s ON s.id = p.store_id
      WHERE p.id = _product_id AND p.delivery_mode = 'code' AND p.deleted_at IS NULL
        AND (p.store_id IS NULL OR s.is_platform AND s.status <> 'suspended')
        AND _max_cost_idr <= LEAST(p.price, COALESCE(p.discount_price, p.price))
    ) THEN
      RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
    END IF;
    IF NOT c.paused THEN RAISE EXCEPTION 'SUPPLIER_PAUSE_REQUIRED'; END IF;
    IF EXISTS (SELECT 1 FROM lhie_private.product_mapping WHERE product_id <> _product_id) THEN
      RAISE EXCEPTION 'SUPPLIER_ONE_SKU';
    END IF;
    INSERT INTO lhie_private.product_mapping AS m (product_id, lhie_product_id, max_cost_idr)
      VALUES (_product_id, _lhie_product_id, _max_cost_idr)
      ON CONFLICT (product_id) DO UPDATE SET lhie_product_id = excluded.lhie_product_id,
        max_cost_idr = excluded.max_cost_idr, available = false, checked_at = NULL;
    PERFORM lhie_private.audit_admin(
      actor,
      'supplier.lhie.mapping',
      'digital_product',
      _product_id,
      jsonb_build_object('lhie_product_id', _lhie_product_id, 'max_cost_idr', _max_cost_idr)
    );
  END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.lhie_admin_state(_actor_id uuid, _order_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := _actor_id;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  RETURN jsonb_build_object(
    'paused', (SELECT paused FROM lhie_private.control WHERE singleton),
    'enabled', (SELECT enabled FROM lhie_private.control WHERE singleton),
    'has_key', (SELECT api_key_enc IS NOT NULL FROM lhie_private.control WHERE singleton),
    'key_updated_at', (SELECT api_key_updated_at FROM lhie_private.control WHERE singleton),
    'generation', (SELECT generation FROM lhie_private.control WHERE singleton),
    'mapping', (SELECT jsonb_build_object(
      'product_id', m.product_id,
      'lhie_product_id', m.lhie_product_id,
      'max_cost_idr', m.max_cost_idr::text,
      'name', p.name,
      'slug', p.slug,
      'available', COALESCE(m.available AND m.checked_at > now() - interval '5 minutes', false),
      'checked_at', m.checked_at
    ) FROM lhie_private.product_mapping m JOIN public.digital_products p ON p.id = m.product_id LIMIT 1),
    'jobs', (SELECT COALESCE(jsonb_agg(to_jsonb(q)), '[]'::jsonb) FROM (
      SELECT j.order_id, o.order_number, i.name_snapshot AS name, j.state, j.lhie_product_id,
        LEAST(j.max_cost_idr, o.subtotal)::text AS max_cost_idr,
        j.approved_amount::text AS approved_amount,
        j.supplier_invoice, j.dispatched_at, j.reason
      FROM lhie_private.jobs j
      JOIN public.orders o ON o.id = j.order_id
      JOIN public.order_items i ON i.id = j.order_item_id
      WHERE (_order_id IS NULL OR j.order_id = _order_id)
        AND j.state IN ('awaiting_approval', 'approved', 'processing', 'review')
      ORDER BY j.state <> 'awaiting_approval', j.order_id
      LIMIT 30
    ) q)
  );
END; $$;

REVOKE ALL ON FUNCTION public.lhie_admin_config(uuid,boolean,uuid,text,bigint),
  public.lhie_admin_state(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lhie_admin_config(uuid,boolean,uuid,text,bigint),
  public.lhie_admin_state(uuid,uuid) TO service_role;
