ALTER TABLE lhie_private.control
  ADD COLUMN IF NOT EXISTS auto_approve boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS auto_approve_max_idr bigint DEFAULT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'lhie_control_auto_approve_max_idr_chk'
      AND conrelid = 'lhie_private.control'::regclass
  ) THEN
    ALTER TABLE lhie_private.control
      ADD CONSTRAINT lhie_control_auto_approve_max_idr_chk
      CHECK (auto_approve_max_idr IS NULL OR auto_approve_max_idr > 0);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION lhie_private.on_job_ready_notify() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = NEW.order_id;
  IF FOUND THEN
    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id
    )
    VALUES (
      v_order.user_id,
      'order.digital_ready',
      'Produk digital siap dibuka',
      'Produk untuk pesanan ' || v_order.order_number || ' sudah terkirim otomatis dan siap dibuka di halaman pesanan.',
      'order',
      v_order.id
    );
  END IF;
  RETURN NEW;
END; $$;

REVOKE ALL ON FUNCTION lhie_private.on_job_ready_notify() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS lhie_job_ready_notify ON lhie_private.jobs;
CREATE TRIGGER lhie_job_ready_notify
  AFTER UPDATE OF state ON lhie_private.jobs
  FOR EACH ROW
  WHEN (NEW.state = 'ready' AND OLD.state IS DISTINCT FROM 'ready')
  EXECUTE FUNCTION lhie_private.on_job_ready_notify();

CREATE OR REPLACE FUNCTION public.lhie_set_auto_approve(
  _actor_id uuid,
  _auto_approve boolean,
  _max_idr bigint DEFAULT NULL,
  _clear_max boolean DEFAULT false
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := _actor_id;
  v_next_max bigint;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF _auto_approve IS NULL THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;

  IF _max_idr IS NOT NULL AND (_max_idr <= 0 OR _max_idr > 1000000000) THEN
    RAISE EXCEPTION 'SUPPLIER_COST_LIMIT';
  END IF;

  PERFORM 1 FROM lhie_private.control WHERE singleton FOR UPDATE;

  UPDATE lhie_private.control
    SET auto_approve = _auto_approve,
        auto_approve_max_idr = CASE
          WHEN COALESCE(_clear_max, false) THEN NULL
          WHEN _max_idr IS NOT NULL THEN _max_idr
          ELSE auto_approve_max_idr
        END
    WHERE singleton
    RETURNING auto_approve_max_idr INTO v_next_max;

  IF _auto_approve THEN
    UPDATE lhie_private.jobs
      SET reason = NULL,
          next_attempt_at = clock_timestamp()
      WHERE state = 'awaiting_approval'
        AND reason = 'auto_approve_cap_exceeded';
  END IF;

  PERFORM lhie_private.audit_admin(
    actor,
    'supplier.lhie.auto_approve_config',
    'supplier',
    NULL,
    jsonb_build_object(
      'auto_approve', _auto_approve,
      'auto_approve_max_idr', v_next_max
    )
  );
END; $$;

CREATE OR REPLACE FUNCTION public.lhie_get_auto_candidate(
  _order_id uuid DEFAULT NULL,
  _payment_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'order_id', j.order_id,
    'state', j.state,
    'lhie_product_id', j.lhie_product_id,
    'max_cost_idr', LEAST(j.max_cost_idr, o.subtotal)::text,
    'auto_approve', c.auto_approve,
    'auto_approve_max_idr', c.auto_approve_max_idr::text,
    'generation', c.generation
  )
  FROM lhie_private.jobs j
  JOIN public.orders o ON o.id = j.order_id
  CROSS JOIN lhie_private.control c
  WHERE (
    (_order_id IS NOT NULL AND j.order_id = _order_id)
    OR (_order_id IS NULL AND _payment_id IS NOT NULL AND j.order_id = (
      SELECT p.order_id FROM public.payments p WHERE p.id = _payment_id
    ))
  )
    AND c.enabled
    AND c.api_key_enc IS NOT NULL
    AND NOT c.paused
    AND (
      j.state IN ('approved', 'processing')
      OR (
        j.state = 'awaiting_approval'
        AND c.auto_approve
        AND j.reason IS DISTINCT FROM 'auto_approve_cap_exceeded'
      )
    )
    AND j.next_attempt_at <= clock_timestamp()
    AND lhie_private.is_paid(o.id)
    AND lhie_private.entitlement_active(o.id, j.order_item_id)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.lhie_auto_approve_purchase(
  _order_id uuid,
  _amount_idr bigint,
  _credential text,
  _generation uuid
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o public.orders;
  j lhie_private.jobs;
  c lhie_private.control;
BEGIN
  IF _credential IS NULL OR _credential !~ '^[a-f0-9]{64}$' THEN
    RETURN false;
  END IF;

  SELECT * INTO c FROM lhie_private.control WHERE singleton FOR SHARE;
  IF NOT FOUND
    OR NOT c.enabled
    OR c.api_key_enc IS NULL
    OR c.paused
    OR NOT c.auto_approve
    OR c.generation IS DISTINCT FROM _generation THEN
    RETURN false;
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.status <> 'paid' OR NOT lhie_private.is_paid(_order_id) THEN
    RETURN false;
  END IF;

  SELECT * INTO j FROM lhie_private.jobs WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND
    OR j.state <> 'awaiting_approval'
    OR NOT lhie_private.entitlement_active(_order_id, j.order_item_id) THEN
    RETURN false;
  END IF;

  IF _amount_idr IS NULL
    OR _amount_idr <= 0
    OR _amount_idr > LEAST(j.max_cost_idr, o.subtotal) THEN
    RETURN false;
  END IF;

  IF c.auto_approve_max_idr IS NOT NULL AND _amount_idr > c.auto_approve_max_idr THEN
    RETURN false;
  END IF;

  UPDATE lhie_private.jobs
    SET state = 'approved',
        approved_by = NULL,
        quoted_amount = _amount_idr,
        quoted_at = clock_timestamp(),
        quote_generation = _generation,
        credential_fingerprint = _credential,
        approved_amount = _amount_idr,
        purchase_key = gen_random_uuid(),
        purchase_body = jsonb_build_object(
          'product_id', j.lhie_product_id,
          'quantity', 1,
          'preference', 'idr_only',
          'expected_totals', jsonb_build_object('IDR', _amount_idr::text)
        )::text,
        dispatched_at = NULL,
        next_attempt_at = clock_timestamp(),
        attempts = 0,
        reason = NULL
    WHERE order_id = _order_id;

  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity_type, entity_id, after_json
  )
  VALUES (
    NULL,
    'system',
    'supplier.lhie.auto_approve',
    'order',
    _order_id,
    jsonb_build_object(
      'amount_idr', _amount_idr,
      'lhie_product_id', j.lhie_product_id
    )
  );

  RETURN true;
END; $$;

CREATE OR REPLACE FUNCTION public.lhie_defer_auto_approve(
  _order_id uuid,
  _reason text,
  _retry_after integer DEFAULT 300
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE lhie_private.jobs
    SET reason = LEFT(btrim(COALESCE(_reason, 'supplier_unavailable')), 80),
        next_attempt_at = clock_timestamp() + make_interval(secs => GREATEST(30, COALESCE(_retry_after, 300)))
    WHERE order_id = _order_id
      AND state = 'awaiting_approval';
  RETURN FOUND;
END; $$;

CREATE OR REPLACE FUNCTION public.lhie_next_work() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order uuid;
  v_order_state text;
  v_mapping jsonb;
  v_mappings jsonb;
BEGIN
  UPDATE lhie_private.jobs SET state = 'review', lease = NULL, reason = 'local_access_hold'
    WHERE order_id IN (SELECT j.order_id FROM lhie_private.jobs j
      WHERE j.state IN ('awaiting_approval','approved','processing')
        AND (j.lease IS NULL OR j.next_attempt_at <= clock_timestamp())
        AND (NOT lhie_private.is_paid(j.order_id) OR NOT lhie_private.entitlement_active(j.order_id, j.order_item_id))
      ORDER BY j.next_attempt_at LIMIT 20 FOR UPDATE SKIP LOCKED);

  UPDATE lhie_private.jobs SET state = CASE WHEN supplier_order_id IS NOT NULL THEN 'processing' ELSE 'awaiting_approval' END,
    quoted_amount = NULL, quoted_at = NULL, next_attempt_at = clock_timestamp(), reason = NULL
    WHERE order_id IN (SELECT j.order_id FROM lhie_private.jobs j
      WHERE j.state = 'review' AND j.reason = 'local_access_hold'
        AND (j.supplier_order_id IS NOT NULL OR j.dispatched_at IS NULL)
        AND lhie_private.is_paid(j.order_id) AND lhie_private.entitlement_active(j.order_id, j.order_item_id)
      ORDER BY j.next_attempt_at LIMIT 20 FOR UPDATE SKIP LOCKED);

  SELECT j.order_id, j.state
    INTO v_order, v_order_state
    FROM lhie_private.jobs j
    CROSS JOIN lhie_private.control c
    WHERE (
      j.state = 'processing'
      OR (j.state = 'approved' AND NOT c.paused)
      OR (
        j.state = 'awaiting_approval'
        AND NOT c.paused
        AND c.enabled
        AND c.api_key_enc IS NOT NULL
        AND c.auto_approve
        AND j.reason IS DISTINCT FROM 'auto_approve_cap_exceeded'
      )
    )
      AND j.next_attempt_at <= clock_timestamp()
    ORDER BY
      CASE j.state
        WHEN 'processing' THEN 0
        WHEN 'approved' THEN 1
        ELSE 2
      END,
      j.next_attempt_at,
      j.order_id
    LIMIT 1;

  SELECT jsonb_build_object('product_id', m.product_id, 'lhie_product_id', m.lhie_product_id,
    'max_cost_idr', m.max_cost_idr::text) INTO v_mapping
    FROM lhie_private.product_mapping m
    WHERE m.active
    ORDER BY m.checked_at NULLS FIRST, m.product_id LIMIT 1;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'product_id', m.product_id,
    'lhie_product_id', m.lhie_product_id,
    'max_cost_idr', m.max_cost_idr::text
  )), '[]'::jsonb) INTO v_mappings
  FROM (
    SELECT m.product_id, m.lhie_product_id, m.max_cost_idr
    FROM lhie_private.product_mapping m
    WHERE m.active
    ORDER BY m.checked_at NULLS FIRST, m.product_id
    LIMIT 100
  ) m;

  RETURN jsonb_build_object(
    'order_id', v_order,
    'order_state', v_order_state,
    'mapping', v_mapping,
    'mappings', v_mappings
  );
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
    'auto_approve', (SELECT auto_approve FROM lhie_private.control WHERE singleton),
    'auto_approve_max_idr', (SELECT auto_approve_max_idr::text FROM lhie_private.control WHERE singleton),
    'has_key', (SELECT api_key_enc IS NOT NULL FROM lhie_private.control WHERE singleton),
    'key_updated_at', (SELECT api_key_updated_at FROM lhie_private.control WHERE singleton),
    'generation', (SELECT generation FROM lhie_private.control WHERE singleton),
    'admin_fee', GREATEST(0, public.setting_int('admin_fee', 0)),
    'mapping', (SELECT jsonb_build_object(
      'product_id', m.product_id,
      'lhie_product_id', m.lhie_product_id,
      'max_cost_idr', m.max_cost_idr::text,
      'name', p.name,
      'slug', p.slug,
      'available', COALESCE(m.active AND m.available AND m.checked_at > now() - interval '5 minutes', false),
      'checked_at', m.checked_at
    ) FROM lhie_private.product_mapping m JOIN public.digital_products p ON p.id = m.product_id
      ORDER BY m.active DESC, m.updated_at DESC LIMIT 1),
    'mappings', (SELECT COALESCE(jsonb_agg(to_jsonb(mp)), '[]'::jsonb) FROM (
      SELECT
        m.product_id,
        m.lhie_product_id,
        m.max_cost_idr::text AS max_cost_idr,
        m.active,
        m.margin_mode,
        m.margin_value::text AS margin_value,
        m.auto_created,
        p.name,
        p.slug,
        p.status AS product_status,
        p.category_id,
        p.thumbnail_url,
        LEAST(p.price, COALESCE(p.discount_price, p.price))::text AS selling_price,
        cc.idr_total::text AS current_cost_idr,
        cc.stock_available AS supplier_stock,
        COALESCE(m.active AND m.available AND m.checked_at > now() - interval '5 minutes', false) AS available,
        m.checked_at,
        (SELECT count(*)::int FROM lhie_private.jobs j
          JOIN public.order_items oi ON oi.id = j.order_item_id
          WHERE oi.product_id = m.product_id AND j.state <> 'ready') AS active_jobs
      FROM lhie_private.product_mapping m
      JOIN public.digital_products p ON p.id = m.product_id
      LEFT JOIN lhie_private.catalog_cache cc ON cc.lhie_product_id = m.lhie_product_id
      ORDER BY m.active DESC, m.updated_at DESC, p.name ASC
    ) mp),
    'catalog', (SELECT COALESCE(jsonb_agg(to_jsonb(cat)), '[]'::jsonb) FROM (
      SELECT
        c.lhie_product_id,
        c.name,
        c.plan_label,
        c.stock_available,
        c.is_available,
        c.quantity_available,
        c.idr_eligible,
        c.idr_total::text AS idr_total,
        c.usd_total,
        c.fetched_at,
        m.product_id AS mapped_product_id,
        p.slug AS mapped_slug,
        p.name AS mapped_name,
        p.status AS mapped_status,
        p.thumbnail_url AS mapped_thumbnail_url,
        LEAST(p.price, COALESCE(p.discount_price, p.price))::text AS mapped_selling_price,
        m.max_cost_idr::text AS mapped_max_cost_idr,
        m.active AS mapped_active,
        m.margin_mode AS mapped_margin_mode,
        m.margin_value::text AS mapped_margin_value
      FROM lhie_private.catalog_cache c
      LEFT JOIN lhie_private.product_mapping m ON m.lhie_product_id = c.lhie_product_id
      LEFT JOIN public.digital_products p ON p.id = m.product_id
      ORDER BY c.is_available DESC, c.idr_total ASC NULLS LAST, c.name ASC
    ) cat),
    'categories', (SELECT COALESCE(jsonb_agg(to_jsonb(ct)), '[]'::jsonb) FROM (
      SELECT id, name, slug FROM public.categories
      WHERE kind = 'product' AND deleted_at IS NULL AND is_active = true
      ORDER BY sort_order ASC, name ASC
    ) ct),
    'platform_products', (SELECT COALESCE(jsonb_agg(to_jsonb(pp)), '[]'::jsonb) FROM (
      SELECT id, name, slug, LEAST(price, COALESCE(discount_price, price))::text AS selling_price,
        status, category_id, thumbnail_url
      FROM public.digital_products p
      WHERE p.store_id IS NULL AND p.delivery_mode = 'code' AND p.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM lhie_private.product_mapping m WHERE m.product_id = p.id)
      ORDER BY p.updated_at DESC
      LIMIT 50
    ) pp),
    'metrics', (SELECT jsonb_build_object(
      'total_orders', COALESCE(count(*) FILTER (WHERE o.status IN ('paid', 'completed')), 0)::int,
      'ready_orders', COALESCE(count(*) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state = 'ready'), 0)::int,
      'pending_orders', COALESCE(count(*) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state IN ('awaiting_approval', 'approved', 'processing')), 0)::int,
      'review_orders', COALESCE(count(*) FILTER (WHERE j.state = 'review'), 0)::int,
      'gross_revenue_idr', COALESCE(SUM(i.total) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state <> 'review'), 0)::text,
      'approved_cost_idr', COALESCE(SUM(COALESCE(j.approved_amount, j.quoted_amount, j.max_cost_idr)) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state IN ('approved', 'processing', 'ready')), 0)::text,
      'realized_profit_idr', COALESCE(SUM(i.total - j.approved_amount) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state = 'ready' AND j.approved_amount IS NOT NULL), 0)::text,
      'projected_profit_idr', COALESCE(SUM(i.total - COALESCE(j.approved_amount, j.quoted_amount, j.max_cost_idr)) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state IN ('awaiting_approval', 'approved', 'processing', 'ready')), 0)::text
    )
    FROM lhie_private.jobs j
    JOIN public.orders o ON o.id = j.order_id
    JOIN public.order_items i ON i.id = j.order_item_id),
    'jobs', (SELECT COALESCE(jsonb_agg(to_jsonb(q)), '[]'::jsonb) FROM (
      SELECT j.order_id, o.order_number, i.name_snapshot AS name, j.state, j.lhie_product_id,
        LEAST(j.max_cost_idr, o.subtotal)::text AS max_cost_idr,
        i.total::text AS item_total,
        o.subtotal::text AS order_subtotal,
        j.approved_amount::text AS approved_amount,
        (j.approved_by IS NULL AND j.approved_amount IS NOT NULL) AS auto_approved,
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

REVOKE ALL ON FUNCTION
  public.lhie_set_auto_approve(uuid,boolean,bigint,boolean),
  public.lhie_get_auto_candidate(uuid,uuid),
  public.lhie_auto_approve_purchase(uuid,bigint,text,uuid),
  public.lhie_defer_auto_approve(uuid,text,integer),
  public.lhie_next_work(),
  public.lhie_admin_state(uuid,uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.lhie_set_auto_approve(uuid,boolean,bigint,boolean),
  public.lhie_get_auto_candidate(uuid,uuid),
  public.lhie_auto_approve_purchase(uuid,bigint,text,uuid),
  public.lhie_defer_auto_approve(uuid,text,integer),
  public.lhie_next_work(),
  public.lhie_admin_state(uuid,uuid)
TO service_role;
