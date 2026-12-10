-- ============================================================================
-- HOTFIX: Cast `public.user_roles.role` (enum `public.app_role`) ke `text`
--         sebelum `COALESCE(..., ARRAY[]::text[])` pada RPC
--         `public.digiflazz_admin_resellers_overview` (mencegah error 42846).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.digiflazz_admin_resellers_overview(_actor_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today_wib_start timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta');
  v_summary jsonb;
  v_items jsonb;
  v_sample_sku jsonb;
BEGIN
  IF _actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED';
  END IF;
  IF NOT (
    public.is_super_admin(_actor_id)
    OR (
      public.has_permission(_actor_id, 'settings.manage')
      AND public.has_permission(_actor_id, 'payments.verify')
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  -- Ambil 1 SKU aktif sebagai contoh simulasi harga reseller real-time di dashboard
  SELECT jsonb_build_object(
    'buyer_sku_code', off.buyer_sku_code,
    'display_name', off.display_name,
    'cost_idr', cat.price_idr::text,
    'selling_price_idr', off.selling_price_idr::text
  )
  INTO v_sample_sku
  FROM digiflazz_private.sku_offerings off
  JOIN digiflazz_private.catalog_cache cat ON cat.buyer_sku_code = off.buyer_sku_code
  WHERE off.active = true AND cat.price_idr > 0
  ORDER BY off.sort_order ASC, off.selling_price_idr ASC
  LIMIT 1;

  WITH res_base AS (
    SELECT
      r.user_id,
      r.enabled,
      r.tier,
      r.discount_mode,
      r.discount_value,
      r.daily_limit_idr,
      r.note,
      r.enabled_at,
      r.created_at,
      r.updated_at,
      p.full_name,
      p.email,
      p.phone,
      p.created_at AS user_created_at
    FROM digiflazz_private.resellers r
    JOIN public.profiles p ON p.id = r.user_id
  ),
  bal AS (
    SELECT
      cl.user_id,
      COALESCE(SUM(CASE WHEN cl.direction = 'credit' THEN cl.amount ELSE -cl.amount END), 0)::bigint AS balance_idr
    FROM public.credit_ledger cl
    JOIN res_base rb ON rb.user_id = cl.user_id
    GROUP BY cl.user_id
  ),
  roles_agg AS (
    SELECT
      ur.user_id,
      COALESCE(array_agg(ur.role::text ORDER BY ur.role::text), ARRAY[]::text[]) AS roles
    FROM public.user_roles ur
    JOIN res_base rb ON rb.user_id = ur.user_id
    GROUP BY ur.user_id
  ),
  stores_agg AS (
    SELECT DISTINCT ON (s.owner_id)
      s.owner_id AS user_id,
      s.id AS store_id,
      s.name AS store_name,
      s.status AS store_status,
      s.reseller_enabled AS store_reseller_enabled
    FROM public.stores s
    JOIN res_base rb ON rb.user_id = s.owner_id
    WHERE COALESCE(s.is_platform, false) = false
    ORDER BY s.owner_id, (s.status = 'active') DESC, s.created_at DESC
  ),
  job_stats AS (
    SELECT
      o.user_id,
      COUNT(*)::integer AS total_orders,
      COUNT(*) FILTER (WHERE j.state = 'succeeded')::integer AS succeeded_orders,
      COUNT(*) FILTER (WHERE j.state IN ('queued', 'dispatching', 'pending'))::integer AS pending_orders,
      COUNT(*) FILTER (WHERE j.state IN ('failed_refunded', 'review'))::integer AS failed_orders,
      COUNT(*) FILTER (WHERE j.created_at >= v_today_wib_start AND j.state <> 'failed_refunded')::integer AS today_orders,
      COALESCE(SUM(j.selling_price_idr) FILTER (WHERE j.created_at >= v_today_wib_start AND j.state <> 'failed_refunded'), 0)::bigint AS today_spend_idr,
      COALESCE(SUM(j.selling_price_idr) FILTER (WHERE j.state = 'succeeded'), 0)::bigint AS total_spend_idr,
      COALESCE(SUM(
        CASE
          WHEN j.state = 'succeeded' AND (oi.metadata->>'reseller_discount_idr') ~ '^[0-9]+$'
          THEN (oi.metadata->>'reseller_discount_idr')::bigint
          ELSE 0
        END
      ), 0)::bigint AS total_savings_idr,
      MAX(j.created_at) AS last_order_at
    FROM digiflazz_private.jobs j
    JOIN public.orders o ON o.id = j.order_id
    JOIN res_base rb ON rb.user_id = o.user_id
    LEFT JOIN LATERAL (
      SELECT metadata FROM public.order_items WHERE order_id = o.id ORDER BY id ASC LIMIT 1
    ) oi ON true
    GROUP BY o.user_id
  ),
  assembled AS (
    SELECT
      rb.*,
      COALESCE(b.balance_idr, 0)::bigint AS balance_idr,
      COALESCE(ra.roles, ARRAY[]::text[]) AS roles,
      sa.store_id,
      sa.store_name,
      sa.store_status,
      (COALESCE(ura.enabled, false) OR COALESCE(sa.store_reseller_enabled, false)) AS digital_reseller_enabled,
      COALESCE(js.total_orders, 0) AS total_orders,
      COALESCE(js.succeeded_orders, 0) AS succeeded_orders,
      COALESCE(js.pending_orders, 0) AS pending_orders,
      COALESCE(js.failed_orders, 0) AS failed_orders,
      COALESCE(js.today_orders, 0) AS today_orders,
      COALESCE(js.today_spend_idr, 0)::bigint AS today_spend_idr,
      COALESCE(js.total_spend_idr, 0)::bigint AS total_spend_idr,
      COALESCE(js.total_savings_idr, 0)::bigint AS total_savings_idr,
      js.last_order_at
    FROM res_base rb
    LEFT JOIN bal b ON b.user_id = rb.user_id
    LEFT JOIN roles_agg ra ON ra.user_id = rb.user_id
    LEFT JOIN stores_agg sa ON sa.user_id = rb.user_id
    LEFT JOIN lhie_private.user_reseller_access ura ON ura.user_id = rb.user_id
    LEFT JOIN job_stats js ON js.user_id = rb.user_id
  )
  SELECT
    jsonb_build_object(
      'total_resellers', COUNT(*)::integer,
      'active_resellers', COUNT(*) FILTER (WHERE enabled)::integer,
      'inactive_resellers', COUNT(*) FILTER (WHERE NOT enabled)::integer,
      'total_balance_idr', COALESCE(SUM(balance_idr) FILTER (WHERE enabled), 0)::bigint::text,
      'total_orders', COALESCE(SUM(total_orders), 0)::integer,
      'succeeded_orders', COALESCE(SUM(succeeded_orders), 0)::integer,
      'today_orders', COALESCE(SUM(today_orders), 0)::integer,
      'today_spend_idr', COALESCE(SUM(today_spend_idr), 0)::bigint::text,
      'total_spend_idr', COALESCE(SUM(total_spend_idr), 0)::bigint::text,
      'total_savings_idr', COALESCE(SUM(total_savings_idr), 0)::bigint::text,
      'sample_sku', v_sample_sku
    ),
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'user_id', user_id,
        'full_name', full_name,
        'email', email,
        'phone', phone,
        'roles', to_jsonb(roles),
        'store_id', store_id,
        'store_name', store_name,
        'store_status', store_status,
        'digital_reseller_enabled', digital_reseller_enabled,
        'enabled', enabled,
        'tier', tier,
        'discount_mode', discount_mode,
        'discount_value', discount_value::text,
        'daily_limit_idr', daily_limit_idr::text,
        'note', note,
        'balance_idr', balance_idr::text,
        'total_orders', total_orders,
        'succeeded_orders', succeeded_orders,
        'pending_orders', pending_orders,
        'failed_orders', failed_orders,
        'today_orders', today_orders,
        'today_spend_idr', today_spend_idr::text,
        'total_spend_idr', total_spend_idr::text,
        'total_savings_idr', total_savings_idr::text,
        'last_order_at', last_order_at,
        'enabled_at', enabled_at,
        'updated_at', updated_at,
        'user_created_at', user_created_at
      ) ORDER BY enabled DESC, total_spend_idr DESC, updated_at DESC
    ), '[]'::jsonb)
  INTO v_summary, v_items
  FROM assembled;

  RETURN jsonb_build_object(
    'summary', v_summary,
    'items', v_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.digiflazz_admin_resellers_overview(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_admin_resellers_overview(uuid) TO service_role;
