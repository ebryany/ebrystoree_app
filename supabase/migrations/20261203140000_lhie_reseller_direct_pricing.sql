-- ============================================================================
-- RESELLER JALUR 1 & JALUR 2: HARGA KHUSUS RESELLER DI PRODUK RESMI PLATFORM
--
-- Memungkinkan dua jalur penjualan reseller berjalan berdampingan tanpa
-- kanibalisme harga:
--   - Jalur 1 (Reseller Otomatis di toko seller): pembeli umum melihat harga
--     retail pada Toko Resmi maupun toko reseller; transaksi toko reseller
--     memakai auto-split tanpa memotong saldo top-up seller.
--   - Jalur 2 (Belanja langsung pakai Saldo Ebrystore / checkout di produk
--     resmi untuk jual manual WA/IG): akun yang memiliki toko aktif dengan
--     stores.reseller_enabled = true otomatis mendapat harga modal reseller
--     (lhie_private.reseller_catalog.reseller_cost_idr) saat membeli produk
--     resmi platform yang dibuka di katalog reseller, selama harga tersebut
--     lebih hemat dari harga retail dan >= batas modal supplier (max_cost_idr).
--
-- Keamanan:
--   - Harga final 100% dihitung dan ditegakkan di Postgres (create_digital_order).
--   - Hanya berlaku pada produk resmi platform (ownership_kind = 'platform'),
--     TIDAK pernah memotong harga produk milik seller lain.
--   - White-label: tidak pernah mengirim SKU supplier maupun biaya beli asli.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) RPC penawaran harga khusus reseller untuk tampilan halaman produk & checkout
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_reseller_direct_price(_product_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_retail bigint;
  v_reseller bigint;
  v_min bigint;
  v_max_cost bigint;
BEGIN
  IF v_user IS NULL THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.stores s
     WHERE s.owner_id = v_user
       AND s.status = 'active'
       AND s.reseller_enabled
  ) THEN
    RETURN NULL;
  END IF;

  SELECT
    LEAST(p.price, COALESCE(p.discount_price, p.price)),
    rc.reseller_cost_idr,
    rc.min_selling_price_idr,
    m.max_cost_idr
  INTO v_retail, v_reseller, v_min, v_max_cost
  FROM lhie_private.product_mapping m
  JOIN public.digital_products p ON p.id = m.product_id
  LEFT JOIN public.stores ps ON ps.id = p.store_id
  JOIN lhie_private.reseller_catalog rc
    ON rc.lhie_product_id = m.lhie_product_id
   AND rc.enabled
  WHERE m.product_id = _product_id
    AND m.ownership_kind = 'platform'
    AND m.active
    AND p.status = 'published'
    AND p.deleted_at IS NULL
    AND p.moderation_status = 'approved'
    AND p.delivery_mode = 'code'
    AND (p.store_id IS NULL OR (ps.is_platform AND ps.status <> 'suspended'));

  IF NOT FOUND
     OR v_reseller IS NULL
     OR v_retail IS NULL
     OR v_reseller >= v_retail
     OR v_reseller < v_max_cost THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'eligible', true,
    'reseller_price', v_reseller::text,
    'retail_price', v_retail::text,
    'savings', (v_retail - v_reseller)::text,
    'min_selling_price', v_min::text
  );
END;
$$;

REVOKE ALL ON FUNCTION public.my_reseller_direct_price(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_reseller_direct_price(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2) Checkout digital: terapkan harga khusus reseller pada produk resmi platform
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_digital_order(
  _product_id uuid,
  _quantity integer,
  _idempotency_key text,
  _customer_note text DEFAULT NULL::text,
  _variant_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_p record;
  v_qty integer;
  v_unit bigint;
  v_retail_unit bigint;
  v_subtotal bigint;
  v_fee bigint;
  v_total bigint;
  v_order_id uuid;
  v_order_number text;
  v_item_id uuid;
  v_expiry timestamptz;
  v_existing uuid;
  v_store public.stores;
  v_variant record;
  v_variant_id uuid;
  v_variant_name text;
  v_item_name text;
  v_meta jsonb;
  v_supplier lhie_private.product_mapping;
  v_pending_qty bigint := 0;
  v_lhie_mins integer;
  v_reseller_cost bigint;
  v_direct_reseller_price bigint;
  v_direct_reseller_applied boolean := false;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(v_user, 'orders.create') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _idempotency_key IS NULL OR length(_idempotency_key) < 8 THEN RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY'; END IF;

  SELECT o.id INTO v_existing
    FROM public.payments p
    JOIN public.orders o ON o.id = p.order_id
   WHERE p.idempotency_key = _idempotency_key AND o.user_id = v_user;
  IF v_existing IS NOT NULL THEN
    SELECT order_number INTO v_order_number FROM public.orders WHERE id = v_existing;
    RETURN jsonb_build_object('order_id', v_existing, 'order_number', v_order_number, 'duplicate', true);
  END IF;

  IF COALESCE((SELECT value = 'true'::jsonb FROM public.system_settings WHERE key = 'feature_checkout'), true) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHECKOUT_DISABLED';
  END IF;

  SELECT * INTO v_p
    FROM public.digital_products
   WHERE id = _product_id AND status = 'published' AND deleted_at IS NULL AND moderation_status = 'approved';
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
    IF v_p.delivery_mode IS DISTINCT FROM 'code'
       OR (v_p.store_id IS NOT NULL
           AND NOT COALESCE(v_store.is_platform, false)
           AND v_supplier.ownership_kind IS DISTINCT FROM 'reseller')
       OR (v_supplier.ownership_kind = 'reseller'
           AND (v_p.store_id IS NULL OR v_supplier.store_id IS DISTINCT FROM v_p.store_id))
    THEN RAISE EXCEPTION 'PRODUCT_UNAVAILABLE'; END IF;
    IF COALESCE(_quantity, 1) <> 1 THEN RAISE EXCEPTION 'INVALID_SUPPLIER_QUANTITY'; END IF;
    IF NOT COALESCE(public.lhie_product_available(v_p.id), false) THEN RAISE EXCEPTION 'SUPPLIER_UNAVAILABLE'; END IF;
    IF EXISTS (
      SELECT 1
        FROM public.orders o
        JOIN public.order_items oi ON oi.order_id = o.id
       WHERE o.user_id = v_user
         AND oi.product_id = v_p.id
         AND o.status = 'awaiting_payment'
         AND (o.expired_at IS NULL OR o.expired_at > now())
    ) THEN
      RAISE EXCEPTION 'USER_ORDER_PENDING';
    END IF;
  ELSIF COALESCE(v_p.delivery_mode, 'shared') IN ('unique', 'code') THEN
    v_qty := 1;
    -- Serialize scarce local stock checks so concurrent checkouts cannot oversell.
    SELECT * INTO v_p
      FROM public.digital_products
     WHERE id = _product_id AND status = 'published' AND deleted_at IS NULL AND moderation_status = 'approved'
       FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'PRODUCT_UNAVAILABLE'; END IF;

    SELECT COALESCE(SUM(oi.quantity), 0) INTO v_pending_qty
      FROM public.order_items oi
      JOIN public.orders o ON o.id = oi.order_id
     WHERE oi.product_id = v_p.id
       AND oi.item_type = 'digital_product'
       AND o.status IN ('awaiting_payment', 'payment_under_review')
       AND (o.status = 'payment_under_review' OR o.expired_at IS NULL OR o.expired_at > now());

    IF (COALESCE(v_p.available_stock, 0) - v_pending_qty) < 1 THEN
      RAISE EXCEPTION 'OUT_OF_STOCK';
    END IF;
  END IF;

  IF _variant_id IS NOT NULL THEN
    IF COALESCE(v_p.delivery_mode, 'shared') <> 'shared' THEN RAISE EXCEPTION 'VARIANT_UNAVAILABLE'; END IF;
    SELECT id, name, price, discount_price INTO v_variant
      FROM public.product_variants
     WHERE id = _variant_id AND product_id = v_p.id AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'VARIANT_UNAVAILABLE'; END IF;
    v_unit := CASE WHEN v_variant.discount_price IS NOT NULL AND v_variant.discount_price < v_variant.price
      THEN v_variant.discount_price ELSE v_variant.price END;
    v_variant_id := v_variant.id;
    v_variant_name := v_variant.name;
    v_item_name := v_p.name || ' - ' || v_variant.name;
  ELSE
    IF COALESCE(v_p.delivery_mode, 'shared') = 'shared' AND EXISTS (
      SELECT 1 FROM public.product_variants WHERE product_id = v_p.id AND is_active
    ) THEN RAISE EXCEPTION 'VARIANT_REQUIRED'; END IF;
    v_unit := CASE WHEN v_p.discount_price IS NOT NULL AND v_p.discount_price < v_p.price
      THEN v_p.discount_price ELSE v_p.price END;
    v_item_name := v_p.name;
  END IF;

  v_retail_unit := v_unit;

  -- Jalur 1: Modal reseller dikunci saat checkout pada produk toko reseller.
  IF v_supplier.product_id IS NOT NULL AND v_supplier.ownership_kind = 'reseller' THEN
    SELECT rc.reseller_cost_idr INTO v_reseller_cost
      FROM lhie_private.reseller_catalog rc
     WHERE rc.id = v_supplier.reseller_catalog_id AND rc.enabled;
    IF v_reseller_cost IS NULL OR v_reseller_cost > v_unit THEN
      RAISE EXCEPTION 'SUPPLIER_UNAVAILABLE';
    END IF;
  -- Jalur 2: Harga khusus reseller otomatis berlaku saat akun reseller aktif
  -- membeli langsung produk resmi platform (memakai saldo maupun pembayaran biasa).
  ELSIF v_supplier.product_id IS NOT NULL
        AND v_supplier.ownership_kind = 'platform'
        AND v_variant_id IS NULL THEN
    SELECT rc.reseller_cost_idr
      INTO v_direct_reseller_price
      FROM lhie_private.reseller_catalog rc
     WHERE rc.lhie_product_id = v_supplier.lhie_product_id
       AND rc.enabled
       AND EXISTS (
         SELECT 1
           FROM public.stores s
          WHERE s.owner_id = v_user
            AND s.status = 'active'
            AND s.reseller_enabled
       );
    IF v_direct_reseller_price IS NOT NULL
       AND v_direct_reseller_price < v_unit
       AND v_direct_reseller_price >= v_supplier.max_cost_idr THEN
      v_unit := v_direct_reseller_price;
      v_direct_reseller_applied := true;
    END IF;
  END IF;

  v_subtotal := v_unit * v_qty;
  v_fee := public.setting_int('admin_fee', 0);
  v_total := v_subtotal + v_fee;

  IF v_supplier.product_id IS NOT NULL THEN
    v_lhie_mins := LEAST(
      GREATEST(public.setting_int('order_expiry_hours', 24)::int * 60, 15),
      GREATEST(public.setting_int('lhie_order_expiry_minutes', 15)::int, 5)
    );
    v_expiry := now() + make_interval(mins => v_lhie_mins);
  ELSE
    v_expiry := now() + (public.setting_int('order_expiry_hours', 24) || ' hours')::interval;
  END IF;

  v_meta := jsonb_build_object(
    'version', v_p.version,
    'download_limit', v_p.download_limit,
    'validity_days', v_p.validity_days,
    'delivery_mode', COALESCE(v_p.delivery_mode, 'shared')
  );
  IF v_variant_id IS NOT NULL THEN
    v_meta := v_meta || jsonb_build_object('variant_id', v_variant_id, 'variant_name', v_variant_name);
  END IF;
  IF v_direct_reseller_applied THEN
    v_meta := v_meta || jsonb_build_object(
      'pricing_tier', 'reseller_direct',
      'retail_unit_price', v_retail_unit
    );
  END IF;

  INSERT INTO public.orders
    (user_id, order_type, status, subtotal, admin_fee, total, amount_due, customer_note, expired_at)
  VALUES
    (v_user, 'digital_product', 'awaiting_payment', v_subtotal, v_fee, v_total, v_total, NULLIF(_customer_note, ''), v_expiry)
  RETURNING id, order_number INTO v_order_id, v_order_number;

  INSERT INTO public.order_items
    (order_id, item_type, product_id, store_id, store_name_snapshot, name_snapshot, sku_snapshot, unit_price, quantity, total, metadata)
  VALUES
    (v_order_id, 'digital_product', v_p.id, v_p.store_id, (SELECT name FROM public.stores WHERE id = v_p.store_id),
     v_item_name, v_p.slug, v_unit, v_qty, v_subtotal, v_meta)
  RETURNING id INTO v_item_id;

  IF v_supplier.product_id IS NOT NULL THEN
    INSERT INTO lhie_private.jobs
      (order_id, order_item_id, lhie_product_id, max_cost_idr, reseller_store_id, reseller_cost_idr)
    VALUES
      (v_order_id, v_item_id, v_supplier.lhie_product_id, v_supplier.max_cost_idr,
       CASE WHEN v_supplier.ownership_kind = 'reseller' THEN v_p.store_id END,
       CASE WHEN v_supplier.ownership_kind = 'reseller' THEN v_reseller_cost END);
  END IF;

  INSERT INTO public.invoices (order_id, customer_snapshot, currency, subtotal, admin_fee, total, status, due_at)
  SELECT v_order_id, jsonb_build_object('name', pr.full_name, 'email', pr.email), 'IDR', v_subtotal, v_fee, v_total, 'issued', v_expiry
    FROM public.profiles pr WHERE pr.id = v_user;

  INSERT INTO public.payments (order_id, user_id, provider, method, status, expected_amount, idempotency_key, expired_at)
  VALUES (v_order_id, v_user, 'manual', 'dana', 'waiting_payment', v_total, _idempotency_key, v_expiry);

  INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES (v_order_id, NULL, 'awaiting_payment', v_user, 'customer', 'Pesanan dibuat, menunggu pembayaran.');

  INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
  VALUES (v_user, 'order.created', 'Pesanan dibuat',
          'Pesanan ' || v_order_number || ' menunggu pembayaran.', 'order', v_order_id);

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, after_json)
  VALUES (v_user, 'customer', 'order.create', 'order', v_order_id,
          jsonb_build_object('total', v_total, 'product_id', v_p.id, 'quantity', v_qty,
                             'store_id', v_p.store_id, 'variant_id', v_variant_id,
                             'pricing_tier', CASE WHEN v_direct_reseller_applied THEN 'reseller_direct' ELSE 'standard' END));

  RETURN jsonb_build_object('order_id', v_order_id, 'order_number', v_order_number, 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.create_digital_order(uuid, integer, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_digital_order(uuid, integer, text, text, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3) Katalog seller reseller: sertakan slug produk resmi (white-label)
--    untuk pintasan Jalur 2 (beli langsung pakai Saldo Ebrystore)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.seller_reseller_catalog()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_store public.stores;
  v_ready boolean := false;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;

  SELECT * INTO v_store FROM public.stores WHERE owner_id = v_user;
  IF NOT FOUND OR v_store.status <> 'active' OR NOT v_store.reseller_enabled THEN
    RETURN jsonb_build_object(
      'enabled', false,
      'store_active', COALESCE(v_store.status = 'active', false),
      'supplier_ready', false,
      'items', '[]'::jsonb
    );
  END IF;

  SELECT c.enabled AND c.api_key_enc IS NOT NULL AND NOT c.paused
    INTO v_ready
    FROM lhie_private.control c
   WHERE c.singleton;

  RETURN jsonb_build_object(
    'enabled', true,
    'store_active', true,
    'supplier_ready', COALESCE(v_ready, false),
    'items', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.available DESC, x.name ASC), '[]'::jsonb) FROM (
      SELECT
        rc.id,
        rc.default_name AS name,
        rc.default_short_description AS short_description,
        rc.default_description AS description,
        rc.default_category_id AS category_id,
        cat.name AS category_name,
        rc.default_thumbnail_url AS thumbnail_url,
        rc.reseller_cost_idr::text AS reseller_cost_idr,
        rc.min_selling_price_idr::text AS min_selling_price_idr,
        COALESCE(cc.is_available AND cc.quantity_available AND COALESCE(cc.stock_available, 1) > 0
          AND cc.idr_eligible AND cc.idr_total IS NOT NULL
          AND cc.idr_total <= rc.max_supplier_cost_idr, false) AS available,
        cc.stock_available AS stock,
        mine.product_id AS my_product_id,
        mine.slug AS my_product_slug,
        mine.status AS my_product_status,
        plat.slug AS platform_product_slug
      FROM lhie_private.reseller_catalog rc
      LEFT JOIN lhie_private.catalog_cache cc ON cc.lhie_product_id = rc.lhie_product_id
      LEFT JOIN public.categories cat ON cat.id = rc.default_category_id
      LEFT JOIN LATERAL (
        SELECT p.id AS product_id, p.slug, p.status
          FROM lhie_private.product_mapping m
          JOIN public.digital_products p ON p.id = m.product_id
         WHERE m.ownership_kind = 'reseller'
           AND m.store_id = v_store.id
           AND m.reseller_catalog_id = rc.id
           AND p.deleted_at IS NULL
         LIMIT 1
      ) mine ON true
      LEFT JOIN LATERAL (
        SELECT p2.slug
          FROM lhie_private.product_mapping pm
          JOIN public.digital_products p2 ON p2.id = pm.product_id
          LEFT JOIN public.stores ps ON ps.id = p2.store_id
         WHERE pm.ownership_kind = 'platform'
           AND pm.lhie_product_id = rc.lhie_product_id
           AND pm.active
           AND p2.status = 'published'
           AND p2.deleted_at IS NULL
           AND p2.moderation_status = 'approved'
           AND p2.delivery_mode = 'code'
           AND (p2.store_id IS NULL OR (ps.is_platform AND ps.status <> 'suspended'))
         LIMIT 1
      ) plat ON true
      WHERE rc.enabled
    ) x)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.seller_reseller_catalog() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_reseller_catalog() TO authenticated;

-- ============================================================================
-- Rollback (manual):
--   DROP FUNCTION public.my_reseller_direct_price(uuid);
--   Terapkan ulang definisi public.create_digital_order dan
--   public.seller_reseller_catalog dari migrasi 20261203120000.
-- ============================================================================
