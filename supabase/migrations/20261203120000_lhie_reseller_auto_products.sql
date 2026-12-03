-- ============================================================================
-- RESELLER OTOMATIS (supplier Lhie Store, white-label)
--
-- Keputusan pemilik (3 Des 2026):
--   1B  Hanya toko yang diizinkan admin (stores.reseller_enabled) yang bisa
--       menambahkan produk reseller otomatis.
--   2A  Auto-split dari checkout: modal reseller ditahan platform, seller hanya
--       menerima selisih bersih setelah kode supplier terkirim dan pesanan
--       diterima pembeli. Seller tidak perlu deposit.
--   3A  Produk reseller langsung tayang karena berasal dari katalog resmi.
--       Perubahan nama/deskripsi/gambar tetap dimoderasi ulang; perubahan harga
--       tidak, tetapi harga tidak boleh di bawah modal reseller.
--   4   Seller boleh mengubah nama, deskripsi, gambar, dan harga. Admin dapat
--       menetapkan harga jual minimum opsional per produk katalog.
--   5   Produk reseller tampil seperti produk seller lain.
--
-- Prinsip:
--   - Identitas supplier, SKU mentah, dan harga beli asli tetap di skema
--     lhie_private. Seller hanya melihat id katalog (uuid) dan modal reseller.
--   - Modal reseller di-snapshot ke lhie_private.jobs saat checkout, sehingga
--     perubahan harga katalog tidak mengubah pembagian dana pesanan lama.
--   - Semua perubahan bersifat ADITIF dan kompatibel dengan produk supplier
--     milik platform yang sudah berjalan.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Izin reseller per toko
-- ---------------------------------------------------------------------------
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS reseller_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reseller_enabled_at timestamptz,
  ADD COLUMN IF NOT EXISTS reseller_enabled_by uuid;

-- Pemilik toko tidak boleh menyalakan izin reseller sendiri lewat REST.
CREATE OR REPLACE FUNCTION public.trg_guard_store_reseller_flag()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF COALESCE(current_setting('ebry.reseller_write', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.reseller_enabled := false;
    NEW.reseller_enabled_at := NULL;
    NEW.reseller_enabled_by := NULL;
    RETURN NEW;
  END IF;
  IF NEW.reseller_enabled IS DISTINCT FROM OLD.reseller_enabled
     OR NEW.reseller_enabled_at IS DISTINCT FROM OLD.reseller_enabled_at
     OR NEW.reseller_enabled_by IS DISTINCT FROM OLD.reseller_enabled_by THEN
    RAISE EXCEPTION 'RESELLER_FLAG_LOCKED';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_guard_store_reseller_flag() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS stores_guard_reseller_flag ON public.stores;
CREATE TRIGGER stores_guard_reseller_flag
  BEFORE INSERT OR UPDATE ON public.stores
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_reseller_flag();

-- ---------------------------------------------------------------------------
-- 2) Katalog reseller (privat) + penanda produk reseller (publik, opaque)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lhie_private.reseller_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lhie_product_id text NOT NULL UNIQUE CHECK (lhie_product_id ~ '^[1-9][0-9]{0,39}$'),
  enabled boolean NOT NULL DEFAULT true,
  default_name text NOT NULL CHECK (length(btrim(default_name)) BETWEEN 3 AND 120),
  default_short_description text CHECK (
    default_short_description IS NULL OR length(default_short_description) <= 300
  ),
  default_description text CHECK (default_description IS NULL OR length(default_description) <= 5000),
  default_category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  default_thumbnail_url text CHECK (
    default_thumbnail_url IS NULL
    OR (length(default_thumbnail_url) <= 500
        AND default_thumbnail_url ~ '^(https?://|/api/public/catalog-image/)')
  ),
  max_supplier_cost_idr bigint NOT NULL CHECK (max_supplier_cost_idr > 0),
  reseller_cost_idr bigint NOT NULL CHECK (reseller_cost_idr > 0),
  min_selling_price_idr bigint CHECK (min_selling_price_idr IS NULL OR min_selling_price_idr > 0),
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reseller_cost_covers_supplier CHECK (reseller_cost_idr >= max_supplier_cost_idr),
  CONSTRAINT reseller_min_price_valid CHECK (
    min_selling_price_idr IS NULL OR min_selling_price_idr >= reseller_cost_idr
  )
);

ALTER TABLE lhie_private.reseller_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE lhie_private.reseller_catalog FROM PUBLIC, anon, authenticated;

ALTER TABLE public.digital_products
  ADD COLUMN IF NOT EXISTS reseller_catalog_id uuid;

CREATE INDEX IF NOT EXISTS idx_digital_products_reseller_catalog
  ON public.digital_products (reseller_catalog_id)
  WHERE reseller_catalog_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3) Mapping multi-toko + snapshot modal pada job supplier
-- ---------------------------------------------------------------------------
ALTER TABLE lhie_private.product_mapping
  ADD COLUMN IF NOT EXISTS ownership_kind text NOT NULL DEFAULT 'platform',
  ADD COLUMN IF NOT EXISTS store_id uuid REFERENCES public.stores(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS reseller_catalog_id uuid REFERENCES lhie_private.reseller_catalog(id) ON DELETE RESTRICT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'lhie_mapping_ownership_chk'
      AND conrelid = 'lhie_private.product_mapping'::regclass
  ) THEN
    ALTER TABLE lhie_private.product_mapping
      ADD CONSTRAINT lhie_mapping_ownership_chk CHECK (
        (ownership_kind = 'platform' AND reseller_catalog_id IS NULL)
        OR (ownership_kind = 'reseller' AND store_id IS NOT NULL AND reseller_catalog_id IS NOT NULL)
      );
  END IF;
END $$;

-- Satu SKU tetap unik untuk produk milik platform, tetapi banyak toko reseller
-- boleh menjual SKU yang sama (masing-masing satu produk per SKU).
DROP INDEX IF EXISTS lhie_private.lhie_product_mapping_lhie_sku_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS lhie_product_mapping_platform_sku_uidx
  ON lhie_private.product_mapping (lhie_product_id)
  WHERE ownership_kind = 'platform';
CREATE UNIQUE INDEX IF NOT EXISTS lhie_product_mapping_reseller_sku_uidx
  ON lhie_private.product_mapping (store_id, lhie_product_id)
  WHERE ownership_kind = 'reseller';
CREATE INDEX IF NOT EXISTS lhie_product_mapping_reseller_catalog_idx
  ON lhie_private.product_mapping (reseller_catalog_id)
  WHERE reseller_catalog_id IS NOT NULL;

ALTER TABLE lhie_private.jobs
  ADD COLUMN IF NOT EXISTS reseller_store_id uuid,
  ADD COLUMN IF NOT EXISTS reseller_cost_idr bigint;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'lhie_jobs_reseller_cost_chk'
      AND conrelid = 'lhie_private.jobs'::regclass
  ) THEN
    ALTER TABLE lhie_private.jobs
      ADD CONSTRAINT lhie_jobs_reseller_cost_chk CHECK (
        (reseller_cost_idr IS NULL AND reseller_store_id IS NULL)
        OR (reseller_cost_idr > 0 AND reseller_store_id IS NOT NULL)
      );
  END IF;
END $$;

-- Kapasitas stok supplier untuk SKU yang dijual banyak reseller sekaligus:
-- pesanan dibayar yang belum dibeli ke supplier tidak boleh melebihi stok.
CREATE OR REPLACE FUNCTION lhie_private.sku_capacity_open(_lhie_product_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT cc.stock_available FROM lhie_private.catalog_cache cc
      WHERE cc.lhie_product_id = _lhie_product_id) IS NULL
    OR (SELECT cc.stock_available FROM lhie_private.catalog_cache cc
         WHERE cc.lhie_product_id = _lhie_product_id) > (
      SELECT count(*)
        FROM lhie_private.jobs j
        JOIN public.orders o ON o.id = j.order_id
       WHERE j.lhie_product_id = _lhie_product_id
         AND j.state IN ('awaiting_approval', 'approved')
         AND o.status NOT IN ('draft', 'awaiting_payment', 'cancelled', 'expired', 'refunded')
    ),
    false
  );
$$;

REVOKE ALL ON FUNCTION lhie_private.sku_capacity_open(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4) Ketersediaan produk: platform (perilaku lama) atau reseller (baru)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lhie_product_available(_product_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    m.active AND m.available AND m.checked_at > now() - interval '5 minutes'
    AND NOT c.paused AND c.enabled AND c.api_key_enc IS NOT NULL
    AND p.delivery_mode = 'code'
    AND m.max_cost_idr <= LEAST(p.price, COALESCE(p.discount_price, p.price))
    AND lhie_private.slot_open(p.id)
    AND CASE
      WHEN m.ownership_kind = 'reseller' THEN
        s.id IS NOT NULL
        AND s.status = 'active'
        AND s.reseller_enabled
        AND rc.id IS NOT NULL
        AND rc.enabled
        AND LEAST(p.price, COALESCE(p.discount_price, p.price)) >= rc.reseller_cost_idr
        AND (rc.min_selling_price_idr IS NULL
             OR LEAST(p.price, COALESCE(p.discount_price, p.price)) >= rc.min_selling_price_idr)
        AND lhie_private.sku_capacity_open(m.lhie_product_id)
      ELSE
        p.store_id IS NULL OR (s.is_platform AND s.status <> 'suspended')
    END,
    false
  )
  FROM lhie_private.product_mapping m
  JOIN public.digital_products p ON p.id = m.product_id
  LEFT JOIN public.stores s ON s.id = p.store_id
  LEFT JOIN lhie_private.reseller_catalog rc ON rc.id = m.reseller_catalog_id
  CROSS JOIN lhie_private.control c
  WHERE m.product_id = _product_id
    AND p.status = 'published'
    AND p.deleted_at IS NULL
    AND p.moderation_status = 'approved';
$$;

REVOKE ALL ON FUNCTION public.lhie_product_available(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lhie_product_available(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.lhie_stale_mapping(_product_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'product_id', m.product_id,
    'lhie_product_id', m.lhie_product_id,
    'max_cost_idr', m.max_cost_idr::text
  )
  FROM lhie_private.product_mapping m
  JOIN public.digital_products p ON p.id = m.product_id
  LEFT JOIN public.stores s ON s.id = p.store_id
  CROSS JOIN lhie_private.control c
  WHERE m.product_id = _product_id
    AND m.active
    AND NOT c.paused
    AND c.enabled
    AND c.api_key_enc IS NOT NULL
    AND p.status = 'published'
    AND p.deleted_at IS NULL
    AND p.moderation_status = 'approved'
    AND p.delivery_mode = 'code'
    AND CASE
      WHEN m.ownership_kind = 'reseller' THEN s.status = 'active' AND s.reseller_enabled
      ELSE p.store_id IS NULL OR (s.is_platform AND s.status <> 'suspended')
    END
    AND (m.checked_at IS NULL OR m.checked_at < now() - interval '4 minutes');
$$;

REVOKE ALL ON FUNCTION public.lhie_stale_mapping(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lhie_stale_mapping(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 5) Publish produk platform: abaikan mapping milik reseller
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lhie_publish_product(
  _actor_id uuid,
  _lhie_product_id text,
  _name text,
  _selling_price bigint,
  _max_cost_idr bigint,
  _margin_mode text DEFAULT 'percent',
  _margin_value bigint DEFAULT 0,
  _category_id uuid DEFAULT NULL,
  _existing_product_id uuid DEFAULT NULL,
  _publish_now boolean DEFAULT true,
  _short_description text DEFAULT NULL,
  _thumbnail_url text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := _actor_id;
  v_name text := btrim(COALESCE(_name, ''));
  v_short text := NULLIF(btrim(COALESCE(_short_description, '')), '');
  v_thumb_trimmed text := btrim(COALESCE(_thumbnail_url, ''));
  v_target_id uuid;
  v_slug text;
  v_base_slug text;
  v_created boolean := false;
  v_avail boolean := false;
  v_checked timestamptz := NULL;
  v_status text := CASE WHEN COALESCE(_publish_now, true) THEN 'published' ELSE 'draft' END;
  v_cache lhie_private.catalog_cache;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF _lhie_product_id IS NULL OR _lhie_product_id !~ '^[1-9][0-9]{0,39}$' THEN
    RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
  END IF;
  IF length(v_name) < 3 OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_NAME';
  END IF;
  IF _selling_price IS NULL OR _selling_price <= 0 OR _selling_price > 1000000000
    OR _max_cost_idr IS NULL OR _max_cost_idr <= 0 OR _max_cost_idr > _selling_price THEN
    RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
  END IF;
  IF _margin_mode IS NULL OR _margin_mode NOT IN ('percent', 'fixed', 'custom')
    OR _margin_value IS NULL OR _margin_value < 0 THEN
    RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
  END IF;
  IF _thumbnail_url IS NOT NULL AND v_thumb_trimmed <> ''
    AND (length(v_thumb_trimmed) > 500 OR v_thumb_trimmed !~ '^(https?://|/api/public/catalog-image/)') THEN
    RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
  END IF;

  SELECT m.product_id
    INTO v_target_id
    FROM lhie_private.product_mapping m
    WHERE m.lhie_product_id = _lhie_product_id
      AND m.ownership_kind = 'platform';

  IF _existing_product_id IS NOT NULL THEN
    IF v_target_id IS NOT NULL AND v_target_id <> _existing_product_id THEN
      RAISE EXCEPTION 'SUPPLIER_SKU_ALREADY_MAPPED';
    END IF;
    v_target_id := _existing_product_id;
  END IF;

  IF v_target_id IS NOT NULL THEN
    IF NOT COALESCE(public.has_permission(actor, 'products.update'), false) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    UPDATE public.digital_products
      SET name = v_name,
          category_id = COALESCE(_category_id, category_id),
          short_description = COALESCE(v_short, short_description),
          thumbnail_url = CASE
            WHEN _thumbnail_url IS NULL THEN thumbnail_url
            WHEN v_thumb_trimmed = '' THEN NULL
            ELSE v_thumb_trimmed
          END,
          price = _selling_price,
          discount_price = NULL,
          status = v_status,
          updated_at = now()
      WHERE id = v_target_id
        AND deleted_at IS NULL
        AND store_id IS NULL
        AND delivery_mode = 'code'
      RETURNING slug INTO v_slug;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
    END IF;
  ELSE
    IF NOT COALESCE(public.has_permission(actor, 'products.create'), false) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    v_base_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
    IF v_base_slug = '' THEN v_base_slug := 'produk-lhie'; END IF;
    v_base_slug := left(v_base_slug, 70);
    v_slug := v_base_slug;
    IF EXISTS (SELECT 1 FROM public.digital_products WHERE slug = v_slug) THEN
      v_slug := left(v_base_slug, 55) || '-' || left(_lhie_product_id, 18);
    END IF;
    IF EXISTS (SELECT 1 FROM public.digital_products WHERE slug = v_slug) THEN
      v_slug := left(v_base_slug, 55) || '-' || substr(gen_random_uuid()::text, 1, 8);
    END IF;

    INSERT INTO public.digital_products (
      name, slug, category_id, short_description, thumbnail_url, price, discount_price,
      currency, status, delivery_mode, code_kind, available_stock,
      store_id, moderation_status, download_limit, validity_days
    )
    VALUES (
      v_name,
      v_slug,
      _category_id,
      COALESCE(v_short, 'Produk digital otomatis terhubung ke supplier resmi.'),
      NULLIF(v_thumb_trimmed, ''),
      _selling_price,
      NULL,
      'IDR',
      v_status,
      'code',
      'code',
      0,
      NULL,
      'approved',
      GREATEST(1, public.setting_int('download_limit_default', 5)::integer),
      GREATEST(1, public.setting_int('download_validity_days', 365)::integer)
    )
    RETURNING id INTO v_target_id;
    v_created := true;
  END IF;

  SELECT * INTO v_cache FROM lhie_private.catalog_cache WHERE lhie_product_id = _lhie_product_id;
  IF FOUND THEN
    v_avail := v_cache.is_available
      AND v_cache.quantity_available
      AND COALESCE(v_cache.stock_available, 1) > 0
      AND v_cache.idr_eligible
      AND v_cache.idr_total IS NOT NULL
      AND v_cache.idr_total > 0
      AND v_cache.idr_total <= _max_cost_idr;
    v_checked := v_cache.fetched_at;
  END IF;

  INSERT INTO lhie_private.product_mapping AS m (
    product_id, lhie_product_id, max_cost_idr, available, checked_at,
    active, margin_mode, margin_value, auto_created, updated_at
  )
  VALUES (
    v_target_id, _lhie_product_id, _max_cost_idr, v_avail, v_checked,
    true, _margin_mode, _margin_value, v_created, now()
  )
  ON CONFLICT (product_id) DO UPDATE SET
    lhie_product_id = excluded.lhie_product_id,
    max_cost_idr = excluded.max_cost_idr,
    available = CASE
      WHEN m.lhie_product_id = excluded.lhie_product_id AND v_checked IS NOT NULL THEN v_avail
      ELSE false
    END,
    checked_at = CASE
      WHEN m.lhie_product_id = excluded.lhie_product_id AND v_checked IS NOT NULL THEN v_checked
      ELSE NULL
    END,
    active = true,
    margin_mode = excluded.margin_mode,
    margin_value = excluded.margin_value,
    auto_created = m.auto_created OR v_created,
    updated_at = now();

  PERFORM lhie_private.audit_admin(
    actor,
    'supplier.lhie.product_publish',
    'digital_product',
    v_target_id,
    jsonb_build_object(
      'lhie_product_id', _lhie_product_id,
      'selling_price', _selling_price,
      'max_cost_idr', _max_cost_idr,
      'margin_mode', _margin_mode,
      'margin_value', _margin_value,
      'has_thumbnail', NULLIF(v_thumb_trimmed, '') IS NOT NULL,
      'created', v_created,
      'status', v_status
    )
  );

  RETURN jsonb_build_object(
    'product_id', v_target_id,
    'slug', v_slug,
    'name', v_name,
    'selling_price', _selling_price,
    'max_cost_idr', _max_cost_idr,
    'available', v_avail,
    'created', v_created
  );
END; $$;

REVOKE ALL ON FUNCTION
  public.lhie_publish_product(uuid,text,text,bigint,bigint,text,bigint,uuid,uuid,boolean,text,text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.lhie_publish_product(uuid,text,text,bigint,bigint,text,bigint,uuid,uuid,boolean,text,text)
TO service_role;

-- ---------------------------------------------------------------------------
-- 6) State admin supplier: daftar platform saja, metrik memisahkan bagian reseller
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lhie_admin_state(_actor_id uuid, _order_id uuid DEFAULT NULL)
RETURNS jsonb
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
      WHERE m.ownership_kind = 'platform'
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
      WHERE m.ownership_kind = 'platform'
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
      LEFT JOIN lhie_private.product_mapping m
        ON m.lhie_product_id = c.lhie_product_id AND m.ownership_kind = 'platform'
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
    -- Pendapatan platform per pesanan: harga jual penuh untuk produk platform,
    -- atau modal reseller untuk produk reseller (selisihnya milik seller).
    'metrics', (SELECT jsonb_build_object(
      'total_orders', COALESCE(count(*) FILTER (WHERE o.status IN ('paid', 'completed')), 0)::int,
      'ready_orders', COALESCE(count(*) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state = 'ready'), 0)::int,
      'pending_orders', COALESCE(count(*) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state IN ('awaiting_approval', 'approved', 'processing')), 0)::int,
      'review_orders', COALESCE(count(*) FILTER (WHERE j.state = 'review'), 0)::int,
      'gross_revenue_idr', COALESCE(SUM(COALESCE(LEAST(i.total, j.reseller_cost_idr), i.total)) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state <> 'review'), 0)::text,
      'approved_cost_idr', COALESCE(SUM(COALESCE(j.approved_amount, j.quoted_amount, j.max_cost_idr)) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state IN ('approved', 'processing', 'ready')), 0)::text,
      'realized_profit_idr', COALESCE(SUM(COALESCE(LEAST(i.total, j.reseller_cost_idr), i.total) - j.approved_amount) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state = 'ready' AND j.approved_amount IS NOT NULL), 0)::text,
      'projected_profit_idr', COALESCE(SUM(COALESCE(LEAST(i.total, j.reseller_cost_idr), i.total) - COALESCE(j.approved_amount, j.quoted_amount, j.max_cost_idr)) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state IN ('awaiting_approval', 'approved', 'processing', 'ready')), 0)::text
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
        j.reseller_cost_idr::text AS reseller_cost_idr,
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

REVOKE ALL ON FUNCTION public.lhie_admin_state(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lhie_admin_state(uuid,uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 7) Checkout: izinkan produk reseller dan snapshot modal reseller ke job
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

  -- Modal reseller dikunci saat checkout; pesanan ditolak bila harga jual di bawah modal.
  IF v_supplier.product_id IS NOT NULL AND v_supplier.ownership_kind = 'reseller' THEN
    SELECT rc.reseller_cost_idr INTO v_reseller_cost
      FROM lhie_private.reseller_catalog rc
     WHERE rc.id = v_supplier.reseller_catalog_id AND rc.enabled;
    IF v_reseller_cost IS NULL OR v_reseller_cost > v_unit THEN
      RAISE EXCEPTION 'SUPPLIER_UNAVAILABLE';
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
                             'store_id', v_p.store_id, 'variant_id', v_variant_id));

  RETURN jsonb_build_object('order_id', v_order_id, 'order_number', v_order_number, 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.create_digital_order(uuid, integer, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_digital_order(uuid, integer, text, text, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8) Pelepasan dana seller: potong modal reseller, tunggu kode supplier terkirim
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.credit_seller_earnings(_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.orders; r record; v_key text; v_count int := 0; v_total bigint := 0;
  v_fee_bps bigint := 0; v_fee bigint; v_reseller_cost bigint; v_pending_supplier boolean := false;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF o.order_type = 'digital_product' THEN
    IF NOT EXISTS (SELECT 1 FROM public.digital_order_receipts WHERE order_id = o.id) THEN
      IF o.status = 'completed' AND EXISTS (SELECT 1 FROM public.seller_ledger
        WHERE order_id = o.id AND direction = 'credit' AND source_type = 'sale') THEN
        RETURN jsonb_build_object('status','already_credited','legacy',true);
      END IF;
      RAISE EXCEPTION 'RECEIPT_REQUIRED';
    END IF;
    IF o.status <> 'completed' OR NOT EXISTS (SELECT 1 FROM public.digital_order_receipts
      WHERE order_id = o.id AND status = 'accepted' AND accepted_by = o.user_id AND accepted_at IS NOT NULL)
      THEN RAISE EXCEPTION 'RECEIPT_REQUIRED'; END IF;
  ELSIF o.order_type = 'marketplace_service' THEN
    IF NOT EXISTS (SELECT 1 FROM public.marketplace_service_orders
      WHERE order_id = o.id AND accepted_delivery_id IS NOT NULL AND accepted_at IS NOT NULL
        AND work_state = 'accepted' AND complaint_open = false)
      THEN RAISE EXCEPTION 'ACCEPTANCE_REQUIRED'; END IF;
    v_fee_bps := LEAST(GREATEST(public.setting_int('marketplace_service_fee_bps', 0), 0), 5000);
  ELSIF o.status NOT IN ('paid','completed') THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.payments WHERE order_id = o.id AND status = 'paid')
    THEN RAISE EXCEPTION 'NO_PAID_PAYMENT'; END IF;
  IF EXISTS (SELECT 1 FROM public.refunds WHERE order_id = o.id
    AND status IN ('requested','under_review','information_requested','approved','processing'))
    THEN RAISE EXCEPTION 'REFUND_ACTIVE'; END IF;
  FOR r IN SELECT oi.store_id, SUM(oi.total)::bigint AS gross FROM public.order_items oi
    WHERE oi.order_id = o.id AND oi.store_id IS NOT NULL GROUP BY oi.store_id
  LOOP
    IF r.gross <= 0 THEN CONTINUE; END IF;

    -- Produk reseller otomatis: dana baru dilepas setelah kode supplier benar-benar
    -- terkirim. Trigger lhie_reseller_job_ready memanggil ulang fungsi ini.
    IF EXISTS (
      SELECT 1 FROM lhie_private.jobs j
        JOIN public.order_items oi ON oi.id = j.order_item_id
       WHERE j.order_id = o.id AND oi.store_id = r.store_id
         AND j.reseller_cost_idr IS NOT NULL AND j.state <> 'ready'
    ) THEN
      v_pending_supplier := true;
      CONTINUE;
    END IF;

    SELECT COALESCE(SUM(LEAST(oi.total, j.reseller_cost_idr)), 0)::bigint
      INTO v_reseller_cost
      FROM lhie_private.jobs j
      JOIN public.order_items oi ON oi.id = j.order_item_id
     WHERE j.order_id = o.id AND oi.store_id = r.store_id AND j.reseller_cost_idr IS NOT NULL;

    -- Pembulatan ke bawah: komisi tidak pernah melebihi persentase yang diumumkan.
    v_fee := LEAST((r.gross * v_fee_bps) / 10000, r.gross - 1);
    v_fee := LEAST(v_fee + v_reseller_cost, r.gross);
    IF r.gross - v_fee <= 0 THEN CONTINUE; END IF;

    v_key := 'sale:' || o.id::text || ':' || r.store_id::text;
    INSERT INTO public.seller_ledger
      (store_id,direction,amount,gross_amount,platform_fee,source_type,order_id,reference,note,idempotency_key)
    VALUES (r.store_id,'credit',r.gross - v_fee,r.gross,v_fee,'sale',o.id,'ORDER:' || o.id::text,
      CASE
        WHEN v_reseller_cost > 0 THEN 'Profit penjualan produk reseller otomatis dilepas'
        WHEN v_fee > 0 THEN 'Pendapatan penjualan dilepas (komisi platform dipotong)'
        ELSE 'Pendapatan penjualan dilepas'
      END, v_key)
    ON CONFLICT (idempotency_key) DO NOTHING;
    IF FOUND THEN v_count := v_count + 1; v_total := v_total + r.gross - v_fee; END IF;
  END LOOP;
  RETURN jsonb_build_object(
    'status', CASE
      WHEN v_count > 0 THEN 'credited'
      WHEN v_pending_supplier THEN 'pending_supplier'
      ELSE 'already_credited'
    END,
    'stores', v_count,
    'amount', v_total
  );
END; $$;

REVOKE ALL ON FUNCTION public.credit_seller_earnings(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_seller_earnings(uuid) TO service_role;

CREATE OR REPLACE FUNCTION lhie_private.on_reseller_job_ready()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.reseller_cost_idr IS NOT NULL AND EXISTS (
    SELECT 1
      FROM public.orders o
      JOIN public.digital_order_receipts dr ON dr.order_id = o.id AND dr.status = 'accepted'
     WHERE o.id = NEW.order_id AND o.status = 'completed'
  ) THEN
    BEGIN
      PERFORM public.credit_seller_earnings(NEW.order_id);
    EXCEPTION WHEN OTHERS THEN
      -- Jangan gagalkan penyimpanan kode supplier; pelepasan dana bisa diulang.
      RAISE WARNING 'reseller earnings release deferred for order %: %', NEW.order_id, SQLERRM;
    END;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION lhie_private.on_reseller_job_ready() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS lhie_reseller_job_ready ON lhie_private.jobs;
CREATE TRIGGER lhie_reseller_job_ready
  AFTER UPDATE OF state ON lhie_private.jobs
  FOR EACH ROW
  WHEN (NEW.state = 'ready' AND OLD.state IS DISTINCT FROM 'ready')
  EXECUTE FUNCTION lhie_private.on_reseller_job_ready();

-- ---------------------------------------------------------------------------
-- 9) Keuangan toko: dana tertahan reseller = estimasi profit bersih
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_store_finances(_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ledger bigint;
  v_held_digital bigint;
  v_held_service bigint;
  v_held bigint;
  v_reserved bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF public.can_access_store(_store_id) IS NOT TRUE THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::bigint
    INTO v_ledger
    FROM public.seller_ledger
   WHERE store_id = _store_id;

  SELECT COALESCE(SUM(oi.total - COALESCE(LEAST(oi.total, j.reseller_cost_idr), 0)), 0)::bigint
    INTO v_held_digital
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    LEFT JOIN public.digital_order_receipts dr ON dr.order_id = o.id
    LEFT JOIN lhie_private.jobs j ON j.order_item_id = oi.id AND j.reseller_cost_idr IS NOT NULL
   WHERE oi.store_id = _store_id
     AND (
       (o.status IN ('paid', 'refund_requested', 'refund_processing') AND dr.status = 'pending')
       OR (o.status = 'completed' AND j.order_item_id IS NOT NULL AND j.state <> 'ready')
     )
     AND EXISTS (
       SELECT 1 FROM public.payments p
        WHERE p.order_id = o.id AND p.paid_at IS NOT NULL AND p.status IN ('paid', 'refund_requested')
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.seller_ledger sl
        WHERE sl.order_id = o.id AND sl.store_id = _store_id AND sl.direction = 'credit' AND sl.source_type = 'sale'
     );

  SELECT COALESCE(SUM(oi.total), 0)::bigint
    INTO v_held_service
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    JOIN public.marketplace_service_orders mso ON mso.order_id = o.id
   WHERE oi.store_id = _store_id
     AND o.order_type = 'marketplace_service'
     AND o.status IN ('paid', 'refund_requested', 'refund_processing')
     AND mso.accepted_delivery_id IS NULL
     AND mso.work_state NOT IN ('accepted', 'refunded')
     AND EXISTS (
       SELECT 1 FROM public.payments p
        WHERE p.order_id = o.id AND p.paid_at IS NOT NULL AND p.status IN ('paid', 'refund_requested')
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.seller_ledger sl
        WHERE sl.order_id = o.id AND sl.store_id = _store_id AND sl.direction = 'credit' AND sl.source_type = 'sale'
     );

  v_held := v_held_digital + v_held_service;

  SELECT COALESCE(SUM(GREATEST(released.amount, 0)), 0)::bigint
    INTO v_reserved
    FROM (
      SELECT sl.order_id,
             SUM(
               CASE
                 WHEN sl.direction = 'credit' AND sl.source_type = 'sale' THEN sl.amount
                 WHEN sl.direction = 'debit' AND sl.source_type IN ('refund', 'reversal') THEN -sl.amount
                 ELSE 0
               END
             ) AS amount
        FROM public.seller_ledger sl
       WHERE sl.store_id = _store_id
         AND sl.order_id IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM public.refunds rf
            WHERE rf.order_id = sl.order_id
              AND rf.status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing')
         )
       GROUP BY sl.order_id
    ) released;

  RETURN jsonb_build_object(
    'ledger_balance', v_ledger,
    'held_receipt', v_held,
    'held_digital', v_held_digital,
    'held_service', v_held_service,
    'refund_reserved', v_reserved,
    'available_balance', v_ledger - v_reserved,
    'released_total', (
      SELECT COALESCE(SUM(amount), 0)::bigint
        FROM public.seller_ledger
       WHERE store_id = _store_id AND direction = 'credit' AND source_type = 'sale'
    ),
    'released_trend', COALESCE((
      SELECT jsonb_agg(to_jsonb(d))
        FROM (
          SELECT (created_at AT TIME ZONE 'UTC')::date AS date, SUM(amount)::bigint AS total
            FROM public.seller_ledger
           WHERE store_id = _store_id AND direction = 'credit' AND source_type = 'sale'
             AND created_at >= (date_trunc('day', now() AT TIME ZONE 'UTC') - interval '29 days') AT TIME ZONE 'UTC'
           GROUP BY (created_at AT TIME ZONE 'UTC')::date
        ) d
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_store_finances(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_store_finances(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 10) Moderasi: produk reseller langsung disetujui; ubah harga tidak memicu ulang
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_moderation_fields()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_content_changed boolean := false;
BEGIN
  IF auth.uid() IS NULL OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.store_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Produk reseller otomatis hanya dibuat oleh seller_create_reseller_product
    -- dari katalog resmi platform, sehingga langsung disetujui.
    IF NEW.reseller_catalog_id IS NOT NULL
       AND COALESCE(current_setting('ebry.reseller_write', true), '') = 'on' THEN
      NEW.moderation_status := 'approved';
      NEW.moderation_note := NULL;
      NEW.reviewed_by := NULL;
      NEW.reviewed_at := now();
      NEW.sold_count := 0;
      RETURN NEW;
    END IF;
    NEW.moderation_status := 'pending';
    NEW.moderation_note := NULL;
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.sold_count := 0;
    RETURN NEW;
  END IF;

  -- Kolom moderasi tidak boleh diubah seller.
  IF NEW.moderation_status = 'approved' AND OLD.moderation_status IS DISTINCT FROM 'approved' THEN
    NEW.moderation_status := OLD.moderation_status;
  END IF;
  IF NEW.moderation_status IS DISTINCT FROM OLD.moderation_status
     AND NEW.moderation_status NOT IN ('pending','rejected') THEN
    NEW.moderation_status := OLD.moderation_status;
  END IF;
  NEW.moderation_note := CASE WHEN NEW.moderation_status IS DISTINCT FROM OLD.moderation_status
                              THEN NEW.moderation_note ELSE OLD.moderation_note END;
  NEW.reviewed_by := OLD.reviewed_by;
  NEW.reviewed_at := OLD.reviewed_at;

  -- PRODUCT-BL-001: konten berubah pada produk approved -> wajib moderasi ulang.
  -- Harga produk reseller dijaga trigger products_guard_reseller (tidak di bawah modal),
  -- jadi perubahan harga saja tidak menurunkan produk dari etalase.
  IF OLD.moderation_status = 'approved' THEN
    v_content_changed :=
         NEW.name IS DISTINCT FROM OLD.name
      OR NEW.short_description IS DISTINCT FROM OLD.short_description
      OR NEW.description IS DISTINCT FROM OLD.description
      OR NEW.thumbnail_url IS DISTINCT FROM OLD.thumbnail_url
      OR (OLD.reseller_catalog_id IS NULL AND (
            NEW.price IS DISTINCT FROM OLD.price
         OR NEW.discount_price IS DISTINCT FROM OLD.discount_price));

    IF v_content_changed THEN
      NEW.moderation_status := 'pending';
      NEW.moderation_note := NULL;
      NEW.reviewed_by := NULL;
      NEW.reviewed_at := NULL;
      -- Produk tidak boleh tetap tayang dengan konten yang belum direview.
      IF NEW.status = 'published' THEN
        NEW.status := 'draft';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END; $$;

-- ---------------------------------------------------------------------------
-- 11) Penjaga produk reseller: tautan katalog terkunci, harga >= modal
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_guard_reseller_product()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  rc lhie_private.reseller_catalog;
  v_effective bigint;
  v_trusted boolean := COALESCE(current_setting('ebry.reseller_write', true), '') = 'on';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.reseller_catalog_id IS NOT NULL AND NOT v_trusted THEN
      RAISE EXCEPTION 'RESELLER_LINK_LOCKED';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.reseller_catalog_id IS DISTINCT FROM OLD.reseller_catalog_id AND NOT v_trusted THEN
    RAISE EXCEPTION 'RESELLER_LINK_LOCKED';
  END IF;

  IF OLD.reseller_catalog_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.store_id IS DISTINCT FROM OLD.store_id THEN
    RAISE EXCEPTION 'RESELLER_LINK_LOCKED';
  END IF;

  -- Pengiriman selalu otomatis dari supplier, tidak bisa diganti file/stok manual.
  NEW.delivery_mode := 'code';

  IF NEW.deleted_at IS NULL
     AND (NEW.price IS DISTINCT FROM OLD.price OR NEW.discount_price IS DISTINCT FROM OLD.discount_price) THEN
    SELECT * INTO rc FROM lhie_private.reseller_catalog WHERE id = OLD.reseller_catalog_id;
    v_effective := LEAST(NEW.price, COALESCE(NEW.discount_price, NEW.price));
    IF rc.id IS NOT NULL AND (
      v_effective < rc.reseller_cost_idr
      OR (rc.min_selling_price_idr IS NOT NULL AND v_effective < rc.min_selling_price_idr)
    ) THEN
      RAISE EXCEPTION 'RESELLER_PRICE_BELOW_COST';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_guard_reseller_product() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS products_guard_reseller ON public.digital_products;
CREATE TRIGGER products_guard_reseller
  BEFORE INSERT OR UPDATE ON public.digital_products
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_reseller_product();

-- ---------------------------------------------------------------------------
-- 12) Admin: izin reseller per toko (dipanggil dengan sesi staff)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_store_reseller(
  _store_id uuid,
  _enabled boolean,
  _reason text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  s public.stores;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(v_actor, 'sellers.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _enabled IS NULL THEN RAISE EXCEPTION 'INVALID_DECISION'; END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 5 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;

  SELECT * INTO s FROM public.stores WHERE id = _store_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF s.is_platform THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF s.owner_id = v_actor THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;
  IF _enabled AND s.status <> 'active' THEN RAISE EXCEPTION 'STORE_INACTIVE'; END IF;

  IF s.reseller_enabled = _enabled THEN
    RETURN jsonb_build_object('status', 'unchanged', 'reseller_enabled', _enabled);
  END IF;

  PERFORM set_config('ebry.reseller_write', 'on', true);
  UPDATE public.stores
     SET reseller_enabled = _enabled,
         reseller_enabled_at = CASE WHEN _enabled THEN now() ELSE reseller_enabled_at END,
         reseller_enabled_by = CASE WHEN _enabled THEN v_actor ELSE reseller_enabled_by END
   WHERE id = s.id;
  PERFORM set_config('ebry.reseller_write', 'off', true);

  IF s.owner_id IS NOT NULL THEN
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (
      s.owner_id,
      CASE WHEN _enabled THEN 'seller.reseller_enabled' ELSE 'seller.reseller_disabled' END,
      CASE WHEN _enabled THEN 'Fitur reseller otomatis aktif' ELSE 'Fitur reseller otomatis dinonaktifkan' END,
      CASE WHEN _enabled
        THEN 'Toko ' || s.name || ' kini bisa menambahkan produk reseller otomatis dari menu Produk Digital.'
        ELSE 'Produk reseller otomatis di toko ' || s.name || ' tidak dapat dibeli sementara.'
      END,
      'store',
      s.id
    );
  END IF;

  PERFORM public.write_audit_log(
    'seller.reseller_toggle',
    'store',
    s.id,
    jsonb_build_object('reseller_enabled', s.reseller_enabled),
    jsonb_build_object('reseller_enabled', _enabled),
    btrim(_reason),
    NULL,
    NULL
  );

  RETURN jsonb_build_object(
    'status', CASE WHEN _enabled THEN 'enabled' ELSE 'disabled' END,
    'reseller_enabled', _enabled
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_store_reseller(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_store_reseller(uuid, boolean, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 13) Admin: state & pengaturan katalog reseller (service_role)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lhie_reseller_admin_state(_actor_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF _actor_id IS NULL OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(_actor_id, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN jsonb_build_object(
    'items', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.configured DESC, x.supplier_available DESC, x.supplier_name ASC), '[]'::jsonb) FROM (
      SELECT
        ids.lhie_product_id,
        COALESCE(cc.name, rc.default_name) AS supplier_name,
        cc.plan_label,
        cc.stock_available,
        cc.idr_total::text AS supplier_cost_idr,
        COALESCE(cc.is_available AND cc.quantity_available AND COALESCE(cc.stock_available, 1) > 0
          AND cc.idr_eligible AND cc.idr_total IS NOT NULL, false) AS supplier_available,
        (cc.lhie_product_id IS NOT NULL) AS in_supplier_catalog,
        (rc.id IS NOT NULL) AS configured,
        rc.id AS catalog_id,
        COALESCE(rc.enabled, false) AS enabled,
        rc.default_name,
        rc.default_short_description,
        rc.default_description,
        rc.default_category_id,
        rc.default_thumbnail_url,
        rc.max_supplier_cost_idr::text AS max_supplier_cost_idr,
        rc.reseller_cost_idr::text AS reseller_cost_idr,
        rc.min_selling_price_idr::text AS min_selling_price_idr,
        rc.updated_at,
        COALESCE((SELECT count(*)::int FROM lhie_private.product_mapping m
          JOIN public.digital_products p ON p.id = m.product_id
          WHERE m.reseller_catalog_id = rc.id AND p.deleted_at IS NULL), 0) AS reseller_products
      FROM (
        SELECT lhie_product_id FROM lhie_private.catalog_cache
        UNION
        SELECT lhie_product_id FROM lhie_private.reseller_catalog
      ) ids
      LEFT JOIN lhie_private.catalog_cache cc ON cc.lhie_product_id = ids.lhie_product_id
      LEFT JOIN lhie_private.reseller_catalog rc ON rc.lhie_product_id = ids.lhie_product_id
    ) x),
    'stores', (SELECT COALESCE(jsonb_agg(to_jsonb(st) ORDER BY st.name), '[]'::jsonb) FROM (
      SELECT s.id, s.name, s.slug, s.status, s.reseller_enabled_at,
        (SELECT count(*)::int FROM public.digital_products p
          WHERE p.store_id = s.id AND p.reseller_catalog_id IS NOT NULL AND p.deleted_at IS NULL) AS reseller_products
      FROM public.stores s
      WHERE s.reseller_enabled
    ) st),
    'metrics', (SELECT jsonb_build_object(
      'orders', COALESCE(count(*) FILTER (WHERE o.status IN ('paid', 'completed')), 0)::int,
      'gross_sales_idr', COALESCE(SUM(i.total) FILTER (WHERE o.status IN ('paid', 'completed')), 0)::text,
      'platform_revenue_idr', COALESCE(SUM(LEAST(i.total, j.reseller_cost_idr)) FILTER (WHERE o.status IN ('paid', 'completed')), 0)::text,
      'supplier_cost_idr', COALESCE(SUM(j.approved_amount) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state = 'ready'), 0)::text,
      'seller_profit_idr', COALESCE(SUM(i.total - LEAST(i.total, j.reseller_cost_idr)) FILTER (WHERE o.status IN ('paid', 'completed')), 0)::text
    )
    FROM lhie_private.jobs j
    JOIN public.orders o ON o.id = j.order_id
    JOIN public.order_items i ON i.id = j.order_item_id
    WHERE j.reseller_cost_idr IS NOT NULL),
    'categories', (SELECT COALESCE(jsonb_agg(to_jsonb(ct)), '[]'::jsonb) FROM (
      SELECT id, name, slug FROM public.categories
      WHERE kind = 'product' AND deleted_at IS NULL AND is_active = true
      ORDER BY sort_order ASC, name ASC
    ) ct)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.lhie_reseller_upsert(
  _actor_id uuid,
  _lhie_product_id text,
  _enabled boolean,
  _default_name text,
  _reseller_cost_idr bigint,
  _max_supplier_cost_idr bigint,
  _min_selling_price_idr bigint DEFAULT NULL,
  _default_short_description text DEFAULT NULL,
  _default_description text DEFAULT NULL,
  _default_category_id uuid DEFAULT NULL,
  _default_thumbnail_url text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name text := btrim(COALESCE(_default_name, ''));
  v_short text := NULLIF(btrim(COALESCE(_default_short_description, '')), '');
  v_desc text := NULLIF(btrim(COALESCE(_default_description, '')), '');
  v_thumb text := NULLIF(btrim(COALESCE(_default_thumbnail_url, '')), '');
  rc lhie_private.reseller_catalog;
  v_cache lhie_private.catalog_cache;
BEGIN
  IF _actor_id IS NULL OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(_actor_id, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF _lhie_product_id IS NULL OR _lhie_product_id !~ '^[1-9][0-9]{0,39}$' THEN
    RAISE EXCEPTION 'INVALID_RESELLER_CONFIG';
  END IF;
  IF length(v_name) < 3 OR length(v_name) > 120 THEN RAISE EXCEPTION 'INVALID_PRODUCT_NAME'; END IF;
  -- White-label: nama untuk reseller tidak boleh menyebut supplier.
  IF v_name ~* 'lhie' OR COALESCE(v_short, '') ~* 'lhie' OR COALESCE(v_desc, '') ~* 'lhie' THEN
    RAISE EXCEPTION 'RESELLER_TEXT_EXPOSES_SUPPLIER';
  END IF;
  IF _max_supplier_cost_idr IS NULL OR _max_supplier_cost_idr <= 0 OR _max_supplier_cost_idr > 1000000000
    OR _reseller_cost_idr IS NULL OR _reseller_cost_idr < _max_supplier_cost_idr OR _reseller_cost_idr > 1000000000
    OR (_min_selling_price_idr IS NOT NULL AND (_min_selling_price_idr < _reseller_cost_idr OR _min_selling_price_idr > 1000000000)) THEN
    RAISE EXCEPTION 'INVALID_RESELLER_CONFIG';
  END IF;
  IF v_short IS NOT NULL AND length(v_short) > 300 THEN RAISE EXCEPTION 'INVALID_RESELLER_CONFIG'; END IF;
  IF v_desc IS NOT NULL AND length(v_desc) > 5000 THEN RAISE EXCEPTION 'INVALID_RESELLER_CONFIG'; END IF;
  IF v_thumb IS NOT NULL AND (length(v_thumb) > 500 OR v_thumb !~ '^(https?://|/api/public/catalog-image/)') THEN
    RAISE EXCEPTION 'INVALID_RESELLER_CONFIG';
  END IF;
  IF _default_category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.categories c
     WHERE c.id = _default_category_id AND c.kind = 'product' AND c.deleted_at IS NULL AND c.is_active
  ) THEN
    RAISE EXCEPTION 'INVALID_RESELLER_CONFIG';
  END IF;

  INSERT INTO lhie_private.reseller_catalog AS t (
    lhie_product_id, enabled, default_name, default_short_description, default_description,
    default_category_id, default_thumbnail_url, max_supplier_cost_idr, reseller_cost_idr,
    min_selling_price_idr, created_by, updated_by
  )
  VALUES (
    _lhie_product_id, COALESCE(_enabled, true), v_name, v_short, v_desc,
    _default_category_id, v_thumb, _max_supplier_cost_idr, _reseller_cost_idr,
    _min_selling_price_idr, _actor_id, _actor_id
  )
  ON CONFLICT (lhie_product_id) DO UPDATE SET
    enabled = excluded.enabled,
    default_name = excluded.default_name,
    default_short_description = excluded.default_short_description,
    default_description = excluded.default_description,
    default_category_id = excluded.default_category_id,
    default_thumbnail_url = excluded.default_thumbnail_url,
    max_supplier_cost_idr = excluded.max_supplier_cost_idr,
    reseller_cost_idr = excluded.reseller_cost_idr,
    min_selling_price_idr = excluded.min_selling_price_idr,
    updated_by = _actor_id,
    updated_at = now()
  RETURNING * INTO rc;

  -- Batas modal supplier berlaku untuk semua produk reseller turunan katalog ini.
  SELECT * INTO v_cache FROM lhie_private.catalog_cache WHERE lhie_product_id = rc.lhie_product_id;
  UPDATE lhie_private.product_mapping m
     SET max_cost_idr = rc.max_supplier_cost_idr,
         available = COALESCE(
           v_cache.is_available AND v_cache.quantity_available
           AND COALESCE(v_cache.stock_available, 1) > 0 AND v_cache.idr_eligible
           AND v_cache.idr_total IS NOT NULL AND v_cache.idr_total > 0
           AND v_cache.idr_total <= rc.max_supplier_cost_idr,
           false),
         checked_at = v_cache.fetched_at,
         updated_at = now()
   WHERE m.reseller_catalog_id = rc.id
     AND m.max_cost_idr IS DISTINCT FROM rc.max_supplier_cost_idr;

  PERFORM lhie_private.audit_admin(
    _actor_id,
    'supplier.lhie.reseller_catalog_upsert',
    'reseller_catalog',
    rc.id,
    jsonb_build_object(
      'lhie_product_id', rc.lhie_product_id,
      'enabled', rc.enabled,
      'max_supplier_cost_idr', rc.max_supplier_cost_idr,
      'reseller_cost_idr', rc.reseller_cost_idr,
      'min_selling_price_idr', rc.min_selling_price_idr
    )
  );

  RETURN jsonb_build_object('catalog_id', rc.id, 'enabled', rc.enabled);
END;
$$;

REVOKE ALL ON FUNCTION
  public.lhie_reseller_admin_state(uuid),
  public.lhie_reseller_upsert(uuid,text,boolean,text,bigint,bigint,bigint,text,text,uuid,text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.lhie_reseller_admin_state(uuid),
  public.lhie_reseller_upsert(uuid,text,boolean,text,bigint,bigint,bigint,text,text,uuid,text)
TO service_role;

-- ---------------------------------------------------------------------------
-- 14) Seller: katalog reseller white-label, tambah produk, info produk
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
        mine.status AS my_product_status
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
      WHERE rc.enabled
    ) x)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.seller_create_reseller_product(
  _catalog_id uuid,
  _name text,
  _price bigint,
  _short_description text DEFAULT NULL,
  _description text DEFAULT NULL,
  _thumbnail_url text DEFAULT NULL,
  _category_id uuid DEFAULT NULL,
  _publish boolean DEFAULT true
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_store public.stores;
  rc lhie_private.reseller_catalog;
  v_cache lhie_private.catalog_cache;
  v_name text := btrim(COALESCE(_name, ''));
  v_short text := NULLIF(btrim(COALESCE(_short_description, '')), '');
  v_desc text := NULLIF(btrim(COALESCE(_description, '')), '');
  v_thumb text := NULLIF(btrim(COALESCE(_thumbnail_url, '')), '');
  v_category uuid;
  v_base text;
  v_slug text;
  v_product_id uuid;
  v_avail boolean := false;
  v_checked timestamptz := NULL;
  v_status text := CASE WHEN COALESCE(_publish, true) THEN 'published' ELSE 'draft' END;
  v_try integer := 0;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;

  SELECT * INTO v_store FROM public.stores WHERE owner_id = v_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NO_STORE'; END IF;
  IF v_store.status <> 'active' THEN RAISE EXCEPTION 'STORE_INACTIVE'; END IF;
  IF NOT v_store.reseller_enabled THEN RAISE EXCEPTION 'RESELLER_NOT_ENABLED'; END IF;
  IF NOT COALESCE(public.has_permission(v_user, 'seller.products.manage'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO rc FROM lhie_private.reseller_catalog WHERE id = _catalog_id AND enabled;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESELLER_ITEM_UNAVAILABLE'; END IF;

  IF length(v_name) < 3 OR length(v_name) > 160 THEN RAISE EXCEPTION 'INVALID_PRODUCT_NAME'; END IF;
  IF (v_short IS NOT NULL AND length(v_short) > 300) OR (v_desc IS NOT NULL AND length(v_desc) > 5000) THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_TEXT';
  END IF;
  IF v_thumb IS NOT NULL AND (length(v_thumb) > 500 OR v_thumb !~ '^(https?://|/api/public/catalog-image/)') THEN
    RAISE EXCEPTION 'INVALID_THUMBNAIL';
  END IF;
  IF _price IS NULL OR _price > 1000000000 OR _price < rc.reseller_cost_idr THEN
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
    v_category := NULL;
  END IF;

  -- Mapping lama dari produk yang sudah diarsipkan boleh diganti bila tidak ada antrean.
  DELETE FROM lhie_private.product_mapping m
   USING public.digital_products p
   WHERE p.id = m.product_id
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

  PERFORM public.write_audit_log(
    'seller.reseller_product_create',
    'digital_product',
    v_product_id,
    NULL,
    jsonb_build_object(
      'store_id', v_store.id,
      'reseller_catalog_id', rc.id,
      'price', _price,
      'reseller_cost_idr', rc.reseller_cost_idr,
      'status', v_status
    ),
    NULL,
    NULL,
    NULL
  );

  RETURN jsonb_build_object('product_id', v_product_id, 'slug', v_slug, 'status', v_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.seller_reseller_product_info(_product_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'reseller_cost_idr', rc.reseller_cost_idr::text,
    'min_selling_price_idr', rc.min_selling_price_idr::text,
    'catalog_enabled', rc.enabled,
    'store_enabled', s.reseller_enabled,
    'available', COALESCE(public.lhie_product_available(p.id), false),
    'stock', public.lhie_product_stock(p.id)
  )
  FROM public.digital_products p
  JOIN public.stores s ON s.id = p.store_id
  JOIN lhie_private.product_mapping m ON m.product_id = p.id AND m.ownership_kind = 'reseller'
  JOIN lhie_private.reseller_catalog rc ON rc.id = m.reseller_catalog_id
  WHERE p.id = _product_id
    AND s.owner_id = auth.uid()
    AND p.deleted_at IS NULL;
$$;

REVOKE ALL ON FUNCTION
  public.seller_reseller_catalog(),
  public.seller_create_reseller_product(uuid,text,bigint,text,text,text,uuid,boolean),
  public.seller_reseller_product_info(uuid)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.seller_reseller_catalog(),
  public.seller_create_reseller_product(uuid,text,bigint,text,text,text,uuid,boolean),
  public.seller_reseller_product_info(uuid)
TO authenticated;

-- ---------------------------------------------------------------------------
-- 15) Inventori seller: produk reseller memakai stok supplier otomatis,
--     jadi tidak dihitung sebagai stok habis/rendah milik seller.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_inventory_summary()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public AS $$
DECLARE
  v_store_id uuid;
  v_total int;
  v_out_of_stock int;
  v_low_stock int;
  v_threshold int := 5;
BEGIN
  SELECT public.my_store_id() INTO v_store_id;
  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'NO_STORE';
  END IF;

  SELECT count(*)
    INTO v_total
    FROM public.digital_products
   WHERE store_id = v_store_id
     AND deleted_at IS NULL;

  SELECT count(*)
    INTO v_out_of_stock
    FROM public.digital_products
   WHERE store_id = v_store_id
     AND deleted_at IS NULL
     AND reseller_catalog_id IS NULL
     AND delivery_mode IN ('unique', 'code')
     AND available_stock = 0;

  SELECT count(*)
    INTO v_low_stock
    FROM public.digital_products
   WHERE store_id = v_store_id
     AND deleted_at IS NULL
     AND reseller_catalog_id IS NULL
     AND delivery_mode IN ('unique', 'code')
     AND available_stock > 0
     AND available_stock <= v_threshold;

  RETURN jsonb_build_object(
    'total_products', v_total,
    'out_of_stock', v_out_of_stock,
    'low_stock', v_low_stock,
    'threshold', v_threshold
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_low_stock_products(_limit int DEFAULT 20)
RETURNS TABLE (
  product_id uuid,
  product_name text,
  delivery_mode text,
  available_stock int,
  moderation_status text,
  status text
)
LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public AS $$
DECLARE
  v_store_id uuid;
  v_threshold int := 5;
BEGIN
  SELECT public.my_store_id() INTO v_store_id;
  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'NO_STORE';
  END IF;

  RETURN QUERY
    SELECT dp.id, dp.name, dp.delivery_mode, dp.available_stock,
           dp.moderation_status, dp.status
      FROM public.digital_products dp
     WHERE dp.store_id = v_store_id
       AND dp.deleted_at IS NULL
       AND dp.reseller_catalog_id IS NULL
       AND dp.delivery_mode IN ('unique', 'code')
       AND dp.available_stock <= v_threshold
     ORDER BY dp.available_stock ASC, dp.name ASC
     LIMIT _limit;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_inventory_summary() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_low_stock_products(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_inventory_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_low_stock_products(int) TO authenticated;

-- ============================================================================
-- Rollback (manual, urutan terbalik):
--   DROP FUNCTION public.seller_reseller_product_info(uuid),
--     public.seller_create_reseller_product(uuid,text,bigint,text,text,text,uuid,boolean),
--     public.seller_reseller_catalog(),
--     public.lhie_reseller_upsert(uuid,text,boolean,text,bigint,bigint,bigint,text,text,uuid,text),
--     public.lhie_reseller_admin_state(uuid),
--     public.admin_set_store_reseller(uuid,boolean,text);
--   DROP TRIGGER products_guard_reseller ON public.digital_products;
--   DROP TRIGGER lhie_reseller_job_ready ON lhie_private.jobs;
--   DROP TRIGGER stores_guard_reseller_flag ON public.stores;
--   Terapkan ulang definisi fungsi dari migrasi 20261031120000 (credit_seller_earnings),
--   20261201090000 (create_digital_order, get_store_finances), 20261006100002
--   (protect_moderation_fields), 20261201072000 (lhie_publish_product, lhie_stale_mapping),
--   20261201080000 (lhie_admin_state), dan 20261201070000 (lhie_product_available).
--   Kolom & tabel baru bersifat aditif; hapus hanya bila tidak ada produk reseller.
-- ============================================================================
