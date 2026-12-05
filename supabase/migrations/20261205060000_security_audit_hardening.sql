-- ============================================================================
-- EBRYSTORE & TERAS PRE-RELEASE SECURITY AUDIT HARDENING MIGRATION
-- Menutup temuan: SEC-002, SEC-003, SEC-004, SEC-005, SEC-006, SEC-007,
--                 SEC-008, SEC-009, SEC-010, SEC-016, SEC-023, SEC-030
--
-- Catatan:
-- - Dirancang idempoten & aman untuk PostgreSQL 17.6 (Supabase).
-- - JANGAN diterapkan ke produksi tanpa persetujuan eksplisit & pembaruan
--   kode server yang menyertainya (serverFn memakai supabaseAdmin setelah
--   validasi autentikasi, kepemilikan, dan rate limit).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SEC-002: Tutup direct PostgREST INSERT pada product_inquiry_messages +
--    defense-in-depth trigger validasi role, is_system, status, reply_to_id
-- ----------------------------------------------------------------------------
REVOKE INSERT ON public.product_inquiry_messages FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_product_inquiry_message_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inq public.product_inquiries%ROWTYPE;
BEGIN
  SELECT * INTO v_inq FROM public.product_inquiries WHERE id = NEW.inquiry_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INQUIRY_NOT_FOUND';
  END IF;

  IF auth.role() <> 'service_role' THEN
    IF v_inq.status = 'closed' THEN
      RAISE EXCEPTION 'INQUIRY_CLOSED';
    END IF;
    NEW.is_system := false;
    NEW.deleted_at := NULL;
    NEW.edited_at := NULL;
    NEW.original_body := NULL;
    NEW.reactions := '{}'::jsonb;

    IF v_inq.user_id = auth.uid() THEN
      NEW.sender_role := 'customer';
    ELSIF v_inq.store_id IS NOT NULL AND v_inq.store_id = public.my_store_id() THEN
      NEW.sender_role := 'seller';
    ELSIF public.has_permission(auth.uid(), 'orders.view') THEN
      NEW.sender_role := 'staff';
    ELSE
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  IF NEW.reply_to_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.product_inquiry_messages m
    WHERE m.id = NEW.reply_to_id
      AND m.inquiry_id = NEW.inquiry_id
  ) THEN
    RAISE EXCEPTION 'INVALID_REPLY_TARGET';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_product_inquiry_message_insert ON public.product_inquiry_messages;
CREATE TRIGGER trg_guard_product_inquiry_message_insert
  BEFORE INSERT ON public.product_inquiry_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_product_inquiry_message_insert();

-- ----------------------------------------------------------------------------
-- 2. SEC-003: Tutup direct PostgREST INSERT/UPDATE pada product_inquiries +
--    trigger imutabilitas kolom kepemilikan & routing (user_id, store_id, dll.)
-- ----------------------------------------------------------------------------
REVOKE INSERT, UPDATE ON public.product_inquiries FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_product_inquiry_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() <> 'service_role' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.store_id IS DISTINCT FROM OLD.store_id
       OR NEW.product_id IS DISTINCT FROM OLD.product_id
       OR NEW.service_id IS DISTINCT FROM OLD.service_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'IMMUTABLE_INQUIRY_COLUMN';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_product_inquiry_immutable ON public.product_inquiries;
CREATE TRIGGER trg_guard_product_inquiry_immutable
  BEFORE UPDATE ON public.product_inquiries
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_product_inquiry_immutable();

-- ----------------------------------------------------------------------------
-- 3. SEC-007: Cabut SELECT kolom original_body pada product_inquiry_messages
--    dari role authenticated & anon (audit sengketa hanya via service_role)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  safe_cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO safe_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'product_inquiry_messages'
    AND column_name <> 'original_body';

  IF safe_cols IS NOT NULL THEN
    REVOKE SELECT ON public.product_inquiry_messages FROM anon, authenticated;
    EXECUTE format('GRANT SELECT (%s) ON public.product_inquiry_messages TO authenticated;', safe_cols);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. SEC-008: Ganti is_staff() luas menjadi granular has_permission(...) pada
--    RPC finansial PO dan isolasi chat seller pihak ketiga di _is_inquiry_participant
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._is_inquiry_participant(_inquiry_id uuid, _user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inq public.product_inquiries%ROWTYPE;
  v_store uuid;
  v_is_platform boolean := false;
BEGIN
  IF _user_id IS NULL THEN RETURN false; END IF;
  SELECT * INTO v_inq FROM public.product_inquiries WHERE id = _inquiry_id;
  IF NOT FOUND THEN RETURN false; END IF;
  IF v_inq.user_id = _user_id THEN RETURN true; END IF;

  v_store := public.my_store_id();
  IF v_inq.store_id IS NOT NULL AND v_store IS NOT NULL AND v_inq.store_id = v_store THEN
    RETURN true;
  END IF;

  IF v_inq.store_id IS NULL THEN
    v_is_platform := true;
  ELSE
    SELECT COALESCE(s.is_platform, false) INTO v_is_platform
    FROM public.stores s WHERE s.id = v_inq.store_id;
  END IF;

  IF v_is_platform THEN
    IF public.has_permission(_user_id, 'orders.view') THEN RETURN true; END IF;
  ELSE
    -- Chat privat pembeli-seller pihak ketiga hanya dapat diakses super_admin / staf berizin sellers.view
    IF public.is_super_admin(_user_id) OR public.has_permission(_user_id, 'sellers.view') THEN
      RETURN true;
    END IF;
  END IF;

  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.po_verify_payment(_payment_id uuid, _decision text, _reason text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  _pay public.po_payments;
  _req public.custom_orders;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(v_user, 'payments.verify') THEN RAISE EXCEPTION 'Tidak punya izin'; END IF;
  IF _decision NOT IN ('approve', 'reject') THEN RAISE EXCEPTION 'Keputusan tidak valid'; END IF;

  SELECT * INTO _pay FROM public.po_payments WHERE id = _payment_id FOR UPDATE;
  IF _pay.id IS NULL THEN RAISE EXCEPTION 'Tagihan tidak ditemukan'; END IF;

  SELECT * INTO _req FROM public.custom_orders WHERE id = _pay.request_id FOR UPDATE;
  IF _req.id IS NULL THEN RAISE EXCEPTION 'Permintaan tidak ditemukan'; END IF;
  IF _req.user_id = v_user THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;

  IF _decision = 'approve' AND _pay.status = 'verified' THEN
    RETURN jsonb_build_object('ok', true, 'status', 'verified', 'duplicate', true);
  END IF;

  IF _pay.status <> 'submitted' THEN
    RAISE EXCEPTION 'Tagihan belum memiliki bukti pembayaran yang menunggu verifikasi';
  END IF;

  IF _req.status IN ('cancelled', 'completed') THEN
    RAISE EXCEPTION 'Permintaan sudah tidak aktif';
  END IF;

  IF (_pay.stage = 'dp' AND _req.status <> 'dp_waiting')
     OR (_pay.stage = 'final' AND _req.status <> 'delivered')
  THEN
    RAISE EXCEPTION 'Status permintaan tidak sesuai tahap pembayaran';
  END IF;

  IF _decision = 'reject' THEN
    UPDATE public.po_payments
       SET status = 'rejected', reject_reason = _reason, verified_by = v_user, verified_at = now()
     WHERE id = _payment_id;

    INSERT INTO public.po_messages(request_id, sender_id, sender_role, body, is_system)
    VALUES (_pay.request_id, v_user, 'system',
            'Bukti pembayaran ditolak.' || COALESCE(' Alasan: ' || _reason, ''), true);

    INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
    VALUES (_req.user_id, 'po_payment', 'Pembayaran PO ditolak',
            'Silakan unggah ulang bukti untuk ' || _req.request_number || '.', 'custom_order', _req.id);

    RETURN jsonb_build_object('ok', true, 'status', 'rejected');
  END IF;

  IF _pay.proof_path IS NULL OR NOT EXISTS (
    SELECT 1 FROM storage.objects WHERE bucket_id = 'payment-proofs' AND name = _pay.proof_path
  ) THEN
    RAISE EXCEPTION 'PROOF_REQUIRED';
  END IF;

  UPDATE public.po_payments
     SET status = 'verified', verified_by = v_user, verified_at = now(), reject_reason = NULL
   WHERE id = _payment_id;

  IF _pay.stage = 'dp' THEN
    UPDATE public.custom_orders SET status = 'in_progress' WHERE id = _req.id;
    INSERT INTO public.po_messages(request_id, sender_id, sender_role, body, is_system)
    VALUES (_req.id, v_user, 'system', 'DP terverifikasi. Pengerjaan dimulai.', true);
    INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
    VALUES (_req.user_id, 'po_payment', 'DP terverifikasi',
            'Pengerjaan ' || _req.request_number || ' dimulai.', 'custom_order', _req.id);
  ELSE
    UPDATE public.custom_orders SET status = 'completed', completed_at = now() WHERE id = _req.id;
    INSERT INTO public.po_messages(request_id, sender_id, sender_role, body, is_system)
    VALUES (_req.id, v_user, 'system', 'Pelunasan terverifikasi. Pesanan selesai.', true);
    INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
    VALUES (_req.user_id, 'po_payment', 'Pesanan PO selesai',
            _req.request_number || ' sudah lunas dan selesai.', 'custom_order', _req.id);
  END IF;

  PERFORM public.write_audit_log(
    'po.payment_verify',
    'custom_order',
    _req.id,
    NULL,
    jsonb_build_object('stage', _pay.stage, 'amount', _pay.amount),
    _reason,
    NULL,
    NULL
  );

  RETURN jsonb_build_object('ok', true, 'status', 'verified');
END;
$$;

CREATE OR REPLACE FUNCTION public.po_submit_quote(_request_id uuid, _total bigint, _dp_percent integer, _note text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _req public.custom_orders; _dp bigint;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'orders.update') THEN RAISE EXCEPTION 'Tidak punya izin'; END IF;
  SELECT * INTO _req FROM public.custom_orders WHERE id = _request_id FOR UPDATE;
  IF _req.id IS NULL THEN RAISE EXCEPTION 'Permintaan tidak ditemukan'; END IF;
  IF _req.status NOT IN ('submitted','quoted','quote_rejected') THEN RAISE EXCEPTION 'Status tidak bisa diberi penawaran'; END IF;
  IF _total <= 0 THEN RAISE EXCEPTION 'Total harus lebih dari 0'; END IF;
  IF _dp_percent < 10 OR _dp_percent > 100 THEN RAISE EXCEPTION 'DP harus 10-100 persen'; END IF;
  _dp := GREATEST(1, (_total * _dp_percent) / 100);

  UPDATE public.custom_orders
    SET quoted_total = _total, dp_percent = _dp_percent, dp_amount = _dp,
        quote_note = _note, quoted_by = auth.uid(), quoted_at = now(), status = 'quoted'
    WHERE id = _request_id;

  INSERT INTO public.po_messages(request_id, sender_id, sender_role, body, is_system)
  VALUES (_request_id, auth.uid(), 'system',
    'Penawaran dikirim: total Rp' || _total::text || ', DP ' || _dp_percent::text || '% (Rp' || _dp::text || ').' ||
    COALESCE(' Catatan: ' || _note, ''), true);

  INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
  VALUES (_req.user_id, 'po_quote', 'Penawaran PO siap',
    'Permintaan ' || _req.request_number || ' sudah mendapat penawaran harga.', 'custom_order', _request_id);

  PERFORM public.write_audit_log('po.quote', 'custom_order', _request_id, NULL,
    jsonb_build_object('total', _total, 'dp_percent', _dp_percent), _note, NULL, NULL);

  RETURN jsonb_build_object('ok', true, 'dp_amount', _dp);
END;
$$;

CREATE OR REPLACE FUNCTION public.po_deliver(_request_id uuid, _note text DEFAULT NULL::text, _result_url text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _req public.custom_orders; _remaining bigint; _payment_id uuid;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'orders.update') THEN RAISE EXCEPTION 'Tidak punya izin'; END IF;
  SELECT * INTO _req FROM public.custom_orders WHERE id = _request_id FOR UPDATE;
  IF _req.id IS NULL THEN RAISE EXCEPTION 'Permintaan tidak ditemukan'; END IF;
  IF _req.status <> 'in_progress' THEN RAISE EXCEPTION 'Status harus sedang dikerjakan'; END IF;

  _remaining := GREATEST(0, COALESCE(_req.quoted_total,0) - COALESCE(_req.dp_amount,0));
  UPDATE public.custom_orders
    SET status = CASE WHEN _remaining = 0 THEN 'completed' ELSE 'delivered' END,
        result_note = _note, result_url = _result_url, delivered_at = now(),
        completed_at = CASE WHEN _remaining = 0 THEN now() ELSE NULL END
    WHERE id = _request_id;

  IF _remaining > 0 THEN
    INSERT INTO public.po_payments(request_id, user_id, stage, amount, status)
    VALUES (_request_id, _req.user_id, 'final', _remaining, 'pending')
    ON CONFLICT (request_id, stage) DO UPDATE SET amount = EXCLUDED.amount
    RETURNING id INTO _payment_id;
  END IF;

  INSERT INTO public.po_messages(request_id, sender_id, sender_role, body, is_system)
  VALUES (_request_id, auth.uid(), 'system',
    'Hasil pekerjaan dikirim.' || COALESCE(' Catatan: ' || _note, '') ||
    CASE WHEN _remaining > 0 THEN ' Sisa pelunasan Rp' || _remaining::text || '.' ELSE '' END, true);

  INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
  VALUES (_req.user_id, 'po_delivery', 'Hasil PO tersedia',
    'Cek hasil untuk ' || _req.request_number || '.', 'custom_order', _request_id);

  RETURN jsonb_build_object('ok', true, 'remaining', _remaining, 'payment_id', _payment_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.po_cancel_request(_request_id uuid, _reason text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _req public.custom_orders; _staff boolean;
BEGIN
  _staff := public.has_permission(auth.uid(), 'orders.update');
  SELECT * INTO _req FROM public.custom_orders WHERE id = _request_id FOR UPDATE;
  IF _req.id IS NULL THEN RAISE EXCEPTION 'Permintaan tidak ditemukan'; END IF;
  IF NOT _staff AND _req.user_id <> auth.uid() THEN RAISE EXCEPTION 'Tidak punya izin'; END IF;
  IF NOT _staff AND _req.status NOT IN ('submitted','quoted','quote_rejected','dp_waiting') THEN
    RAISE EXCEPTION 'Pesanan sudah berjalan, hubungi admin lewat chat';
  END IF;
  IF _req.status IN ('completed','cancelled') THEN RAISE EXCEPTION 'Permintaan sudah selesai'; END IF;

  UPDATE public.custom_orders SET status = 'cancelled', cancelled_at = now(), cancel_reason = _reason WHERE id = _request_id;
  INSERT INTO public.po_messages(request_id, sender_id, sender_role, body, is_system)
  VALUES (_request_id, auth.uid(), 'system', 'Permintaan dibatalkan.' || COALESCE(' Alasan: ' || _reason, ''), true);
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. SEC-009: Tutup bypass API-SEC-007 pada public.stores untuk role authenticated
--    Cabut SELECT tabel penuh & berikan column-level SELECT khusus kolom publik
-- ----------------------------------------------------------------------------
REVOKE SELECT ON public.stores FROM authenticated;
GRANT SELECT (
  id, name, slug, description, logo_url, banner_url, banner_position,
  status, contact_phone, created_at, is_platform
) ON public.stores TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. SEC-004: Kunci profiles.avatar_url agar tidak dapat menautkan path avatar
--    milik user lain maupun URL pelacak eksternal sembarang lewat PostgREST
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_profiles_avatar_url()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() <> 'service_role'
     AND NEW.avatar_url IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.avatar_url IS DISTINCT FROM OLD.avatar_url) THEN
    IF NOT (
      NEW.avatar_url LIKE '/api/public/avatar/' || NEW.id::text || '/%'
      AND NEW.avatar_url NOT LIKE '%..%'
      AND substring(NEW.avatar_url FROM length('/api/public/avatar/' || NEW.id::text || '/') + 1)
          ~ '^[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp|avif|gif)$'
    ) THEN
      RAISE EXCEPTION 'INVALID_AVATAR_URL';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profiles_avatar_url ON public.profiles;
CREATE TRIGGER trg_guard_profiles_avatar_url
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profiles_avatar_url();

-- ----------------------------------------------------------------------------
-- 7. SEC-005: Cabut direct INSERT/UPDATE pada social_profiles + ubah trigger
--    handle guard menjadi BEFORE INSERT OR UPDATE + auto verification_review_required
-- ----------------------------------------------------------------------------
REVOKE INSERT, UPDATE ON public.social_profiles FROM anon, authenticated;

DO $$
DECLARE
  fn_sig regprocedure;
BEGIN
  FOR fn_sig IN
    SELECT oid::regprocedure
    FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace
      AND proname = 'save_threads_profile_media'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated;', fn_sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role;', fn_sig);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.social_guard_profile_handle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_handle text := lower(trim(COALESCE(NEW.handle, '')));
BEGIN
  IF auth.role() <> 'service_role' THEN
    IF TG_OP = 'UPDATE' AND NEW.handle IS DISTINCT FROM OLD.handle THEN
      IF COALESCE(OLD.verification_lock_handle, false) = true THEN
        RAISE EXCEPTION 'HANDLE_LOCKED_VERIFIED_ACCOUNT';
      END IF;
    END IF;

    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.handle IS DISTINCT FROM OLD.handle) THEN
      IF v_handle IN ('admin', 'superadmin', 'ebrystore', 'official', 'support', 'moderator', 'cs_ebrystore')
         OR EXISTS (
           SELECT 1 FROM public.social_moderation_rules r
           WHERE r.rule_type = 'reserved_handle' AND r.is_active = true
             AND lower(r.pattern) = v_handle
         ) THEN
        RAISE EXCEPTION 'HANDLE_RESERVED_BY_SYSTEM';
      END IF;
    END IF;

    IF TG_OP = 'UPDATE'
       AND COALESCE(OLD.verification_tier, 'none') <> 'none'
       AND (NEW.handle IS DISTINCT FROM OLD.handle OR NEW.display_name IS DISTINCT FROM OLD.display_name) THEN
      NEW.verification_review_required := true;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_social_guard_profile_handle ON public.social_profiles;
CREATE TRIGGER trg_social_guard_profile_handle
  BEFORE INSERT OR UPDATE ON public.social_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.social_guard_profile_handle();

-- ----------------------------------------------------------------------------
-- 8. SEC-006: Batasi kolom publikasi supabase_realtime pada social_posts &
--    social_profiles (PostgreSQL 17.6) serta cabut moderated_at & grant anon
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  safe_cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO safe_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'social_posts'
    AND column_name NOT IN ('auto_dm_message', 'moderation_reason', 'moderated_by', 'moderated_at');

  IF safe_cols IS NOT NULL THEN
    REVOKE SELECT ON public.social_posts FROM anon, authenticated;
    EXECUTE format('GRANT SELECT (%s) ON public.social_posts TO authenticated;', safe_cols);
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'social_posts'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.social_posts;
  END IF;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.social_posts (
    id, author_id, parent_id, root_id, repost_of_id, is_repost_only,
    likes_count, replies_count, reposts_count, quotes_count, views_count, auto_dm_count, deleted_at
  );

  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'social_profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.social_profiles;
  END IF;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.social_profiles (
    user_id, handle, display_name, bio, followers_count, following_count
  );
END $$;

-- ----------------------------------------------------------------------------
-- 9. SEC-010: RLS pada realtime.messages untuk kanal privat `chat-typing:<uuid>`
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('realtime.messages') IS NOT NULL THEN
    DROP POLICY IF EXISTS realtime_chat_typing_select ON realtime.messages;
    CREATE POLICY realtime_chat_typing_select
      ON realtime.messages
      FOR SELECT TO authenticated
      USING (
        realtime.topic() ~ '^chat-typing:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND public._is_inquiry_participant(substring(realtime.topic() FROM 13)::uuid, auth.uid())
      );

    DROP POLICY IF EXISTS realtime_chat_typing_insert ON realtime.messages;
    CREATE POLICY realtime_chat_typing_insert
      ON realtime.messages
      FOR INSERT TO authenticated
      WITH CHECK (
        realtime.topic() ~ '^chat-typing:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND public._is_inquiry_participant(substring(realtime.topic() FROM 13)::uuid, auth.uid())
      );
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Lewati policy realtime.messages karena role migrasi tidak memiliki ownership schema realtime.';
END $$;

-- ----------------------------------------------------------------------------
-- 10. SEC-016: RPC registrasi push token single-owner + batas 10 token/user
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_user_push_token(
  _token text,
  _platform text,
  _app_version text DEFAULT NULL,
  _device_label text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_token text := trim(COALESCE(_token, ''));
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF length(v_clean_token) < 20 OR length(v_clean_token) > 512 THEN
    RAISE EXCEPTION 'INVALID_PUSH_TOKEN';
  END IF;
  IF _platform NOT IN ('android', 'ios', 'web') THEN
    RAISE EXCEPTION 'INVALID_PLATFORM';
  END IF;

  -- Cabut pemilik lama atas token perangkat yang sama (cegah kebocoran push lintas akun di HP bersama)
  UPDATE public.user_push_tokens
     SET revoked_at = now()
   WHERE token = v_clean_token
     AND user_id <> v_uid
     AND revoked_at IS NULL;

  INSERT INTO public.user_push_tokens (
    user_id, token, platform, app_version, device_label, last_seen_at, revoked_at
  ) VALUES (
    v_uid, v_clean_token, _platform, NULLIF(trim(COALESCE(_app_version, '')), ''),
    NULLIF(trim(COALESCE(_device_label, '')), ''), now(), NULL
  )
  ON CONFLICT (user_id, token) DO UPDATE
    SET platform = EXCLUDED.platform,
        app_version = EXCLUDED.app_version,
        device_label = EXCLUDED.device_label,
        last_seen_at = now(),
        revoked_at = NULL;

  -- Batasi maksimal 10 token aktif per user (cabut token paling lama secara otomatis)
  UPDATE public.user_push_tokens
     SET revoked_at = now()
   WHERE id IN (
     SELECT id
     FROM public.user_push_tokens
     WHERE user_id = v_uid AND revoked_at IS NULL
     ORDER BY last_seen_at DESC, created_at DESC
     OFFSET 10
   );

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.register_user_push_token(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_user_push_token(text, text, text, text) TO authenticated, service_role;
REVOKE INSERT ON public.user_push_tokens FROM anon, authenticated;

-- ----------------------------------------------------------------------------
-- 11. SEC-023: Cabut direct INSERT laporan, hitung priority deterministik, &
--     batasi increment_social_post_view hanya untuk post_kind = 'reel'
-- ----------------------------------------------------------------------------
REVOKE INSERT ON public.social_post_reports FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.social_guard_report_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_priority integer;
BEGIN
  v_priority := CASE
    WHEN lower(COALESCE(NEW.reason, '')) IN ('scam', 'harassment') THEN 3
    WHEN lower(COALESCE(NEW.reason, '')) = 'inappropriate' THEN 2
    ELSE 1
  END;

  IF auth.role() <> 'service_role' THEN
    NEW.status := 'open';
    NEW.priority := v_priority;
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.resolution_action := NULL;
    NEW.resolution_note := NULL;
  ELSE
    NEW.priority := COALESCE(NEW.priority, v_priority);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.increment_social_post_view(_post_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_views integer;
BEGIN
  UPDATE public.social_posts
  SET views_count = views_count + 1
  WHERE id = _post_id
    AND deleted_at IS NULL
    AND post_kind = 'reel'
  RETURNING views_count INTO v_views;
  RETURN COALESCE(v_views, 0);
END;
$$;

-- ----------------------------------------------------------------------------
-- 12. SEC-030: Least Privilege — cabut TRUNCATE/TRIGGER/REFERENCES/MAINTAIN
--     pada seluruh tabel skema public untuk role anon & authenticated
-- ----------------------------------------------------------------------------
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLES FROM anon, authenticated;
