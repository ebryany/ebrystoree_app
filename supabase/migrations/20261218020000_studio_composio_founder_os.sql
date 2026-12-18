-- ============================================================================
-- STUDIO FOUNDER OS: COMPOSIO OAUTH HUB, MARKETING SKILLS PIPELINE &
-- AUTOMATED INVESTOR / CLIENT EMAIL OUTREACH PIPELINE
--
-- Prinsip Keamanan & Integritas (Supabase Postgres Best Practices + AGENTS.md):
--   1. Seluruh 6 tabel baru menerapkan ENABLE ROW LEVEL SECURITY (default-deny)
--      + REVOKE ALL dari PUBLIC/anon/authenticated, GRANT khusus service_role.
--   2. Proteksi anti-spam keras: tabel global `promo_outreach_suppressions`
--      mencegah pengiriman ulang permanen ke email/domain yang menolak atau bounce.
--   3. Idempotensi pengiriman email lewat UNIQUE `(lead_id, step_key)` pada
--      `promo_outreach_events` sehingga retry cron/worker tidak mengirim dobel.
--   4. Partial index pada antrean drip aktif untuk pemrosesan hemat CPU.
--
-- Rollback:
--   DROP TABLE IF EXISTS public.promo_outreach_events,
--     public.promo_outreach_leads, public.promo_outreach_suppressions,
--     public.promo_outreach_campaigns, public.promo_pipeline_runs,
--     public.promo_founder_skills CASCADE;
-- ============================================================================

-- 1. Tabel 1: Modular Skills Pipeline (5 Marketing Skills + 5 Outreach Skills)
CREATE TABLE IF NOT EXISTS public.promo_founder_skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  pipeline_kind text NOT NULL CHECK (pipeline_kind IN ('marketing', 'outreach')),
  step_order integer NOT NULL CHECK (step_order BETWEEN 1 AND 10),
  name text NOT NULL,
  description text NOT NULL,
  system_instruction text NOT NULL,
  is_enabled boolean NOT NULL DEFAULT true,
  config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_promo_founder_skills_kind_order
  ON public.promo_founder_skills (pipeline_kind, step_order);

-- 2. Tabel 2: Marketing 5-Skill Pipeline Runs (Playbooks, Multi-Channel Copy, Light Studio Banner, Publish Log)
CREATE TABLE IF NOT EXISTS public.promo_pipeline_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  playbook text NOT NULL CHECK (
    playbook IN (
      'build_in_public',
      'product_launch',
      'catalog_spotlight',
      'social_proof_zero_pii',
      'weekly_founder_digest'
    )
  ),
  title text NOT NULL,
  brief_input text NOT NULL,
  product_id uuid,
  target_channels text[] NOT NULL DEFAULT ARRAY['teras', 'whatsapp_founder']::text[],
  visual_mode text NOT NULL DEFAULT 'precision' CHECK (visual_mode IN ('precision', 'hybrid', 'text_only')),
  visual_format text NOT NULL DEFAULT 'story_9_16' CHECK (visual_format IN ('story_9_16', 'feed_4_5')),
  status text NOT NULL DEFAULT 'pending_approval' CHECK (
    status IN ('draft', 'pending_approval', 'approved', 'published', 'partial', 'failed', 'archived')
  ),
  channel_copies_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  banner_public_url text,
  banner_storage_path text,
  qa_report_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  skill_trace_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  publish_results_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL,
  approved_by uuid,
  approved_at timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_promo_pipeline_runs_created
  ON public.promo_pipeline_runs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_promo_pipeline_runs_status
  ON public.promo_pipeline_runs (status, created_at DESC);

-- 3. Tabel 3: Kampanye Investor & Enterprise Client Outreach
CREATE TABLE IF NOT EXISTS public.promo_outreach_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  target_segment text NOT NULL DEFAULT 'investor' CHECK (target_segment IN ('investor', 'client', 'partner')),
  status text NOT NULL DEFAULT 'paused' CHECK (status IN ('draft', 'active', 'paused', 'completed')),
  sender_name text NOT NULL DEFAULT 'Febryanus Tambing',
  sender_role text NOT NULL DEFAULT 'Founder, Ebrystore',
  founder_pitch_kb text NOT NULL,
  pitch_deck_url text,
  calendar_booking_url text,
  founder_wa_phone text,
  delivery_channel text NOT NULL DEFAULT 'composio_gmail' CHECK (
    delivery_channel IN ('composio_gmail', 'composio_gmail_draft')
  ),
  daily_send_limit integer NOT NULL DEFAULT 15 CHECK (daily_send_limit BETWEEN 1 AND 30),
  min_gap_minutes integer NOT NULL DEFAULT 4 CHECK (min_gap_minutes BETWEEN 2 AND 30),
  max_gap_minutes integer NOT NULL DEFAULT 8 CHECK (max_gap_minutes BETWEEN 3 AND 60),
  active_hour_start_wib integer NOT NULL DEFAULT 9 CHECK (active_hour_start_wib BETWEEN 6 AND 20),
  active_hour_end_wib integer NOT NULL DEFAULT 16 CHECK (active_hour_end_wib BETWEEN 8 AND 22),
  followup_1_delay_days integer NOT NULL DEFAULT 3 CHECK (followup_1_delay_days BETWEEN 1 AND 14),
  followup_2_delay_days integer NOT NULL DEFAULT 7 CHECK (followup_2_delay_days BETWEEN 2 AND 21),
  require_approval boolean NOT NULL DEFAULT true,
  kill_switch boolean NOT NULL DEFAULT false,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (max_gap_minutes >= min_gap_minutes),
  CHECK (active_hour_end_wib > active_hour_start_wib)
);

-- 4. Tabel 4: Daftar Suppression Global Permanen (Opt-Out / Bounce / Skip)
CREATE TABLE IF NOT EXISTS public.promo_outreach_suppressions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  reason text NOT NULL DEFAULT 'opt_out' CHECK (reason IN ('opt_out', 'bounce', 'manual_block', 'skip_reply')),
  note text,
  added_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Tabel 5: Lead CRM Investor / Klien Proyek + Draf Personal + Pelacakan Thread Gmail
CREATE TABLE IF NOT EXISTS public.promo_outreach_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.promo_outreach_campaigns(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (email = lower(email)),
  full_name text NOT NULL,
  company text NOT NULL DEFAULT '',
  role_title text NOT NULL DEFAULT '',
  lead_type text NOT NULL DEFAULT 'investor' CHECK (lead_type IN ('investor', 'client', 'partner')),
  focus_thesis text NOT NULL DEFAULT '',
  website_url text,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'csv', 'google_sheets', 'notion')),
  status text NOT NULL DEFAULT 'new' CHECK (
    status IN (
      'new',
      'drafted',
      'approved',
      'gmail_draft',
      'sent',
      'followup_1',
      'followup_2',
      'replied',
      'suppressed',
      'bounced',
      'failed'
    )
  ),
  research_angle text,
  email_subject text,
  email_body text,
  followup_1_body text,
  followup_2_body text,
  spam_check_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  gmail_draft_id text,
  gmail_thread_id text,
  gmail_message_id text,
  last_sent_at timestamptz,
  next_send_at timestamptz,
  replied_at timestamptz,
  reply_snippet text,
  suggested_reply text,
  last_error text,
  approved_by uuid,
  approved_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, email)
);

CREATE INDEX IF NOT EXISTS idx_promo_outreach_leads_campaign_status
  ON public.promo_outreach_leads (campaign_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_promo_outreach_leads_drip_due
  ON public.promo_outreach_leads (next_send_at ASC)
  WHERE status IN ('approved', 'sent', 'followup_1') AND next_send_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_promo_outreach_leads_reply_watch
  ON public.promo_outreach_leads (last_sent_at DESC)
  WHERE status IN ('sent', 'followup_1', 'followup_2') AND replied_at IS NULL;

-- 6. Tabel 6: Audit Log & Idempotensi Pengiriman Email Outreach
CREATE TABLE IF NOT EXISTS public.promo_outreach_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.promo_outreach_campaigns(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.promo_outreach_leads(id) ON DELETE CASCADE,
  step_key text NOT NULL,
  event_type text NOT NULL CHECK (
    event_type IN (
      'draft_generated',
      'approved',
      'gmail_draft_created',
      'email_sent',
      'followup_1_sent',
      'followup_2_sent',
      'reply_detected',
      'wa_alert_sent',
      'suppressed',
      'failed'
    )
  ),
  provider_ref text,
  detail_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lead_id, step_key)
);

CREATE INDEX IF NOT EXISTS idx_promo_outreach_events_lead
  ON public.promo_outreach_events (lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_promo_outreach_events_daily_sent
  ON public.promo_outreach_events (campaign_id, created_at DESC)
  WHERE event_type IN ('email_sent', 'followup_1_sent', 'followup_2_sent');

-- ============================================================================
-- RLS Default-Deny & Least Privilege
-- ============================================================================
ALTER TABLE public.promo_founder_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_pipeline_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_outreach_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_outreach_suppressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_outreach_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_outreach_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.promo_founder_skills FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.promo_pipeline_runs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.promo_outreach_campaigns FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.promo_outreach_suppressions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.promo_outreach_leads FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.promo_outreach_events FROM PUBLIC, anon, authenticated;

GRANT ALL ON public.promo_founder_skills TO service_role;
GRANT ALL ON public.promo_pipeline_runs TO service_role;
GRANT ALL ON public.promo_outreach_campaigns TO service_role;
GRANT ALL ON public.promo_outreach_suppressions TO service_role;
GRANT ALL ON public.promo_outreach_leads TO service_role;
GRANT ALL ON public.promo_outreach_events TO service_role;

-- ============================================================================
-- Seed 10 Modular Founder OS Skills + 1 Default Investor Outreach Campaign
-- ============================================================================
INSERT INTO public.promo_founder_skills (slug, pipeline_kind, step_order, name, description, system_instruction, config_json)
VALUES
  (
    'marketing_intake',
    'marketing',
    1,
    'Skill 1: Trigger & Context Intake',
    'Mengumpulkan brief Founder, data produk/order asli dari database (Zero-PII), serta Brand Vault Ebrystore.',
    'Ekstrak sudut nilai utama, target audiens, dan bukti nyata produk dari brief Founder tanpa mengarang fitur atau angka yang tidak ada.',
    '{"includeLiveCatalog": true, "zeroPiiStrict": true}'::jsonb
  ),
  (
    'marketing_copywriter',
    'marketing',
    2,
    'Skill 2: Multi-Channel Copywriter',
    'Memecah 1 ide menjadi copy siap tayang per kanal: Story WA (singkat), IG Feed, LinkedIn Founder, X/Twitter, dan Teras.',
    'Tulis copy berbahasa Indonesia alami, lugas, gaya SaaS modern tanpa basa-basi AI, tanpa em-dash, dan sesuaikan ritme tiap kanal. Pertahankan nama brand Ebrystore, Teras, TerasPPOB, dan QRIS.',
    '{"maxHeadlineWords": 7, "tone": "founder_direct"}'::jsonb
  ),
  (
    'marketing_visual_producer',
    'marketing',
    3,
    'Skill 3: Light Studio Visual Producer',
    'Merender banner presisi bergaya Light Studio (#FBFBFA + Electric Lime #C6F432) lewat Sharp tanpa typo.',
    'Hasilkan headline visual maksimal 6 kata, subheadline maksimal 14 kata, dan 3 poin fitur padat agar terbaca tajam di layar ponsel.',
    '{"theme": "light_studio_precision", "defaultFormat": "story_9_16"}'::jsonb
  ),
  (
    'marketing_qa_guard',
    'marketing',
    4,
    'Skill 4: QA & Compliance Guard',
    'Memeriksa larangan klaim akademik, kebocoran PII, ejaan, panjang teks, dan tanda baca anti-slop sebelum Approval.',
    'Tolak atau beri peringatan bila ada klaim ilegal, nomor HP/email pelanggan, atau klaim palsu. Pastikan CTA mengarah ke app.ebrystore.my.id.',
    '{"blockOnProhibitedClaims": true, "scrubPii": true}'::jsonb
  ),
  (
    'marketing_publisher',
    'marketing',
    5,
    'Skill 5: Multi-Channel Publisher (Composio + Teras + OpenWA)',
    'Menerbitkan ke Teras, LinkedIn/Instagram/Google Drive/Notion lewat Composio, dan mengirim paket Story ke WA Founder.',
    'Hanya eksekusi publikasi setelah status disetujui Founder. Catat permalink dan status per kanal secara transparan.',
    '{"requireApproval": true}'::jsonb
  ),
  (
    'outreach_lead_research',
    'outreach',
    1,
    'Skill 1: Lead Intake & Thesis Framing',
    'Menganalisis profil investor/klien, fokus sektor, dan kecocokan strategis dengan ekosistem Ebrystore.',
    'Identifikasi 1 titik temu paling relevan antara fokus investasi/kebutuhan proyek target dengan produk nyata Ebrystore (Marketplace Digital, Escrow, Teras, TerasPPOB, QRIS 0% UMI).',
    '{"requireVerifiedFacts": true}'::jsonb
  ),
  (
    'outreach_pitch_writer',
    'outreach',
    2,
    'Skill 2: Personalized Pitch Writer',
    'Menulis email personal 120-160 kata beserta 2 follow-up sopan untuk thread yang sama.',
    'Tulis email founder-to-founder yang ringkas (120-160 kata), sopan, tanpa hiperbola, fokus pada produk live app.ebrystore.my.id, dan akhiri dengan CTA ringan 15 menit serta kalimat keluar sopan.',
    '{"minWords": 90, "maxWords": 175, "language": "auto_match"}'::jsonb
  ),
  (
    'outreach_antispam_guard',
    'outreach',
    3,
    'Skill 3: Anti-Spam & Suppression Guard',
    'Memblokir alamat pada Suppression List, menyaring frasa spam, dan memverifikasi kalimat opt-out sopan.',
    'Fail-closed bila penerima ada di daftar suppression/bounce, memiliki kata spam agresif, atau tidak mencantumkan opsi berhenti yang jelas.',
    '{"requireOptOutLine": true, "blockAllCapsSubject": true}'::jsonb
  ),
  (
    'outreach_smart_drip',
    'outreach',
    4,
    'Skill 4: Approval Gate & Smart Drip Sender',
    'Mengirim bertahap via Composio Gmail (atau Gmail Draft) khusus jam kerja WIB dengan jeda acak 4-8 menit dan batas 15-30/hari.',
    'Hormati batas warm-up harian, jam kerja 09.00-16.00 WIB, dan idempotensi thread agar reputasi domain pengirim tetap bersih.',
    '{"maxDailyHardCap": 30}'::jsonb
  ),
  (
    'outreach_reply_followup',
    'outreach',
    5,
    'Skill 5: Reply Detector & WA Founder Alert',
    'Memantau balasan di thread Gmail via Composio, menghentikan follow-up otomatis saat dibalas, dan mengirim ringkasan ke WA Founder.',
    'Begitu balasan masuk: hentikan follow-up, deteksi opt-out (skip/stop/unsubscribe), atau susun draf balasan + slot Google Calendar lalu kabari WA Founder.',
    '{"autoStopOnReply": true, "autoSuppressOnSkip": true}'::jsonb
  )
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.promo_outreach_campaigns (
  slug,
  name,
  target_segment,
  status,
  sender_name,
  sender_role,
  founder_pitch_kb,
  daily_send_limit,
  require_approval
)
VALUES (
  'ebrystore-founder-investor-outreach',
  'Ebrystore Investor & Strategic Partner Outreach',
  'investor',
  'paused',
  'Febryanus Tambing',
  'Founder, Ebrystore',
  E'Ebrystore (https://app.ebrystore.my.id) adalah ekosistem marketplace produk digital, jasa dengan perlindungan Escrow otomatis, jejaring sosial kreator (Teras), dan layanan tagihan instan 24 jam (TerasPPOB) yang dibangun di Indonesia.\nKeunggulan produk live:\n1. Transaksi QRIS otomatis (termasuk kanal QRIS UMI 0% MDR untuk nominal <= Rp500.000 dengan auto-failover multi-gateway).\n2. Sistem rekber / escrow terintegrasi untuk jasa & produk digital dengan struk instan.\n3. Komunitas kreator Teras + aplikasi mobile untuk retensi organik tanpa ketergantungan iklan berbayar.\n4. Infrastruktur produksi mandiri (TanStack Start, Supabase PostgreSQL, Valkey, BullMQ, multi-worker VPS).\nTujuan kolaborasi: menjajaki investasi strategis / kemitraan proyek untuk mempercepat akuisisi seller, ekspansi transaksi PPOB/digital, dan rilis publik aplikasi mobile.',
  15,
  true
)
ON CONFLICT (slug) DO NOTHING;
