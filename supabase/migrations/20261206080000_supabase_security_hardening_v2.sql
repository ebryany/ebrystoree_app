-- ============================================================================
-- EBRYSTORE — Supabase Database Security Hardening v2
--
-- Menutup temuan audit live PostgreSQL 17.6 (wcxaheqnnsbhifpgiedk):
--   1. [HIGH]   Cabut EXECUTE `public.setting_bool(text, boolean)` dari
--               PUBLIC, anon, authenticated (error-based private settings leak).
--   2. [HIGH]   Kunci 4 RPC admin read-only (`campaign_attribution`,
--               `list_campaigns`, `content_summary`, `seo_audit_summary`)
--               dengan guard `service_role` / `has_permission(...)` + REVOKE
--               EXECUTE dari PUBLIC, anon, authenticated + clamp `_days`.
--   3. [MED-HI] Kerasakan `public.write_audit_log(...)` agar customer biasa
--               tidak dapat memanggil langsung lewat PostgREST (hanya
--               `service_role`, staff `is_staff`, atau nested call dari RPC
--               PL/pgSQL database via `PG_CONTEXT`).
--   4. [MEDIUM] Tutup cross-user enumeration oracle pada 8 fungsi helper RLS
--               (`has_permission`, `has_role`, `is_admin`, `is_staff`,
--               `is_super_admin`, `has_store`, `is_order_owner`,
--               `is_order_operator`) tanpa memutus evaluasi RLS `auth.uid()`.
--   5. [MEDIUM] Persempit kolom publikasi `supabase_realtime` pada 7 tabel
--               (`stores`, `orders`, `order_status_histories`,
--               `operator_assignments`, `payments`, `digital_products`,
--               `marketplace_services`) + cabut SELECT kolom moderasi
--               `digital_products` dari `anon`.
--   6. [LOW]    Defense-in-depth:
--               - Fix 5 fungsi mutable `search_path` (linter 0011).
--               - Cabut hak tulis `anon` pada seluruh tabel `public` +
--                 `ALTER DEFAULT PRIVILEGES` untuk tabel baru.
--               - Cabut `SELECT` `anon` pada `profiles` & `withdrawals`.
--               - Cabut `EXECUTE` `anon` pada 5 RPC tulis sosial & seluruh
--                 trigger function `SECURITY DEFINER`.
--               - Aktifkan RLS (default-deny) pada `wa_private.config`.
--               - Clamp `_limit` (1..100) & `_offset` (>=0) pada
--                 `public.search_products_fts`.
--
-- Kompatibilitas:
-- - 100% NON-BREAKING terhadap aplikasi produksi berjalan saat ini.
-- - Tidak mengubah `stores.contact_phone` (dipakai tombol WhatsApp storefront).
-- - Tidak mencabut SELECT `authenticated` pada `orders.internal_note` /
--   `payments.gateway_fee_actual` karena `admin-transaction.functions.ts`
--   masih memakai `.select("*")` pada sesi admin JWT (ditangani di Fase 2).
-- - Idempoten & aman dijalankan ulang.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. [HIGH] Cabut EXECUTE `public.setting_bool` dari PUBLIC, anon, authenticated
--    Selaras dengan `setting_int` & `setting_text`. Seluruh pemanggil internal
--    (`apply_as_seller`, `job_service_lifecycle`, `resolve_service_complaint`,
--    `trg_notifications_setting_gate`) adalah SECURITY DEFINER milik postgres.
-- ----------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.setting_bool(text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.setting_bool(text, boolean) TO service_role;

-- ----------------------------------------------------------------------------
-- 2. [HIGH] Kunci 4 RPC Admin Analytics / Marketing / Konten / SEO
--    Seluruh pemanggil aplikasi (`growth.functions.ts`, `seo-audit.functions.ts`)
--    memakai `supabaseAdmin` (`service_role`). Tetap sertakan guard permission
--    di dalam body fungsi sebagai defense-in-depth.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.campaign_attribution(_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days integer := LEAST(GREATEST(COALESCE(_days, 30), 1), 365);
  v_result jsonb;
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT (auth.uid() IS NOT NULL AND public.has_permission(auth.uid(), 'admin.dashboard.view')) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  WITH periode AS (
    SELECT now() - make_interval(days => v_days) AS sejak
  ),
  order_sumber AS (
    SELECT o.id AS order_id,
           o.total,
           COALESCE(
             (
               -- Kampanye pertama yang dilihat pengguna ini sebelum order.
               SELECT COALESCE(NULLIF(e.utm_source, ''), NULLIF(e.referrer_host, ''))
                 FROM public.analytics_events e
                WHERE e.user_id = o.user_id
                  AND e.is_bot = false
                  AND e.created_at BETWEEN o.created_at - interval '30 days' AND o.created_at
                  AND (COALESCE(e.utm_source, '') <> '' OR COALESCE(e.referrer_host, '') <> '')
                ORDER BY e.created_at ASC
                LIMIT 1
             ),
             CASE WHEN EXISTS (
               SELECT 1 FROM public.analytics_events e2
                WHERE e2.user_id = o.user_id
                  AND e2.created_at BETWEEN o.created_at - interval '30 days' AND o.created_at
             ) THEN 'langsung' ELSE 'tidak terlacak' END
           ) AS sumber
      FROM public.orders o, periode p
     WHERE o.created_at >= p.sejak
       AND o.status IN ('paid', 'completed')
  )
  SELECT jsonb_build_object(
    'periode_hari', v_days,
    'total_order', (SELECT count(*) FROM order_sumber),
    'total_nilai', (SELECT COALESCE(SUM(total), 0) FROM order_sumber),
    'terlacak', (SELECT count(*) FROM order_sumber WHERE sumber NOT IN ('tidak terlacak')),
    'per_sumber', (
      SELECT COALESCE(
        jsonb_agg(jsonb_build_object('sumber', sumber, 'order', n, 'nilai', nilai) ORDER BY nilai DESC),
        '[]'::jsonb
      )
      FROM (SELECT sumber, count(*) AS n, SUM(total) AS nilai FROM order_sumber GROUP BY sumber) t
    ),
    'batas_metode', 'Atribusi memakai kampanye pertama yang dilihat pengguna login sebelum order. Order dari pengunjung yang tidak pernah login tidak dapat dilacak. Angka ini undercount.'
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.campaign_attribution(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.campaign_attribution(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.list_campaigns()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT (auth.uid() IS NOT NULL AND public.has_permission(auth.uid(), 'admin.dashboard.view')) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'channel', c.channel, 'status', c.status,
    'utm_source', c.utm_source, 'utm_medium', c.utm_medium, 'utm_campaign', c.utm_campaign,
    'starts_at', c.starts_at, 'ends_at', c.ends_at,
    'kunjungan', COALESCE((
      SELECT count(*) FROM public.analytics_events e
       WHERE e.utm_campaign = c.utm_campaign AND e.utm_source = c.utm_source
         AND e.is_bot = false AND e.event_type = 'page_view'
    ), 0),
    'pengunjung', COALESCE((
      SELECT count(DISTINCT e.session_hash) FROM public.analytics_events e
       WHERE e.utm_campaign = c.utm_campaign AND e.utm_source = c.utm_source AND e.is_bot = false
    ), 0),
    'order', COALESCE((
      SELECT count(DISTINCT o.id) FROM public.orders o
       WHERE o.status IN ('paid', 'completed')
         AND o.user_id IN (
           SELECT DISTINCT e.user_id FROM public.analytics_events e
            WHERE e.utm_campaign = c.utm_campaign AND e.utm_source = c.utm_source
              AND e.user_id IS NOT NULL
              AND e.created_at <= o.created_at
         )
    ), 0)
  ) ORDER BY c.created_at DESC), '[]'::jsonb)
  INTO v_result
  FROM public.campaigns c;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.list_campaigns() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_campaigns() TO service_role;

CREATE OR REPLACE FUNCTION public.content_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT (auth.uid() IS NOT NULL AND (
       public.has_permission(auth.uid(), 'articles.view')
       OR public.has_permission(auth.uid(), 'admin.dashboard.view')
     )) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT jsonb_build_object(
    'by_status', (
      SELECT COALESCE(jsonb_object_agg(status, n), '{}'::jsonb)
      FROM (
        SELECT status, count(*) AS n FROM public.articles
         WHERE deleted_at IS NULL GROUP BY status
      ) t
    ),
    'total', (SELECT count(*) FROM public.articles WHERE deleted_at IS NULL),
    'published', (SELECT count(*) FROM public.articles WHERE status = 'published' AND deleted_at IS NULL),
    'scheduled', (SELECT count(*) FROM public.articles WHERE status = 'scheduled' AND deleted_at IS NULL),
    'by_author', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('author', author, 'count', n) ORDER BY n DESC), '[]'::jsonb)
      FROM (
        SELECT COALESCE(NULLIF(author_name, ''), 'Tanpa nama') AS author, count(*) AS n
          FROM public.articles WHERE deleted_at IS NULL GROUP BY 1
      ) t
    ),
    'top_articles', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('title', title, 'slug', slug, 'views', views) ORDER BY views DESC), '[]'::jsonb)
      FROM (
        SELECT title, slug, COALESCE(view_count, 0) AS views
          FROM public.articles
         WHERE status = 'published' AND deleted_at IS NULL
         ORDER BY COALESCE(view_count, 0) DESC
         LIMIT 10
      ) t
    ),
    'recent_changes', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('title', title, 'from', from_status, 'to', to_status, 'at', created_at) ORDER BY created_at DESC), '[]'::jsonb)
      FROM (
        SELECT a.title, h.from_status, h.to_status, h.created_at
          FROM public.article_status_history h
          JOIN public.articles a ON a.id = h.article_id
         ORDER BY h.created_at DESC LIMIT 10
      ) t
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.content_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.content_summary() TO service_role;

CREATE OR REPLACE FUNCTION public.seo_audit_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT (auth.uid() IS NOT NULL AND public.has_permission(auth.uid(), 'admin.dashboard.view')) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT jsonb_build_object(
    'pages_checked', (SELECT count(DISTINCT url_path) FROM public.seo_audit_results),
    'pages_with_issues', (
      SELECT count(DISTINCT url_path) FROM public.seo_audit_results
       WHERE ignored_at IS NULL AND severity IN ('error', 'warning')
    ),
    'total_issues', (SELECT count(*) FROM public.seo_audit_results WHERE ignored_at IS NULL),
    'ignored_issues', (SELECT count(*) FROM public.seo_audit_results WHERE ignored_at IS NOT NULL),
    'last_checked_at', (SELECT max(checked_at) FROM public.seo_audit_results),
    'by_severity', (
      SELECT COALESCE(jsonb_object_agg(severity, n), '{}'::jsonb)
      FROM (
        SELECT severity, count(*) AS n FROM public.seo_audit_results
         WHERE ignored_at IS NULL GROUP BY severity
      ) t
    ),
    'by_code', (
      SELECT COALESCE(jsonb_object_agg(issue_code, n), '{}'::jsonb)
      FROM (
        SELECT issue_code, count(*) AS n FROM public.seo_audit_results
         WHERE ignored_at IS NULL GROUP BY issue_code
      ) t
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.seo_audit_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seo_audit_summary() TO service_role;

-- ----------------------------------------------------------------------------
-- 3. [MEDIUM-HIGH] Lindungi `public.write_audit_log(...)` dari spoofing/flooding
--    Menolak panggilan langsung PostgREST oleh customer/non-staff, sambil tetap
--    mengizinkan:
--      a) `service_role` (server-side `supabaseAdmin`),
--      b) panggilan nested dari RPC PL/pgSQL database lain (`PG_CONTEXT`), dan
--      c) panggilan langsung oleh staf (`is_staff(auth.uid())`) untuk serverFn/MCP.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.write_audit_log(
  _action text,
  _entity_type text,
  _entity_id uuid DEFAULT NULL::uuid,
  _before jsonb DEFAULT NULL::jsonb,
  _after jsonb DEFAULT NULL::jsonb,
  _reason text DEFAULT NULL::text,
  _ip text DEFAULT NULL::text,
  _trace_id text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_uid uuid := auth.uid();
  v_role text;
  v_stack text;
  v_is_nested boolean := false;
BEGIN
  GET DIAGNOSTICS v_stack = PG_CONTEXT;
  v_is_nested := (strpos(trim(BOTH E'\r\n' FROM COALESCE(v_stack, '')), E'\n') > 0);

  IF auth.role() = 'service_role' THEN
    v_role := 'service_role';
  ELSIF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthenticated';
  ELSIF NOT v_is_nested AND NOT public.is_staff(v_uid) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  ELSE
    SELECT string_agg(role::text, ',' ORDER BY role::text) INTO v_role
    FROM public.user_roles WHERE user_id = v_uid;
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, ip, trace_id
  )
  VALUES (
    v_uid,
    v_role,
    left(COALESCE(_action, ''), 120),
    left(COALESCE(_entity_type, ''), 80),
    _entity_id,
    _before,
    _after,
    left(_reason, 1000),
    left(_ip, 64),
    left(_trace_id, 128)
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.write_audit_log(text, text, uuid, jsonb, jsonb, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.write_audit_log(text, text, uuid, jsonb, jsonb, text, text, text) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. [MEDIUM] Tutup Cross-User Enumeration Oracle pada Helper RLS
--    Mempertahankan EXECUTE untuk `authenticated` agar policy RLS tetap jalan,
--    tetapi menolak pengecekan `_user_id` milik user lain oleh akun non-admin.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_permission(_user_id uuid, _permission text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
    OR _user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur_caller
      WHERE ur_caller.user_id = auth.uid()
        AND ur_caller.role IN ('admin', 'super_admin')
    )
  ) AND (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = _user_id AND ur.role = 'super_admin'
    ) OR EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.role_permissions rp ON rp.role = ur.role
      WHERE ur.user_id = _user_id AND rp.permission_key = _permission
    )
  ), false);
$$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
    OR _user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur_caller
      WHERE ur_caller.user_id = auth.uid()
        AND ur_caller.role IN ('admin', 'super_admin')
    )
  ) AND EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  ), false);
$$;

CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
    OR _user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur_caller
      WHERE ur_caller.user_id = auth.uid()
        AND ur_caller.role IN ('admin', 'super_admin')
    )
  ) AND EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role IN ('admin', 'super_admin')
  ), false);
$$;

CREATE OR REPLACE FUNCTION public.is_staff(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
    OR _user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur_caller
      WHERE ur_caller.user_id = auth.uid()
        AND ur_caller.role IN ('admin', 'super_admin')
    )
  ) AND EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role IN ('operator', 'support', 'finance', 'admin', 'super_admin')
  ), false);
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
    OR _user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur_caller
      WHERE ur_caller.user_id = auth.uid()
        AND ur_caller.role IN ('admin', 'super_admin')
    )
  ) AND EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = 'super_admin'
  ), false);
$$;

CREATE OR REPLACE FUNCTION public.has_store(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
    OR _user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur_caller
      WHERE ur_caller.user_id = auth.uid()
        AND ur_caller.role IN ('admin', 'super_admin')
    )
  ) AND EXISTS (
    SELECT 1 FROM public.stores
    WHERE owner_id = _user_id AND status = 'active'
  ), false);
$$;

CREATE OR REPLACE FUNCTION public.is_order_owner(_order_id uuid, _user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
    OR _user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur_caller
      WHERE ur_caller.user_id = auth.uid()
        AND ur_caller.role IN ('admin', 'super_admin')
    )
  ) AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = _order_id AND o.user_id = _user_id
  ), false);
$$;

CREATE OR REPLACE FUNCTION public.is_order_operator(_order_id uuid, _user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
    OR _user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur_caller
      WHERE ur_caller.user_id = auth.uid()
        AND ur_caller.role IN ('admin', 'super_admin')
    )
  ) AND EXISTS (
    SELECT 1 FROM public.operator_assignments a
    WHERE a.order_id = _order_id AND a.operator_id = _user_id
  ), false);
$$;

REVOKE EXECUTE ON FUNCTION public.has_permission(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_admin(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_staff(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_super_admin(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.has_store(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_order_owner(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_order_operator(uuid, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.has_permission(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_staff(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_super_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_store(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_order_owner(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_order_operator(uuid, uuid) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. [MEDIUM] Persempit Kolom `supabase_realtime` & Cabut Kolom Moderasi
--    `digital_products` dari `anon`
-- ----------------------------------------------------------------------------
-- 5a. Cabut SELECT kolom moderasi internal pada `digital_products` dari `anon`
--     (authenticated dipertahankan agar dashboard seller & admin `.select("*")`
--     tetap berjalan normal).
DO $$
DECLARE
  safe_cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO safe_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'digital_products'
    AND column_name NOT IN ('moderation_note', 'reviewed_by', 'reviewed_at', 'search_vector');

  IF safe_cols IS NOT NULL THEN
    REVOKE SELECT ON public.digital_products FROM anon;
    EXECUTE format('GRANT SELECT (%s) ON public.digital_products TO anon;', safe_cols);
  END IF;
END $$;

-- 5b. Ubah REPLICA IDENTITY ke DEFAULT (PK `id`) untuk 5 tabel yang hanya
--     memicu cache-invalidation (tidak pernah membaca `payload.old`) agar
--     PostgreSQL 17 mengizinkan publication column list eksplisit.
--     (`public.notifications` TIDAK disentuh dan tetap REPLICA IDENTITY FULL.)
ALTER TABLE public.stores REPLICA IDENTITY DEFAULT;
ALTER TABLE public.orders REPLICA IDENTITY DEFAULT;
ALTER TABLE public.order_status_histories REPLICA IDENTITY DEFAULT;
ALTER TABLE public.operator_assignments REPLICA IDENTITY DEFAULT;
ALTER TABLE public.payments REPLICA IDENTITY DEFAULT;

-- 5c. Daftarkan ulang 7 tabel ke `supabase_realtime` dengan daftar kolom aman
--     (mengecualikan kolom internal/PII/moderasi).
DO $$
DECLARE
  spec record;
  safe_cols text;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('stores', ARRAY['contact_email','owner_id','verification_note','suspended_reason','reviewed_by','reviewed_at','reseller_enabled_by']),
      ('orders', ARRAY['internal_note']),
      ('order_status_histories', ARRAY['internal_note']),
      ('operator_assignments', ARRAY['internal_note']),
      ('payments', ARRAY['gateway_fee_actual']),
      ('digital_products', ARRAY['moderation_note','reviewed_by','reviewed_at','search_vector']),
      ('marketplace_services', ARRAY['moderation_note','reviewed_by','reviewed_at'])
    ) AS t(tbl, excluded_cols)
  LOOP
    SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
      INTO safe_cols
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = spec.tbl
      AND NOT (column_name = ANY(spec.excluded_cols));

    IF safe_cols IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = spec.tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I;', spec.tbl);
      END IF;
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I (%s);', spec.tbl, safe_cols);
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 6. [LOW] Defense-in-Depth & Kebersihan Linter Supabase
-- ----------------------------------------------------------------------------
-- 6a. Fix 5 fungsi dengan mutable `search_path` (Supabase Linter 0011)
ALTER FUNCTION public.trg_file_change_reset_moderation() SET search_path = public;
ALTER FUNCTION public.social_touch_updated_at() SET search_path = public;
ALTER FUNCTION public.promo_scripts_guard_approved() SET search_path = public;
ALTER FUNCTION public.try_uuid(text) SET search_path = public;
ALTER FUNCTION public.is_valid_service_media(jsonb) SET search_path = public;

-- 6b. Cabut seluruh hak tulis `anon` pada seluruh tabel `public` + default future tables
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES, MAINTAIN
  ON ALL TABLES IN SCHEMA public FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES, MAINTAIN
  ON TABLES FROM anon;

-- 6c. Cabut `SELECT` `anon` pada tabel privat tanpa policy `anon`
REVOKE SELECT ON public.profiles, public.withdrawals FROM anon;

-- 6d. Cabut `EXECUTE` `anon` pada 5 RPC tulis sosial (pertahankan `authenticated`)
REVOKE EXECUTE ON FUNCTION public.toggle_social_follow(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.toggle_social_post_bookmark(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.toggle_social_post_like(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.toggle_social_post_repost(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.vote_social_poll(uuid, smallint) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.toggle_social_follow(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.toggle_social_post_bookmark(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.toggle_social_post_like(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.toggle_social_post_repost(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.vote_social_poll(uuid, smallint) TO authenticated, service_role;

-- 6e. Cabut `EXECUTE` dari PUBLIC, anon, authenticated pada semua trigger function
--     SECURITY DEFINER di `public` (PostgreSQL mengeksekusi trigger tanpa butuh
--     EXECUTE privilege dari role pemicu; menghilangkan false-positive 0028/0029).
DO $$
DECLARE
  fn_sig regprocedure;
BEGIN
  FOR fn_sig IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
      AND p.prorettype = 'pg_catalog.trigger'::regtype
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated;', fn_sig);
  END LOOP;
END $$;

-- 6f. Aktifkan RLS (default-deny) pada `wa_private.config` sebagai lapis kedua
DO $$
BEGIN
  IF to_regclass('wa_private.config') IS NOT NULL THEN
    ALTER TABLE wa_private.config ENABLE ROW LEVEL SECURITY;
  END IF;
END $$;

-- 6g. Clamp `_limit` (1..100) & `_offset` (>=0) pada `public.search_products_fts`
CREATE OR REPLACE FUNCTION public.search_products_fts(
  _query text DEFAULT ''::text,
  _category_slug text DEFAULT NULL::text,
  _store_slug text DEFAULT NULL::text,
  _limit integer DEFAULT 48,
  _offset integer DEFAULT 0
)
RETURNS TABLE(
  id uuid,
  name text,
  slug text,
  short_description text,
  thumbnail_url text,
  price bigint,
  discount_price bigint,
  category_id uuid,
  store_name text,
  store_slug text,
  is_official boolean,
  rank real
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tsquery tsquery;
  v_category_id uuid;
  v_store_id uuid;
  v_limit integer := LEAST(GREATEST(COALESCE(_limit, 48), 1), 100);
  v_offset integer := GREATEST(COALESCE(_offset, 0), 0);
BEGIN
  IF length(btrim(COALESCE(_query, ''))) > 0 THEN
    BEGIN
      v_tsquery := websearch_to_tsquery('indonesian', left(_query, 200));
    EXCEPTION WHEN OTHERS THEN
      v_tsquery := plainto_tsquery('indonesian', left(_query, 200));
    END;
  END IF;

  IF _category_slug IS NOT NULL AND length(_category_slug) > 0 THEN
    SELECT c.id INTO v_category_id FROM public.categories c WHERE c.slug = _category_slug LIMIT 1;
    IF v_category_id IS NULL THEN
      RETURN;
    END IF;
  END IF;

  IF _store_slug IS NOT NULL AND length(_store_slug) > 0 THEN
    SELECT s.id INTO v_store_id FROM public.stores s WHERE s.slug = _store_slug AND s.status = 'active' LIMIT 1;
    IF v_store_id IS NULL THEN
      RETURN;
    END IF;
  END IF;

  RETURN QUERY
    SELECT
      dp.id,
      dp.name,
      dp.slug,
      dp.short_description,
      dp.thumbnail_url,
      dp.price,
      dp.discount_price,
      dp.category_id,
      s.name AS store_name,
      s.slug AS store_slug,
      COALESCE(s.is_platform, false) AS is_official,
      CASE
        WHEN v_tsquery IS NOT NULL THEN ts_rank_cd(dp.search_vector, v_tsquery)
        ELSE 0
      END AS rank
    FROM public.digital_products dp
    LEFT JOIN public.stores s ON s.id = dp.store_id
    WHERE dp.status = 'published'
      AND dp.moderation_status = 'approved'
      AND dp.deleted_at IS NULL
      AND (v_tsquery IS NULL OR dp.search_vector @@ v_tsquery)
      AND (v_category_id IS NULL OR dp.category_id = v_category_id)
      AND (v_store_id IS NULL OR dp.store_id = v_store_id)
    ORDER BY
      CASE WHEN v_tsquery IS NOT NULL THEN ts_rank_cd(dp.search_vector, v_tsquery) ELSE 0 END DESC,
      dp.created_at DESC
    LIMIT v_limit
    OFFSET v_offset;
END;
$$;
