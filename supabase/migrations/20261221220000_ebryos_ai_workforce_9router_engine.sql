-- ============================================================================
-- EbryOS AI Workforce 24/7 & Real n8n-Grade EbryFlow Engine (`staff.ebrystore.com`)
-- - Karyawan AI terhubung 9Router (`router.ebrystore.com` / loopback `:20128`)
-- - Rotasi Shift Otomatis WIB: Shift Pagi (07:00-15:00), Siang (15:00-23:00), Malam (23:00-07:00)
-- - Protokol Shift Handover Manifest terstruktur (anti context-rot)
-- - Antrean Human-in-the-Loop (HITL) ber-SHA-256 argument binding (OWASP ASI02/ASI09)
-- - 100% Fail-Closed: ENABLE + FORCE ROW LEVEL SECURITY, REVOKE ALL dari PUBLIC/anon/authenticated
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Tabel Inti Karyawan AI & Shift 24/7
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.ai_staff_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_code text NOT NULL UNIQUE CHECK (agent_code ~ '^EMP-AI-[0-9A-Z]{2,12}$'),
  handle text NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9-]{2,32}$'),
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 2 AND 100),
  department text NOT NULL DEFAULT 'customer_support' CHECK (department IN (
    'operations', 'customer_support', 'finance', 'marketplace_ops', 'engineering', 'growth', 'executive'
  )),
  job_title text NOT NULL CHECK (length(btrim(job_title)) BETWEEN 2 AND 100),
  brand_scope text NOT NULL DEFAULT 'both' CHECK (brand_scope IN ('ebrystore', 'natagamestore', 'both')),
  router_model_primary text NOT NULL DEFAULT 'gpt-4.1-mini' CHECK (length(btrim(router_model_primary)) BETWEEN 2 AND 120),
  router_model_fallback text NOT NULL DEFAULT 'gemini-2.5-flash' CHECK (length(btrim(router_model_fallback)) BETWEEN 2 AND 120),
  system_prompt text NOT NULL CHECK (length(btrim(system_prompt)) BETWEEN 20 AND 12000),
  allowed_tools text[] NOT NULL DEFAULT '{}',
  attached_skills text[] NOT NULL DEFAULT '{}',
  autonomy_level smallint NOT NULL DEFAULT 2 CHECK (autonomy_level BETWEEN 1 AND 3),
  auto_reply_live_chat boolean NOT NULL DEFAULT false,
  night_lockdown_enabled boolean NOT NULL DEFAULT true,
  daily_token_cap integer NOT NULL DEFAULT 150000 CHECK (daily_token_cap BETWEEN 1000 AND 10000000),
  daily_budget_microusd bigint NOT NULL DEFAULT 1500000 CHECK (daily_budget_microusd BETWEEN 10000 AND 500000000),
  today_tokens_used integer NOT NULL DEFAULT 0 CHECK (today_tokens_used >= 0),
  today_cost_microusd bigint NOT NULL DEFAULT 0 CHECK (today_cost_microusd >= 0),
  usage_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta')::date,
  consecutive_failures smallint NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  is_active boolean NOT NULL DEFAULT true,
  kill_switched boolean NOT NULL DEFAULT false,
  availability_status text NOT NULL DEFAULT 'standby' CHECK (
    availability_status IN ('online', 'working', 'handover', 'standby', 'paused', 'error')
  ),
  current_shift_slot text CHECK (current_shift_slot IS NULL OR current_shift_slot IN ('pagi', 'siang', 'malam')),
  last_heartbeat_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_staff_agents_active_shift
  ON public.ai_staff_agents (is_active, kill_switched, availability_status, department);

CREATE TABLE IF NOT EXISTS public.ai_staff_shift_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES public.ai_staff_agents(id) ON DELETE CASCADE,
  shift_slot text NOT NULL CHECK (shift_slot IN ('pagi', 'siang', 'malam')),
  start_time_wib text NOT NULL CHECK (start_time_wib ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time_wib text NOT NULL CHECK (end_time_wib ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  days_of_week smallint[] NOT NULL DEFAULT ARRAY[0,1,2,3,4,5,6]::smallint[],
  router_model_override text,
  autonomy_override smallint CHECK (autonomy_override IS NULL OR autonomy_override BETWEEN 1 AND 3),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agent_id, shift_slot)
);

CREATE INDEX IF NOT EXISTS idx_ai_staff_schedules_slot
  ON public.ai_staff_shift_schedules (shift_slot, is_active);

CREATE TABLE IF NOT EXISTS public.ai_staff_shift_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES public.ai_staff_agents(id) ON DELETE CASCADE,
  shift_date date NOT NULL,
  shift_slot text NOT NULL CHECK (shift_slot IN ('pagi', 'siang', 'malam')),
  clock_in_at timestamptz NOT NULL DEFAULT now(),
  clock_out_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'handing_off', 'completed', 'aborted')),
  model_primary_used text,
  runs_count integer NOT NULL DEFAULT 0 CHECK (runs_count >= 0),
  tokens_used integer NOT NULL DEFAULT 0 CHECK (tokens_used >= 0),
  cost_microusd bigint NOT NULL DEFAULT 0 CHECK (cost_microusd >= 0),
  tickets_handled integer NOT NULL DEFAULT 0 CHECK (tickets_handled >= 0),
  escalations_count integer NOT NULL DEFAULT 0 CHECK (escalations_count >= 0),
  handover_manifest_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  handover_id uuid REFERENCES public.staff_shift_handovers(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agent_id, shift_date, shift_slot)
);

CREATE INDEX IF NOT EXISTS idx_ai_staff_sessions_active
  ON public.ai_staff_shift_sessions (status, shift_date DESC, shift_slot);

CREATE TABLE IF NOT EXISTS public.ai_staff_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES public.ai_staff_agents(id) ON DELETE CASCADE,
  shift_session_id uuid REFERENCES public.ai_staff_shift_sessions(id) ON DELETE SET NULL,
  flow_run_id uuid REFERENCES public.staff_flow_runs(id) ON DELETE SET NULL,
  trigger_source text NOT NULL CHECK (length(btrim(trigger_source)) BETWEEN 2 AND 60),
  trigger_ref_id text,
  model_used text NOT NULL DEFAULT '',
  turn_count smallint NOT NULL DEFAULT 1 CHECK (turn_count >= 0 AND turn_count <= 20),
  tool_calls_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  safety_signals text[] NOT NULL DEFAULT '{}',
  prompt_tokens integer NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens integer NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  cost_microusd bigint NOT NULL DEFAULT 0 CHECK (cost_microusd >= 0),
  duration_ms integer NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  status text NOT NULL CHECK (status IN ('completed', 'waiting_approval', 'blocked', 'failed')),
  input_preview text NOT NULL DEFAULT '' CHECK (length(input_preview) <= 600),
  output_preview text NOT NULL DEFAULT '' CHECK (length(output_preview) <= 1200),
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_staff_runs_agent_created
  ON public.ai_staff_runs (agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_staff_runs_created
  ON public.ai_staff_runs (created_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_staff_approval_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES public.ai_staff_agents(id) ON DELETE CASCADE,
  run_id uuid REFERENCES public.ai_staff_runs(id) ON DELETE SET NULL,
  flow_run_id uuid REFERENCES public.staff_flow_runs(id) ON DELETE SET NULL,
  brand_scope text NOT NULL DEFAULT 'ebrystore' CHECK (brand_scope IN ('ebrystore', 'natagamestore', 'both')),
  action_tool text NOT NULL CHECK (action_tool ~ '^[a-z0-9_]{2,64}$'),
  action_summary text NOT NULL CHECK (length(btrim(action_summary)) BETWEEN 4 AND 400),
  arguments_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  arguments_sha256 text NOT NULL CHECK (arguments_sha256 ~ '^[0-9a-f]{64}$'),
  trigger_origin text NOT NULL DEFAULT 'internal' CHECK (trigger_origin IN ('customer_untrusted', 'staff_command', 'ops_monitor', 'flow_engine', 'internal')),
  risk_level text NOT NULL DEFAULT 'high' CHECK (risk_level IN ('medium', 'high', 'critical')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'executed', 'failed')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '12 hours'),
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 500),
  execution_result_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_staff_approvals_status
  ON public.ai_staff_approval_queue (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_staff_memory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES public.ai_staff_agents(id) ON DELETE CASCADE,
  brand_scope text NOT NULL DEFAULT 'both' CHECK (brand_scope IN ('ebrystore', 'natagamestore', 'both')),
  memory_kind text NOT NULL DEFAULT 'shift_handover' CHECK (memory_kind IN ('shift_handover', 'incident_note', 'customer_pattern', 'ops_fact')),
  summary text NOT NULL CHECK (length(btrim(summary)) BETWEEN 4 AND 2000),
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_staff_memory_agent_exp
  ON public.ai_staff_memory (agent_id, brand_scope, expires_at DESC);

-- ----------------------------------------------------------------------------
-- 2. Upgrade Tabel `staff_flows` & `staff_flow_run_steps` untuk Eksekusi Nyata n8n
-- ----------------------------------------------------------------------------

ALTER TABLE public.staff_flows
  ADD COLUMN IF NOT EXISTS trigger_config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS active_shift_slots text[] NOT NULL DEFAULT ARRAY['pagi','siang','malam']::text[],
  ADD COLUMN IF NOT EXISTS ai_agent_id uuid REFERENCES public.ai_staff_agents(id) ON DELETE SET NULL;

ALTER TABLE public.staff_flow_run_steps
  ADD COLUMN IF NOT EXISTS input_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS output_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS model_used text,
  ADD COLUMN IF NOT EXISTS cost_microusd bigint NOT NULL DEFAULT 0;

-- ----------------------------------------------------------------------------
-- 3. RLS & Least Privilege (Fail-Closed: service_role ONLY)
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'ai_staff_agents',
    'ai_staff_shift_schedules',
    'ai_staff_shift_sessions',
    'ai_staff_runs',
    'ai_staff_approval_queue',
    'ai_staff_memory'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', tbl);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', tbl);
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 4. RPC Atomik Keamanan & Budget (SECURITY DEFINER SET search_path = '')
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ai_staff_consume_budget_atomic(
  _agent_id uuid,
  _tokens integer,
  _cost_microusd bigint,
  _session_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_agent public.ai_staff_agents%ROWTYPE;
  v_tok integer := GREATEST(0, COALESCE(_tokens, 0));
  v_cost bigint := GREATEST(0, COALESCE(_cost_microusd, 0));
  v_used_tok integer;
  v_used_cost bigint;
BEGIN
  SELECT *
    INTO v_agent
    FROM public.ai_staff_agents
   WHERE id = _agent_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AGENT_NOT_FOUND');
  END IF;

  IF NOT v_agent.is_active OR v_agent.kill_switched THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AGENT_DISABLED_OR_KILLED');
  END IF;

  IF v_agent.usage_date <> v_today THEN
    v_used_tok := 0;
    v_used_cost := 0;
  ELSE
    v_used_tok := v_agent.today_tokens_used;
    v_used_cost := v_agent.today_cost_microusd;
  END IF;

  IF (v_used_tok + v_tok) > v_agent.daily_token_cap THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'AGENT_DAILY_TOKEN_CAP_EXCEEDED',
      'used_tokens', v_used_tok,
      'cap_tokens', v_agent.daily_token_cap
    );
  END IF;

  IF (v_used_cost + v_cost) > v_agent.daily_budget_microusd THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'AGENT_DAILY_BUDGET_CAP_EXCEEDED',
      'used_microusd', v_used_cost,
      'cap_microusd', v_agent.daily_budget_microusd
    );
  END IF;

  UPDATE public.ai_staff_agents
     SET usage_date = v_today,
         today_tokens_used = v_used_tok + v_tok,
         today_cost_microusd = v_used_cost + v_cost,
         consecutive_failures = 0,
         last_heartbeat_at = now(),
         updated_at = now()
   WHERE id = v_agent.id;

  IF _session_id IS NOT NULL THEN
    UPDATE public.ai_staff_shift_sessions
       SET runs_count = runs_count + 1,
           tokens_used = tokens_used + v_tok,
           cost_microusd = cost_microusd + v_cost,
           updated_at = now()
     WHERE id = _session_id
       AND agent_id = v_agent.id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'today_tokens_used', v_used_tok + v_tok,
    'today_cost_microusd', v_used_cost + v_cost
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ai_staff_consume_budget_atomic(uuid, integer, bigint, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_staff_consume_budget_atomic(uuid, integer, bigint, uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.ai_staff_rotate_shift_session(
  _agent_id uuid,
  _shift_date date,
  _shift_slot text,
  _is_on_shift boolean,
  _model_primary text DEFAULT NULL,
  _handover_manifest jsonb DEFAULT '{}'::jsonb,
  _handover_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_agent public.ai_staff_agents%ROWTYPE;
  v_closed_count integer := 0;
  v_session public.ai_staff_shift_sessions%ROWTYPE;
BEGIN
  IF _shift_slot NOT IN ('pagi', 'siang', 'malam') THEN
    RAISE EXCEPTION 'INVALID_SHIFT_SLOT';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('ai_staff_shift_rot:' || _agent_id::text));

  SELECT *
    INTO v_agent
    FROM public.ai_staff_agents
   WHERE id = _agent_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AGENT_NOT_FOUND');
  END IF;

  -- Tutup sesi shift aktif lain yang bukan (shift_date, shift_slot) saat ini
  UPDATE public.ai_staff_shift_sessions
     SET status = 'completed',
         clock_out_at = COALESCE(clock_out_at, now()),
         handover_manifest_json = CASE
           WHEN _handover_manifest IS NOT NULL AND _handover_manifest <> '{}'::jsonb THEN _handover_manifest
           ELSE handover_manifest_json
         END,
         handover_id = COALESCE(_handover_id, handover_id),
         updated_at = now()
   WHERE agent_id = _agent_id
     AND status IN ('active', 'handing_off')
     AND (shift_date <> _shift_date OR shift_slot <> _shift_slot);

  GET DIAGNOSTICS v_closed_count = ROW_COUNT;

  IF NOT _is_on_shift OR NOT v_agent.is_active OR v_agent.kill_switched THEN
    UPDATE public.ai_staff_agents
       SET availability_status = CASE
             WHEN v_agent.kill_switched OR NOT v_agent.is_active THEN 'paused'
             ELSE 'standby'
           END,
           current_shift_slot = NULL,
           last_heartbeat_at = now(),
           updated_at = now()
     WHERE id = _agent_id;

    RETURN jsonb_build_object(
      'ok', true,
      'state', 'standby',
      'closed_previous_sessions', v_closed_count
    );
  END IF;

  INSERT INTO public.ai_staff_shift_sessions (
    agent_id, shift_date, shift_slot, clock_in_at, status, model_primary_used
  )
  VALUES (
    _agent_id, _shift_date, _shift_slot, now(), 'active', COALESCE(_model_primary, v_agent.router_model_primary)
  )
  ON CONFLICT (agent_id, shift_date, shift_slot) DO UPDATE
    SET status = 'active',
        clock_out_at = NULL,
        model_primary_used = COALESCE(EXCLUDED.model_primary_used, public.ai_staff_shift_sessions.model_primary_used),
        updated_at = now()
  RETURNING * INTO v_session;

  UPDATE public.ai_staff_agents
     SET availability_status = 'online',
         current_shift_slot = _shift_slot,
         last_heartbeat_at = now(),
         updated_at = now()
   WHERE id = _agent_id;

  RETURN jsonb_build_object(
    'ok', true,
    'state', 'online',
    'session_id', v_session.id,
    'shift_slot', _shift_slot,
    'closed_previous_sessions', v_closed_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ai_staff_rotate_shift_session(uuid, date, text, boolean, text, jsonb, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_staff_rotate_shift_session(uuid, date, text, boolean, text, jsonb, uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.ai_staff_decide_approval_atomic(
  _approval_id uuid,
  _reviewer_id uuid,
  _decision text,
  _expected_sha256 text,
  _note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.ai_staff_approval_queue%ROWTYPE;
BEGIN
  IF _decision NOT IN ('approved', 'rejected') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Keputusan persetujuan tidak valid.');
  END IF;

  SELECT *
    INTO v_row
    FROM public.ai_staff_approval_queue
   WHERE id = _approval_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Antrean persetujuan tidak ditemukan.');
  END IF;

  IF v_row.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Persetujuan ini sudah diproses sebelumnya.');
  END IF;

  IF v_row.expires_at <= now() THEN
    UPDATE public.ai_staff_approval_queue
       SET status = 'expired',
           updated_at = now()
     WHERE id = v_row.id;
    RETURN jsonb_build_object('ok', false, 'error', 'Permintaan persetujuan sudah kedaluwarsa.');
  END IF;

  -- OWASP ASI02 / ASI09: ikat persetujuan ke hash SHA-256 argumen persis saat review
  IF _decision = 'approved' AND v_row.arguments_sha256 <> lower(btrim(COALESCE(_expected_sha256, ''))) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Hash argumen tidak cocok (integritas payload ditolak).');
  END IF;

  UPDATE public.ai_staff_approval_queue
     SET status = _decision,
         decided_by = _reviewer_id,
         decided_at = now(),
         decision_note = NULLIF(left(btrim(COALESCE(_note, '')), 500), ''),
         updated_at = now()
   WHERE id = v_row.id;

  RETURN jsonb_build_object(
    'ok', true,
    'approval_id', v_row.id,
    'status', _decision,
    'action_tool', v_row.action_tool,
    'arguments_json', v_row.arguments_json,
    'agent_id', v_row.agent_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ai_staff_decide_approval_atomic(uuid, uuid, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_staff_decide_approval_atomic(uuid, uuid, text, text, text)
  TO service_role;

-- ----------------------------------------------------------------------------
-- 5. Seed 4 Karyawan AI Startup Inti + Jadwal Shift Pagi / Siang / Malam WIB
-- ----------------------------------------------------------------------------

INSERT INTO public.ai_staff_agents (
  agent_code, handle, full_name, department, job_title, brand_scope,
  router_model_primary, router_model_fallback, system_prompt,
  allowed_tools, attached_skills, autonomy_level, auto_reply_live_chat,
  night_lockdown_enabled, daily_token_cap, daily_budget_microusd, is_active
) VALUES
(
  'EMP-AI-001',
  'nadia-cs',
  'Nadia-CS (AI Support 24/7)',
  'customer_support',
  'AI Customer Support Specialist',
  'both',
  'gpt-4.1-mini',
  'gemini-2.5-flash',
  'Kamu adalah Nadia-CS, Customer Support AI resmi startup Ebrystore (ebrystore.com) dan NataGamestore (natagamestore.com / terasppob). Model bisnis kami: (1) Marketplace produk digital & jasa rekber/escrow Ebrystore berbayar QRIS ShopeePay; (2) Web top-up game & PPOB NataGamestore berbayar QRIS atau Saldo Member otomatis via Digiflazz (auto-refund penuh ke saldo bila gagal permanen). Aturan wajib: gunakan Bahasa Indonesia ramah, singkat, jujur, dan berbasis bukti tool nyata (panggil lookup_order_status jika pelanggan menyebut nomor invoice NATA-/EBS-/ORD-, atau search_ebrystore_knowledge untuk SOP). Jangan pernah mengarang status pembayaran, jangan meminta password/OTP/PIN, dan jika pelanggan minta refund manual atau komplain berat, buat tiket eskalasi lewat request_owner_approval atau post_staff_channel.',
  ARRAY['lookup_order_status', 'search_ebrystore_knowledge', 'reply_cs_ticket', 'post_staff_channel', 'create_staff_task', 'request_owner_approval'],
  ARRAY['skill-cs-refund-triage'],
  2,
  true,
  true,
  250000,
  2000000,
  true
),
(
  'EMP-AI-002',
  'raka-ops',
  'Raka-Ops (AI Marketplace & PPOB Ops)',
  'operations',
  'AI Operations & Digiflazz Watchdog',
  'both',
  'gpt-4.1-mini',
  'gemini-2.5-flash',
  'Kamu adalah Raka-Ops, AI Operations Specialist untuk startup Ebrystore dan NataGamestore. Tugas utamamu memantau kesehatan transaksi harian: antrean Digiflazz pending/gagal, tagihan QRIS ShopeePay 3045/3046 yang belum settled, top-up saldo member NataGamestore yang tertahan, dan stok produk digital yang menipis. Selalu panggil get_ops_health_snapshot atau lookup_order_status sebelum menyimpulkan. Jangan pernah mengeksekusi transfer/koreksi saldo tanpa approval Owner; ajukan lewat request_owner_approval bila perlu intervensi finansial.',
  ARRAY['get_ops_health_snapshot', 'lookup_order_status', 'post_staff_channel', 'create_staff_task', 'request_owner_approval'],
  ARRAY['skill-digiflazz-ops'],
  2,
  false,
  true,
  200000,
  1500000,
  true
),
(
  'EMP-AI-003',
  'seno-sec',
  'Seno-Sec (AI Security Watchdog)',
  'engineering',
  'AI SOC & Security Analyst',
  'both',
  'gpt-4.1-mini',
  'gemini-2.5-flash',
  'Kamu adalah Seno-Sec, AI Security Analyst 24/7 (khususnya jaga Shift Malam saat Founder istirahat) untuk Ebrystore & NataGamestore. Tugasmu memantau anomali keamanan dari get_recent_security_alerts dan get_ops_health_snapshot: brute-force login, abuse top-up/voucher, percobaan bypass portal, atau error 5xx mendadak. Buat laporan singkat, faktual, lengkap dengan prioritas (LOW/MEDIUM/HIGH/CRITICAL), lalu kirim peringatan ke #cs-eskalasi dan buat tugas investigasi bila perlu.',
  ARRAY['get_recent_security_alerts', 'get_ops_health_snapshot', 'post_staff_channel', 'create_staff_task', 'request_owner_approval'],
  ARRAY['skill-soc-triage'],
  2,
  false,
  true,
  150000,
  1500000,
  true
),
(
  'EMP-AI-004',
  'bima-shiftlead',
  'Bima-ShiftLead (AI Koordinator Shift)',
  'executive',
  'AI Shift Coordinator & Executive Briefing',
  'both',
  'gpt-4.1-mini',
  'gemini-2.5-flash',
  'Kamu adalah Bima-ShiftLead, Koordinator Shift AI Ebrystore. Pada setiap pergantian Shift Pagi (07:00), Shift Siang (15:00), dan Shift Malam (23:00 WIB), kamu mengumpulkan metrik bisnis aktual via get_ops_health_snapshot dan get_recent_security_alerts, lalu menyusun laporan handover ringkas, objektif, dan dapat langsung ditindaklanjuti oleh Owner startup (maksimal 5 poin kunci: status order/Digiflazz, tiket CS terbuka, kesehatan QRIS/saldo, isu keamanan, dan hal yang butuh persetujuan Owner).',
  ARRAY['get_ops_health_snapshot', 'get_recent_security_alerts', 'post_staff_channel', 'create_staff_task'],
  ARRAY['skill-shift-handover'],
  2,
  false,
  true,
  180000,
  1500000,
  true
)
ON CONFLICT (agent_code) DO NOTHING;

-- Jadwalkan Shift Pagi (07:00-15:00), Siang (15:00-23:00), Malam (23:00-07:00) WIB otomatis
INSERT INTO public.ai_staff_shift_schedules (agent_id, shift_slot, start_time_wib, end_time_wib, days_of_week, is_active)
SELECT a.id, s.slot, s.start_t, s.end_t, ARRAY[0,1,2,3,4,5,6]::smallint[], true
FROM public.ai_staff_agents a
CROSS JOIN (
  VALUES
    ('pagi',  '07:00', '15:00'),
    ('siang', '15:00', '23:00'),
    ('malam', '23:00', '07:00')
) AS s(slot, start_t, end_t)
WHERE a.agent_code IN ('EMP-AI-001', 'EMP-AI-002', 'EMP-AI-004')
ON CONFLICT (agent_id, shift_slot) DO NOTHING;

INSERT INTO public.ai_staff_shift_schedules (agent_id, shift_slot, start_time_wib, end_time_wib, days_of_week, is_active)
SELECT a.id, s.slot, s.start_t, s.end_t, ARRAY[0,1,2,3,4,5,6]::smallint[], true
FROM public.ai_staff_agents a
CROSS JOIN (
  VALUES
    ('siang', '15:00', '23:00'),
    ('malam', '23:00', '07:00')
) AS s(slot, start_t, end_t)
WHERE a.agent_code = 'EMP-AI-003'
ON CONFLICT (agent_id, shift_slot) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 6. Seed 3 Workflow n8n-Grade Real-Executing untuk Startup Ebrystore
-- ----------------------------------------------------------------------------

INSERT INTO public.staff_flows (
  slug, name, description, category, trigger_type, status, is_template,
  active_shift_slots, nodes_json, edges_json
) VALUES
(
  'n8n-ai-cs-24x7-ebrystore',
  'AI CS 24/7 Autopilot (Live Chat & Invoice -> 9Router -> IF Eskalasi)',
  'Alur nyata n8n-style: menerima keluhan pelanggan, mengecek invoice & SOP nyata di Supabase, meminta Nadia-CS via 9Router menyusun jawaban, lalu bercabang IF: butuh eskalasi Owner (HITL + #cs-eskalasi) atau balas langsung.',
  'communication',
  'live_chat_message',
  'active',
  true,
  ARRAY['pagi','siang','malam']::text[],
  '[
    {
      "id": "trig_cs",
      "type": "ebryNode",
      "position": { "x": 40, "y": 170 },
      "data": {
        "kind": "trigger",
        "label": "Live Chat / Tiket CS Masuk",
        "subtitle": "Event web /bantuan & CS Inbox",
        "triggerEvent": "live_chat_message"
      }
    },
    {
      "id": "qry_order",
      "type": "ebryNode",
      "position": { "x": 310, "y": 170 },
      "data": {
        "kind": "tool_query",
        "label": "Cek Order & SOP DB",
        "subtitle": "Query nyata orders, nata_orders & SOP",
        "queryKind": "lookup_order_and_sop",
        "queryParam": "{{input.message}}"
      }
    },
    {
      "id": "ai_nadia",
      "type": "ebryNode",
      "position": { "x": 590, "y": 170 },
      "data": {
        "kind": "ai_agent",
        "label": "Nadia-CS (9Router Agent)",
        "subtitle": "Model 9Router + Tools Ebrystore",
        "agentHandle": "nadia-cs",
        "promptTemplate": "Pesan pelanggan: {{input.message}}\n\nData sistem nyata: {{prev.summary}}\n\nJawab sopan, faktual, singkat dalam Bahasa Indonesia. Sertakan kata ESCALATE di akhir HANYA jika pelanggan minta refund manual atau ada masalah pembayaran belum terverifikasi >15 menit."
      }
    },
    {
      "id": "cond_esc",
      "type": "ebryNode",
      "position": { "x": 880, "y": 170 },
      "data": {
        "kind": "condition",
        "label": "IF Butuh Eskalasi Owner?",
        "subtitle": "Cek output AI mengandung ESCALATE",
        "conditionField": "prev.reply",
        "conditionOperator": "contains",
        "conditionValue": "ESCALATE"
      }
    },
    {
      "id": "hitl_refund",
      "type": "ebryNode",
      "position": { "x": 1180, "y": 50 },
      "data": {
        "kind": "approval",
        "label": "Approval HITL Owner + #cs-eskalasi",
        "subtitle": "Dual-Control ber-SHA-256",
        "targetChannel": "cs-eskalasi",
        "approvalTool": "manual_cs_escalation",
        "riskLevel": "high"
      }
    },
    {
      "id": "act_reply",
      "type": "ebryNode",
      "position": { "x": 1180, "y": 290 },
      "data": {
        "kind": "action",
        "label": "Kirim Balasan & Log #umum",
        "subtitle": "Balas nyata ke CS / Channel Tim",
        "actionType": "post_channel_message",
        "targetChannel": "umum",
        "messageTemplate": "[Nadia-CS 24/7] {{nodes.ai_nadia.reply}}"
      }
    }
  ]'::jsonb,
  '[
    { "id": "e1", "source": "trig_cs", "target": "qry_order", "type": "ebryEdge" },
    { "id": "e2", "source": "qry_order", "target": "ai_nadia", "type": "ebryEdge" },
    { "id": "e3", "source": "ai_nadia", "target": "cond_esc", "type": "ebryEdge" },
    { "id": "e4", "source": "cond_esc", "sourceHandle": "true", "target": "hitl_refund", "type": "ebryEdge", "data": { "label": "TRUE (Eskalasi)" } },
    { "id": "e5", "source": "cond_esc", "sourceHandle": "false", "target": "act_reply", "type": "ebryEdge", "data": { "label": "FALSE (Selesai)" } }
  ]'::jsonb
),
(
  'n8n-ai-ops-digiflazz-watchdog',
  'AI Ops Watchdog 24/7 (Digiflazz, QRIS & Stok -> Raka-Ops 9Router)',
  'Memantau kondisi transaksi nyata Ebrystore & NataGamestore (order gagal/pending Digiflazz, QRIS waiting_payment, top-up saldo, stok menipis), menganalisis akar masalah via Raka-Ops (9Router), dan hanya membuat tugas jika ditemukan anomali.',
  'escalation',
  'shift_schedule',
  'active',
  true,
  ARRAY['pagi','siang','malam']::text[],
  '[
    {
      "id": "trig_ops",
      "type": "ebryNode",
      "position": { "x": 40, "y": 160 },
      "data": {
        "kind": "trigger",
        "label": "Jadwal Watchdog (Pagi/Siang/Malam)",
        "subtitle": "Cek otomatis tiap siklus shift",
        "triggerEvent": "shift_schedule"
      }
    },
    {
      "id": "qry_health",
      "type": "ebryNode",
      "position": { "x": 320, "y": 160 },
      "data": {
        "kind": "tool_query",
        "label": "Snapshot Ops Ebrystore & Nata",
        "subtitle": "Digiflazz, QRIS, Tiket CS & Stok",
        "queryKind": "ops_health_snapshot"
      }
    },
    {
      "id": "cond_anom",
      "type": "ebryNode",
      "position": { "x": 610, "y": 160 },
      "data": {
        "kind": "condition",
        "label": "IF Ada Anomali Operasional?",
        "subtitle": "issueCount > 0",
        "conditionField": "prev.issueCount",
        "conditionOperator": "gt",
        "conditionValue": "0"
      }
    },
    {
      "id": "ai_raka",
      "type": "ebryNode",
      "position": { "x": 900, "y": 60 },
      "data": {
        "kind": "ai_agent",
        "label": "Raka-Ops Analisis (9Router)",
        "subtitle": "Susun prioritas penanganan",
        "agentHandle": "raka-ops",
        "promptTemplate": "Analisis snapshot operasional Ebrystore & NataGamestore berikut:\n{{nodes.qry_health.summary}}\n\nBerikan 3 tindakan prioritas paling cepat dan aman untuk tim/Owner."
      }
    },
    {
      "id": "act_task",
      "type": "ebryNode",
      "position": { "x": 1190, "y": 60 },
      "data": {
        "kind": "action",
        "label": "Buat Tugas + Alert #cs-eskalasi",
        "subtitle": "Catat ke admin_tasks & chat tim",
        "actionType": "create_admin_task",
        "targetChannel": "cs-eskalasi",
        "messageTemplate": "{{nodes.ai_raka.reply}}"
      }
    },
    {
      "id": "act_ok",
      "type": "ebryNode",
      "position": { "x": 900, "y": 270 },
      "data": {
        "kind": "action",
        "label": "Catat Status Sehat",
        "subtitle": "Tidak ada anomali aktif",
        "actionType": "noop_log",
        "messageTemplate": "Operasional Ebrystore & NataGamestore terpantau normal."
      }
    }
  ]'::jsonb,
  '[
    { "id": "e1", "source": "trig_ops", "target": "qry_health", "type": "ebryEdge" },
    { "id": "e2", "source": "qry_health", "target": "cond_anom", "type": "ebryEdge" },
    { "id": "e3", "source": "cond_anom", "sourceHandle": "true", "target": "ai_raka", "type": "ebryEdge", "data": { "label": "TRUE (Ada Isu)" } },
    { "id": "e4", "source": "ai_raka", "target": "act_task", "type": "ebryEdge" },
    { "id": "e5", "source": "cond_anom", "sourceHandle": "false", "target": "act_ok", "type": "ebryEdge", "data": { "label": "FALSE (Aman)" } }
  ]'::jsonb
),
(
  'n8n-ai-shift-handover-briefing',
  'Handover Shift Otomatis Pagi / Siang / Malam (Bima-ShiftLead -> #handover-shift)',
  'Dijalankan pada pergantian shift 07:00, 15:00, & 23:00 WIB: mengumpulkan data transaksi, tiket CS, dan keamanan 8 jam terakhir, lalu Bima-ShiftLead (9Router) menyusun Handover Manifest & memposting ke #handover-shift.',
  'shift_handover',
  'shift_rotation',
  'active',
  true,
  ARRAY['pagi','siang','malam']::text[],
  '[
    {
      "id": "trig_shift",
      "type": "ebryNode",
      "position": { "x": 40, "y": 160 },
      "data": {
        "kind": "trigger",
        "label": "Pergantian Shift WIB (07/15/23)",
        "subtitle": "Auto Clock-In/Out AI Workforce",
        "triggerEvent": "shift_rotation"
      }
    },
    {
      "id": "qry_biz",
      "type": "ebryNode",
      "position": { "x": 320, "y": 160 },
      "data": {
        "kind": "tool_query",
        "label": "Ambil Metrik Bisnis & Keamanan",
        "subtitle": "Order, CS, Digiflazz & Security Events",
        "queryKind": "ops_and_security_brief"
      }
    },
    {
      "id": "ai_bima",
      "type": "ebryNode",
      "position": { "x": 620, "y": 160 },
      "data": {
        "kind": "ai_agent",
        "label": "Bima-ShiftLead (9Router)",
        "subtitle": "Distilasi Handover Manifest",
        "agentHandle": "bima-shiftlead",
        "promptTemplate": "Susun ringkasan Handover Shift Ebrystore & NataGamestore untuk pergantian shift saat ini berdasarkan data nyata:\n{{prev.summary}}\n\nFormat padat 4-5 poin: 1) Transaksi & Digiflazz, 2) Tiket CS, 3) Keamanan, 4) Yang perlu keputusan Owner."
      }
    },
    {
      "id": "act_ho",
      "type": "ebryNode",
      "position": { "x": 940, "y": 160 },
      "data": {
        "kind": "action",
        "label": "Simpan Handover & Post #handover-shift",
        "subtitle": "Tercatat di staff_shift_handovers",
        "actionType": "record_shift_handover",
        "targetChannel": "handover-shift",
        "messageTemplate": "{{nodes.ai_bima.reply}}"
      }
    }
  ]'::jsonb,
  '[
    { "id": "e1", "source": "trig_shift", "target": "qry_biz", "type": "ebryEdge" },
    { "id": "e2", "source": "qry_biz", "target": "ai_bima", "type": "ebryEdge" },
    { "id": "e3", "source": "ai_bima", "target": "act_ho", "type": "ebryEdge" }
  ]'::jsonb
)
ON CONFLICT (slug) DO NOTHING;
