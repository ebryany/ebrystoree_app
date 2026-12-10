-- ============================================================================
-- OWNER USER MANAGEMENT: RESELLER PRODUK DIGITAL + RESELLER DIGIFLAZZ +
--                        ADJUST SALDO (LEDGER-ONLY) + TAB RESELLER DIGIFLAZZ
--
-- Prinsip keamanan & kepatuhan Baseline 1/2:
-- 1. Zero-touch pada RPC/tabel Baseline 1 & 2 (`admin.functions.ts`,
--    `credit_seller_earnings`, `request_withdrawal`, `create_digital_order`).
-- 2. Tabel baru diisolasi di skema privat (`digiflazz_private.resellers`,
--    `lhie_private.user_reseller_access`) dengan RLS aktif dan REVOKE ALL
--    dari PUBLIC, anon, authenticated.
-- 3. Mutasi edit user (reseller 2 opsi) & edit saldo fail-closed eksklusif
--    `public.is_super_admin(_actor_id)` (owner), wajib alasan >= 5 karakter,
--    idempoten, ber-advisory lock, dan tercatat penuh di `public.audit_logs`.
-- 4. Edit saldo strictly append-only ke `public.credit_ledger` (`adjustment`),
--    menolak saldo negatif (`INSUFFICIENT_BALANCE`), dan membatasi nominal
--    maksimal Rp100.000.000 per penyesuaian.
-- 5. Harga reseller Digiflazz di `/terasppob` dihitung ketat di server/DB dan
--    selalu dijaga >= modal Digiflazz (`cat.price_idr`) agar owner tidak rugi.
-- ============================================================================

-- 1. Tabel Reseller Produk Digiflazz (terisolasi di `digiflazz_private`)
CREATE TABLE IF NOT EXISTS digiflazz_private.resellers (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  tier text NOT NULL DEFAULT 'bronze'
    CHECK (tier IN ('bronze', 'silver', 'gold', 'vip', 'custom')),
  discount_mode text NOT NULL DEFAULT 'fixed'
    CHECK (discount_mode IN ('fixed', 'percent', 'at_cost_plus')),
  discount_value bigint NOT NULL DEFAULT 0
    CHECK (discount_value >= 0 AND discount_value <= 10000000),
  daily_limit_idr bigint NOT NULL DEFAULT 0
    CHECK (daily_limit_idr >= 0 AND daily_limit_idr <= 10000000000),
  note text NOT NULL DEFAULT '',
  enabled_at timestamptz,
  enabled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_digiflazz_resellers_enabled_updated
  ON digiflazz_private.resellers (enabled, updated_at DESC)
  WHERE enabled = true;

CREATE INDEX IF NOT EXISTS idx_digiflazz_resellers_tier
  ON digiflazz_private.resellers (tier, enabled);

ALTER TABLE digiflazz_private.resellers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE digiflazz_private.resellers FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE digiflazz_private.resellers TO service_role;

-- 2. Tabel Akses Reseller Produk Digital tingkat user (sinkron dengan `stores.reseller_enabled`)
CREATE TABLE IF NOT EXISTS lhie_private.user_reseller_access (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  note text NOT NULL DEFAULT '',
  enabled_at timestamptz,
  enabled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lhie_user_reseller_access_enabled
  ON lhie_private.user_reseller_access (enabled, updated_at DESC)
  WHERE enabled = true;

ALTER TABLE lhie_private.user_reseller_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE lhie_private.user_reseller_access FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE lhie_private.user_reseller_access TO service_role;

-- 3. Kalkulator harga reseller Digiflazz (anti-rugi: selalu >= modal, <= retail)
CREATE OR REPLACE FUNCTION digiflazz_private.compute_reseller_price(
  _retail_price_idr bigint,
  _cost_idr bigint,
  _discount_mode text,
  _discount_value bigint
)
RETURNS bigint
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_retail bigint := GREATEST(COALESCE(_retail_price_idr, 0), 0);
  v_cost bigint := GREATEST(COALESCE(_cost_idr, 0), 0);
  v_floor bigint := LEAST(v_retail, v_cost);
  v_val bigint := GREATEST(COALESCE(_discount_value, 0), 0);
  v_candidate bigint;
BEGIN
  IF v_retail <= 0 THEN
    RETURN 0;
  END IF;

  IF _discount_mode = 'fixed' THEN
    v_candidate := v_retail - v_val;
  ELSIF _discount_mode = 'percent' THEN
    v_candidate := v_retail - floor((v_retail::numeric * LEAST(v_val, 100)::numeric) / 100.0)::bigint;
  ELSIF _discount_mode = 'at_cost_plus' THEN
    v_candidate := v_cost + v_val;
  ELSE
    v_candidate := v_retail;
  END IF;

  RETURN LEAST(v_retail, GREATEST(v_floor, v_candidate));
END;
$$;
REVOKE ALL ON FUNCTION digiflazz_private.compute_reseller_price(bigint, bigint, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION digiflazz_private.compute_reseller_price(bigint, bigint, text, bigint) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 1: Enrich data daftar `/admin/pengguna` (saldo, toko, 2 opsi reseller, stats PPOB)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_users_enrichment(
  _actor_id uuid,
  _user_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ids uuid[];
  v_rows jsonb;
BEGIN
  IF _actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED';
  END IF;
  IF NOT (
    public.is_super_admin(_actor_id)
    OR public.has_permission(_actor_id, 'users.view')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_ids := COALESCE(_user_ids, ARRAY[]::uuid[]);
  IF array_length(v_ids, 1) IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  WITH target_users AS (
    SELECT DISTINCT unnest(v_ids) AS user_id
  ),
  balances AS (
    SELECT
      cl.user_id,
      COALESCE(SUM(CASE WHEN cl.direction = 'credit' THEN cl.amount ELSE -cl.amount END), 0)::bigint AS balance_idr
    FROM public.credit_ledger cl
    JOIN target_users tu ON tu.user_id = cl.user_id
    GROUP BY cl.user_id
  ),
  latest_store AS (
    SELECT DISTINCT ON (s.owner_id)
      s.owner_id AS user_id,
      s.id AS store_id,
      s.name AS store_name,
      s.status AS store_status,
      s.reseller_enabled AS store_reseller_enabled,
      s.reseller_enabled_at AS store_reseller_enabled_at
    FROM public.stores s
    JOIN target_users tu ON tu.user_id = s.owner_id
    WHERE COALESCE(s.is_platform, false) = false
    ORDER BY s.owner_id, (s.status = 'active') DESC, s.created_at DESC
  ),
  ppob_stats AS (
    SELECT
      o.user_id,
      COUNT(*)::integer AS ppob_orders_count,
      COUNT(*) FILTER (WHERE j.state = 'succeeded')::integer AS ppob_succeeded_count,
      COALESCE(SUM(j.selling_price_idr) FILTER (WHERE j.state = 'succeeded'), 0)::bigint AS ppob_spend_idr
    FROM digiflazz_private.jobs j
    JOIN public.orders o ON o.id = j.order_id
    JOIN target_users tu ON tu.user_id = o.user_id
    GROUP BY o.user_id
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'user_id', tu.user_id,
      'balance_idr', COALESCE(b.balance_idr, 0)::text,
      'store_id', ls.store_id,
      'store_name', ls.store_name,
      'store_status', ls.store_status,
      'store_reseller_enabled', COALESCE(ls.store_reseller_enabled, false),
      'digital_reseller_enabled', (COALESCE(ura.enabled, false) OR COALESCE(ls.store_reseller_enabled, false)),
      'digital_reseller_note', COALESCE(ura.note, ''),
      'digital_reseller_enabled_at', COALESCE(ura.enabled_at, ls.store_reseller_enabled_at),
      'digiflazz_reseller_enabled', COALESCE(dr.enabled, false),
      'digiflazz_tier', COALESCE(dr.tier, 'bronze'),
      'digiflazz_discount_mode', COALESCE(dr.discount_mode, 'fixed'),
      'digiflazz_discount_value', COALESCE(dr.discount_value, 0)::text,
      'digiflazz_daily_limit_idr', COALESCE(dr.daily_limit_idr, 0)::text,
      'digiflazz_note', COALESCE(dr.note, ''),
      'digiflazz_enabled_at', dr.enabled_at,
      'ppob_orders_count', COALESCE(ps.ppob_orders_count, 0),
      'ppob_succeeded_count', COALESCE(ps.ppob_succeeded_count, 0),
      'ppob_spend_idr', COALESCE(ps.ppob_spend_idr, 0)::text
    )
  ), '[]'::jsonb)
  INTO v_rows
  FROM target_users tu
  LEFT JOIN balances b ON b.user_id = tu.user_id
  LEFT JOIN latest_store ls ON ls.user_id = tu.user_id
  LEFT JOIN lhie_private.user_reseller_access ura ON ura.user_id = tu.user_id
  LEFT JOIN digiflazz_private.resellers dr ON dr.user_id = tu.user_id
  LEFT JOIN ppob_stats ps ON ps.user_id = tu.user_id;

  RETURN v_rows;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_users_enrichment(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_users_enrichment(uuid, uuid[]) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 2: Edit Pengguna oleh Owner (profil + 2 opsi Reseller: Digital & Digiflazz)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_owner_update_user(
  _actor_id uuid,
  _target_user_id uuid,
  _full_name text DEFAULT NULL,
  _phone text DEFAULT NULL,
  _digital_reseller_enabled boolean DEFAULT NULL,
  _digital_reseller_note text DEFAULT NULL,
  _digiflazz_reseller_enabled boolean DEFAULT NULL,
  _digiflazz_tier text DEFAULT NULL,
  _digiflazz_discount_mode text DEFAULT NULL,
  _digiflazz_discount_value bigint DEFAULT NULL,
  _digiflazz_daily_limit_idr bigint DEFAULT NULL,
  _digiflazz_note text DEFAULT NULL,
  _reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_store public.stores%ROWTYPE;
  v_has_active_store boolean := false;
  v_old_digital boolean := false;
  v_old_df digiflazz_private.resellers%ROWTYPE;
  v_had_df boolean := false;
  v_clean_reason text := btrim(COALESCE(_reason, ''));
  v_next_name text;
  v_next_phone text;
  v_next_tier text;
  v_next_mode text;
  v_next_val bigint;
  v_next_limit bigint;
  v_next_df_note text;
  v_next_dig_note text;
  v_synced_store boolean := false;
BEGIN
  IF _actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED';
  END IF;
  IF NOT public.is_super_admin(_actor_id) THEN
    RAISE EXCEPTION 'OWNER_ONLY';
  END IF;
  IF _target_user_id IS NULL THEN
    RAISE EXCEPTION 'USER_NOT_FOUND';
  END IF;
  IF length(v_clean_reason) < 5 OR length(v_clean_reason) > 300 THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = _target_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'USER_NOT_FOUND';
  END IF;

  -- Ambil toko seller aktif non-platform jika ada
  SELECT * INTO v_store
  FROM public.stores
  WHERE owner_id = _target_user_id
    AND status = 'active'
    AND COALESCE(is_platform, false) = false
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;
  v_has_active_store := FOUND;

  SELECT COALESCE(enabled, false) INTO v_old_digital
  FROM lhie_private.user_reseller_access
  WHERE user_id = _target_user_id;
  v_old_digital := COALESCE(v_old_digital, false) OR (v_has_active_store AND COALESCE(v_store.reseller_enabled, false));

  SELECT * INTO v_old_df
  FROM digiflazz_private.resellers
  WHERE user_id = _target_user_id
  FOR UPDATE;
  v_had_df := FOUND;

  -- 1. Update profil dasar (opsional)
  v_next_name := CASE
    WHEN _full_name IS NULL THEN v_profile.full_name
    ELSE NULLIF(left(btrim(_full_name), 120), '')
  END;
  v_next_phone := CASE
    WHEN _phone IS NULL THEN v_profile.phone
    ELSE NULLIF(left(btrim(_phone), 32), '')
  END;

  IF v_next_name IS DISTINCT FROM v_profile.full_name OR v_next_phone IS DISTINCT FROM v_profile.phone THEN
    UPDATE public.profiles
    SET
      full_name = v_next_name,
      phone = v_next_phone,
      updated_at = now()
    WHERE id = _target_user_id;
  END IF;

  -- 2. Opsi 1: Reseller Produk Digital
  IF _digital_reseller_enabled IS NOT NULL THEN
    v_next_dig_note := left(btrim(COALESCE(_digital_reseller_note, '')), 300);

    INSERT INTO lhie_private.user_reseller_access (
      user_id, enabled, note, enabled_at, enabled_by, updated_by, updated_at
    )
    VALUES (
      _target_user_id,
      _digital_reseller_enabled,
      v_next_dig_note,
      CASE WHEN _digital_reseller_enabled THEN now() ELSE NULL END,
      CASE WHEN _digital_reseller_enabled THEN _actor_id ELSE NULL END,
      _actor_id,
      now()
    )
    ON CONFLICT (user_id) DO UPDATE SET
      enabled = EXCLUDED.enabled,
      note = CASE WHEN _digital_reseller_note IS NOT NULL THEN EXCLUDED.note ELSE lhie_private.user_reseller_access.note END,
      enabled_at = CASE
        WHEN EXCLUDED.enabled THEN COALESCE(lhie_private.user_reseller_access.enabled_at, now())
        ELSE lhie_private.user_reseller_access.enabled_at
      END,
      enabled_by = CASE
        WHEN EXCLUDED.enabled THEN COALESCE(lhie_private.user_reseller_access.enabled_by, _actor_id)
        ELSE lhie_private.user_reseller_access.enabled_by
      END,
      updated_by = _actor_id,
      updated_at = now();

    -- Sinkronkan langsung ke toko seller aktif bila pengguna sudah memiliki toko
    IF v_has_active_store AND v_store.reseller_enabled IS DISTINCT FROM _digital_reseller_enabled THEN
      PERFORM set_config('ebry.reseller_write', 'on', true);
      UPDATE public.stores
      SET
        reseller_enabled = _digital_reseller_enabled,
        reseller_enabled_at = CASE WHEN _digital_reseller_enabled THEN COALESCE(reseller_enabled_at, now()) ELSE reseller_enabled_at END,
        reseller_enabled_by = CASE WHEN _digital_reseller_enabled THEN COALESCE(reseller_enabled_by, _actor_id) ELSE reseller_enabled_by END
      WHERE id = v_store.id;
      PERFORM set_config('ebry.reseller_write', 'off', true);
      v_synced_store := true;
    END IF;

    IF v_old_digital IS DISTINCT FROM _digital_reseller_enabled THEN
      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      VALUES (
        _target_user_id,
        CASE WHEN _digital_reseller_enabled THEN 'seller.reseller_enabled' ELSE 'seller.reseller_disabled' END,
        CASE WHEN _digital_reseller_enabled THEN 'Status Reseller Produk Digital aktif' ELSE 'Status Reseller Produk Digital dinonaktifkan' END,
        CASE WHEN _digital_reseller_enabled
          THEN 'Akun Anda kini terdaftar sebagai Reseller Produk Digital Ebrystore.'
          ELSE 'Akses Reseller Produk Digital akun Anda telah dinonaktifkan oleh owner.'
        END,
        'user',
        _target_user_id,
        CASE WHEN v_has_active_store THEN '/seller/produk' ELSE '/dashboard' END,
        jsonb_build_object(
          'recipient_role', CASE WHEN v_has_active_store THEN 'seller' ELSE 'buyer' END,
          'target_url', CASE WHEN v_has_active_store THEN '/seller/produk' ELSE '/dashboard' END
        )
      );
    END IF;
  END IF;

  -- 3. Opsi 2: Reseller Produk Digiflazz (PPOB)
  IF _digiflazz_reseller_enabled IS NOT NULL THEN
    v_next_tier := COALESCE(NULLIF(lower(btrim(COALESCE(_digiflazz_tier, ''))), ''), CASE WHEN v_had_df THEN v_old_df.tier ELSE 'bronze' END);
    v_next_mode := COALESCE(NULLIF(lower(btrim(COALESCE(_digiflazz_discount_mode, ''))), ''), CASE WHEN v_had_df THEN v_old_df.discount_mode ELSE 'fixed' END);
    v_next_val := COALESCE(_digiflazz_discount_value, CASE WHEN v_had_df THEN v_old_df.discount_value ELSE 0 END);
    v_next_limit := COALESCE(_digiflazz_daily_limit_idr, CASE WHEN v_had_df THEN v_old_df.daily_limit_idr ELSE 0 END);
    v_next_df_note := CASE
      WHEN _digiflazz_note IS NOT NULL THEN left(btrim(_digiflazz_note), 300)
      WHEN v_had_df THEN v_old_df.note
      ELSE ''
    END;

    IF v_next_tier NOT IN ('bronze', 'silver', 'gold', 'vip', 'custom') THEN
      RAISE EXCEPTION 'INVALID_RESELLER_TIER';
    END IF;
    IF v_next_mode NOT IN ('fixed', 'percent', 'at_cost_plus') THEN
      RAISE EXCEPTION 'INVALID_DISCOUNT_MODE';
    END IF;
    IF v_next_val < 0 OR v_next_val > 10000000 OR (v_next_mode = 'percent' AND v_next_val > 100) THEN
      RAISE EXCEPTION 'INVALID_DISCOUNT_VALUE';
    END IF;
    IF v_next_limit < 0 OR v_next_limit > 10000000000 THEN
      RAISE EXCEPTION 'INVALID_DAILY_LIMIT';
    END IF;

    INSERT INTO digiflazz_private.resellers (
      user_id, enabled, tier, discount_mode, discount_value, daily_limit_idr, note,
      enabled_at, enabled_by, updated_by, updated_at
    )
    VALUES (
      _target_user_id,
      _digiflazz_reseller_enabled,
      v_next_tier,
      v_next_mode,
      v_next_val,
      v_next_limit,
      v_next_df_note,
      CASE WHEN _digiflazz_reseller_enabled THEN now() ELSE NULL END,
      CASE WHEN _digiflazz_reseller_enabled THEN _actor_id ELSE NULL END,
      _actor_id,
      now()
    )
    ON CONFLICT (user_id) DO UPDATE SET
      enabled = EXCLUDED.enabled,
      tier = EXCLUDED.tier,
      discount_mode = EXCLUDED.discount_mode,
      discount_value = EXCLUDED.discount_value,
      daily_limit_idr = EXCLUDED.daily_limit_idr,
      note = EXCLUDED.note,
      enabled_at = CASE
        WHEN EXCLUDED.enabled THEN COALESCE(digiflazz_private.resellers.enabled_at, now())
        ELSE digiflazz_private.resellers.enabled_at
      END,
      enabled_by = CASE
        WHEN EXCLUDED.enabled THEN COALESCE(digiflazz_private.resellers.enabled_by, _actor_id)
        ELSE digiflazz_private.resellers.enabled_by
      END,
      updated_by = _actor_id,
      updated_at = now();

    IF (NOT v_had_df AND _digiflazz_reseller_enabled)
       OR (v_had_df AND v_old_df.enabled IS DISTINCT FROM _digiflazz_reseller_enabled)
    THEN
      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      VALUES (
        _target_user_id,
        'system',
        CASE WHEN _digiflazz_reseller_enabled
          THEN 'Status Reseller TerasPPOB Digiflazz aktif'
          ELSE 'Status Reseller TerasPPOB Digiflazz dinonaktifkan'
        END,
        CASE WHEN _digiflazz_reseller_enabled
          THEN 'Akun Anda kini mendapat harga khusus Reseller Digiflazz (Tier ' || upper(v_next_tier) || ') saat bertransaksi di /terasppob.'
          ELSE 'Akses harga khusus Reseller Digiflazz akun Anda telah dinonaktifkan oleh owner.'
        END,
        'user',
        _target_user_id,
        '/terasppob',
        jsonb_build_object('recipient_role', 'buyer', 'target_url', '/terasppob')
      );
    END IF;
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity_type, entity_id, before_json, after_json, reason
  )
  VALUES (
    _actor_id,
    'super_admin',
    'admin.user.owner_update',
    'user',
    _target_user_id,
    jsonb_build_object(
      'full_name', v_profile.full_name,
      'phone', v_profile.phone,
      'digital_reseller_enabled', v_old_digital,
      'digiflazz_reseller_enabled', CASE WHEN v_had_df THEN v_old_df.enabled ELSE false END,
      'digiflazz_tier', CASE WHEN v_had_df THEN v_old_df.tier ELSE NULL END,
      'digiflazz_discount_mode', CASE WHEN v_had_df THEN v_old_df.discount_mode ELSE NULL END,
      'digiflazz_discount_value', CASE WHEN v_had_df THEN v_old_df.discount_value ELSE NULL END,
      'digiflazz_daily_limit_idr', CASE WHEN v_had_df THEN v_old_df.daily_limit_idr ELSE NULL END
    ),
    jsonb_build_object(
      'full_name', v_next_name,
      'phone', v_next_phone,
      'digital_reseller_enabled', COALESCE(_digital_reseller_enabled, v_old_digital),
      'synced_active_store', v_synced_store,
      'digiflazz_reseller_enabled', COALESCE(_digiflazz_reseller_enabled, CASE WHEN v_had_df THEN v_old_df.enabled ELSE false END),
      'digiflazz_tier', v_next_tier,
      'digiflazz_discount_mode', v_next_mode,
      'digiflazz_discount_value', v_next_val,
      'digiflazz_daily_limit_idr', v_next_limit
    ),
    v_clean_reason
  );

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', _target_user_id,
    'synced_active_store', v_synced_store
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_owner_update_user(uuid, uuid, text, text, boolean, text, boolean, text, text, bigint, bigint, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_owner_update_user(uuid, uuid, text, text, boolean, text, boolean, text, text, bigint, bigint, text, text) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 3: Edit Saldo Pengguna oleh Owner (Strict Ledger-Only, Idempoten, Fail-Closed)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_owner_adjust_user_balance(
  _actor_id uuid,
  _target_user_id uuid,
  _mode text,
  _amount bigint,
  _reason text,
  _idempotency_key text,
  _notify_user boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean_reason text := btrim(COALESCE(_reason, ''));
  v_clean_idem text := btrim(COALESCE(_idempotency_key, ''));
  v_ledger_key text;
  v_before bigint;
  v_after bigint;
  v_direction text;
  v_delta bigint;
  v_existing public.credit_ledger%ROWTYPE;
BEGIN
  IF _actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED';
  END IF;
  IF NOT public.is_super_admin(_actor_id) THEN
    RAISE EXCEPTION 'OWNER_ONLY';
  END IF;
  IF _target_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _target_user_id) THEN
    RAISE EXCEPTION 'USER_NOT_FOUND';
  END IF;
  IF _mode NOT IN ('credit', 'debit', 'set_exact') THEN
    RAISE EXCEPTION 'INVALID_ADJUSTMENT_MODE';
  END IF;
  IF _amount IS NULL OR _amount < 0 OR _amount > 100000000 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT';
  END IF;
  IF _mode IN ('credit', 'debit') AND _amount <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT';
  END IF;
  IF length(v_clean_reason) < 5 OR length(v_clean_reason) > 300 THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;
  IF length(v_clean_idem) < 8 OR length(v_clean_idem) > 80 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY';
  END IF;

  -- Serialisasi mutasi saldo per target user (anti race condition / double-submit)
  PERFORM pg_advisory_xact_lock(720055, hashtext(_target_user_id::text));

  v_ledger_key := 'admin_bal:' || v_clean_idem;
  SELECT * INTO v_existing
  FROM public.credit_ledger
  WHERE idempotency_key = v_ledger_key
  LIMIT 1;
  IF FOUND THEN
    SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::bigint
    INTO v_after
    FROM public.credit_ledger
    WHERE user_id = _target_user_id;

    RETURN jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'balance_after_idr', v_after::text
    );
  END IF;

  SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::bigint
  INTO v_before
  FROM public.credit_ledger
  WHERE user_id = _target_user_id;

  IF _mode = 'credit' THEN
    v_direction := 'credit';
    v_delta := _amount;
    v_after := v_before + v_delta;
  ELSIF _mode = 'debit' THEN
    IF _amount > v_before THEN
      RAISE EXCEPTION 'INSUFFICIENT_BALANCE';
    END IF;
    v_direction := 'debit';
    v_delta := _amount;
    v_after := v_before - v_delta;
  ELSE
    -- set_exact
    IF _amount = v_before THEN
      RETURN jsonb_build_object(
        'ok', true,
        'unchanged', true,
        'balance_before_idr', v_before::text,
        'balance_after_idr', v_before::text
      );
    ELSIF _amount > v_before THEN
      v_direction := 'credit';
      v_delta := _amount - v_before;
      v_after := _amount;
    ELSE
      v_direction := 'debit';
      v_delta := v_before - _amount;
      v_after := _amount;
    END IF;
    IF v_delta > 100000000 THEN
      RAISE EXCEPTION 'ADJUSTMENT_LIMIT_EXCEEDED';
    END IF;
  END IF;

  INSERT INTO public.credit_ledger (
    user_id, direction, amount, source_type, reference, note, created_by, idempotency_key
  )
  VALUES (
    _target_user_id,
    v_direction,
    v_delta,
    'adjustment',
    'OWNER-ADJ',
    v_clean_reason,
    _actor_id,
    v_ledger_key
  );

  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity_type, entity_id, before_json, after_json, reason
  )
  VALUES (
    _actor_id,
    'super_admin',
    'admin.user.balance_adjust',
    'user',
    _target_user_id,
    jsonb_build_object('balance_idr', v_before),
    jsonb_build_object(
      'mode', _mode,
      'direction', v_direction,
      'delta_idr', v_delta,
      'balance_idr', v_after,
      'idempotency_key', v_clean_idem
    ),
    v_clean_reason
  );

  IF COALESCE(_notify_user, true) THEN
    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      _target_user_id,
      CASE WHEN v_direction = 'credit' THEN 'credit_received' ELSE 'system' END,
      CASE WHEN v_direction = 'credit' THEN 'Penambahan Saldo Ebrystore' ELSE 'Penyesuaian Saldo Ebrystore' END,
      CASE WHEN v_direction = 'credit'
        THEN 'Saldo Anda bertambah Rp' || to_char(v_delta, 'FM999,999,999,999') || '. Catatan: ' || v_clean_reason
        ELSE 'Saldo Anda disesuaikan berkurang Rp' || to_char(v_delta, 'FM999,999,999,999') || '. Catatan: ' || v_clean_reason
      END,
      'user',
      _target_user_id,
      '/dashboard/saldo',
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/saldo')
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'unchanged', false,
    'direction', v_direction,
    'delta_idr', v_delta::text,
    'balance_before_idr', v_before::text,
    'balance_after_idr', v_after::text
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_owner_adjust_user_balance(uuid, uuid, text, bigint, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_owner_adjust_user_balance(uuid, uuid, text, bigint, text, text, boolean) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 4: Overview Lengkap Tab Reseller Digiflazz di `/admin/settings/digiflazz`
-- ----------------------------------------------------------------------------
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
      COALESCE(array_agg(ur.role ORDER BY ur.role), ARRAY[]::text[]) AS roles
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

-- ----------------------------------------------------------------------------
-- RPC 5: Detail Riwayat Transaksi PPOB & Mutasi Saldo 1 Reseller Digiflazz
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_admin_reseller_detail(
  _actor_id uuid,
  _user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_jobs jsonb;
  v_ledger jsonb;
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

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', t.id,
      'order_id', t.order_id,
      'order_number', t.order_number,
      'ref_id', t.ref_id,
      'buyer_sku_code', t.buyer_sku_code,
      'display_name', t.display_name,
      'customer_no', t.customer_no,
      'state', t.state,
      'provider_status', t.provider_status,
      'provider_rc', t.provider_rc,
      'provider_sn', t.provider_sn,
      'selling_price_idr', t.selling_price_idr::text,
      'actual_cost_idr', t.actual_cost_idr::text,
      'retail_price_idr', t.retail_price_idr,
      'reseller_discount_idr', t.reseller_discount_idr,
      'created_at', t.created_at
    )
  ), '[]'::jsonb)
  INTO v_jobs
  FROM (
    SELECT
      j.id,
      j.order_id,
      o.order_number,
      j.ref_id,
      j.buyer_sku_code,
      COALESCE(oi.metadata->>'display_name', j.buyer_sku_code) AS display_name,
      j.customer_no,
      j.state,
      j.provider_status,
      j.provider_rc,
      j.provider_sn,
      j.selling_price_idr,
      j.actual_cost_idr,
      oi.metadata->>'retail_price_idr' AS retail_price_idr,
      oi.metadata->>'reseller_discount_idr' AS reseller_discount_idr,
      j.created_at
    FROM digiflazz_private.jobs j
    JOIN public.orders o ON o.id = j.order_id
    LEFT JOIN LATERAL (
      SELECT metadata FROM public.order_items WHERE order_id = o.id ORDER BY id ASC LIMIT 1
    ) oi ON true
    WHERE o.user_id = _user_id
    ORDER BY j.created_at DESC
    LIMIT 15
  ) t;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', l.id,
      'direction', l.direction,
      'amount', l.amount::text,
      'source_type', l.source_type,
      'reference', l.reference,
      'note', l.note,
      'created_at', l.created_at
    )
  ), '[]'::jsonb)
  INTO v_ledger
  FROM (
    SELECT id, direction, amount, source_type, reference, note, created_at
    FROM public.credit_ledger
    WHERE user_id = _user_id
    ORDER BY created_at DESC
    LIMIT 15
  ) l;

  RETURN jsonb_build_object(
    'jobs', v_jobs,
    'ledger', v_ledger
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_admin_reseller_detail(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_admin_reseller_detail(uuid, uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 6: Katalog `/terasppob` sadar harga khusus Reseller Digiflazz (tanpa bocor modal)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_catalog_for_user(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  r digiflazz_private.resellers%ROWTYPE;
  v_is_reseller boolean := false;
  v_today_wib_start timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta');
  v_today_spend bigint := 0;
  v_items jsonb;
BEGIN
  SELECT * INTO c FROM digiflazz_private.control WHERE singleton;

  IF _user_id IS NOT NULL THEN
    SELECT * INTO r
    FROM digiflazz_private.resellers
    WHERE user_id = _user_id AND enabled = true;
    v_is_reseller := FOUND;

    IF v_is_reseller THEN
      SELECT COALESCE(SUM(j.selling_price_idr), 0)::bigint
      INTO v_today_spend
      FROM digiflazz_private.jobs j
      JOIN public.orders o ON o.id = j.order_id
      WHERE o.user_id = _user_id
        AND j.created_at >= v_today_wib_start
        AND j.state <> 'failed_refunded';
    END IF;
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'buyer_sku_code', off.buyer_sku_code,
      'display_name', off.display_name,
      'category', off.category,
      'brand', off.brand,
      'type', cat.type,
      'selling_price_idr', (
        CASE WHEN v_is_reseller THEN
          digiflazz_private.compute_reseller_price(
            off.selling_price_idr, cat.price_idr, r.discount_mode, r.discount_value
          )
        ELSE off.selling_price_idr END
      )::text,
      'retail_price_idr', off.selling_price_idr::text,
      'provider_ready', (
        cat.buyer_product_status
        AND cat.seller_product_status
        AND (cat.unlimited_stock OR cat.stock > 0)
        AND cat.price_idr > 0
        AND cat.price_idr <= off.max_cost_idr
      ),
      'in_cutoff', digiflazz_private.is_in_wib_cutoff(cat.start_cut_off, cat.end_cut_off),
      'start_cut_off', cat.start_cut_off,
      'end_cut_off', cat.end_cut_off,
      'multi', cat.multi,
      'description', left(COALESCE(cat.description, ''), 240),
      'sort_order', off.sort_order
    ) ORDER BY off.sort_order ASC, off.category ASC, off.brand ASC, off.selling_price_idr ASC
  ), '[]'::jsonb)
  INTO v_items
  FROM digiflazz_private.sku_offerings off
  JOIN digiflazz_private.catalog_cache cat
    ON cat.buyer_sku_code = off.buyer_sku_code
  WHERE off.active = true;

  RETURN jsonb_build_object(
    'service_active', COALESCE(c.enabled AND NOT c.paused, false),
    'storefront_path', COALESCE(c.storefront_path, '/terasppob'),
    'reseller', CASE WHEN v_is_reseller THEN jsonb_build_object(
      'enabled', true,
      'tier', r.tier,
      'daily_limit_idr', r.daily_limit_idr::text,
      'today_spend_idr', v_today_spend::text
    ) ELSE NULL END,
    'items', v_items
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_catalog_for_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_catalog_for_user(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 7: Upgrade `digiflazz_create_ppob_order` agar menerapkan harga Reseller
--        Digiflazz secara atomik di server & menegakkan batas harian
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_create_ppob_order(
  _user_id uuid,
  _buyer_sku_code text,
  _customer_no text,
  _idempotency_key text,
  _customer_label text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  off digiflazz_private.sku_offerings%ROWTYPE;
  cat digiflazz_private.catalog_cache%ROWTYPE;
  res digiflazz_private.resellers%ROWTYPE;
  v_is_reseller boolean := false;
  v_final_price bigint;
  v_reseller_discount bigint := 0;
  v_today_wib_start timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta');
  v_today_spend bigint := 0;
  v_clean_sku text := trim(COALESCE(_buyer_sku_code, ''));
  v_clean_target text := trim(COALESCE(_customer_no, ''));
  v_clean_idem text := trim(COALESCE(_idempotency_key, ''));
  v_clean_label text := NULLIF(left(trim(COALESCE(_customer_label, '')), 120), '');
  v_existing_pay record;
  v_order_id uuid;
  v_order_number text;
  v_payment_id uuid;
  v_payment_number text;
  v_ref_id text;
  v_expiry timestamptz;
  v_meta jsonb;
  v_checkout_enabled boolean;
BEGIN
  IF _user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED';
  END IF;
  IF NOT COALESCE(public.has_permission(_user_id, 'orders.create'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF length(v_clean_idem) < 8 OR length(v_clean_idem) > 64 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY';
  END IF;
  IF length(v_clean_sku) < 1 OR length(v_clean_sku) > 80 THEN
    RAISE EXCEPTION 'SKU_NOT_FOUND';
  END IF;
  IF length(v_clean_target) < 5 OR length(v_clean_target) > 64 OR v_clean_target ~ '\s' THEN
    RAISE EXCEPTION 'INVALID_TARGET_NUMBER';
  END IF;

  SELECT COALESCE((SELECT value = 'true'::jsonb FROM public.system_settings WHERE key = 'feature_checkout'), true)
  INTO v_checkout_enabled;
  IF NOT v_checkout_enabled THEN
    RAISE EXCEPTION 'CHECKOUT_DISABLED';
  END IF;

  PERFORM pg_advisory_xact_lock(720041, hashtext(_user_id::text || ':' || v_clean_idem));

  SELECT p.id AS payment_id, p.payment_number, o.id AS order_id, o.order_number, o.total
  INTO v_existing_pay
  FROM public.payments p
  JOIN public.orders o ON o.id = p.order_id
  WHERE p.user_id = _user_id
    AND p.idempotency_key = v_clean_idem
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'order_id', v_existing_pay.order_id,
      'order_number', v_existing_pay.order_number,
      'payment_id', v_existing_pay.payment_id,
      'payment_number', v_existing_pay.payment_number,
      'total', v_existing_pay.total,
      'duplicate', true
    );
  END IF;

  SELECT * INTO c FROM digiflazz_private.control WHERE singleton FOR SHARE;
  IF NOT FOUND OR NOT c.enabled OR c.paused THEN
    RAISE EXCEPTION 'PPOB_SERVICE_PAUSED';
  END IF;

  SELECT * INTO off
  FROM digiflazz_private.sku_offerings
  WHERE buyer_sku_code = v_clean_sku AND active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PPOB_SKU_UNAVAILABLE';
  END IF;

  SELECT * INTO cat
  FROM digiflazz_private.catalog_cache
  WHERE buyer_sku_code = off.buyer_sku_code;
  IF NOT FOUND
    OR NOT cat.buyer_product_status
    OR NOT cat.seller_product_status
    OR (NOT cat.unlimited_stock AND cat.stock <= 0)
    OR cat.price_idr <= 0
    OR cat.price_idr > off.max_cost_idr
  THEN
    RAISE EXCEPTION 'PPOB_SKU_UNAVAILABLE';
  END IF;

  IF digiflazz_private.is_in_wib_cutoff(cat.start_cut_off, cat.end_cut_off) THEN
    RAISE EXCEPTION 'PPOB_SKU_IN_CUTOFF';
  END IF;

  -- Hitung harga akhir (Reseller Digiflazz aktif mendapat harga khusus >= modal)
  v_final_price := off.selling_price_idr;
  SELECT * INTO res
  FROM digiflazz_private.resellers
  WHERE user_id = _user_id AND enabled = true
  FOR SHARE;

  IF FOUND THEN
    v_is_reseller := true;
    v_final_price := digiflazz_private.compute_reseller_price(
      off.selling_price_idr,
      cat.price_idr,
      res.discount_mode,
      res.discount_value
    );
    v_reseller_discount := GREATEST(0, off.selling_price_idr - v_final_price);

    IF res.daily_limit_idr > 0 THEN
      PERFORM pg_advisory_xact_lock(720049, hashtext(_user_id::text));
      SELECT COALESCE(SUM(j.selling_price_idr), 0)::bigint
      INTO v_today_spend
      FROM digiflazz_private.jobs j
      JOIN public.orders o ON o.id = j.order_id
      WHERE o.user_id = _user_id
        AND j.created_at >= v_today_wib_start
        AND j.state <> 'failed_refunded';

      IF v_today_spend + v_final_price > res.daily_limit_idr THEN
        RAISE EXCEPTION 'PPOB_RESELLER_DAILY_LIMIT';
      END IF;
    END IF;
  END IF;

  v_expiry := now() + interval '45 minutes';

  v_meta := jsonb_build_object(
    'ppob', true,
    'supplier', 'digiflazz',
    'buyer_sku_code', off.buyer_sku_code,
    'customer_no', v_clean_target,
    'brand', off.brand,
    'category', off.category,
    'display_name', off.display_name,
    'retail_price_idr', off.selling_price_idr::text
  );
  IF v_is_reseller THEN
    v_meta := v_meta || jsonb_build_object(
      'reseller_applied', true,
      'reseller_tier', res.tier,
      'reseller_discount_idr', v_reseller_discount::text
    );
  END IF;
  IF v_clean_label IS NOT NULL THEN
    v_meta := v_meta || jsonb_build_object('customer_label', v_clean_label);
  END IF;

  INSERT INTO public.orders (
    user_id, order_type, status, subtotal, admin_fee, total, amount_due, customer_note, expired_at
  )
  VALUES (
    _user_id,
    'digital_product',
    'awaiting_payment',
    v_final_price,
    0,
    v_final_price,
    v_final_price,
    'TerasPPOB: ' || off.display_name || ' (' || v_clean_target || ')',
    v_expiry
  )
  RETURNING id, order_number INTO v_order_id, v_order_number;

  INSERT INTO public.order_items (
    order_id, item_type, product_id, store_id, store_name_snapshot,
    name_snapshot, sku_snapshot, unit_price, quantity, total, metadata
  )
  VALUES (
    v_order_id,
    'digital_product',
    NULL,
    NULL,
    'TerasPPOB',
    off.display_name || ' (' || v_clean_target || ')',
    off.buyer_sku_code,
    v_final_price,
    1,
    v_final_price,
    v_meta
  );

  v_ref_id := 'DFZ-' || upper(replace(left(v_order_id::text, 13), '-', '')) || '-' || to_char(now(), 'YYMMDDHH24MISS');

  INSERT INTO digiflazz_private.jobs (
    order_id, ref_id, buyer_sku_code, customer_no,
    max_cost_idr, selling_price_idr, state
  )
  VALUES (
    v_order_id,
    v_ref_id,
    off.buyer_sku_code,
    v_clean_target,
    LEAST(off.max_cost_idr, v_final_price),
    v_final_price,
    'queued'
  );

  INSERT INTO public.invoices (
    order_id, customer_snapshot, currency, subtotal, admin_fee, total, status, due_at
  )
  SELECT
    v_order_id,
    jsonb_build_object('name', pr.full_name, 'email', pr.email),
    'IDR',
    v_final_price,
    0,
    v_final_price,
    'issued',
    v_expiry
  FROM public.profiles pr
  WHERE pr.id = _user_id;

  INSERT INTO public.payments (
    order_id, user_id, provider, method, status, expected_amount, idempotency_key, expired_at
  )
  VALUES (
    v_order_id,
    _user_id,
    'manual',
    'dana',
    'waiting_payment',
    v_final_price,
    v_clean_idem,
    v_expiry
  )
  RETURNING id, payment_number INTO v_payment_id, v_payment_number;

  INSERT INTO public.order_status_histories (
    order_id, previous_status, new_status, actor_id, actor_type, public_note
  )
  VALUES (
    v_order_id, NULL, 'awaiting_payment', _user_id, 'customer',
    'Pesanan TerasPPOB dibuat untuk ' || v_clean_target || ', menunggu pembayaran.'
  );

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  VALUES (
    _user_id,
    'order.created',
    'Pesanan TerasPPOB dibuat',
    'Pesanan ' || v_order_number || ' (' || off.display_name || ' ke ' || v_clean_target || ') menunggu pembayaran.',
    'order',
    v_order_id,
    '/dashboard/pesanan/' || v_order_id::text,
    jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order_id::text)
  );

  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity_type, entity_id, after_json
  )
  VALUES (
    _user_id,
    'customer',
    'order.create_ppob',
    'order',
    v_order_id,
    jsonb_build_object(
      'buyer_sku_code', off.buyer_sku_code,
      'ref_id', v_ref_id,
      'total', v_final_price,
      'reseller_applied', v_is_reseller,
      'reseller_discount_idr', v_reseller_discount
    )
  );

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'payment_id', v_payment_id,
    'payment_number', v_payment_number,
    'ref_id', v_ref_id,
    'total', v_final_price,
    'reseller_applied', v_is_reseller,
    'duplicate', false
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_create_ppob_order(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_create_ppob_order(uuid, text, text, text, text) TO service_role;
