CREATE SCHEMA IF NOT EXISTS lhie_private;
REVOKE ALL ON SCHEMA lhie_private FROM PUBLIC, anon, authenticated;

CREATE TABLE lhie_private.product_mapping (
  product_id uuid PRIMARY KEY REFERENCES public.digital_products(id),
  lhie_product_id text NOT NULL CHECK (lhie_product_id ~ '^[1-9][0-9]{0,39}$'),
  max_cost_idr bigint NOT NULL CHECK (max_cost_idr > 0),
  available boolean NOT NULL DEFAULT false,
  checked_at timestamptz
);

CREATE TABLE lhie_private.control (
  singleton boolean PRIMARY KEY CHECK (singleton),
  paused boolean NOT NULL DEFAULT true,
  generation uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO lhie_private.control (singleton) VALUES (true);

CREATE TABLE lhie_private.jobs (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id),
  order_item_id uuid NOT NULL UNIQUE REFERENCES public.order_items(id),
  lhie_product_id text NOT NULL,
  max_cost_idr bigint NOT NULL,
  state text NOT NULL DEFAULT 'awaiting_payment' CHECK (state IN (
    'awaiting_payment','awaiting_approval','approved','processing','ready','review'
  )),
  approved_by uuid REFERENCES auth.users(id),
  approved_amount bigint,
  quoted_amount bigint,
  quoted_at timestamptz,
  quote_generation uuid,
  credential_fingerprint text CHECK (credential_fingerprint ~ '^[a-f0-9]{64}$'),
  purchase_key uuid UNIQUE,
  purchase_body text,
  dispatched_at timestamptz,
  supplier_order_id uuid UNIQUE,
  supplier_invoice text,
  delivery_unit_id text,
  encrypted_delivery text,
  lease uuid,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  reason text,
  CHECK (state <> 'ready' OR (supplier_order_id IS NOT NULL AND delivery_unit_id IS NOT NULL AND encrypted_delivery IS NOT NULL))
);

ALTER TABLE lhie_private.product_mapping ENABLE ROW LEVEL SECURITY;
ALTER TABLE lhie_private.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE lhie_private.control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA lhie_private FROM PUBLIC, anon, authenticated;

CREATE FUNCTION lhie_private.slot_open(_product_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT NOT EXISTS (SELECT 1 FROM lhie_private.jobs j
    JOIN public.order_items i ON i.id = j.order_item_id
    JOIN public.orders o ON o.id = j.order_id
    WHERE i.product_id = _product_id AND j.state <> 'ready'
      AND o.status NOT IN ('cancelled','expired','refunded'));
$$;
REVOKE ALL ON FUNCTION lhie_private.slot_open(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.lhie_product_available(_product_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(m.available AND m.checked_at > now() - interval '5 minutes' AND NOT c.paused
    AND p.delivery_mode = 'code' AND (p.store_id IS NULL OR s.is_platform AND s.status <> 'suspended')
    AND m.max_cost_idr <= LEAST(p.price, COALESCE(p.discount_price, p.price)) AND lhie_private.slot_open(p.id), false)
  FROM lhie_private.product_mapping m JOIN public.digital_products p ON p.id = m.product_id
  LEFT JOIN public.stores s ON s.id = p.store_id CROSS JOIN lhie_private.control c
  WHERE m.product_id = _product_id AND p.status = 'published' AND p.deleted_at IS NULL
    AND p.moderation_status = 'approved';
$$;
REVOKE ALL ON FUNCTION public.lhie_product_available(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lhie_product_available(uuid) TO anon, authenticated, service_role;

CREATE FUNCTION lhie_private.on_order_paid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE lhie_private.jobs SET state = 'awaiting_approval'
    WHERE order_id = NEW.id AND state = 'awaiting_payment';
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION lhie_private.on_order_paid() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER lhie_order_paid AFTER UPDATE OF status ON public.orders FOR EACH ROW
  WHEN (NEW.order_type = 'digital_product' AND NEW.status = 'paid' AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION lhie_private.on_order_paid();

CREATE FUNCTION lhie_private.is_paid(_order_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.orders WHERE id = _order_id AND status IN ('paid','completed'))
     AND EXISTS (SELECT 1 FROM public.payments WHERE order_id = _order_id AND status = 'paid')
     AND NOT EXISTS (SELECT 1 FROM public.refunds WHERE order_id = _order_id
       AND status IN ('requested','under_review','information_requested','approved','processing','completed'));
$$;
REVOKE ALL ON FUNCTION lhie_private.is_paid(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION lhie_private.entitlement_active(_order_id uuid, _item_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.digital_entitlements e
    JOIN public.orders o ON o.id = e.order_id AND o.user_id = e.user_id
    JOIN public.order_items i ON i.id = e.order_item_id AND i.order_id = e.order_id AND i.product_id = e.product_id
    WHERE e.order_id = _order_id AND e.order_item_id = _item_id AND e.revoked_at IS NULL
      AND (e.valid_until IS NULL OR e.valid_until > now()));
$$;
REVOKE ALL ON FUNCTION lhie_private.entitlement_active(uuid,uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION lhie_private.audit_admin(_actor_id uuid, _action text, _entity text, _id uuid, _after jsonb)
RETURNS void LANGUAGE sql SET search_path = '' AS $$
  INSERT INTO public.audit_logs (actor_id,actor_role,action,entity_type,entity_id,after_json)
  VALUES (_actor_id,(SELECT string_agg(role::text, ',' ORDER BY role::text) FROM public.user_roles WHERE user_id = _actor_id),
    _action,_entity,_id,_after);
$$;
REVOKE ALL ON FUNCTION lhie_private.audit_admin(uuid,text,text,uuid,jsonb) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.approve_lhie_purchase(_actor_id uuid, _order_id uuid, _amount_idr bigint, _credential text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.orders; j lhie_private.jobs; c lhie_private.control; actor uuid := _actor_id;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO c FROM lhie_private.control WHERE singleton FOR SHARE;
  IF c.paused THEN RAISE EXCEPTION 'SUPPLIER_PAUSED'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.user_id = actor OR o.status <> 'paid' OR NOT lhie_private.is_paid(_order_id)
    THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  SELECT * INTO j FROM lhie_private.jobs WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND OR j.state <> 'awaiting_approval' OR NOT lhie_private.entitlement_active(_order_id, j.order_item_id)
    THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF _amount_idr IS NULL OR _amount_idr <= 0 OR _amount_idr > LEAST(j.max_cost_idr, o.subtotal)
    THEN RAISE EXCEPTION 'SUPPLIER_COST_LIMIT'; END IF;
  IF j.quoted_amount IS DISTINCT FROM _amount_idr OR j.quoted_at IS NULL OR j.quoted_at <= now() - interval '5 minutes'
    OR j.quote_generation IS DISTINCT FROM c.generation OR _credential IS NULL OR j.credential_fingerprint IS DISTINCT FROM _credential
    THEN RAISE EXCEPTION 'SUPPLIER_QUOTE_REQUIRED'; END IF;

  UPDATE lhie_private.jobs SET state = 'approved', approved_by = actor, approved_amount = _amount_idr,
    purchase_key = gen_random_uuid(), purchase_body = jsonb_build_object(
      'product_id', j.lhie_product_id, 'quantity', 1, 'preference', 'idr_only',
      'expected_totals', jsonb_build_object('IDR', _amount_idr::text)
    )::text, dispatched_at = NULL, next_attempt_at = now(), attempts = 0, reason = NULL
    WHERE order_id = _order_id;
  PERFORM lhie_private.audit_admin(actor,'supplier.lhie.approve','order',_order_id,jsonb_build_object('amount_idr', _amount_idr));
END; $$;
REVOKE ALL ON FUNCTION public.approve_lhie_purchase(uuid,uuid,bigint,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_lhie_purchase(uuid,uuid,bigint,text) TO service_role;

CREATE FUNCTION public.claim_lhie_job(_order_id uuid, _credential text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE j lhie_private.jobs;
BEGIN
  PERFORM 1 FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT lhie_private.is_paid(_order_id) THEN RETURN NULL; END IF;
  SELECT * INTO j FROM lhie_private.jobs WHERE order_id = _order_id AND state IN ('approved','processing')
    AND next_attempt_at <= clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF _credential IS NULL OR j.credential_fingerprint IS DISTINCT FROM _credential THEN
    UPDATE lhie_private.jobs SET state = CASE WHEN j.dispatched_at IS NULL THEN 'awaiting_approval' ELSE 'review' END,
      quoted_amount = NULL, quoted_at = NULL, lease = NULL, reason = 'credential_changed' WHERE order_id = _order_id;
    RETURN NULL;
  END IF;
  UPDATE lhie_private.jobs SET lease = gen_random_uuid(),
    next_attempt_at = clock_timestamp() + interval '2 minutes', attempts = attempts + 1
    WHERE order_id = _order_id
    RETURNING * INTO j;
  RETURN jsonb_build_object('lease', j.lease, 'state', j.state, 'attempts', j.attempts,
    'purchase_body', j.purchase_body, 'purchase_key', j.purchase_key,
    'supplier_order_id', j.supplier_order_id, 'lhie_product_id', j.lhie_product_id);
END; $$;

CREATE FUNCTION public.begin_lhie_purchase(_order_id uuid, _lease uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE j lhie_private.jobs; c lhie_private.control;
BEGIN
  SELECT * INTO c FROM lhie_private.control WHERE singleton FOR SHARE;
  IF c.paused THEN
    UPDATE lhie_private.jobs SET lease = NULL, attempts = GREATEST(0, attempts - 1), next_attempt_at = clock_timestamp()
      WHERE order_id = _order_id AND state = 'approved' AND lease = _lease;
    RETURN false;
  END IF;
  PERFORM 1 FROM public.orders WHERE id = _order_id FOR UPDATE;
  SELECT * INTO j FROM lhie_private.jobs WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND OR j.state <> 'approved' OR _lease IS NULL OR j.lease IS DISTINCT FROM _lease
    OR j.next_attempt_at <= clock_timestamp() THEN RETURN false; END IF;
  IF NOT lhie_private.is_paid(_order_id) OR NOT lhie_private.entitlement_active(_order_id, j.order_item_id) THEN
    UPDATE lhie_private.jobs SET state = 'review', lease = NULL, reason = 'local_access_hold' WHERE order_id = _order_id;
    RETURN false;
  END IF;
  IF j.dispatched_at IS NULL AND (j.quoted_at IS NULL OR j.quoted_at <= clock_timestamp() - interval '5 minutes'
    OR j.quote_generation IS DISTINCT FROM c.generation) THEN
    UPDATE lhie_private.jobs SET state = 'awaiting_approval', quoted_amount = NULL, quoted_at = NULL,
      approved_amount = NULL, lease = NULL, reason = 'quote_expired' WHERE order_id = _order_id;
    RETURN false;
  END IF;
  IF j.dispatched_at <= clock_timestamp() - interval '23 hours' THEN
    UPDATE lhie_private.jobs SET state = 'review', lease = NULL, reason = 'replay_window_elapsed' WHERE order_id = _order_id;
    RETURN false;
  END IF;
  UPDATE lhie_private.jobs SET dispatched_at = COALESCE(dispatched_at, clock_timestamp()) WHERE order_id = _order_id;
  RETURN true;
END; $$;

CREATE FUNCTION public.finish_lhie_job(
  _order_id uuid, _lease uuid, _result text, _supplier_order_id uuid DEFAULT NULL,
  _invoice text DEFAULT NULL, _unit_id text DEFAULT NULL, _ciphertext text DEFAULT NULL,
  _retry_after integer DEFAULT NULL, _reason text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE j lhie_private.jobs; active boolean;
BEGIN
  PERFORM 1 FROM public.orders WHERE id = _order_id FOR UPDATE;
  SELECT * INTO j FROM lhie_private.jobs WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND OR _lease IS NULL OR j.lease IS DISTINCT FROM _lease OR j.next_attempt_at <= clock_timestamp()
    THEN RETURN false; END IF;
  active := lhie_private.is_paid(_order_id) AND lhie_private.entitlement_active(_order_id, j.order_item_id);
  IF _result = 'purchased' AND j.state = 'approved' AND j.dispatched_at IS NOT NULL AND _supplier_order_id IS NOT NULL
    AND length(_invoice) BETWEEN 1 AND 160 THEN
    UPDATE lhie_private.jobs SET state = CASE WHEN active THEN 'processing' ELSE 'review' END,
      supplier_order_id = _supplier_order_id, supplier_invoice = _invoice, next_attempt_at = clock_timestamp(),
      attempts = 0, lease = NULL, reason = CASE WHEN active THEN NULL ELSE 'local_access_hold' END
      WHERE order_id = _order_id;
    RETURN active;
  ELSIF _result = 'ready' AND j.state = 'processing' AND _supplier_order_id = j.supplier_order_id
    AND _unit_id ~ '^[1-9][0-9]{0,39}$' AND length(_ciphertext) <= 200000
    AND _ciphertext ~ '^v1:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+=*$' THEN
    IF NOT active THEN
      UPDATE lhie_private.jobs SET state = 'review', lease = NULL, reason = 'local_access_hold' WHERE order_id = _order_id;
      RETURN false;
    END IF;
    UPDATE lhie_private.jobs SET state = 'ready', delivery_unit_id = _unit_id,
      encrypted_delivery = _ciphertext, lease = NULL, reason = NULL WHERE order_id = _order_id;
  ELSIF _result = 'price_changed' AND j.state = 'approved' THEN
    UPDATE lhie_private.jobs SET state = CASE WHEN active THEN 'awaiting_approval' ELSE 'review' END,
      reason = CASE WHEN active THEN 'price_changed' ELSE 'local_access_hold' END,
      quoted_amount = NULL, quoted_at = NULL, approved_amount = NULL, dispatched_at = NULL, lease = NULL WHERE order_id = _order_id;
  ELSIF _result IN ('retry','review') THEN
    UPDATE lhie_private.jobs SET state = CASE WHEN _result = 'review' OR NOT active THEN 'review' ELSE j.state END,
      next_attempt_at = clock_timestamp() + make_interval(secs => GREATEST(10, COALESCE(_retry_after, 30))),
       reason = CASE WHEN NOT active AND _result = 'retry' THEN 'local_access_hold' ELSE LEFT(_reason, 80) END,
       lease = NULL WHERE order_id = _order_id;
  ELSE
    RAISE EXCEPTION 'INVALID_SUPPLIER_TRANSITION';
  END IF;
  RETURN true;
END; $$;

CREATE FUNCTION public.read_lhie_delivery(_buyer_id uuid, _entitlement_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT j.encrypted_delivery
  FROM lhie_private.jobs j JOIN public.digital_entitlements e
    ON e.order_item_id = j.order_item_id AND e.order_id = j.order_id
  JOIN public.orders o ON o.id = e.order_id AND o.user_id = e.user_id
  JOIN public.order_items i ON i.id = e.order_item_id AND i.order_id = e.order_id AND i.product_id = e.product_id
  WHERE e.id = _entitlement_id AND e.user_id = _buyer_id AND j.state = 'ready'
    AND e.revoked_at IS NULL AND (e.valid_until IS NULL OR e.valid_until > now())
    AND lhie_private.is_paid(j.order_id);
$$;

REVOKE ALL ON FUNCTION public.claim_lhie_job(uuid,text), public.begin_lhie_purchase(uuid,uuid), public.finish_lhie_job(uuid,uuid,text,uuid,text,text,text,integer,text),
  public.read_lhie_delivery(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_lhie_job(uuid,text), public.begin_lhie_purchase(uuid,uuid), public.finish_lhie_job(uuid,uuid,text,uuid,text,text,text,integer,text),
  public.read_lhie_delivery(uuid,uuid) TO service_role;

CREATE FUNCTION public.lhie_next_work() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_order uuid; v_mapping jsonb;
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
  SELECT j.order_id INTO v_order FROM lhie_private.jobs j CROSS JOIN lhie_private.control c
    WHERE (j.state = 'processing' OR (j.state = 'approved' AND NOT c.paused))
      AND j.next_attempt_at <= clock_timestamp()
    ORDER BY j.next_attempt_at, j.order_id LIMIT 1;
  SELECT jsonb_build_object('product_id', m.product_id, 'lhie_product_id', m.lhie_product_id,
    'max_cost_idr', m.max_cost_idr::text) INTO v_mapping
    FROM lhie_private.product_mapping m ORDER BY m.checked_at NULLS FIRST, m.product_id LIMIT 1;
  RETURN jsonb_build_object('order_id', v_order, 'mapping', v_mapping);
END; $$;

CREATE FUNCTION public.lhie_record_availability(_product_id uuid, _lhie_product_id text, _max_cost_idr bigint,
  _available boolean, _checked_at timestamptz) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE lhie_private.product_mapping SET available = _available, checked_at = _checked_at
    WHERE product_id = _product_id AND lhie_product_id = _lhie_product_id AND max_cost_idr = _max_cost_idr
      AND (checked_at IS NULL OR checked_at < _checked_at);
$$;

CREATE FUNCTION public.lhie_record_quote(_order_id uuid, _amount_idr bigint, _credential text, _generation uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF _credential IS NULL OR _credential !~ '^[a-f0-9]{64}$' OR NOT EXISTS (
    SELECT 1 FROM lhie_private.control WHERE singleton AND NOT paused AND generation = _generation FOR SHARE
  ) THEN RETURN false; END IF;
  UPDATE lhie_private.jobs j SET quoted_amount = _amount_idr, quoted_at = now(),
    credential_fingerprint = _credential, quote_generation = _generation
    FROM public.orders o WHERE j.order_id = _order_id AND o.id = j.order_id AND j.state = 'awaiting_approval'
    AND _amount_idr BETWEEN 1 AND LEAST(j.max_cost_idr, o.subtotal)
    AND lhie_private.is_paid(o.id) AND lhie_private.entitlement_active(o.id, j.order_item_id);
  RETURN FOUND;
END; $$;

CREATE FUNCTION public.lhie_admin_config(_actor_id uuid, _paused boolean DEFAULT NULL, _product_id uuid DEFAULT NULL,
  _lhie_product_id text DEFAULT NULL, _max_cost_idr bigint DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := _actor_id;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  PERFORM 1 FROM lhie_private.control WHERE singleton FOR UPDATE;
  IF _paused IS NOT NULL THEN
    IF NOT _paused AND NOT EXISTS (SELECT 1 FROM lhie_private.product_mapping
      WHERE available AND checked_at > now() - interval '5 minutes') THEN RAISE EXCEPTION 'SUPPLIER_UNAVAILABLE'; END IF;
    UPDATE lhie_private.control SET paused = _paused, generation = gen_random_uuid() WHERE singleton AND paused <> _paused;
    PERFORM lhie_private.audit_admin(actor,'supplier.lhie.pause','supplier',NULL,jsonb_build_object('paused',_paused));
  ELSE
    IF _max_cost_idr IS NULL OR _max_cost_idr <= 0 OR NOT EXISTS (
      SELECT 1 FROM public.digital_products p LEFT JOIN public.stores s ON s.id = p.store_id
      WHERE p.id = _product_id AND p.delivery_mode = 'code' AND p.deleted_at IS NULL
        AND (p.store_id IS NULL OR s.is_platform AND s.status <> 'suspended')
        AND _max_cost_idr <= LEAST(p.price, COALESCE(p.discount_price,p.price))
    ) THEN RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING'; END IF;
    IF NOT (SELECT paused FROM lhie_private.control WHERE singleton) THEN RAISE EXCEPTION 'SUPPLIER_PAUSE_REQUIRED'; END IF;
    IF EXISTS (SELECT 1 FROM lhie_private.product_mapping WHERE product_id <> _product_id)
      THEN RAISE EXCEPTION 'SUPPLIER_ONE_SKU'; END IF;
    INSERT INTO lhie_private.product_mapping AS m (product_id, lhie_product_id, max_cost_idr)
      VALUES (_product_id, _lhie_product_id, _max_cost_idr)
      ON CONFLICT (product_id) DO UPDATE SET lhie_product_id = excluded.lhie_product_id,
        max_cost_idr = excluded.max_cost_idr, available = false, checked_at = NULL;
    PERFORM lhie_private.audit_admin(actor,'supplier.lhie.mapping','digital_product',_product_id,
      jsonb_build_object('lhie_product_id',_lhie_product_id,'max_cost_idr',_max_cost_idr));
  END IF;
END; $$;

CREATE FUNCTION public.lhie_admin_state(_actor_id uuid, _order_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := _actor_id;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  RETURN jsonb_build_object(
    'paused', (SELECT paused FROM lhie_private.control WHERE singleton),
    'generation', (SELECT generation FROM lhie_private.control WHERE singleton),
    'mapping', (SELECT jsonb_build_object('product_id',m.product_id,'lhie_product_id',m.lhie_product_id,
      'max_cost_idr',m.max_cost_idr::text,'name',p.name,'slug',p.slug,'available',COALESCE(m.available AND m.checked_at > now() - interval '5 minutes',false),
      'checked_at',m.checked_at) FROM lhie_private.product_mapping m JOIN public.digital_products p ON p.id = m.product_id LIMIT 1),
    'jobs', (SELECT COALESCE(jsonb_agg(to_jsonb(q)), '[]'::jsonb) FROM (
      SELECT j.order_id, o.order_number, i.name_snapshot AS name, j.state, j.lhie_product_id,
        LEAST(j.max_cost_idr,o.subtotal)::text AS max_cost_idr, j.approved_amount::text AS approved_amount,
        j.supplier_invoice, j.dispatched_at, j.reason
      FROM lhie_private.jobs j JOIN public.orders o ON o.id = j.order_id
      JOIN public.order_items i ON i.id = j.order_item_id
      WHERE (_order_id IS NULL OR j.order_id = _order_id) AND j.state IN ('awaiting_approval','approved','processing','review')
      ORDER BY j.state <> 'awaiting_approval', j.order_id LIMIT 30
    ) q)
  );
END; $$;

CREATE FUNCTION public.lhie_order_progress(_order_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN j.state = 'awaiting_payment' THEN 'awaiting_payment'
    WHEN NOT lhie_private.is_paid(o.id) OR NOT lhie_private.entitlement_active(o.id,j.order_item_id) THEN 'review'
    ELSE j.state END FROM lhie_private.jobs j JOIN public.orders o ON o.id = j.order_id
    WHERE o.id = _order_id AND o.user_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.lhie_next_work(), public.lhie_record_quote(uuid,bigint,text,uuid),
  public.lhie_record_availability(uuid,text,bigint,boolean,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lhie_next_work(), public.lhie_record_quote(uuid,bigint,text,uuid),
  public.lhie_record_availability(uuid,text,bigint,boolean,timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.lhie_admin_config(uuid,boolean,uuid,text,bigint), public.lhie_admin_state(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lhie_admin_config(uuid,boolean,uuid,text,bigint), public.lhie_admin_state(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.lhie_order_progress(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lhie_order_progress(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.claim_stock_code(_entitlement_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ent record; v_mode text; v_code_id uuid;
BEGIN
  SELECT * INTO v_ent FROM public.digital_entitlements WHERE id = _entitlement_id;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM lhie_private.jobs WHERE order_item_id = v_ent.order_item_id) THEN RETURN NULL; END IF;

  SELECT delivery_mode INTO v_mode FROM public.digital_products WHERE id = v_ent.product_id;
  IF COALESCE(v_mode, 'shared') <> 'code' THEN RETURN NULL; END IF;

  SELECT id INTO v_code_id FROM public.product_stock_codes WHERE assigned_entitlement_id = _entitlement_id LIMIT 1;
  IF v_code_id IS NOT NULL THEN RETURN v_code_id; END IF;

  SELECT id INTO v_code_id FROM public.product_stock_codes
    WHERE product_id = v_ent.product_id AND status = 'available' AND (expires_at IS NULL OR expires_at > now())
    ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1;
  IF v_code_id IS NULL THEN RETURN NULL; END IF;

  UPDATE public.product_stock_codes SET status = 'assigned', assigned_entitlement_id = _entitlement_id,
    assigned_at = now() WHERE id = v_code_id;
  RETURN v_code_id;
END; $$;

CREATE OR REPLACE FUNCTION public.assign_stock_codes_for_order(_order_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e record; v_code uuid; v_missing integer := 0;
BEGIN
  FOR e IN
    SELECT de.id, p.name FROM public.digital_entitlements de
    JOIN public.digital_products p ON p.id = de.product_id
    WHERE de.order_id = _order_id AND de.revoked_at IS NULL AND p.delivery_mode = 'code'
      AND NOT EXISTS (SELECT 1 FROM lhie_private.jobs j WHERE j.order_item_id = de.order_item_id)
  LOOP
    v_code := public.claim_stock_code(e.id);
    IF v_code IS NULL THEN
      v_missing := v_missing + 1;
      INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
      VALUES ('stock_shortage', 'order', _order_id, 'Stok kode habis untuk ' || e.name,
        'Pesanan sudah lunas tetapi belum ada kode/link tersedia. Menunggu kiriman otomatis atau input manual.', 'urgent')
      ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open','in_progress','blocked') DO NOTHING;
    END IF;
  END LOOP;
  RETURN v_missing;
END; $$;

CREATE OR REPLACE FUNCTION public.digital_receipt_items(_order_id uuid)
RETURNS TABLE(item_id uuid, name text, delivery_mode text, ready boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT oi.id, oi.name_snapshot, COALESCE(oi.metadata->>'delivery_mode', p.delivery_mode, 'shared'),
    COALESCE(de.id IS NOT NULL AND de.product_id = oi.product_id AND de.user_id = o.user_id AND de.revoked_at IS NULL
      AND (de.valid_until IS NULL OR de.valid_until > now())
      AND CASE WHEN j.order_id IS NOT NULL THEN j.state = 'ready' AND lhie_private.is_paid(j.order_id)
      ELSE COALESCE(oi.metadata->>'delivery_mode', p.delivery_mode, 'shared') = p.delivery_mode
      AND CASE p.delivery_mode
        WHEN 'code' THEN EXISTS (SELECT 1 FROM public.product_stock_codes c
          WHERE c.product_id = de.product_id AND c.assigned_entitlement_id = de.id
            AND c.status = 'assigned' AND length(btrim(c.code)) > 0
            AND (c.expires_at IS NULL OR c.expires_at > now()))
        WHEN 'unique' THEN EXISTS (SELECT 1 FROM public.digital_product_files f
          JOIN storage.objects so ON so.bucket_id = 'product-files' AND so.name = f.storage_path
          WHERE f.product_id = de.product_id AND f.assigned_entitlement_id = de.id AND f.is_active)
        WHEN 'shared' THEN EXISTS (SELECT 1 FROM storage.objects so
          WHERE so.bucket_id = 'product-files' AND so.name = (
            SELECT f.storage_path FROM public.digital_product_files f
            WHERE f.product_id = de.product_id AND f.is_active AND f.assigned_entitlement_id IS NULL
            ORDER BY f.created_at DESC LIMIT 1))
        ELSE false END END, false)
  FROM public.orders o JOIN public.order_items oi ON oi.order_id = o.id
  LEFT JOIN public.digital_products p ON p.id = oi.product_id
  LEFT JOIN public.digital_entitlements de ON de.order_item_id = oi.id AND de.order_id = o.id
  LEFT JOIN lhie_private.jobs j ON j.order_item_id = oi.id
  WHERE o.id = _order_id AND oi.item_type = 'digital_product';
$$;

CREATE OR REPLACE FUNCTION public.stock_code_demand() RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(row), '[]'::jsonb) FROM (
    SELECT jsonb_build_object('product_id', p.id, 'slug', p.slug, 'name', p.name,
      'available', (SELECT count(*) FROM public.product_stock_codes c WHERE c.product_id = p.id
        AND c.status = 'available' AND (c.expires_at IS NULL OR c.expires_at > now())),
      'waiting', (SELECT count(*) FROM public.digital_entitlements de WHERE de.product_id = p.id
        AND de.revoked_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM lhie_private.jobs j WHERE j.order_item_id = de.order_item_id)
        AND NOT EXISTS (SELECT 1 FROM public.product_stock_codes c WHERE c.assigned_entitlement_id = de.id))
    ) AS row FROM public.digital_products p WHERE p.delivery_mode = 'code' AND p.deleted_at IS NULL
  ) s;
$$;
REVOKE ALL ON FUNCTION public.stock_code_demand() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_digital_order(
  _product_id uuid, _quantity integer, _idempotency_key text,
  _customer_note text DEFAULT NULL::text, _variant_id uuid DEFAULT NULL::uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_p record; v_qty integer; v_unit bigint; v_subtotal bigint; v_fee bigint; v_total bigint;
  v_order_id uuid; v_order_number text; v_item_id uuid; v_expiry timestamptz; v_existing uuid;
  v_store public.stores; v_variant record; v_variant_id uuid; v_variant_name text; v_item_name text; v_meta jsonb;
  v_supplier lhie_private.product_mapping;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(v_user, 'orders.create') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _idempotency_key IS NULL OR length(_idempotency_key) < 8 THEN RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY'; END IF;

  SELECT o.id INTO v_existing FROM public.payments p JOIN public.orders o ON o.id = p.order_id
    WHERE p.idempotency_key = _idempotency_key AND o.user_id = v_user;
  IF v_existing IS NOT NULL THEN
    SELECT order_number INTO v_order_number FROM public.orders WHERE id = v_existing;
    RETURN jsonb_build_object('order_id', v_existing, 'order_number', v_order_number, 'duplicate', true);
  END IF;

  SELECT * INTO v_p FROM public.digital_products WHERE id = _product_id AND status = 'published'
    AND deleted_at IS NULL AND moderation_status = 'approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'PRODUCT_UNAVAILABLE'; END IF;

  IF v_p.store_id IS NOT NULL THEN
    SELECT * INTO v_store FROM public.stores WHERE id = v_p.store_id;
    IF v_store.status = 'suspended' THEN RAISE EXCEPTION 'STORE_SUSPENDED'; END IF;
    IF v_store.owner_id = v_user THEN RAISE EXCEPTION 'SELF_PURCHASE_DENIED'; END IF;
  END IF;

  PERFORM 1 FROM lhie_private.control WHERE singleton FOR SHARE;
  SELECT * INTO v_supplier FROM lhie_private.product_mapping WHERE product_id = v_p.id FOR UPDATE;
  v_qty := GREATEST(1, LEAST(COALESCE(_quantity, 1), 10));
  IF v_supplier.product_id IS NOT NULL THEN
    IF v_p.delivery_mode IS DISTINCT FROM 'code' OR
      (v_p.store_id IS NOT NULL AND NOT COALESCE(v_store.is_platform, false))
      THEN RAISE EXCEPTION 'PRODUCT_UNAVAILABLE'; END IF;
    IF COALESCE(_quantity, 1) <> 1 THEN RAISE EXCEPTION 'INVALID_SUPPLIER_QUANTITY'; END IF;
    IF NOT COALESCE(public.lhie_product_available(v_p.id), false) THEN RAISE EXCEPTION 'SUPPLIER_UNAVAILABLE'; END IF;
  ELSIF COALESCE(v_p.delivery_mode, 'shared') IN ('unique', 'code') THEN
    v_qty := 1;
    IF COALESCE(v_p.available_stock, 0) < 1 THEN RAISE EXCEPTION 'OUT_OF_STOCK'; END IF;
  END IF;

  IF _variant_id IS NOT NULL THEN
    IF COALESCE(v_p.delivery_mode, 'shared') <> 'shared' THEN RAISE EXCEPTION 'VARIANT_UNAVAILABLE'; END IF;
    SELECT id, name, price, discount_price INTO v_variant FROM public.product_variants
      WHERE id = _variant_id AND product_id = v_p.id AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'VARIANT_UNAVAILABLE'; END IF;
    v_unit := CASE WHEN v_variant.discount_price IS NOT NULL AND v_variant.discount_price < v_variant.price
      THEN v_variant.discount_price ELSE v_variant.price END;
    v_variant_id := v_variant.id;
    v_variant_name := v_variant.name;
    v_item_name := v_p.name || ' — ' || v_variant.name;
  ELSE
    IF COALESCE(v_p.delivery_mode, 'shared') = 'shared' AND EXISTS (
      SELECT 1 FROM public.product_variants WHERE product_id = v_p.id AND is_active
    ) THEN RAISE EXCEPTION 'VARIANT_REQUIRED'; END IF;
    v_unit := CASE WHEN v_p.discount_price IS NOT NULL AND v_p.discount_price < v_p.price
      THEN v_p.discount_price ELSE v_p.price END;
    v_item_name := v_p.name;
  END IF;

  v_subtotal := v_unit * v_qty;
  v_fee := public.setting_int('admin_fee', 0);
  v_total := v_subtotal + v_fee;
  v_expiry := now() + (public.setting_int('order_expiry_hours', 24) || ' hours')::interval;
  v_meta := jsonb_build_object('version', v_p.version, 'download_limit', v_p.download_limit,
    'validity_days', v_p.validity_days, 'delivery_mode', COALESCE(v_p.delivery_mode, 'shared'));
  IF v_variant_id IS NOT NULL THEN
    v_meta := v_meta || jsonb_build_object('variant_id', v_variant_id, 'variant_name', v_variant_name);
  END IF;

  INSERT INTO public.orders (user_id, order_type, status, subtotal, admin_fee, total, customer_note, expired_at)
  VALUES (v_user, 'digital_product', 'awaiting_payment', v_subtotal, v_fee, v_total, NULLIF(_customer_note,''), v_expiry)
  RETURNING id, order_number INTO v_order_id, v_order_number;

  INSERT INTO public.order_items
    (order_id, item_type, product_id, store_id, store_name_snapshot, name_snapshot, sku_snapshot, unit_price, quantity, total, metadata)
  VALUES (v_order_id, 'digital_product', v_p.id, v_p.store_id, (SELECT name FROM public.stores WHERE id = v_p.store_id),
    v_item_name, v_p.slug, v_unit, v_qty, v_subtotal, v_meta)
  RETURNING id INTO v_item_id;

  IF v_supplier.product_id IS NOT NULL THEN
    INSERT INTO lhie_private.jobs (order_id, order_item_id, lhie_product_id, max_cost_idr)
    VALUES (v_order_id, v_item_id, v_supplier.lhie_product_id, v_supplier.max_cost_idr);
  END IF;

  INSERT INTO public.invoices (order_id, customer_snapshot, currency, subtotal, admin_fee, total, status, due_at)
  SELECT v_order_id, jsonb_build_object('name', pr.full_name, 'email', pr.email), 'IDR', v_subtotal, v_fee, v_total, 'issued', v_expiry
  FROM public.profiles pr WHERE pr.id = v_user;

  INSERT INTO public.payments (order_id, user_id, provider, method, status, expected_amount, idempotency_key, expired_at)
  VALUES (v_order_id, v_user, 'manual', 'dana', 'waiting_payment', v_total, _idempotency_key, v_expiry);

  INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES (v_order_id, NULL, 'awaiting_payment', v_user, 'customer', 'Pesanan dibuat, menunggu pembayaran.');

  INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
  VALUES (v_user, 'order.created', 'Pesanan dibuat', 'Pesanan ' || v_order_number || ' menunggu pembayaran.', 'order', v_order_id);

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, after_json)
  VALUES (v_user, 'customer', 'order.create', 'order', v_order_id,
    jsonb_build_object('total', v_total, 'product_id', v_p.id, 'quantity', v_qty, 'store_id', v_p.store_id, 'variant_id', v_variant_id));

  RETURN jsonb_build_object('order_id', v_order_id, 'order_number', v_order_number, 'duplicate', false);
END;
$function$;
