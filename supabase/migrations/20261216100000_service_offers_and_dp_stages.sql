-- ============================================================================
-- EBRYSTORE: Unified Deal-First Service Offers + DP 50% / Pelunasan 50% Escrow
-- Cakupan:
--   1. Bantuan Tugas & Proyek Platform Ebrystore (proposal, makalah, web, Android, aplikasi)
--   2. Jasa Seller Marketplace (Custom Offer di chat & pengajuan brief)
--   3. Pembayaran bertahap (DP 50% + Pelunasan 50% / Custom DP / Full) terhubung
--      ke QRIS otomatis, Saldo Ebrystore, dan Escrow (`seller_ledger`).
--
-- Sifat: 100% ADITIF & BACKWARD-COMPATIBLE dengan Baseline 1-4.
--   - Semua order 1-tahap eksisting (`payments.stage_id IS NULL`) berjalan utuh.
--   - Data `custom_orders` (PO) lama tetap utuh.
--   - Seluruh mutasi finansial & status melewati RPC SECURITY DEFINER fail-closed.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Sequence & generator nomor penawaran jasa (OFF-YYYYMMDD-NNNNN)
-- ----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.service_offer_seq START 1;

CREATE OR REPLACE FUNCTION public.next_service_offer_number()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_seq bigint;
BEGIN
  v_seq := nextval('public.service_offer_seq');
  RETURN 'OFF-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYYMMDD') || '-' || lpad((v_seq % 100000)::text, 5, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.next_service_offer_number() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_service_offer_number() TO service_role;

-- ----------------------------------------------------------------------------
-- 2. Tabel `public.service_offers` (Brief Klien + Penawaran Resmi Platform/Seller)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_number text NOT NULL UNIQUE DEFAULT public.next_service_offer_number(),
  provider_type text NOT NULL CHECK (provider_type IN ('platform', 'seller')),
  store_id uuid NULL REFERENCES public.stores(id) ON DELETE SET NULL,
  buyer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  service_id uuid NULL REFERENCES public.services(id) ON DELETE SET NULL,
  marketplace_service_id uuid NULL REFERENCES public.marketplace_services(id) ON DELETE SET NULL,
  inquiry_id uuid NULL REFERENCES public.product_inquiries(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 160),
  category_slug text NOT NULL DEFAULT 'umum' CHECK (char_length(btrim(category_slug)) BETWEEN 2 AND 60),
  brief_description text NOT NULL CHECK (char_length(btrim(brief_description)) BETWEEN 10 AND 5000),
  brief_attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  requested_deadline_at timestamptz NULL,
  budget_estimate bigint NULL CHECK (budget_estimate IS NULL OR budget_estimate > 0),

  -- Penawaran resmi penyedia (dihitung & divalidasi di server)
  quoted_total bigint NULL CHECK (quoted_total IS NULL OR quoted_total >= 10000),
  payment_scheme text NOT NULL DEFAULT 'dp_50_50' CHECK (payment_scheme IN ('full', 'dp_50_50', 'custom_dp')),
  dp_percent smallint NOT NULL DEFAULT 50 CHECK (dp_percent BETWEEN 10 AND 100),
  dp_amount bigint NULL CHECK (dp_amount IS NULL OR dp_amount > 0),
  final_amount bigint NULL CHECK (final_amount IS NULL OR final_amount >= 0),
  estimated_days smallint NULL CHECK (estimated_days IS NULL OR estimated_days BETWEEN 1 AND 180),
  revision_limit smallint NOT NULL DEFAULT 2 CHECK (revision_limit BETWEEN 0 AND 20),
  agreement jsonb NOT NULL DEFAULT '{}'::jsonb,
  offer_note text NULL,
  quoted_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  quoted_at timestamptz NULL,
  offer_expires_at timestamptz NULL,

  status text NOT NULL DEFAULT 'brief_submitted'
    CHECK (status IN ('brief_submitted', 'offer_sent', 'offer_rejected', 'accepted', 'expired', 'cancelled')),
  reject_reason text NULL,
  order_id uuid NULL REFERENCES public.orders(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT service_offers_provider_store_check CHECK (
    (provider_type = 'platform' AND store_id IS NULL)
    OR (provider_type = 'seller' AND store_id IS NOT NULL)
  ),
  CONSTRAINT service_offers_quote_consistency CHECK (
    quoted_total IS NULL
    OR (dp_amount IS NOT NULL AND final_amount IS NOT NULL AND dp_amount + final_amount = quoted_total)
  )
);

CREATE INDEX IF NOT EXISTS idx_service_offers_buyer_created
  ON public.service_offers (buyer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_service_offers_store_status
  ON public.service_offers (store_id, status, created_at DESC)
  WHERE store_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_service_offers_platform_status
  ON public.service_offers (provider_type, status, created_at DESC)
  WHERE provider_type = 'platform';

CREATE INDEX IF NOT EXISTS idx_service_offers_inquiry
  ON public.service_offers (inquiry_id, created_at DESC)
  WHERE inquiry_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_service_offers_order
  ON public.service_offers (order_id)
  WHERE order_id IS NOT NULL;

ALTER TABLE public.service_offers ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.service_offers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.service_offers TO authenticated;

DROP POLICY IF EXISTS service_offers_buyer_select ON public.service_offers;
DROP POLICY IF EXISTS service_offers_seller_select ON public.service_offers;
DROP POLICY IF EXISTS service_offers_staff_select ON public.service_offers;
DROP POLICY IF EXISTS service_offers_select ON public.service_offers;
CREATE POLICY service_offers_select ON public.service_offers
  FOR SELECT TO authenticated
  USING (
    buyer_id = (SELECT auth.uid())
    OR (store_id IS NOT NULL AND store_id = public.my_store_id())
    OR public.has_permission((SELECT auth.uid()), 'orders.view')
  );

-- ----------------------------------------------------------------------------
-- 3. Tabel `public.order_payment_stages` (Termin Pembayaran DP & Pelunasan)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_payment_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  stage_no smallint NOT NULL CHECK (stage_no BETWEEN 1 AND 10),
  stage_code text NOT NULL CHECK (stage_code IN ('full', 'dp', 'milestone', 'final')),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 140),
  amount bigint NOT NULL CHECK (amount > 0),
  credit_used bigint NOT NULL DEFAULT 0 CHECK (credit_used >= 0),
  amount_due bigint NOT NULL CHECK (amount_due >= 0),
  status text NOT NULL DEFAULT 'locked'
    CHECK (status IN ('locked', 'payable', 'paid', 'refunded', 'cancelled')),
  payment_id uuid NULL REFERENCES public.payments(id) ON DELETE SET NULL,
  paid_at timestamptz NULL,
  due_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, stage_no)
);

CREATE INDEX IF NOT EXISTS idx_order_payment_stages_order
  ON public.order_payment_stages (order_id, stage_no);

CREATE INDEX IF NOT EXISTS idx_order_payment_stages_payment
  ON public.order_payment_stages (payment_id)
  WHERE payment_id IS NOT NULL;

ALTER TABLE public.order_payment_stages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.order_payment_stages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_payment_stages TO authenticated;

DROP POLICY IF EXISTS order_payment_stages_buyer_select ON public.order_payment_stages;
DROP POLICY IF EXISTS order_payment_stages_seller_select ON public.order_payment_stages;
DROP POLICY IF EXISTS order_payment_stages_staff_select ON public.order_payment_stages;
DROP POLICY IF EXISTS order_payment_stages_select ON public.order_payment_stages;
CREATE POLICY order_payment_stages_select ON public.order_payment_stages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
       WHERE o.id = order_payment_stages.order_id
         AND o.user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1 FROM public.marketplace_service_orders m
       WHERE m.order_id = order_payment_stages.order_id
         AND m.store_id = public.my_store_id()
    )
    OR public.has_permission((SELECT auth.uid()), 'orders.view')
  );

-- ----------------------------------------------------------------------------
-- 4. Ekstensi Kolom Additive pada Tabel Eksisting (100% Backward Compatible)
-- ----------------------------------------------------------------------------
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS stage_id uuid NULL REFERENCES public.order_payment_stages(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_payments_stage_id
  ON public.payments (stage_id)
  WHERE stage_id IS NOT NULL;

ALTER TABLE public.marketplace_services
  ADD COLUMN IF NOT EXISTS booking_mode text NOT NULL DEFAULT 'both',
  ADD COLUMN IF NOT EXISTS allow_dp boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS default_dp_percent smallint NOT NULL DEFAULT 50;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketplace_services_booking_mode_check') THEN
    ALTER TABLE public.marketplace_services
      ADD CONSTRAINT marketplace_services_booking_mode_check
      CHECK (booking_mode IN ('instant', 'quote_first', 'both'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'marketplace_services_dp_percent_check') THEN
    ALTER TABLE public.marketplace_services
      ADD CONSTRAINT marketplace_services_dp_percent_check
      CHECK (default_dp_percent BETWEEN 10 AND 100);
  END IF;
END $$;

ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS booking_mode text NOT NULL DEFAULT 'quote_first',
  ADD COLUMN IF NOT EXISTS allow_dp boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS default_dp_percent smallint NOT NULL DEFAULT 50;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'services_booking_mode_check') THEN
    ALTER TABLE public.services
      ADD CONSTRAINT services_booking_mode_check
      CHECK (booking_mode IN ('instant', 'quote_first', 'both'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'services_dp_percent_check') THEN
    ALTER TABLE public.services
      ADD CONSTRAINT services_dp_percent_check
      CHECK (default_dp_percent BETWEEN 10 AND 100);
  END IF;
END $$;

ALTER TABLE public.marketplace_service_deliveries
  ADD COLUMN IF NOT EXISTS is_preview boolean NOT NULL DEFAULT false;

-- Perluas work_state untuk mendukung siklus DP -> Pratinjau -> Pelunasan -> File Final
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'public.marketplace_service_orders'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%work_state%'
  LOOP
    EXECUTE format('ALTER TABLE public.marketplace_service_orders DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END $$;

ALTER TABLE public.marketplace_service_orders
  ADD CONSTRAINT marketplace_service_orders_work_state_check CHECK (
    work_state IN (
      'awaiting_requirements',
      'awaiting_dp',
      'in_progress',
      'preview_delivered',
      'awaiting_final_payment',
      'delivered',
      'final_delivered',
      'revision_requested',
      'accepted',
      'complaint_open',
      'refunded'
    )
  );

-- Perluas lampiran chat agar mendukung kartu Penawaran Jasa (`service_offer`)
ALTER TABLE public.product_inquiry_messages
  DROP CONSTRAINT IF EXISTS product_inquiry_messages_attachment_kind;

ALTER TABLE public.product_inquiry_messages
  ADD CONSTRAINT product_inquiry_messages_attachment_kind CHECK (
    attachment IS NULL
    OR attachment->>'kind' IN (
      'image', 'file', 'location', 'audio', 'gallery', 'product', 'service', 'service_offer'
    )
  );

CREATE OR REPLACE FUNCTION public.touch_product_inquiry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_preview text := NULLIF(btrim(NEW.body), '');
  v_dur integer;
  v_count integer;
BEGIN
  IF v_preview IS NULL AND NEW.attachment IS NOT NULL THEN
    CASE NEW.attachment->>'kind'
      WHEN 'image' THEN v_preview := 'Foto';
      WHEN 'gallery' THEN
        v_count := COALESCE(jsonb_array_length(NEW.attachment->'items'), 2);
        v_preview := v_count::text || ' Foto';
      WHEN 'file' THEN v_preview := 'Berkas: ' || COALESCE(NULLIF(NEW.attachment->>'name', ''), 'Lampiran');
      WHEN 'audio' THEN
        v_dur := COALESCE((NEW.attachment->>'durationSec')::integer, 0);
        v_preview := 'Pesan suara (' || (v_dur / 60)::text || ':' || lpad((v_dur % 60)::text, 2, '0') || ')';
      WHEN 'location' THEN v_preview := 'Lokasi';
      WHEN 'product' THEN v_preview := 'Produk: ' || COALESCE(NULLIF(NEW.attachment->>'name', ''), 'Katalog');
      WHEN 'service' THEN v_preview := 'Jasa: ' || COALESCE(NULLIF(NEW.attachment->>'name', ''), 'Layanan');
      WHEN 'service_offer' THEN v_preview := 'Penawaran Jasa: ' || COALESCE(NULLIF(NEW.attachment->>'title', ''), 'Kesepakatan Baru');
      ELSE v_preview := 'Lampiran';
    END CASE;
  END IF;

  UPDATE public.product_inquiries
     SET last_message_body = LEFT(COALESCE(v_preview, ''), 240),
         last_message_role = NEW.sender_role,
         last_message_at = NEW.created_at,
         updated_at = now()
   WHERE id = NEW.inquiry_id;

  RETURN NEW;
END;
$function$;

-- ----------------------------------------------------------------------------
-- 5. Publikasi Realtime dengan Daftar Kolom Eksplisit (Least Privilege)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'service_offers'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.service_offers (
        id, offer_number, provider_type, store_id, buyer_id, inquiry_id, title,
        quoted_total, payment_scheme, dp_percent, dp_amount, final_amount,
        status, order_id, updated_at
      );
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'order_payment_stages'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.order_payment_stages (
        id, order_id, stage_no, stage_code, title, amount, amount_due, status, payment_id, paid_at
      );
    END IF;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6. RPC Deal-First: Ajukan Brief -> Kirim Penawaran -> Setuju Deal & Buat Termin
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_service_brief(
  _provider_type text,
  _title text,
  _category_slug text,
  _brief_description text,
  _store_id uuid DEFAULT NULL,
  _service_id uuid DEFAULT NULL,
  _marketplace_service_id uuid DEFAULT NULL,
  _inquiry_id uuid DEFAULT NULL,
  _requested_deadline_at timestamptz DEFAULT NULL,
  _budget_estimate bigint DEFAULT NULL,
  _brief_attachments jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_store record;
  v_offer public.service_offers;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF _provider_type NOT IN ('platform', 'seller') THEN RAISE EXCEPTION 'INVALID_PROVIDER_TYPE'; END IF;
  IF length(btrim(COALESCE(_title, ''))) < 3 OR length(btrim(_title)) > 160 THEN
    RAISE EXCEPTION 'INVALID_TITLE';
  END IF;
  IF length(btrim(COALESCE(_brief_description, ''))) < 10 OR length(btrim(_brief_description)) > 5000 THEN
    RAISE EXCEPTION 'INVALID_BRIEF';
  END IF;

  IF _provider_type = 'seller' THEN
    IF _store_id IS NULL THEN RAISE EXCEPTION 'STORE_REQUIRED'; END IF;
    SELECT id, owner_id, status, name INTO v_store FROM public.stores WHERE id = _store_id;
    IF NOT FOUND OR v_store.status <> 'active' THEN RAISE EXCEPTION 'STORE_NOT_FOUND'; END IF;
    IF v_store.owner_id = v_user THEN RAISE EXCEPTION 'SELF_PURCHASE_DENIED'; END IF;
  ELSE
    _store_id := NULL;
  END IF;

  INSERT INTO public.service_offers (
    provider_type, store_id, buyer_id, service_id, marketplace_service_id, inquiry_id,
    title, category_slug, brief_description, brief_attachments,
    requested_deadline_at, budget_estimate, status
  )
  VALUES (
    _provider_type, _store_id, v_user, _service_id, _marketplace_service_id, _inquiry_id,
    btrim(_title), COALESCE(NULLIF(btrim(_category_slug), ''), 'umum'), btrim(_brief_description),
    COALESCE(_brief_attachments, '[]'::jsonb), _requested_deadline_at, _budget_estimate, 'brief_submitted'
  )
  RETURNING * INTO v_offer;

  IF _provider_type = 'seller' THEN
    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_store.owner_id,
      'service_offer.brief_submitted',
      'Pengajuan brief jasa baru',
      'Calon pembeli mengajukan brief "' || LEFT(v_offer.title, 80) || '" (' || v_offer.offer_number || '). Kirim penawaran harga dan skema DP.',
      'service_offer',
      v_offer.id,
      '/seller/jasa-pesanan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/jasa-pesanan', 'offer_id', v_offer.id)
    );
  ELSE
    PERFORM public.notify_role_staff(
      'orders.update',
      'service_offer.brief_submitted',
      'Brief Bantuan Tugas baru masuk',
      'Pengajuan brief "' || LEFT(v_offer.title, 80) || '" (' || v_offer.offer_number || ') menunggu penawaran harga.',
      'service_offer',
      v_offer.id,
      '/admin/po',
      NULL
    );
  END IF;

  RETURN jsonb_build_object(
    'id', v_offer.id,
    'offer_number', v_offer.offer_number,
    'status', v_offer.status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_service_brief(text, text, text, text, uuid, uuid, uuid, uuid, timestamptz, bigint, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_service_brief(text, text, text, text, uuid, uuid, uuid, uuid, timestamptz, bigint, jsonb) TO authenticated, service_role;

-- Kirim Penawaran Resmi (Custom Offer) oleh Admin (platform) atau Seller (toko aktif)
CREATE OR REPLACE FUNCTION public.send_service_offer(
  _offer_id uuid,
  _quoted_total bigint,
  _payment_scheme text DEFAULT 'dp_50_50',
  _dp_percent smallint DEFAULT 50,
  _estimated_days smallint DEFAULT 3,
  _revision_limit smallint DEFAULT 2,
  _agreement jsonb DEFAULT '{}'::jsonb,
  _offer_note text DEFAULT NULL,
  _expires_hours integer DEFAULT 72
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_offer public.service_offers;
  v_dp_pct smallint;
  v_dp_amount bigint;
  v_final_amount bigint;
  v_expires_at timestamptz;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF _quoted_total IS NULL OR _quoted_total < 10000 THEN RAISE EXCEPTION 'INVALID_AMOUNT'; END IF;
  IF _payment_scheme NOT IN ('full', 'dp_50_50', 'custom_dp') THEN RAISE EXCEPTION 'INVALID_SCHEME'; END IF;
  IF _estimated_days IS NULL OR _estimated_days < 1 OR _estimated_days > 180 THEN
    RAISE EXCEPTION 'INVALID_DURATION';
  END IF;

  SELECT * INTO v_offer FROM public.service_offers WHERE id = _offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_offer.status NOT IN ('brief_submitted', 'offer_sent', 'offer_rejected') THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;

  IF v_offer.provider_type = 'platform' THEN
    IF NOT public.has_permission(v_user, 'orders.update') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  ELSE
    IF v_offer.store_id IS NULL OR v_offer.store_id <> public.my_store_id() THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    IF v_offer.buyer_id = v_user THEN RAISE EXCEPTION 'SELF_PURCHASE_DENIED'; END IF;
  END IF;

  -- Kalkulasi nominal DP & Pelunasan 100% di sisi server (Zero-Trust)
  IF _payment_scheme = 'full' THEN
    v_dp_pct := 100;
    v_dp_amount := _quoted_total;
    v_final_amount := 0;
  ELSIF _payment_scheme = 'dp_50_50' THEN
    v_dp_pct := 50;
    v_dp_amount := GREATEST(1, ROUND((_quoted_total::numeric * 50) / 100)::bigint);
    v_final_amount := _quoted_total - v_dp_amount;
  ELSE
    IF _dp_percent IS NULL OR _dp_percent < 10 OR _dp_percent > 100 THEN
      RAISE EXCEPTION 'INVALID_DP_PERCENT';
    END IF;
    v_dp_pct := _dp_percent;
    IF v_dp_pct = 100 THEN
      v_dp_amount := _quoted_total;
      v_final_amount := 0;
    ELSE
      v_dp_amount := GREATEST(1, ROUND((_quoted_total::numeric * v_dp_pct) / 100)::bigint);
      v_final_amount := _quoted_total - v_dp_amount;
    END IF;
  END IF;

  v_expires_at := now() + make_interval(hours => LEAST(GREATEST(COALESCE(_expires_hours, 72), 6), 336));

  UPDATE public.service_offers
     SET quoted_total = _quoted_total,
         payment_scheme = _payment_scheme,
         dp_percent = v_dp_pct,
         dp_amount = v_dp_amount,
         final_amount = v_final_amount,
         estimated_days = _estimated_days,
         revision_limit = LEAST(GREATEST(COALESCE(_revision_limit, 2), 0), 20),
         agreement = COALESCE(_agreement, '{}'::jsonb),
         offer_note = NULLIF(btrim(COALESCE(_offer_note, '')), ''),
         quoted_by = v_user,
         quoted_at = now(),
         offer_expires_at = v_expires_at,
         status = 'offer_sent',
         reject_reason = NULL,
         updated_at = now()
   WHERE id = v_offer.id
   RETURNING * INTO v_offer;

  -- Jika terhubung ke chat (`inquiry_id`), sisipkan Kartu Penawaran Jasa ke percakapan!
  IF v_offer.inquiry_id IS NOT NULL THEN
    INSERT INTO public.product_inquiry_messages (
      inquiry_id, sender_id, sender_role, is_system, body, attachment
    )
    VALUES (
      v_offer.inquiry_id,
      v_user,
      CASE WHEN v_offer.provider_type = 'seller' THEN 'seller' ELSE 'staff' END,
      false,
      COALESCE(v_offer.offer_note, 'Penawaran resmi untuk "' || v_offer.title || '" siap ditinjau.'),
      jsonb_build_object(
        'kind', 'service_offer',
        'offerId', v_offer.id,
        'offerNumber', v_offer.offer_number,
        'title', v_offer.title,
        'quotedTotal', v_offer.quoted_total,
        'paymentScheme', v_offer.payment_scheme,
        'dpPercent', v_offer.dp_percent,
        'dpAmount', v_offer.dp_amount,
        'finalAmount', v_offer.final_amount,
        'estimatedDays', v_offer.estimated_days,
        'revisionLimit', v_offer.revision_limit,
        'status', v_offer.status
      )
    );
  END IF;

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  VALUES (
    v_offer.buyer_id,
    'service_offer.sent',
    'Penawaran jasa siap ditinjau',
    'Penawaran ' || v_offer.offer_number || ' untuk "' || LEFT(v_offer.title, 70) || '" sebesar Rp '
      || to_char(v_offer.quoted_total, 'FM999,999,999,999')
      || CASE WHEN v_offer.final_amount > 0 THEN ' (DP ' || v_offer.dp_percent || '%)' ELSE ' (Bayar penuh)' END
      || ' menunggu persetujuan kamu.',
    'service_offer',
    v_offer.id,
    '/dashboard/jasa-penawaran',
    jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/jasa-penawaran', 'offer_id', v_offer.id)
  );

  RETURN jsonb_build_object(
    'id', v_offer.id,
    'offer_number', v_offer.offer_number,
    'status', v_offer.status,
    'quoted_total', v_offer.quoted_total,
    'dp_percent', v_offer.dp_percent,
    'dp_amount', v_offer.dp_amount,
    'final_amount', v_offer.final_amount,
    'offer_expires_at', v_offer.offer_expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.send_service_offer(uuid, bigint, text, smallint, smallint, smallint, jsonb, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_service_offer(uuid, bigint, text, smallint, smallint, smallint, jsonb, text, integer) TO authenticated, service_role;

-- Klien Menanggapi Penawaran: Setuju Deal (Atomik Buat Order + Termin DP & Pelunasan) atau Minta Revisi Penawaran
CREATE OR REPLACE FUNCTION public.respond_service_offer(
  _offer_id uuid,
  _accept boolean,
  _reject_reason text DEFAULT NULL,
  _idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_offer public.service_offers;
  v_store_owner uuid;
  v_order_type text;
  v_order_id uuid;
  v_order_number text;
  v_stage1_id uuid;
  v_stage2_id uuid;
  v_payment_id uuid;
  v_pay_number text;
  v_inv_number text;
  v_has_split boolean;
  v_agreement jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;

  SELECT * INTO v_offer FROM public.service_offers WHERE id = _offer_id FOR UPDATE;
  IF NOT FOUND OR v_offer.buyer_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  -- Idempotensi jika sudah disetujui sebelumnya
  IF _accept AND v_offer.status = 'accepted' AND v_offer.order_id IS NOT NULL THEN
    SELECT id INTO v_stage1_id
      FROM public.order_payment_stages
     WHERE order_id = v_offer.order_id
     ORDER BY stage_no ASC LIMIT 1;
    SELECT id INTO v_payment_id
      FROM public.payments
     WHERE order_id = v_offer.order_id AND stage_id = v_stage1_id
     ORDER BY created_at DESC LIMIT 1;
    SELECT order_number INTO v_order_number FROM public.orders WHERE id = v_offer.order_id;
    RETURN jsonb_build_object(
      'accepted', true,
      'duplicate', true,
      'order_id', v_offer.order_id,
      'order_number', v_order_number,
      'stage_id', v_stage1_id,
      'payment_id', v_payment_id,
      'payable_amount', v_offer.dp_amount
    );
  END IF;

  IF v_offer.status <> 'offer_sent' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  IF NOT _accept THEN
    UPDATE public.service_offers
       SET status = 'offer_rejected',
           reject_reason = NULLIF(btrim(COALESCE(_reject_reason, '')), ''),
           updated_at = now()
     WHERE id = v_offer.id;

    IF v_offer.provider_type = 'seller' AND v_offer.store_id IS NOT NULL THEN
      SELECT owner_id INTO v_store_owner FROM public.stores WHERE id = v_offer.store_id;
      IF v_store_owner IS NOT NULL THEN
        INSERT INTO public.notifications (
          recipient_id, type, title, message, related_type, related_id, action_url, metadata
        )
        VALUES (
          v_store_owner,
          'service_offer.rejected',
          'Klien meminta penyesuaian penawaran',
          'Penawaran ' || v_offer.offer_number || ' belum disetujui. Tinjau catatan klien dan kirim penawaran baru.',
          'service_offer',
          v_offer.id,
          '/seller/jasa-pesanan',
          jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/jasa-pesanan', 'offer_id', v_offer.id)
        );
      END IF;
    END IF;

    RETURN jsonb_build_object('accepted', false, 'status', 'offer_rejected');
  END IF;

  -- Validasi sebelum membuat order
  IF v_offer.offer_expires_at IS NOT NULL AND v_offer.offer_expires_at <= now() THEN
    UPDATE public.service_offers SET status = 'expired', updated_at = now() WHERE id = v_offer.id;
    RAISE EXCEPTION 'OFFER_EXPIRED';
  END IF;

  IF v_offer.quoted_total IS NULL OR v_offer.dp_amount IS NULL THEN
    RAISE EXCEPTION 'QUOTE_INCOMPLETE';
  END IF;

  IF v_offer.provider_type = 'seller' THEN
    SELECT owner_id INTO v_store_owner FROM public.stores WHERE id = v_offer.store_id AND status = 'active';
    IF NOT FOUND THEN RAISE EXCEPTION 'STORE_NOT_FOUND'; END IF;
    IF v_store_owner = v_user THEN RAISE EXCEPTION 'SELF_PURCHASE_DENIED'; END IF;
    v_order_type := 'marketplace_service';
  ELSE
    v_order_type := 'service';
  END IF;

  v_has_split := COALESCE(v_offer.final_amount, 0) > 0;
  v_order_number := 'EBRY-JASA-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  v_inv_number := 'INV-' || v_order_number;
  v_pay_number := 'PAY-' || v_order_number || '-S1';

  -- 1. Buat order utama (`amount_due` = nominal termin 1 yang aktif dibayar sekarang)
  INSERT INTO public.orders (
    order_number, user_id, order_type, status,
    subtotal, discount_total, admin_fee, total, credit_used, amount_due,
    expired_at, idempotency_key, customer_note
  )
  VALUES (
    v_order_number, v_user, v_order_type, 'awaiting_payment',
    v_offer.quoted_total, 0, 0, v_offer.quoted_total, 0, v_offer.dp_amount,
    now() + interval '24 hours',
    COALESCE(NULLIF(btrim(_idempotency_key), ''), 'service_offer:' || v_offer.id::text),
    v_offer.brief_description
  )
  RETURNING id INTO v_order_id;

  -- 2. Buat order_item
  INSERT INTO public.order_items (
    order_id, item_type, service_id, marketplace_service_id, store_id,
    name_snapshot, quantity, unit_price, total
  )
  VALUES (
    v_order_id,
    CASE WHEN v_order_type = 'marketplace_service' THEN 'marketplace_service' ELSE 'service' END,
    v_offer.service_id,
    v_offer.marketplace_service_id,
    v_offer.store_id,
    v_offer.title,
    1,
    v_offer.quoted_total,
    v_offer.quoted_total
  );

  -- 3. Buat invoice utama
  INSERT INTO public.invoices (order_id, invoice_number, amount, status)
  VALUES (v_order_id, v_inv_number, v_offer.quoted_total, 'unpaid')
  ON CONFLICT (order_id) DO NOTHING;

  -- 4. Buat termin pembayaran (`order_payment_stages`)
  INSERT INTO public.order_payment_stages (
    order_id, stage_no, stage_code, title, amount, credit_used, amount_due, status, due_at
  )
  VALUES (
    v_order_id,
    1,
    CASE WHEN v_has_split THEN 'dp' ELSE 'full' END,
    CASE WHEN v_has_split THEN 'DP ' || v_offer.dp_percent || '% - Mulai Pengerjaan' ELSE 'Pembayaran Penuh Jasa (100%)' END,
    v_offer.dp_amount,
    0,
    v_offer.dp_amount,
    'payable',
    now() + interval '24 hours'
  )
  RETURNING id INTO v_stage1_id;

  IF v_has_split THEN
    INSERT INTO public.order_payment_stages (
      order_id, stage_no, stage_code, title, amount, credit_used, amount_due, status
    )
    VALUES (
      v_order_id,
      2,
      'final',
      'Pelunasan ' || (100 - v_offer.dp_percent)::text || '% - Buka File Final',
      v_offer.final_amount,
      0,
      v_offer.final_amount,
      'locked'
    )
    RETURNING id INTO v_stage2_id;
  END IF;

  -- 5. Buat baris `payments` pertama terhubung ke Stage 1 (`expected_amount = dp_amount`)
  INSERT INTO public.payments (
    order_id, payment_number, method, provider, status, expected_amount, expired_at, stage_id
  )
  VALUES (
    v_order_id, v_pay_number, 'qris', 'digitalpedia', 'waiting_payment',
    v_offer.dp_amount, now() + interval '24 hours', v_stage1_id
  )
  RETURNING id INTO v_payment_id;

  UPDATE public.order_payment_stages SET payment_id = v_payment_id WHERE id = v_stage1_id;

  -- 6. Buat detail layanan sesuai penyedia (Seller Marketplace vs Bantuan Tugas Platform)
  v_agreement := jsonb_build_object(
    'scope', COALESCE(v_offer.agreement->>'scope', v_offer.brief_description),
    'exclusions', COALESCE(v_offer.agreement->>'exclusions', 'Perubahan ruang lingkup di luar kesepakatan penawaran.'),
    'deliverable', COALESCE(v_offer.agreement->>'deliverable', 'Pratinjau pengerjaan dan berkas final sesuai kesepakatan.'),
    'requirements', COALESCE(v_offer.agreement->>'requirements', 'Brief telah disepakati pada penawaran ' || v_offer.offer_number),
    'durationDays', COALESCE(v_offer.estimated_days, 3),
    'revisionLimit', COALESCE(v_offer.revision_limit, 2)
  );

  IF v_order_type = 'marketplace_service' THEN
    INSERT INTO public.marketplace_service_orders (
      order_id, service_id, store_id, agreement, agreement_version, requirements,
      revision_limit, revision_used, work_state
    )
    VALUES (
      v_order_id,
      v_offer.marketplace_service_id,
      v_offer.store_id,
      v_agreement,
      1,
      v_offer.brief_description,
      COALESCE(v_offer.revision_limit, 2),
      0,
      CASE WHEN v_has_split THEN 'awaiting_dp' ELSE 'awaiting_requirements' END
    );

    INSERT INTO public.marketplace_service_events (order_id, event_type, actor_id, actor_role, payload)
    VALUES (
      v_order_id,
      'offer_accepted',
      v_user,
      'buyer',
      jsonb_build_object(
        'offer_id', v_offer.id,
        'offer_number', v_offer.offer_number,
        'quoted_total', v_offer.quoted_total,
        'dp_percent', v_offer.dp_percent,
        'dp_amount', v_offer.dp_amount,
        'final_amount', v_offer.final_amount
      )
    );
  ELSE
    INSERT INTO public.service_order_details (
      order_id, assignment_title, assignment_description, official_deadline_at,
      scope_review_status, pricing_breakdown
    )
    VALUES (
      v_order_id,
      v_offer.title,
      v_offer.brief_description,
      v_offer.requested_deadline_at,
      'approved',
      jsonb_build_object(
        'offer_id', v_offer.id,
        'offer_number', v_offer.offer_number,
        'payment_scheme', v_offer.payment_scheme,
        'dp_percent', v_offer.dp_percent,
        'dp_amount', v_offer.dp_amount,
        'final_amount', v_offer.final_amount
      )
    )
    ON CONFLICT (order_id) DO NOTHING;
  END IF;

  -- 7. Tandai penawaran sebagai accepted & tautkan ke order
  UPDATE public.service_offers
     SET status = 'accepted',
         order_id = v_order_id,
         updated_at = now()
   WHERE id = v_offer.id;

  INSERT INTO public.order_status_histories (order_id, from_status, to_status, changed_by, note)
  VALUES (
    v_order_id,
    NULL,
    'awaiting_payment',
    v_user,
    'Kesepakatan penawaran ' || v_offer.offer_number || ' disetujui. Menunggu pembayaran '
      || CASE WHEN v_has_split THEN 'DP ' || v_offer.dp_percent || '%' ELSE 'penuh 100%' END || '.'
  );

  RETURN jsonb_build_object(
    'accepted', true,
    'duplicate', false,
    'order_id', v_order_id,
    'order_number', v_order_number,
    'stage_id', v_stage1_id,
    'final_stage_id', v_stage2_id,
    'payment_id', v_payment_id,
    'payable_amount', v_offer.dp_amount,
    'final_amount', v_offer.final_amount,
    'payment_scheme', v_offer.payment_scheme
  );
END;
$$;

REVOKE ALL ON FUNCTION public.respond_service_offer(uuid, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_service_offer(uuid, boolean, text, text) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. RPC Klien Setujui Pratinjau -> Buka Tagihan Pelunasan 50% (Stage 2)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_service_preview_and_unlock_final(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_order public.orders;
  v_stage2 public.order_payment_stages;
  v_payment_id uuid;
  v_pay_number text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR v_order.user_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  SELECT * INTO v_stage2
    FROM public.order_payment_stages
   WHERE order_id = _order_id AND stage_code = 'final'
   ORDER BY stage_no DESC
   LIMIT 1
   FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'NO_FINAL_STAGE'; END IF;
  IF v_stage2.status = 'paid' THEN
    RETURN jsonb_build_object('already_paid', true, 'stage_id', v_stage2.id, 'payment_id', v_stage2.payment_id);
  END IF;
  IF v_stage2.status = 'payable' AND v_stage2.payment_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'already_unlocked', true,
      'stage_id', v_stage2.id,
      'payment_id', v_stage2.payment_id,
      'amount_due', v_stage2.amount_due
    );
  END IF;
  IF v_stage2.status <> 'locked' THEN RAISE EXCEPTION 'INVALID_STAGE_STATE'; END IF;

  -- Pastikan DP (stage 1) benar-benar sudah lunas
  IF EXISTS (
    SELECT 1 FROM public.order_payment_stages
     WHERE order_id = _order_id AND stage_no < v_stage2.stage_no AND status <> 'paid'
  ) THEN
    RAISE EXCEPTION 'PRIOR_STAGE_UNPAID';
  END IF;

  v_pay_number := 'PAY-' || v_order.order_number || '-S' || v_stage2.stage_no::text;

  INSERT INTO public.payments (
    order_id, payment_number, method, provider, status, expected_amount, expired_at, stage_id
  )
  VALUES (
    _order_id, v_pay_number, 'qris', 'digitalpedia', 'waiting_payment',
    v_stage2.amount, now() + interval '48 hours', v_stage2.id
  )
  RETURNING id INTO v_payment_id;

  UPDATE public.order_payment_stages
     SET status = 'payable',
         amount_due = amount - credit_used,
         payment_id = v_payment_id,
         due_at = now() + interval '48 hours',
         updated_at = now()
   WHERE id = v_stage2.id;

  UPDATE public.orders
     SET status = 'awaiting_payment',
         amount_due = v_stage2.amount - v_stage2.credit_used,
         expired_at = now() + interval '48 hours',
         updated_at = now()
   WHERE id = _order_id;

  IF v_order.order_type = 'marketplace_service' THEN
    UPDATE public.marketplace_service_orders
       SET work_state = 'awaiting_final_payment',
           updated_at = now()
     WHERE order_id = _order_id;

    INSERT INTO public.marketplace_service_events (order_id, event_type, actor_id, actor_role, payload)
    VALUES (
      _order_id,
      'final_payment_unlocked',
      v_user,
      'buyer',
      jsonb_build_object('stage_id', v_stage2.id, 'payment_id', v_payment_id, 'amount', v_stage2.amount)
    );
  END IF;

  INSERT INTO public.order_status_histories (order_id, from_status, to_status, changed_by, note)
  VALUES (_order_id, v_order.status, 'awaiting_payment', v_user, 'Pratinjau disetujui. Tagihan pelunasan dibuka.');

  RETURN jsonb_build_object(
    'unlocked', true,
    'stage_id', v_stage2.id,
    'payment_id', v_payment_id,
    'amount_due', v_stage2.amount - v_stage2.credit_used
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_service_preview_and_unlock_final(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_service_preview_and_unlock_final(uuid) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8. RPC Bayar Termin (DP atau Pelunasan) Memakai Saldo Ebrystore
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_credit_to_order_stage(
  _order_id uuid,
  _stage_id uuid,
  _max_credit bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  o public.orders;
  st public.order_payment_stages;
  v_balance bigint;
  v_use bigint;
  v_due bigint;
  v_key text;
  v_settled jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;

  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.user_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  SELECT * INTO st FROM public.order_payment_stages
   WHERE id = _stage_id AND order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'STAGE_NOT_FOUND'; END IF;

  IF st.status = 'paid' THEN
    RETURN jsonb_build_object('credit_used', st.credit_used, 'amount_due', 0, 'duplicate', true, 'settled', true);
  END IF;
  IF st.status <> 'payable' OR st.payment_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_STAGE_STATE';
  END IF;
  IF st.credit_used > 0 THEN
    RETURN jsonb_build_object('credit_used', st.credit_used, 'amount_due', st.amount_due, 'duplicate', true, 'settled', false);
  END IF;

  PERFORM pg_advisory_xact_lock(710003, hashtext(o.user_id::text));
  v_balance := public.get_credit_balance(o.user_id);
  v_use := LEAST(COALESCE(_max_credit, v_balance), v_balance, st.amount);
  IF v_use <= 0 THEN
    RETURN jsonb_build_object('credit_used', 0, 'amount_due', st.amount, 'duplicate', false, 'settled', false);
  END IF;

  v_key := 'order_stage:' || st.id::text;
  INSERT INTO public.credit_ledger (
    user_id, direction, amount, source_type, source_id, reference, note, created_by, idempotency_key
  )
  VALUES (
    o.user_id, 'debit', v_use, 'adjustment', o.id, o.order_number,
    'Pemakaian saldo untuk ' || st.title || ' (' || o.order_number || ')',
    v_user, v_key
  )
  ON CONFLICT (idempotency_key) DO NOTHING;

  v_due := st.amount - v_use;

  UPDATE public.order_payment_stages
     SET credit_used = v_use,
         amount_due = v_due,
         updated_at = now()
   WHERE id = st.id;

  UPDATE public.orders
     SET credit_used = COALESCE(credit_used, 0) + v_use,
         amount_due = v_due,
         updated_at = now()
   WHERE id = o.id;

  UPDATE public.payments
     SET expected_amount = v_due,
         status = CASE WHEN status = 'rejected' THEN 'waiting_payment' ELSE status END,
         qr_reference = NULL,
         payment_url = NULL,
         external_transaction_id = NULL
   WHERE id = st.payment_id;

  IF v_due = 0 THEN
    v_settled := public.settle_gateway_payment(
      st.payment_id, 'credit', 'SALDO:' || o.order_number || ':S' || st.stage_no::text, 0, 'credit'
    );
    IF (v_settled->>'payment_status') <> 'paid' THEN
      RAISE EXCEPTION 'CREDIT_SETTLE_FAILED';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'credit_used', v_use,
    'amount_due', v_due,
    'duplicate', false,
    'settled', v_due = 0
  );
END;
$$;

REVOKE ALL ON FUNCTION public.apply_credit_to_order_stage(uuid, uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_credit_to_order_stage(uuid, uuid, bigint) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 9. Ekstensi Backward-Compatible pada `settle_gateway_payment` untuk Stage DP/Final
--    (Jalur `v_pay.stage_id IS NULL` tetap 100% identik dengan Baseline 1!)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.settle_gateway_payment(
  _payment_id uuid,
  _provider text,
  _provider_ref text,
  _paid_amount bigint,
  _method text DEFAULT 'qris'::text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order_id uuid;
  v_pay record;
  v_order record;
  v_stage public.order_payment_stages;
  v_new_order text;
  v_is_academic boolean;
  v_missing integer := 0;
  v_overpay bigint := 0;
  v_ready boolean := false;
  v_duration_days integer := 3;
BEGIN
  SELECT order_id INTO v_order_id FROM public.payments WHERE id = _payment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = _payment_id AND order_id = v_order.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  IF v_pay.status = 'paid' THEN
    RETURN jsonb_build_object('payment_status', 'paid', 'already_settled', true);
  END IF;

  IF v_pay.status NOT IN ('waiting_payment', 'pending', 'processing', 'waiting_verification') THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;

  IF v_order.status NOT IN ('awaiting_payment', 'payment_under_review') THEN
    RAISE EXCEPTION 'ORDER_NOT_PAYABLE';
  END IF;

  IF _paid_amount IS NULL OR _paid_amount < v_pay.expected_amount THEN
    RAISE EXCEPTION 'AMOUNT_MISMATCH';
  END IF;

  IF _paid_amount > v_pay.expected_amount AND COALESCE(_provider, '') <> 'credit' THEN
    v_overpay := _paid_amount - v_pay.expected_amount;
  END IF;

  UPDATE public.payments
     SET status = 'paid',
         provider = COALESCE(_provider, provider),
         method = COALESCE(_method, method),
         paid_amount = _paid_amount,
         paid_at = now(),
         external_transaction_id = COALESCE(_provider_ref, external_transaction_id)
   WHERE id = _payment_id;

  IF v_overpay > 0 THEN
    INSERT INTO public.credit_ledger
      (user_id, direction, amount, source_type, source_id, reference, note, idempotency_key)
    VALUES
      (v_order.user_id, 'credit', v_overpay, 'reversal', _payment_id, v_order.order_number,
       'Pengembalian kelebihan bayar pesanan ' || v_order.order_number,
       'overpay:payment:' || _payment_id::text)
    ON CONFLICT (idempotency_key) DO NOTHING;

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'credit_received',
      'Kelebihan bayar masuk ke saldo',
      'Kelebihan pembayaran pesanan ' || v_order.order_number || ' telah dikembalikan ke saldo Ebrystore kamu.',
      'order',
      v_order.id,
      '/dashboard/saldo',
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/saldo')
    );
  END IF;

  -- === JALUR BARU: PEMBAYARAN BERTAHAP (DP 50% / PELUNASAN 50% / OFFER FULL) ===
  IF v_pay.stage_id IS NOT NULL THEN
    SELECT * INTO v_stage FROM public.order_payment_stages
     WHERE id = v_pay.stage_id AND order_id = v_order.id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'STAGE_NOT_FOUND'; END IF;

    UPDATE public.order_payment_stages
       SET status = 'paid',
           amount_due = 0,
           paid_at = now(),
           updated_at = now()
     WHERE id = v_stage.id;

    -- Hanya tandai invoice lunas bila seluruh termin sudah dibayar
    IF NOT EXISTS (
      SELECT 1 FROM public.order_payment_stages WHERE order_id = v_order.id AND status <> 'paid'
    ) THEN
      UPDATE public.invoices SET status = 'paid', paid_at = now() WHERE order_id = v_order.id;
    END IF;

    IF v_order.order_type = 'marketplace_service' THEN
      SELECT COALESCE((agreement->>'durationDays')::int, 3) INTO v_duration_days
        FROM public.marketplace_service_orders WHERE order_id = v_order.id;

      IF v_stage.stage_code IN ('dp', 'full') THEN
        v_new_order := 'paid';
        UPDATE public.orders
           SET status = 'paid',
               paid_at = COALESCE(paid_at, now()),
               amount_due = 0,
               completed_at = NULL
         WHERE id = v_order.id;

        UPDATE public.marketplace_service_orders
           SET work_state = 'in_progress',
               requirements_approved_at = COALESCE(requirements_approved_at, now()),
               ready_at = COALESCE(ready_at, now()),
               due_at = COALESCE(due_at, now() + make_interval(days => GREATEST(v_duration_days, 1))),
               updated_at = now()
         WHERE order_id = v_order.id;

        INSERT INTO public.marketplace_service_events (order_id, event_type, actor_id, actor_role, payload)
        VALUES (
          v_order.id,
          CASE WHEN v_stage.stage_code = 'dp' THEN 'dp_paid' ELSE 'full_paid' END,
          v_order.user_id,
          'system',
          jsonb_build_object('stage_id', v_stage.id, 'amount', v_stage.amount)
        );

        INSERT INTO public.notifications (
          recipient_id, type, title, message, related_type, related_id, action_url, metadata
        )
        VALUES (
          v_order.user_id,
          'order.paid',
          CASE WHEN v_stage.stage_code = 'dp' THEN 'DP diterima, pengerjaan dimulai' ELSE 'Pembayaran jasa diterima' END,
          'Pembayaran ' || v_stage.title || ' untuk ' || v_order.order_number || ' telah masuk Escrow Ebrystore.',
          'order',
          v_order.id,
          '/dashboard/pesanan/' || v_order.id::text,
          jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
        );

        INSERT INTO public.notifications (
          recipient_id, type, title, message, related_type, related_id, action_url, metadata
        )
        SELECT
          s.owner_id,
          'service.ordered',
          CASE WHEN v_stage.stage_code = 'dp' THEN 'DP jasa lunas, silakan kerjakan' ELSE 'Pesanan jasa lunas' END,
          v_stage.title || ' pada ' || v_order.order_number || ' sudah masuk rekber. Silakan mulai pengerjaan.',
          'order',
          v_order.id,
          '/seller/jasa-pesanan',
          jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/jasa-pesanan')
        FROM public.marketplace_service_orders m
        JOIN public.stores s ON s.id = m.store_id
        WHERE m.order_id = v_order.id;
      ELSE
        -- Stage `final` lunas -> buka akses file master & mulai masa review 72 jam
        v_new_order := 'paid';
        UPDATE public.orders
           SET status = 'paid',
               amount_due = 0,
               updated_at = now()
         WHERE id = v_order.id;

        UPDATE public.marketplace_service_orders
           SET work_state = 'final_delivered',
               review_due_at = now() + interval '72 hours',
               updated_at = now()
         WHERE order_id = v_order.id;

        INSERT INTO public.marketplace_service_events (order_id, event_type, actor_id, actor_role, payload)
        VALUES (
          v_order.id,
          'final_paid',
          v_order.user_id,
          'system',
          jsonb_build_object('stage_id', v_stage.id, 'amount', v_stage.amount)
        );

        INSERT INTO public.notifications (
          recipient_id, type, title, message, related_type, related_id, action_url, metadata
        )
        VALUES (
          v_order.user_id,
          'order.paid',
          'Pelunasan diterima, file final terbuka',
          'Pelunasan pesanan ' || v_order.order_number || ' lunas. Berkas final kini siap diunduh dan dikonfirmasi.',
          'order',
          v_order.id,
          '/dashboard/pesanan/' || v_order.id::text,
          jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
        );
      END IF;
    ELSE
      -- Bantuan Tugas / Jasa Platform (`order_type = 'service'`)
      IF v_stage.stage_code IN ('dp', 'full') THEN
        v_new_order := 'waiting_assignment';
        UPDATE public.orders
           SET status = 'waiting_assignment',
               paid_at = COALESCE(paid_at, now()),
               amount_due = 0
         WHERE id = v_order.id;

        INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
        VALUES ('assign_operator', 'order', v_order.id, 'Tugaskan operator untuk ' || v_order.order_number,
                v_stage.title || ' sudah lunas dan siap dikerjakan.', 'high')
        ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;

        PERFORM public.notify_role_staff(
          'orders.update',
          'admin.order_paid',
          'DP / Pembayaran Bantuan Tugas diterima',
          v_stage.title || ' untuk ' || v_order.order_number || ' telah lunas dan menunggu penugasan.',
          'order',
          v_order.id,
          '/admin/pengerjaan/' || v_order.id::text,
          NULL
        );
      ELSE
        v_new_order := 'waiting_customer_review';
        UPDATE public.orders
           SET status = 'waiting_customer_review',
               amount_due = 0
         WHERE id = v_order.id;
      END IF;

      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      VALUES (
        v_order.user_id,
        'order.paid',
        CASE WHEN v_stage.stage_code = 'final' THEN 'Pelunasan diterima, hasil final terbuka' ELSE 'Pembayaran diterima' END,
        v_stage.title || ' untuk ' || v_order.order_number || ' telah terkonfirmasi.',
        'order',
        v_order.id,
        '/dashboard/pesanan/' || v_order.id::text,
        jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
      );
    END IF;

    INSERT INTO public.order_status_histories (order_id, from_status, to_status, changed_by, note)
    VALUES (v_order.id, v_order.status, v_new_order, v_order.user_id, v_stage.title || ' terkonfirmasi lunas.');

    RETURN jsonb_build_object(
      'payment_status', 'paid',
      'order_status', v_new_order,
      'stage_id', v_stage.id,
      'stage_code', v_stage.stage_code,
      'already_settled', false
    );
  END IF;

  -- === JALUR EKSISTING (100% BASELINE 1 — `v_pay.stage_id IS NULL`) ===
  SELECT EXISTS (
    SELECT 1 FROM public.service_order_details
     WHERE order_id = v_order.id AND academic_category_id IS NOT NULL
  ) INTO v_is_academic;

  UPDATE public.invoices SET status = 'paid', paid_at = now() WHERE order_id = v_order.id;

  INSERT INTO public.digital_entitlements
    (user_id, order_item_id, order_id, product_id, file_version, download_limit, valid_until)
  SELECT v_order.user_id, oi.id, v_order.id, oi.product_id, dp.version,
         COALESCE(dp.download_limit, 5) * GREATEST(oi.quantity, 1),
         now() + (COALESCE(dp.validity_days, 365) || ' days')::interval
    FROM public.order_items oi
    JOIN public.digital_products dp ON dp.id = oi.product_id
   WHERE oi.order_id = v_order.id AND oi.item_type = 'digital_product'
  ON CONFLICT (order_item_id) DO NOTHING;

  v_missing := public.assign_unique_files_for_order(v_order.id);

  IF COALESCE(v_order.admin_fee, 0) > 0 THEN
    INSERT INTO public.platform_revenue_ledger
      (source_type, source_id, order_id, amount, reference, note, idempotency_key)
    VALUES
      ('admin_fee', v_order.id, v_order.id, v_order.admin_fee,
       v_order.order_number, 'Biaya layanan transaksi ' || v_order.order_number,
       'rev:admin_fee:' || v_order.id::text)
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  IF v_order.order_type = 'marketplace_service' THEN
    v_new_order := 'paid';
    UPDATE public.orders SET status = 'paid', paid_at = now(), completed_at = NULL WHERE id = v_order.id;
    PERFORM public.activate_paid_marketplace_service(v_order.id);

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'order.paid',
      'Pembayaran jasa diterima',
      'Pembayaran pesanan jasa ' || v_order.order_number || ' telah diterima. Menunggu seller menyetujui kebutuhan pesanan.',
      'order',
      v_order.id,
      '/dashboard/pesanan/' || v_order.id::text,
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
    );

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    SELECT
      s.owner_id,
      'service.ordered',
      'Pesanan jasa baru lunas',
      'Pesanan jasa ' || v_order.order_number || ' telah lunas. Tinjau dan setujui kebutuhan pembeli sebelum mulai bekerja.',
      'order',
      v_order.id,
      '/seller/jasa-pesanan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/jasa-pesanan')
    FROM public.marketplace_service_orders m
    JOIN public.stores s ON s.id = m.store_id
    WHERE m.order_id = v_order.id;

  ELSIF v_order.order_type = 'digital_product' THEN
    v_new_order := 'paid';
    UPDATE public.orders SET status = 'paid', paid_at = now(), completed_at = NULL WHERE id = v_order.id;
    SELECT COALESCE(count(*) > 0 AND bool_and(i.ready), false) INTO v_ready
      FROM public.digital_receipt_items(v_order.id) i;
    INSERT INTO public.digital_order_receipts(order_id, ready_at)
    VALUES (v_order.id, CASE WHEN v_ready THEN now() ELSE NULL END)
    ON CONFLICT (order_id) DO UPDATE
      SET ready_at = COALESCE(public.digital_order_receipts.ready_at, EXCLUDED.ready_at);

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'order.paid',
      CASE WHEN v_missing > 0 THEN 'Pembayaran diterima' ELSE 'Akses produk disiapkan' END,
      CASE WHEN v_missing > 0
           THEN 'Pembayaran order ' || v_order.order_number || ' diterima. Berkas sedang disiapkan tim kami.'
           ELSE 'Pembayaran order ' || v_order.order_number || ' diterima. Periksa produk di pustaka kamu, lalu konfirmasikan penerimaan pada detail pesanan.' END,
      'order',
      v_order.id,
      '/dashboard/pesanan/' || v_order.id::text,
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
    );

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    SELECT DISTINCT
      s.owner_id,
      'seller.new_order',
      'Pesanan produk baru masuk',
      'Pesanan ' || v_order.order_number || ' telah lunas. Dana ditahan sementara di rekber sampai pembeli mengonfirmasi penerimaan.',
      'order',
      v_order.id,
      '/seller/pesanan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/pesanan')
    FROM public.order_items oi
    JOIN public.stores s ON s.id = oi.store_id
    WHERE oi.order_id = v_order.id
      AND oi.store_id IS NOT NULL
      AND COALESCE(s.is_platform, false) = false
      AND s.owner_id IS NOT NULL
      AND s.owner_id <> v_order.user_id;

  ELSIF v_is_academic THEN
    v_new_order := 'academic_review';
    UPDATE public.orders SET status = 'academic_review', paid_at = now() WHERE id = v_order.id;
    INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
    VALUES ('academic_scope_review', 'order', v_order.id, 'Periksa kebutuhan akademik ' || v_order.order_number,
            'Pesanan akademik sudah lunas dan menunggu pemeriksaan kebutuhan sebelum penugasan.', 'high')
    ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'academic.payment_verified',
      'Pembayaran diterima',
      'Kebutuhan tugas pada pesanan ' || v_order.order_number || ' sedang diperiksa oleh tim.',
      'order',
      v_order.id,
      '/dashboard/pesanan/' || v_order.id::text,
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
    );

    PERFORM public.notify_role_staff(
      'orders.update',
      'admin.order_needs_review',
      'Pesanan akademik menunggu tinjauan',
      'Pesanan ' || v_order.order_number || ' sudah lunas dan siap diperiksa ruang lingkupnya.',
      'order',
      v_order.id,
      '/admin/pengerjaan/' || v_order.id::text,
      NULL
    );
  ELSE
    v_new_order := 'waiting_assignment';
    UPDATE public.orders SET status = 'waiting_assignment', paid_at = now() WHERE id = v_order.id;
    INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
    VALUES ('assign_operator', 'order', v_order.id, 'Tugaskan operator untuk ' || v_order.order_number,
            'Order jasa sudah lunas dan menunggu penugasan operator.', 'high')
    ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'order.paid',
      'Pembayaran diterima',
      'Order ' || v_order.order_number || ' menunggu penugasan operator.',
      'order',
      v_order.id,
      '/dashboard/pesanan/' || v_order.id::text,
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
    );

    PERFORM public.notify_role_staff(
      'orders.update',
      'admin.order_paid',
      'Pesanan jasa menunggu penugasan',
      'Order ' || v_order.order_number || ' sudah lunas dan menunggu penugasan operator.',
      'order',
      v_order.id,
      '/admin/pengerjaan/' || v_order.id::text,
      NULL
    );
  END IF;

  INSERT INTO public.order_status_histories (order_id, from_status, to_status, changed_by, note)
  VALUES (v_order.id, v_order.status, v_new_order, v_order.user_id, 'Pembayaran gateway terverifikasi.');

  RETURN jsonb_build_object(
    'payment_status', 'paid',
    'order_status', v_new_order,
    'stock_missing', v_missing,
    'already_settled', false
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.settle_gateway_payment(uuid, text, text, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_gateway_payment(uuid, text, text, bigint, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 10. Guard Anti Pencairan Prematur pada `credit_seller_earnings` (Escrow DP)
--     & Guard Anti Over-Refund pada `resolve_service_complaint`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.credit_seller_earnings(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  o public.orders;
  r record;
  v_key text;
  v_count int := 0;
  v_total bigint := 0;
  v_fee_bps bigint := 0;
  v_commission_base bigint;
  v_commission bigint;
  v_fee bigint;
  v_reseller_cost bigint;
  v_reseller_spread bigint;
  v_pending_supplier boolean := false;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  -- Guard DP/Termin: jangan pernah lepas escrow ke seller jika masih ada termin belum lunas!
  IF EXISTS (
    SELECT 1 FROM public.order_payment_stages
     WHERE order_id = o.id AND status <> 'paid'
  ) THEN
    RAISE EXCEPTION 'UNPAID_STAGES_EXIST';
  END IF;

  IF o.order_type = 'digital_product' THEN
    IF NOT EXISTS (SELECT 1 FROM public.digital_order_receipts WHERE order_id = o.id) THEN
      IF o.status = 'completed' AND EXISTS (SELECT 1 FROM public.seller_ledger
        WHERE order_id = o.id AND direction = 'credit' AND source_type = 'sale') THEN
        RETURN jsonb_build_object('status', 'already_credited', 'legacy', true);
      END IF;
      RAISE EXCEPTION 'RECEIPT_REQUIRED';
    END IF;
    IF o.status <> 'completed' OR NOT EXISTS (SELECT 1 FROM public.digital_order_receipts
      WHERE order_id = o.id AND status = 'accepted' AND accepted_by = o.user_id AND accepted_at IS NOT NULL)
      THEN RAISE EXCEPTION 'RECEIPT_REQUIRED'; END IF;
    v_fee_bps := LEAST(GREATEST(public.setting_int('marketplace_digital_fee_bps', 0), 0), 5000);
  ELSIF o.order_type = 'marketplace_service' THEN
    IF NOT EXISTS (SELECT 1 FROM public.marketplace_service_orders
      WHERE order_id = o.id AND accepted_delivery_id IS NOT NULL AND accepted_at IS NOT NULL
        AND work_state = 'accepted' AND complaint_open = false)
      THEN RAISE EXCEPTION 'ACCEPTANCE_REQUIRED'; END IF;
    v_fee_bps := LEAST(GREATEST(public.setting_int('marketplace_service_fee_bps', 0), 0), 5000);
  ELSIF o.status NOT IN ('paid', 'completed') THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.payments WHERE order_id = o.id AND status = 'paid')
    THEN RAISE EXCEPTION 'NO_PAID_PAYMENT'; END IF;
  IF EXISTS (SELECT 1 FROM public.refunds WHERE order_id = o.id
    AND status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing'))
    THEN RAISE EXCEPTION 'REFUND_ACTIVE'; END IF;

  FOR r IN
    SELECT oi.store_id, SUM(oi.total)::bigint AS gross
      FROM public.order_items oi
      JOIN public.stores st ON st.id = oi.store_id
     WHERE oi.order_id = o.id
       AND oi.store_id IS NOT NULL
       AND COALESCE(st.is_platform, false) = false
     GROUP BY oi.store_id
  LOOP
    IF r.gross <= 0 THEN CONTINUE; END IF;

    IF EXISTS (
      SELECT 1 FROM lhie_private.jobs j
        JOIN public.order_items oi ON oi.id = j.order_item_id
       WHERE j.order_id = o.id AND oi.store_id = r.store_id
         AND j.reseller_cost_idr IS NOT NULL AND j.state <> 'ready'
    ) THEN
      v_pending_supplier := true;
      CONTINUE;
    END IF;

    SELECT COALESCE(SUM(LEAST(oi.total, j.reseller_cost_idr)), 0)::bigint,
           COALESCE(SUM(GREATEST(0, LEAST(oi.total, j.reseller_cost_idr) - COALESCE(j.approved_amount, LEAST(oi.total, j.reseller_cost_idr)))), 0)::bigint
      INTO v_reseller_cost, v_reseller_spread
      FROM lhie_private.jobs j
      JOIN public.order_items oi ON oi.id = j.order_item_id
     WHERE j.order_id = o.id AND oi.store_id = r.store_id AND j.reseller_cost_idr IS NOT NULL;

    IF v_reseller_spread > 0 THEN
      INSERT INTO public.platform_revenue_ledger
        (source_type, source_id, order_id, store_id, amount, reference, note, idempotency_key)
      VALUES
        ('reseller_spread', o.id, o.id, r.store_id, v_reseller_spread,
         o.order_number, 'Selisih modal reseller Lhie ' || o.order_number,
         'rev:reseller_spread:' || o.id::text)
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    v_commission_base := GREATEST(r.gross - v_reseller_cost, 0);
    v_commission := CASE
      WHEN v_commission_base <= 1 THEN 0
      ELSE LEAST((v_commission_base * v_fee_bps) / 10000, v_commission_base - 1)
    END;
    v_fee := LEAST(v_commission + v_reseller_cost, r.gross);
    IF r.gross - v_fee <= 0 THEN CONTINUE; END IF;

    v_key := 'sale:' || o.id::text || ':' || r.store_id::text;
    INSERT INTO public.seller_ledger
      (store_id, direction, amount, gross_amount, platform_fee, source_type, order_id, reference, note, idempotency_key)
    VALUES (r.store_id, 'credit', r.gross - v_fee, r.gross, v_fee, 'sale', o.id, 'ORDER:' || o.id::text,
      CASE
        WHEN v_reseller_cost > 0 THEN 'Profit penjualan produk reseller otomatis dilepas'
        WHEN v_fee > 0 THEN 'Pendapatan penjualan dilepas (komisi platform dipotong)'
        ELSE 'Pendapatan penjualan dilepas'
      END, v_key)
    ON CONFLICT (idempotency_key) DO NOTHING;

    IF FOUND THEN
      v_count := v_count + 1;
      v_total := v_total + r.gross - v_fee;
      IF v_commission > 0 AND o.order_type = 'marketplace_service' THEN
        INSERT INTO public.platform_revenue_ledger
          (source_type, source_id, order_id, store_id, amount, reference, note, idempotency_key)
        VALUES
          ('service_commission', o.id, o.id, r.store_id, v_commission,
           o.order_number, 'Komisi layanan jasa ' || o.order_number,
           'rev:service_commission:' || o.id::text || ':' || r.store_id::text)
        ON CONFLICT (idempotency_key) DO NOTHING;
      ELSIF v_commission > 0 THEN
        INSERT INTO public.platform_revenue_ledger
          (source_type, source_id, order_id, store_id, amount, reference, note, idempotency_key)
        VALUES
          ('digital_commission', o.id, o.id, r.store_id, v_commission,
           o.order_number, 'Komisi produk digital ' || o.order_number,
           'rev:digital_commission:' || o.id::text || ':' || r.store_id::text)
        ON CONFLICT (idempotency_key) DO NOTHING;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'status', CASE WHEN v_pending_supplier THEN 'pending_supplier' ELSE 'credited' END,
    'credited_stores', v_count,
    'total_credited', v_total
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.credit_seller_earnings(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_seller_earnings(uuid) TO service_role;

-- Perbarui `resolve_service_complaint`: hitung batas maksimal refund berdasarkan total dana
-- yang benar-benar sudah lunas (anti over-refund saat baru bayar DP 50%) dan dukung state DP.
CREATE OR REPLACE FUNCTION public.resolve_service_complaint(
  _order_id uuid,
  _decision text,
  _reason text,
  _refund_amount bigint DEFAULT NULL::bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_order public.orders%ROWTYPE;
  v_mso public.marketplace_service_orders%ROWTYPE;
  v_seller_owner uuid;
  v_pay record;
  v_paid_gateway_sum bigint := 0;
  v_refund_id uuid;
  v_work text;
  v_amount bigint;
  v_max_refundable bigint;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF _decision IS NULL OR _decision NOT IN ('resume', 'refund', 'partial_refund') THEN
    RAISE EXCEPTION 'INVALID_DECISION';
  END IF;
  IF _decision = 'partial_refund' AND NOT public.setting_bool('marketplace_partial_refund', false) THEN
    RAISE EXCEPTION 'PARTIAL_REFUND_DISABLED';
  END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 5 THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  IF _decision = 'resume' THEN
    IF NOT public.has_permission(v_user, 'orders.update') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  ELSE
    IF NOT public.has_permission(v_user, 'refunds.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR v_order.order_type <> 'marketplace_service' THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_order.user_id = v_user THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;

  SELECT * INTO v_mso FROM public.marketplace_service_orders WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF NOT v_mso.complaint_open THEN RAISE EXCEPTION 'NO_COMPLAINT'; END IF;
  IF v_mso.accepted_delivery_id IS NOT NULL THEN RAISE EXCEPTION 'ALREADY_ACCEPTED'; END IF;

  IF v_mso.store_id IS NOT NULL THEN
    SELECT owner_id INTO v_seller_owner FROM public.stores WHERE id = v_mso.store_id;
    IF v_seller_owner = v_user THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;
    PERFORM pg_advisory_xact_lock(710006, hashtext(v_mso.store_id::text));
  END IF;

  IF _decision = 'resume' THEN
    IF v_order.status NOT IN ('paid', 'awaiting_payment') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    v_work := v_mso.prior_work_state;
    IF v_work IS NULL OR v_work NOT IN (
      'awaiting_requirements', 'in_progress', 'preview_delivered',
      'awaiting_final_payment', 'delivered', 'final_delivered', 'revision_requested'
    ) THEN
      v_work := 'in_progress';
    END IF;

    UPDATE public.marketplace_service_orders
       SET complaint_open = false,
           work_state = v_work,
           updated_at = now()
     WHERE order_id = _order_id;

    INSERT INTO public.marketplace_service_events(order_id, event_type, actor_id, actor_role, payload)
    VALUES (
      _order_id,
      'complaint_resumed',
      v_user,
      'admin',
      jsonb_build_object('reason', btrim(_reason), 'work_state', v_work)
    );

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'service.complaint_resumed',
      'Komplain ditindaklanjuti',
      'Komplain pesanan ' || v_order.order_number || ' ditinjau admin. Pekerjaan dilanjutkan sesuai kesepakatan.',
      'order',
      _order_id,
      '/dashboard/pesanan/' || _order_id::text,
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || _order_id::text)
    );

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    SELECT
      s.owner_id,
      'seller.complaint_resumed',
      'Komplain selesai, lanjutkan pengerjaan',
      'Admin memutuskan pesanan jasa ' || v_order.order_number || ' dilanjutkan. Tenggat disesuaikan otomatis.',
      'order',
      _order_id,
      '/seller/jasa-pesanan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/jasa-pesanan')
    FROM public.stores s WHERE s.id = v_mso.store_id;
  ELSE
    IF v_order.status NOT IN ('paid', 'awaiting_payment') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    IF EXISTS (
      SELECT 1 FROM public.refunds
       WHERE order_id = _order_id
         AND status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing')
    ) THEN
      RAISE EXCEPTION 'REFUND_ACTIVE';
    END IF;

    SELECT * INTO v_pay
      FROM public.payments
     WHERE order_id = _order_id AND status = 'paid'
     ORDER BY paid_at DESC
     LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'NO_PAID_PAYMENT'; END IF;

    -- Jumlahkan seluruh payment berstatus paid (mendukung DP saja maupun DP + Pelunasan)
    SELECT COALESCE(SUM(paid_amount), 0)::bigint INTO v_paid_gateway_sum
      FROM public.payments
     WHERE order_id = _order_id AND status = 'paid';

    v_max_refundable := LEAST(
      v_order.total,
      GREATEST(v_paid_gateway_sum + COALESCE(v_order.credit_used, 0), 0)
    );
    v_amount := CASE
      WHEN _decision = 'partial_refund' THEN COALESCE(_refund_amount, 0)
      ELSE v_max_refundable
    END;
    IF v_amount < 1 OR v_amount > v_max_refundable THEN
      RAISE EXCEPTION 'INVALID_REFUND_AMOUNT';
    END IF;

    INSERT INTO public.refunds(
      order_id, payment_id, customer_id, amount, reason, status, reviewed_by, reviewed_at, decision_note
    )
    VALUES (
      _order_id,
      v_pay.id,
      v_order.user_id,
      v_amount,
      'Keputusan admin atas komplain: ' || btrim(_reason),
      'approved',
      v_user,
      now(),
      btrim(_reason)
    )
    RETURNING id INTO v_refund_id;

    UPDATE public.orders SET status = 'refund_processing' WHERE id = _order_id;
    UPDATE public.marketplace_service_orders
       SET complaint_open = false,
           work_state = 'refunded',
           updated_at = now()
     WHERE order_id = _order_id;
    UPDATE public.order_payment_stages
       SET status = CASE WHEN status = 'paid' THEN 'refunded' ELSE 'cancelled' END,
           updated_at = now()
     WHERE order_id = _order_id;

    INSERT INTO public.marketplace_service_events(order_id, event_type, actor_id, actor_role, payload)
    VALUES (
      _order_id,
      'complaint_refunded',
      v_user,
      'admin',
      jsonb_build_object('reason', btrim(_reason), 'decision', _decision, 'refund_id', v_refund_id, 'amount', v_amount)
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'decision', _decision, 'refund_id', v_refund_id, 'refund_amount', v_amount);
END;
$function$;

REVOKE ALL ON FUNCTION public.resolve_service_complaint(uuid, text, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_service_complaint(uuid, text, text, bigint) TO authenticated, service_role;
