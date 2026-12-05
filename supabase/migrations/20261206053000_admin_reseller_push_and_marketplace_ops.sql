-- ============================================================================
-- ADMIN RESELLER PUSH TO MARKETPLACE & MARKETPLACE OPS MONITORING
--
-- Menambahkan 4 RPC admin (khusus service_role, fail-closed RBAC):
--   1. public.admin_push_reseller_product_to_store:
--      Admin menambahkan produk dari katalog reseller langsung ke etalase
--      toko mitra reseller di marketplace (status published atau draft),
--      lengkap dengan validasi white-label, validasi harga >= modal/min,
--      audit log, dan notifikasi otomatis ke pemilik toko.
--   2. public.admin_reseller_marketplace_overview:
--      Monitoring terpadu seluruh listing reseller di marketplace (termasuk
--      deteksi harga di bawah modal/min & status checkout_ready) serta daftar
--      transaksi pesanan reseller (tanpa PII pembeli).
--   3. public.admin_set_reseller_listing_status:
--      Admin dapat menjeda (draft) atau menayangkan ulang (published) 1
--      listing produk reseller bermasalah dengan alasan wajib audit.
--   4. public.admin_notify_reseller_price_impact:
--      Admin mengirim notifikasi white-label ke seluruh pemilik toko reseller
--      yang harga jual produknya jatuh di bawah modal reseller / harga minimum
--      terbaru setelah pembaruan harga katalog.
--
-- Sifat: 100% ADITIF (tidak mengubah struktur tabel atau trigger eksisting).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Admin push produk katalog reseller ke etalase toko reseller di marketplace
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_push_reseller_product_to_store(
  _actor_id uuid,
  _store_id uuid,
  _catalog_id uuid,
  _price bigint,
  _publish boolean DEFAULT true,
  _name text DEFAULT NULL,
  _short_description text DEFAULT NULL,
  _description text DEFAULT NULL,
  _thumbnail_url text DEFAULT NULL,
  _category_id uuid DEFAULT NULL,
  _reason text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_store public.stores;
  rc lhie_private.reseller_catalog;
  v_cache lhie_private.catalog_cache;
  v_name text;
  v_short text;
  v_desc text;
  v_thumb text;
  v_category uuid;
  v_base text;
  v_slug text;
  v_product_id uuid;
  v_avail boolean := false;
  v_checked timestamptz := NULL;
  v_status text := CASE WHEN COALESCE(_publish, true) THEN 'published' ELSE 'draft' END;
  v_reason text := NULLIF(btrim(COALESCE(_reason, '')), '');
  v_try integer := 0;
BEGIN
  IF _actor_id IS NULL
     OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false)
     OR NOT COALESCE(public.has_permission(_actor_id, 'payments.verify'), false)
     OR NOT COALESCE(public.has_permission(_actor_id, 'sellers.manage'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO v_store FROM public.stores WHERE id = _store_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_store.is_platform THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF v_store.status <> 'active' THEN RAISE EXCEPTION 'STORE_INACTIVE'; END IF;
  IF NOT v_store.reseller_enabled THEN RAISE EXCEPTION 'RESELLER_NOT_ENABLED'; END IF;

  SELECT * INTO rc FROM lhie_private.reseller_catalog WHERE id = _catalog_id AND enabled;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESELLER_ITEM_UNAVAILABLE'; END IF;

  v_name := btrim(COALESCE(NULLIF(btrim(COALESCE(_name, '')), ''), rc.default_name));
  v_short := NULLIF(btrim(COALESCE(_short_description, '')), '');
  v_desc := NULLIF(btrim(COALESCE(_description, '')), '');
  v_thumb := NULLIF(btrim(COALESCE(_thumbnail_url, '')), '');

  IF length(v_name) < 3 OR length(v_name) > 160 THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_NAME';
  END IF;
  IF v_name ~* 'lhie' OR COALESCE(v_short, '') ~* 'lhie' OR COALESCE(v_desc, '') ~* 'lhie' THEN
    RAISE EXCEPTION 'RESELLER_TEXT_EXPOSES_SUPPLIER';
  END IF;
  IF v_short IS NOT NULL AND length(v_short) > 300 THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_TEXT';
  END IF;
  IF v_desc IS NOT NULL AND length(v_desc) > 5000 THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_TEXT';
  END IF;
  IF v_thumb IS NOT NULL AND (length(v_thumb) > 500 OR v_thumb !~ '^(https?://|/api/public/catalog-image/)') THEN
    RAISE EXCEPTION 'INVALID_THUMBNAIL';
  END IF;
  IF _price IS NULL OR _price <= 0 OR _price > 1000000000 THEN
    RAISE EXCEPTION 'RESELLER_PRICE_BELOW_COST';
  END IF;
  IF _price < rc.reseller_cost_idr THEN
    RAISE EXCEPTION 'RESELLER_PRICE_BELOW_COST';
  END IF;
  IF rc.min_selling_price_idr IS NOT NULL AND _price < rc.min_selling_price_idr THEN
    RAISE EXCEPTION 'RESELLER_PRICE_BELOW_MINIMUM';
  END IF;

  v_category := COALESCE(_category_id, rc.default_category_id);
  IF v_category IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.categories c
     WHERE c.id = v_category AND c.kind = 'product' AND c.deleted_at IS NULL AND c.is_active
  ) THEN
    v_category := rc.default_category_id;
  END IF;

  -- Bersihkan mapping yatim jika produk sebelumnya sudah dihapus lunak dan tidak ada job aktif.
  DELETE FROM lhie_private.product_mapping m
   USING public.digital_products p
   WHERE m.product_id = p.id
     AND m.ownership_kind = 'reseller'
     AND m.store_id = v_store.id
     AND m.lhie_product_id = rc.lhie_product_id
     AND p.deleted_at IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM lhie_private.jobs j
         JOIN public.order_items oi ON oi.id = j.order_item_id
        WHERE oi.product_id = m.product_id AND j.state <> 'ready'
     );

  IF EXISTS (
    SELECT 1 FROM lhie_private.product_mapping m
     WHERE m.ownership_kind = 'reseller'
       AND m.store_id = v_store.id
       AND m.lhie_product_id = rc.lhie_product_id
  ) THEN
    RAISE EXCEPTION 'RESELLER_PRODUCT_EXISTS';
  END IF;

  v_base := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  IF v_base = '' THEN v_base := 'produk-digital'; END IF;
  v_base := left(v_base, 60);
  LOOP
    v_slug := v_base || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.digital_products WHERE slug = v_slug);
    v_try := v_try + 1;
    IF v_try > 5 THEN RAISE EXCEPTION 'SLUG_TAKEN'; END IF;
  END LOOP;

  PERFORM set_config('ebry.reseller_write', 'on', true);
  INSERT INTO public.digital_products (
    name, slug, category_id, short_description, description, thumbnail_url,
    price, discount_price, currency, status, delivery_mode, code_kind, available_stock,
    store_id, moderation_status, download_limit, validity_days, reseller_catalog_id
  )
  VALUES (
    v_name,
    v_slug,
    v_category,
    COALESCE(v_short, rc.default_short_description),
    COALESCE(v_desc, rc.default_description),
    COALESCE(v_thumb, rc.default_thumbnail_url),
    _price,
    NULL,
    'IDR',
    v_status,
    'code',
    'code',
    0,
    v_store.id,
    'approved',
    GREATEST(1, public.setting_int('download_limit_default', 5)::integer),
    GREATEST(1, public.setting_int('download_validity_days', 365)::integer),
    rc.id
  )
  RETURNING id INTO v_product_id;
  PERFORM set_config('ebry.reseller_write', 'off', true);

  SELECT * INTO v_cache FROM lhie_private.catalog_cache WHERE lhie_product_id = rc.lhie_product_id;
  IF FOUND THEN
    v_avail := v_cache.is_available
      AND v_cache.quantity_available
      AND COALESCE(v_cache.stock_available, 1) > 0
      AND v_cache.idr_eligible
      AND v_cache.idr_total IS NOT NULL
      AND v_cache.idr_total > 0
      AND v_cache.idr_total <= rc.max_supplier_cost_idr;
    v_checked := v_cache.fetched_at;
  END IF;

  INSERT INTO lhie_private.product_mapping (
    product_id, lhie_product_id, max_cost_idr, available, checked_at,
    active, margin_mode, margin_value, auto_created, updated_at,
    ownership_kind, store_id, reseller_catalog_id
  )
  VALUES (
    v_product_id, rc.lhie_product_id, rc.max_supplier_cost_idr, v_avail, v_checked,
    true, 'custom', 0, true, now(),
    'reseller', v_store.id, rc.id
  );

  PERFORM lhie_private.audit_admin(
    _actor_id,
    'admin.reseller.push_product',
    'digital_product',
    v_product_id,
    jsonb_build_object(
      'store_id', v_store.id,
      'catalog_id', rc.id,
      'price', _price,
      'reseller_cost_idr', rc.reseller_cost_idr,
      'status', v_status,
      'reason', v_reason
    )
  );

  IF v_store.owner_id IS NOT NULL THEN
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (
      v_store.owner_id,
      'seller.reseller_product_pushed',
      CASE
        WHEN v_status = 'published' THEN 'Produk reseller ditambahkan & tayang di toko Anda'
        ELSE 'Produk reseller ditambahkan sebagai draf di toko Anda'
      END,
      'Admin Ebrystore menambahkan "' || v_name || '" ke toko ' || v_store.name
        || ' dengan harga jual Rp' || to_char(_price, 'FM999G999G999G990')
        || ' (' || CASE WHEN v_status = 'published' THEN 'langsung tayang' ELSE 'draf' END
        || '). Anda dapat mengubah harga atau detail produk kapan saja dari dashboard seller.',
      'digital_product',
      v_product_id
    );
  END IF;

  RETURN jsonb_build_object(
    'product_id', v_product_id,
    'slug', v_slug,
    'status', v_status,
    'store_id', v_store.id,
    'price', _price
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 2) Monitoring listing marketplace & pesanan reseller (tanpa PII pembeli)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_reseller_marketplace_overview(
  _actor_id uuid,
  _orders_limit integer DEFAULT 80
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer := GREATEST(1, LEAST(COALESCE(_orders_limit, 80), 200));
BEGIN
  IF _actor_id IS NULL
     OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false)
     OR NOT COALESCE(public.has_permission(_actor_id, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN jsonb_build_object(
    'listings', (
      SELECT COALESCE(jsonb_agg(to_jsonb(l)), '[]'::jsonb)
      FROM (
        SELECT
          p.id AS product_id,
          p.slug,
          p.name,
          p.status,
          p.moderation_status,
          p.price::text AS price_idr,
          p.discount_price::text AS discount_price_idr,
          LEAST(p.price, COALESCE(p.discount_price, p.price))::text AS effective_price_idr,
          p.sold_count,
          p.created_at,
          p.updated_at,
          s.id AS store_id,
          s.name AS store_name,
          s.slug AS store_slug,
          s.status AS store_status,
          s.reseller_enabled AS store_reseller_enabled,
          rc.id AS catalog_id,
          rc.default_name AS catalog_name,
          rc.enabled AS catalog_enabled,
          rc.reseller_cost_idr::text AS reseller_cost_idr,
          rc.min_selling_price_idr::text AS min_selling_price_idr,
          rc.max_supplier_cost_idr::text AS max_supplier_cost_idr,
          cc.idr_total::text AS supplier_cost_idr,
          cc.stock_available,
          (LEAST(p.price, COALESCE(p.discount_price, p.price)) < rc.reseller_cost_idr) AS below_cost,
          (rc.min_selling_price_idr IS NOT NULL
            AND LEAST(p.price, COALESCE(p.discount_price, p.price)) < rc.min_selling_price_idr) AS below_minimum,
          public.lhie_product_available(p.id) AS checkout_ready,
          (LEAST(p.price, COALESCE(p.discount_price, p.price)) - rc.reseller_cost_idr)::text AS seller_profit_idr
        FROM public.digital_products p
        JOIN public.stores s ON s.id = p.store_id
        JOIN lhie_private.reseller_catalog rc ON rc.id = p.reseller_catalog_id
        LEFT JOIN lhie_private.catalog_cache cc ON cc.lhie_product_id = rc.lhie_product_id
        WHERE p.reseller_catalog_id IS NOT NULL
          AND p.deleted_at IS NULL
        ORDER BY
          (LEAST(p.price, COALESCE(p.discount_price, p.price)) < rc.reseller_cost_idr
            OR (rc.min_selling_price_idr IS NOT NULL
                AND LEAST(p.price, COALESCE(p.discount_price, p.price)) < rc.min_selling_price_idr)) DESC,
          p.updated_at DESC
        LIMIT 300
      ) l
    ),
    'orders', (
      SELECT COALESCE(jsonb_agg(to_jsonb(ord)), '[]'::jsonb)
      FROM (
        SELECT
          o.id AS order_id,
          o.order_number,
          o.status AS order_status,
          o.created_at,
          o.paid_at,
          s.id AS store_id,
          s.name AS store_name,
          s.slug AS store_slug,
          oi.name_snapshot AS product_name,
          oi.quantity,
          oi.total::text AS buyer_total_idr,
          LEAST(oi.total, j.reseller_cost_idr)::text AS reseller_cost_idr,
          j.approved_amount::text AS supplier_cost_idr,
          (oi.total - LEAST(oi.total, j.reseller_cost_idr))::text AS seller_profit_idr,
          CASE
            WHEN j.approved_amount IS NOT NULL
              THEN (LEAST(oi.total, j.reseller_cost_idr) - j.approved_amount)::text
            ELSE NULL
          END AS platform_margin_idr,
          j.state AS job_state,
          j.reason AS job_reason,
          j.dispatched_at,
          dr.status AS receipt_status,
          (sl.id IS NOT NULL) AS settled,
          sl.amount::text AS settled_amount_idr
        FROM lhie_private.jobs j
        JOIN public.orders o ON o.id = j.order_id
        JOIN public.order_items oi ON oi.id = j.order_item_id
        LEFT JOIN public.stores s ON s.id = j.reseller_store_id
        LEFT JOIN public.digital_order_receipts dr ON dr.order_id = o.id
        LEFT JOIN public.seller_ledger sl
          ON sl.order_id = o.id
         AND sl.store_id = j.reseller_store_id
         AND sl.direction = 'credit'
         AND sl.source_type = 'sale'
        WHERE j.reseller_cost_idr IS NOT NULL
        ORDER BY COALESCE(o.paid_at, o.created_at) DESC
        LIMIT v_limit
      ) ord
    )
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 3) Admin jeda (draft) atau tayangkan ulang listing produk reseller tertentu
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_reseller_listing_status(
  _actor_id uuid,
  _product_id uuid,
  _status text,
  _reason text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_prod public.digital_products;
  v_store public.stores;
  rc lhie_private.reseller_catalog;
  v_effective bigint;
  v_reason text := btrim(COALESCE(_reason, ''));
BEGIN
  IF _actor_id IS NULL
     OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false)
     OR NOT COALESCE(public.has_permission(_actor_id, 'sellers.manage'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF _status NOT IN ('published', 'draft') THEN
    RAISE EXCEPTION 'INVALID_DECISION';
  END IF;
  IF length(v_reason) < 5 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  SELECT * INTO v_prod
    FROM public.digital_products
   WHERE id = _product_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND OR v_prod.reseller_catalog_id IS NULL OR v_prod.store_id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  SELECT * INTO v_store FROM public.stores WHERE id = v_prod.store_id;
  SELECT * INTO rc FROM lhie_private.reseller_catalog WHERE id = v_prod.reseller_catalog_id;

  IF _status = 'published' THEN
    IF v_prod.moderation_status <> 'approved' THEN
      RAISE EXCEPTION 'INVALID_STATE';
    END IF;
    v_effective := LEAST(v_prod.price, COALESCE(v_prod.discount_price, v_prod.price));
    IF rc.id IS NULL OR NOT rc.enabled OR v_effective < rc.reseller_cost_idr THEN
      RAISE EXCEPTION 'RESELLER_PRICE_BELOW_COST';
    END IF;
    IF rc.min_selling_price_idr IS NOT NULL AND v_effective < rc.min_selling_price_idr THEN
      RAISE EXCEPTION 'RESELLER_PRICE_BELOW_MINIMUM';
    END IF;
  END IF;

  UPDATE public.digital_products
     SET status = _status,
         updated_at = now()
   WHERE id = v_prod.id;

  PERFORM lhie_private.audit_admin(
    _actor_id,
    'admin.reseller.listing_status',
    'digital_product',
    v_prod.id,
    jsonb_build_object(
      'store_id', v_prod.store_id,
      'previous_status', v_prod.status,
      'new_status', _status,
      'reason', v_reason
    )
  );

  IF v_store.owner_id IS NOT NULL THEN
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (
      v_store.owner_id,
      CASE WHEN _status = 'draft' THEN 'seller.reseller_listing_paused' ELSE 'seller.reseller_listing_published' END,
      CASE WHEN _status = 'draft' THEN 'Produk reseller dijeda oleh admin' ELSE 'Produk reseller ditayangkan kembali' END,
      'Status "' || v_prod.name || '" diubah menjadi '
        || CASE WHEN _status = 'draft' THEN 'draf' ELSE 'tayang' END
        || '. Catatan admin: ' || v_reason,
      'digital_product',
      v_prod.id
    );
  END IF;

  RETURN jsonb_build_object('product_id', v_prod.id, 'status', _status);
END;
$$;

-- ---------------------------------------------------------------------------
-- 4) Notifikasi white-label ke pemilik toko reseller yang terdampak naik modal
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_notify_reseller_price_impact(
  _actor_id uuid,
  _catalog_id uuid,
  _reason text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  rc lhie_private.reseller_catalog;
  v_floor bigint;
  v_notified integer := 0;
  v_rec record;
  v_note text := NULLIF(btrim(COALESCE(_reason, '')), '');
BEGIN
  IF _actor_id IS NULL
     OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false)
     OR NOT COALESCE(public.has_permission(_actor_id, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO rc FROM lhie_private.reseller_catalog WHERE id = _catalog_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  v_floor := GREATEST(rc.reseller_cost_idr, COALESCE(rc.min_selling_price_idr, rc.reseller_cost_idr));

  FOR v_rec IN
    SELECT DISTINCT
      s.owner_id,
      s.name AS store_name,
      p.id AS product_id,
      p.name AS product_name,
      LEAST(p.price, COALESCE(p.discount_price, p.price)) AS effective_price
    FROM public.digital_products p
    JOIN public.stores s ON s.id = p.store_id
    WHERE p.reseller_catalog_id = rc.id
      AND p.deleted_at IS NULL
      AND s.owner_id IS NOT NULL
      AND LEAST(p.price, COALESCE(p.discount_price, p.price)) < v_floor
  LOOP
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (
      v_rec.owner_id,
      'seller.reseller_price_adjustment_required',
      'Sesuaikan harga jual produk reseller Anda',
      'Modal atau harga minimum katalog untuk "' || v_rec.product_name || '" di toko '
        || v_rec.store_name || ' telah diperbarui menjadi minimal Rp'
        || to_char(v_floor, 'FM999G999G999G990')
        || '. Naikkan harga jual Anda agar produk tetap bisa dibeli di marketplace.'
        || CASE WHEN v_note IS NOT NULL THEN ' Catatan: ' || v_note ELSE '' END,
      'digital_product',
      v_rec.product_id
    );
    v_notified := v_notified + 1;
  END LOOP;

  PERFORM lhie_private.audit_admin(
    _actor_id,
    'admin.reseller.notify_price_impact',
    'reseller_catalog',
    rc.id,
    jsonb_build_object(
      'catalog_id', rc.id,
      'floor_price_idr', v_floor,
      'notified_count', v_notified,
      'reason', v_note
    )
  );

  RETURN jsonb_build_object('notified', v_notified, 'floor_price_idr', v_floor);
END;
$$;

REVOKE ALL ON FUNCTION
  public.admin_push_reseller_product_to_store(uuid,uuid,uuid,bigint,boolean,text,text,text,text,uuid,text),
  public.admin_reseller_marketplace_overview(uuid,integer),
  public.admin_set_reseller_listing_status(uuid,uuid,text,text),
  public.admin_notify_reseller_price_impact(uuid,uuid,text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.admin_push_reseller_product_to_store(uuid,uuid,uuid,bigint,boolean,text,text,text,text,uuid,text),
  public.admin_reseller_marketplace_overview(uuid,integer),
  public.admin_set_reseller_listing_status(uuid,uuid,text,text),
  public.admin_notify_reseller_price_impact(uuid,uuid,text)
TO service_role;

-- ============================================================================
-- ROLLBACK:
--   DROP FUNCTION IF EXISTS
--     public.admin_push_reseller_product_to_store(uuid,uuid,uuid,bigint,boolean,text,text,text,text,uuid,text),
--     public.admin_reseller_marketplace_overview(uuid,integer),
--     public.admin_set_reseller_listing_status(uuid,uuid,text,text),
--     public.admin_notify_reseller_price_impact(uuid,uuid,text);
-- ============================================================================
