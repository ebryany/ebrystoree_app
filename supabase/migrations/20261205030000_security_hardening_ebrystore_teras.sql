-- ============================================================================
-- EBRYSTORE & TERAS SECURITY HARDENING MIGRATION (SEC-04, SEC-05, SEC-06)
--
-- Mencakup:
--   1. SEC-06: Batasi eksekusi RPC postur keamanan DB hanya untuk service_role /
--      staf berizin `security.events.view` atau `super_admin` (cegah enumerasi
--      katalog RLS oleh akun customer biasa).
--   2. SEC-05: Kunci mutasi kolom sensitif `social_post_reports` pada INSERT
--      authenticated (paksa status='open', priority=1, reviewed_by=NULL) dan
--      perkuat proteksi `verification_lock_handle` serta `reserved_handle` di
--      trigger `social_profiles`.
--   3. SEC-04: Cabut baca kolom sensitif `auto_dm_message`, `moderation_reason`,
--      `moderated_by` dari role `authenticated` & `anon` di level kolom tabel
--      `social_posts` (tetap penuh untuk `service_role` / server functions).
-- ============================================================================

-- 1. SEC-06: Kunci 3 RPC postur keamanan database
CREATE OR REPLACE FUNCTION public.security_catalog_snapshot()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT public.is_super_admin(auth.uid())
     AND NOT public.has_permission(auth.uid(), 'security.events.view') THEN
    RAISE EXCEPTION 'FORBIDDEN_SECURITY_POSTURE';
  END IF;

  RETURN jsonb_build_object(
    'tables_total', (
      SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
    ),
    'tables_with_rls', (
      SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
    ),
    'anon_write_grants', (
      SELECT count(DISTINCT table_name) FROM information_schema.role_table_grants
      WHERE grantee = 'anon' AND table_schema = 'public'
        AND privilege_type IN ('INSERT','UPDATE','DELETE','TRUNCATE')
    ),
    'tables_without_policy', (
      SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
        AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname)
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.security_catalog_snapshot() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_catalog_snapshot() TO service_role;

CREATE OR REPLACE FUNCTION public.security_anon_functions()
RETURNS TABLE(fn text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT public.is_super_admin(auth.uid())
     AND NOT public.has_permission(auth.uid(), 'security.events.view') THEN
    RAISE EXCEPTION 'FORBIDDEN_SECURITY_POSTURE';
  END IF;

  RETURN QUERY
  SELECT p.proname::text
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prorettype <> 'pg_catalog.trigger'::regtype
    AND has_function_privilege('anon', p.oid, 'EXECUTE')
  ORDER BY p.proname;
END;
$$;
REVOKE ALL ON FUNCTION public.security_anon_functions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_anon_functions() TO service_role;

CREATE OR REPLACE FUNCTION public.security_definer_missing_search_path()
RETURNS TABLE(fn text, args text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT public.is_super_admin(auth.uid())
     AND NOT public.has_permission(auth.uid(), 'security.events.view') THEN
    RAISE EXCEPTION 'FORBIDDEN_SECURITY_POSTURE';
  END IF;

  RETURN QUERY
  SELECT p.proname::text, pg_get_function_identity_arguments(p.oid)::text
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND p.prorettype <> 'pg_catalog.trigger'::regtype
    AND (p.proconfig IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%'))
  ORDER BY p.proname;
END;
$$;
REVOKE ALL ON FUNCTION public.security_definer_missing_search_path() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_definer_missing_search_path() TO service_role;

-- 2. SEC-05a: Kunci kolom moderasi pada INSERT social_post_reports oleh authenticated
CREATE OR REPLACE FUNCTION public.social_guard_report_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() <> 'service_role' THEN
    NEW.status := 'open';
    NEW.priority := 1;
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.resolution_action := NULL;
    NEW.resolution_note := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_social_guard_report_insert ON public.social_post_reports;
CREATE TRIGGER trg_social_guard_report_insert
  BEFORE INSERT ON public.social_post_reports
  FOR EACH ROW EXECUTE FUNCTION public.social_guard_report_insert();

-- 3. SEC-05b: Kunci handle terkunci (`verification_lock_handle`) & reserved handle di level DB
CREATE OR REPLACE FUNCTION public.social_guard_profile_handle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() <> 'service_role' AND NEW.handle IS DISTINCT FROM OLD.handle THEN
    IF COALESCE(OLD.verification_lock_handle, false) = true THEN
      RAISE EXCEPTION 'HANDLE_LOCKED_VERIFIED_ACCOUNT';
    END IF;
    IF lower(trim(COALESCE(NEW.handle, ''))) IN ('admin', 'superadmin', 'ebrystore', 'official', 'support', 'moderator', 'cs_ebrystore')
       OR EXISTS (
         SELECT 1 FROM public.social_moderation_rules r
         WHERE r.rule_type = 'reserved_handle' AND r.is_active = true
           AND lower(r.pattern) = lower(trim(COALESCE(NEW.handle, '')))
       ) THEN
      RAISE EXCEPTION 'HANDLE_RESERVED_BY_SYSTEM';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_social_guard_profile_handle ON public.social_profiles;
CREATE TRIGGER trg_social_guard_profile_handle
  BEFORE UPDATE ON public.social_profiles
  FOR EACH ROW EXECUTE FUNCTION public.social_guard_profile_handle();

-- 4. SEC-04: Cabut eksposur kolom privat auto_dm_message & metadata moderasi dari PostgREST client
DO $$
DECLARE
  safe_cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
  INTO safe_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'social_posts'
    AND column_name NOT IN ('auto_dm_message', 'moderation_reason', 'moderated_by');

  IF safe_cols IS NOT NULL THEN
    REVOKE SELECT ON public.social_posts FROM anon, authenticated;
    EXECUTE format('GRANT SELECT (%s) ON public.social_posts TO authenticated;', safe_cols);
    EXECUTE format('GRANT SELECT (%s) ON public.social_posts TO anon;', safe_cols);
  END IF;
END $$;
