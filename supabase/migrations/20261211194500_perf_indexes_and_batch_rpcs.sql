-- ============================================================================
-- Migrasi Optimasi Performa Database (Wave 2 — Audit 35 Poin)
-- 1. Composite & partial B-tree indexes pada jalur query panas (orders,
--    order_items TerasPPOB, payments, digital_products, digital_entitlements,
--    notifications, refunds, marketplace_service_orders, social_posts).
-- 2. Batch RPC pembasmi N+1:
--    - public.lhie_products_stock_batch(_product_ids uuid[])
--    - public.digiflazz_get_buyer_order_jobs_batch(_order_ids uuid[], _user_id uuid)
--
-- Mematuhi supabase-postgres-best-practices (kolom equality di depan, kolom
-- sort/range di belakang, partial predicate untuk soft-delete / unread) dan
-- Security by Design (SECURITY DEFINER SET search_path = '', least-privilege).
-- ============================================================================

-- 1) Composite & Partial Indexes --------------------------------------------

CREATE INDEX IF NOT EXISTS idx_orders_user_created_desc
  ON public.orders (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_status_created_desc
  ON public.orders (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_items_product_id
  ON public.order_items (product_id)
  WHERE product_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_order_items_mkt_service_id
  ON public.order_items (marketplace_service_id)
  WHERE marketplace_service_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_order_items_store_snapshot_created_desc
  ON public.order_items (store_name_snapshot, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_order_created_desc
  ON public.payments (order_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_user_created_desc
  ON public.payments (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_status_created_desc
  ON public.payments (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_external_txn_id
  ON public.payments (external_transaction_id)
  WHERE external_transaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_digital_products_pub_created_desc
  ON public.digital_products (status, moderation_status, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_digital_products_store_pub_created_desc
  ON public.digital_products (store_id, status, moderation_status, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_digital_entitlements_order_id
  ON public.digital_entitlements (order_id);

CREATE INDEX IF NOT EXISTS idx_digital_entitlements_user_created_desc
  ON public.digital_entitlements (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_digital_entitlements_product_user
  ON public.digital_entitlements (product_id, user_id);

CREATE INDEX IF NOT EXISTS idx_notifications_unread_related
  ON public.notifications (related_type, related_id)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created_desc
  ON public.notifications (recipient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_refunds_customer_status
  ON public.refunds (customer_id, status);

CREATE INDEX IF NOT EXISTS idx_refunds_status_created_desc
  ON public.refunds (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_refunds_order_id_all
  ON public.refunds (order_id);

CREATE INDEX IF NOT EXISTS idx_mkt_service_orders_service_state
  ON public.marketplace_service_orders (service_id, work_state);

CREATE INDEX IF NOT EXISTS idx_social_posts_repost_of_active
  ON public.social_posts (repost_of_id)
  WHERE repost_of_id IS NOT NULL AND deleted_at IS NULL;

-- 2) Batch RPC: Stok & ketersediaan produk supplier LHIE (anti N+1 64 RPC) --

CREATE OR REPLACE FUNCTION public.lhie_products_stock_batch(_product_ids uuid[])
RETURNS TABLE (
  product_id uuid,
  available boolean,
  stock_available integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH req AS (
    SELECT DISTINCT pid
    FROM unnest(COALESCE(_product_ids, ARRAY[]::uuid[])) AS t(pid)
    WHERE pid IS NOT NULL
    LIMIT 64
  ),
  eval AS (
    SELECT
      m.product_id,
      COALESCE(public.lhie_product_available(m.product_id), false) AS is_avail,
      cc.stock_available
    FROM req
    JOIN lhie_private.product_mapping m ON m.product_id = req.pid
    LEFT JOIN lhie_private.catalog_cache cc ON cc.lhie_product_id = m.lhie_product_id
  )
  SELECT
    eval.product_id,
    eval.is_avail AS available,
    CASE WHEN eval.is_avail THEN eval.stock_available ELSE NULL END AS stock_available
  FROM eval;
$$;

REVOKE ALL ON FUNCTION public.lhie_products_stock_batch(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lhie_products_stock_batch(uuid[]) TO anon, authenticated, service_role;

-- 3) Batch RPC: Progres & SN PPOB khusus pemilik order (anti N+1 30 RPC) ----

CREATE OR REPLACE FUNCTION public.digiflazz_get_buyer_order_jobs_batch(
  _order_ids uuid[],
  _user_id uuid
)
RETURNS TABLE (
  order_id uuid,
  job jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH req AS (
    SELECT DISTINCT oid
    FROM unnest(COALESCE(_order_ids, ARRAY[]::uuid[])) AS t(oid)
    WHERE oid IS NOT NULL
    LIMIT 50
  )
  SELECT
    j.order_id,
    jsonb_build_object(
      'ref_id', j.ref_id,
      'buyer_sku_code', j.buyer_sku_code,
      'customer_no', j.customer_no,
      'display_name', COALESCE(oi_meta.metadata->>'display_name', j.buyer_sku_code),
      'brand', COALESCE(oi_meta.metadata->>'brand', ''),
      'category', COALESCE(oi_meta.metadata->>'category', ''),
      'customer_label', oi_meta.metadata->>'customer_label',
      'state', j.state,
      'provider_status', j.provider_status,
      'provider_rc', j.provider_rc,
      'provider_message', j.provider_message,
      'provider_sn', j.provider_sn,
      'dispatched_at', j.dispatched_at,
      'completed_at', j.completed_at,
      'updated_at', j.updated_at
    ) AS job
  FROM req
  JOIN public.orders o
    ON o.id = req.oid
   AND o.user_id = _user_id
  JOIN digiflazz_private.jobs j
    ON j.order_id = o.id
  LEFT JOIN LATERAL (
    SELECT oi.metadata
    FROM public.order_items oi
    WHERE oi.order_id = j.order_id
    ORDER BY oi.id ASC
    LIMIT 1
  ) oi_meta ON true
  WHERE _user_id IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.digiflazz_get_buyer_order_jobs_batch(uuid[], uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_get_buyer_order_jobs_batch(uuid[], uuid)
  TO service_role;
