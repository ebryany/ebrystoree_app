-- ============================================================================
-- EbryOS Staff ERP (`staff.ebrystore.com`) — Full Database Suite
-- - Core HRIS, Digital Contracts (EbrySign), Assets, 1-Click Offboarding
-- - Live Attendance, Shift Schedule, Shift Handover, Leave & Reimbursements
-- - Commission Engine, Payroll Engine ID (PPh 21 TER PP 58/2023 + BPJS), EbryFlex EWA
-- - Real-Time Team Channels, Unified CS Inbox & Canned Replies
-- - EbryFlow Visual DAG Canvas (n8n-style), EbrySkill (SKILL.md), & Internal SOPs
-- - OWASP Top 10 (2025/2026) & UU PDP Hardening: FORCE RLS, REVOKE, Anti-Self-Approval RPCs
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Permissions & Least-Privilege Role Seed
-- ----------------------------------------------------------------------------

INSERT INTO public.permissions (key, group_name, description, is_transactional) VALUES
  ('staff.portal.view',        'Karyawan',  'Mengakses portal karyawan staff.ebrystore.com', false),
  ('staff.directory.view',     'Karyawan',  'Melihat direktori tim, status shift, dan struktur divisi', false),
  ('staff.hr.manage',          'Karyawan',  'Mengelola profil karyawan, onboarding, aset, dan offboarding 1-klik', true),
  ('staff.shifts.manage',      'Karyawan',  'Mengatur jadwal shift dan memantau presensi seluruh tim', false),
  ('staff.approvals.manage',   'Karyawan',  'Menyetujui pengajuan cuti, izin, lembur, dan reimbursement', true),
  ('staff.payroll.view_own',   'Karyawan',  'Melihat slip gaji, komisi pribadi, dan mengajukan EbryFlex EWA', false),
  ('staff.payroll.manage',     'Karyawan',  'Menyiapkan draf payroll bulanan, komisi, dan perhitungan PPh 21 TER/BPJS', true),
  ('staff.payroll.approve',    'Karyawan',  'Menyetujui finalisasi payroll dan auto-journal OPEX ke Scale Produk', true),
  ('staff.contracts.manage',   'Karyawan',  'Membuat dan mengelola kontrak PKWT/Freelance/NDA digital (EbrySign)', true),
  ('staff.flows.view',         'Otomasi',   'Melihat kanvas EbryFlow, riwayat eksekusi, dan Interactive SOP', false),
  ('staff.flows.trigger',      'Otomasi',   'Memicu alur komunikasi EbryFlow dan Dry-Run simulasi', false),
  ('staff.flows.manage',       'Otomasi',   'Membuat, mengedit, dan menerbitkan alur EbryFlow & EbrySkill', true),
  ('staff.composio.manage',    'Otomasi',   'Mengelola integrasi Composio HR Ops (Calendar, Drive, Gmail, Sheets, GitHub)', true),
  ('cs.tickets.view',          'CS & Chat', 'Melihat antrean Unified CS Inbox dan tiket pelanggan', false),
  ('cs.tickets.reply',         'CS & Chat', 'Membalas tiket CS, memakai canned replies, dan eskalasi tiket', false),
  ('cs.tickets.assign',        'CS & Chat', 'Mendelegasikan dan memindahkan tiket CS antar-agen', false),
  ('cs.whatsapp.handover',     'CS & Chat', 'Mengambil alih sesi WhatsApp CS tanpa akses settings sistem', false),
  ('sop.view',                 'Karyawan',  'Membaca SOP internal dan mengonfirmasi pemahaman SOP', false),
  ('sop.manage',               'Karyawan',  'Membuat dan memperbarui dokumen SOP & pengumuman internal', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.role_permissions (role, permission_key) VALUES
  -- Semua staf operasional mendapat akses dasar portal karyawan, chat tim, SOP, & slip gaji pribadi
  ('operator', 'staff.portal.view'),
  ('operator', 'staff.directory.view'),
  ('operator', 'staff.payroll.view_own'),
  ('operator', 'staff.flows.view'),
  ('operator', 'staff.flows.trigger'),
  ('operator', 'sop.view'),

  ('support',  'staff.portal.view'),
  ('support',  'staff.directory.view'),
  ('support',  'staff.payroll.view_own'),
  ('support',  'staff.flows.view'),
  ('support',  'staff.flows.trigger'),
  ('support',  'sop.view'),
  ('support',  'cs.tickets.view'),
  ('support',  'cs.tickets.reply'),
  ('support',  'cs.whatsapp.handover'),

  ('finance',  'staff.portal.view'),
  ('finance',  'staff.directory.view'),
  ('finance',  'staff.payroll.view_own'),
  ('finance',  'staff.payroll.manage'),
  ('finance',  'staff.flows.view'),
  ('finance',  'staff.flows.trigger'),
  ('finance',  'sop.view'),
  ('finance',  'tasks.view'),

  ('admin',    'staff.portal.view'),
  ('admin',    'staff.directory.view'),
  ('admin',    'staff.hr.manage'),
  ('admin',    'staff.shifts.manage'),
  ('admin',    'staff.approvals.manage'),
  ('admin',    'staff.payroll.view_own'),
  ('admin',    'staff.payroll.manage'),
  ('admin',    'staff.contracts.manage'),
  ('admin',    'staff.flows.view'),
  ('admin',    'staff.flows.trigger'),
  ('admin',    'staff.flows.manage'),
  ('admin',    'staff.composio.manage'),
  ('admin',    'cs.tickets.view'),
  ('admin',    'cs.tickets.reply'),
  ('admin',    'cs.tickets.assign'),
  ('admin',    'cs.whatsapp.handover'),
  ('admin',    'sop.view'),
  ('admin',    'sop.manage')
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Core HRIS: Profil Karyawan, Kontrak Digital (EbrySign), Aset & Offboarding
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.staff_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  employee_code text NOT NULL UNIQUE CHECK (employee_code ~ '^EMP-[0-9A-Z]{3,16}$'),
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 2 AND 120),
  department text NOT NULL DEFAULT 'operations' CHECK (department IN (
    'operations', 'customer_support', 'finance', 'marketplace_ops', 'engineering', 'growth', 'executive'
  )),
  job_title text NOT NULL DEFAULT 'Staff Operasional' CHECK (length(btrim(job_title)) BETWEEN 2 AND 100),
  employment_type text NOT NULL DEFAULT 'full_time' CHECK (employment_type IN ('full_time', 'part_time', 'freelance', 'intern')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_leave', 'suspended', 'offboarded')),
  manager_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ptkp_status text NOT NULL DEFAULT 'TK/0' CHECK (ptkp_status IN ('TK/0','TK/1','TK/2','TK/3','K/0','K/1','K/2','K/3')),
  base_salary_idr bigint NOT NULL DEFAULT 0 CHECK (base_salary_idr >= 0 AND base_salary_idr <= 500000000),
  fixed_allowance_idr bigint NOT NULL DEFAULT 0 CHECK (fixed_allowance_idr >= 0 AND fixed_allowance_idr <= 200000000),
  commission_rate_bps integer NOT NULL DEFAULT 1500 CHECK (commission_rate_bps BETWEEN 0 AND 8000),
  bpjs_kes_active boolean NOT NULL DEFAULT true,
  bpjs_tk_active boolean NOT NULL DEFAULT true,
  availability_status text NOT NULL DEFAULT 'offline' CHECK (availability_status IN ('online', 'break', 'busy', 'offline')),
  availability_note text CHECK (availability_note IS NULL OR length(availability_note) <= 160),
  bank_name text CHECK (bank_name IS NULL OR length(bank_name) <= 60),
  bank_account_encrypted text,
  bank_account_masked text CHECK (bank_account_masked IS NULL OR length(bank_account_masked) <= 32),
  bank_holder_name text CHECK (bank_holder_name IS NULL OR length(bank_holder_name) <= 100),
  nik_encrypted text,
  npwp_encrypted text,
  joined_at date NOT NULL DEFAULT CURRENT_DATE,
  offboarded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_profiles_dept_status ON public.staff_profiles (department, status);
CREATE INDEX IF NOT EXISTS idx_staff_profiles_avail ON public.staff_profiles (availability_status) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS public.staff_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  contract_number text NOT NULL UNIQUE CHECK (length(btrim(contract_number)) BETWEEN 4 AND 48),
  contract_type text NOT NULL CHECK (contract_type IN ('pkwt', 'pkwtt', 'freelance', 'nda', 'sp')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 160),
  body_markdown text NOT NULL CHECK (length(body_markdown) BETWEEN 10 AND 40000),
  document_sha256 text NOT NULL CHECK (document_sha256 ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'signed', 'void')),
  signed_at timestamptz,
  signer_name text,
  signature_hash text,
  signature_ip text,
  signature_ua_hash text,
  drive_file_id text,
  valid_from date,
  valid_until date,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_contracts_user ON public.staff_contracts (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.staff_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  asset_code text NOT NULL CHECK (length(btrim(asset_code)) BETWEEN 2 AND 48),
  asset_name text NOT NULL CHECK (length(btrim(asset_name)) BETWEEN 2 AND 120),
  category text NOT NULL DEFAULT 'device' CHECK (category IN ('device', 'account', 'license', 'access_card', 'other')),
  serial_or_account text,
  status text NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned', 'returned', 'lost')),
  assigned_at date NOT NULL DEFAULT CURRENT_DATE,
  returned_at date,
  note text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_assets_user ON public.staff_assets (user_id, status);

CREATE TABLE IF NOT EXISTS public.staff_offboarding_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES auth.users(id),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 400),
  revoked_roles text[] NOT NULL DEFAULT '{}',
  reassigned_tasks_count integer NOT NULL DEFAULT 0,
  reassigned_tickets_count integer NOT NULL DEFAULT 0,
  pending_assets_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 3. Live Attendance, Shifts, Handover, Leave & Reimbursements
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.staff_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  shift_date date NOT NULL,
  shift_name text NOT NULL DEFAULT 'Reguler' CHECK (length(btrim(shift_name)) BETWEEN 2 AND 60),
  start_time text NOT NULL CHECK (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time text NOT NULL CHECK (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  work_mode text NOT NULL DEFAULT 'wfh' CHECK (work_mode IN ('wfo', 'wfh', 'hybrid')),
  department text NOT NULL DEFAULT 'operations',
  notes text CHECK (notes IS NULL OR length(notes) <= 300),
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, shift_date, start_time)
);

CREATE INDEX IF NOT EXISTS idx_staff_shifts_date ON public.staff_shifts (shift_date DESC, department);

CREATE TABLE IF NOT EXISTS public.staff_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  work_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta')::date,
  clock_in_at timestamptz,
  clock_out_at timestamptz,
  work_mode text NOT NULL DEFAULT 'wfh' CHECK (work_mode IN ('wfo', 'wfh', 'hybrid')),
  late_minutes integer NOT NULL DEFAULT 0 CHECK (late_minutes >= 0 AND late_minutes <= 720),
  overtime_minutes integer NOT NULL DEFAULT 0 CHECK (overtime_minutes >= 0 AND overtime_minutes <= 720),
  daily_summary text CHECK (daily_summary IS NULL OR length(daily_summary) <= 800),
  ai_briefing_summary text CHECK (ai_briefing_summary IS NULL OR length(ai_briefing_summary) <= 1200),
  status text NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'late', 'half_day', 'leave', 'absent')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, work_date)
);

CREATE INDEX IF NOT EXISTS idx_staff_attendance_date ON public.staff_attendance (work_date DESC, user_id);

CREATE TABLE IF NOT EXISTS public.staff_shift_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  department text NOT NULL DEFAULT 'customer_support',
  shift_label text NOT NULL CHECK (length(btrim(shift_label)) BETWEEN 2 AND 80),
  summary text NOT NULL CHECK (length(btrim(summary)) BETWEEN 5 AND 2000),
  open_items_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  acknowledged_by uuid REFERENCES auth.users(id),
  acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_handovers_created ON public.staff_shift_handovers (created_at DESC, department);

CREATE TABLE IF NOT EXISTS public.staff_leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_type text NOT NULL CHECK (request_type IN ('annual', 'sick', 'permit', 'overtime')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  overtime_hours numeric(5,2) NOT NULL DEFAULT 0 CHECK (overtime_hours >= 0 AND overtime_hours <= 40),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 600),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reviewer_id uuid REFERENCES auth.users(id),
  review_note text CHECK (review_note IS NULL OR length(review_note) <= 400),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_staff_leaves_status ON public.staff_leave_requests (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.staff_reimbursements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('internet', 'transport', 'software', 'operations', 'client_meeting', 'other')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 140),
  amount_idr bigint NOT NULL CHECK (amount_idr > 0 AND amount_idr <= 100000000),
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  note text CHECK (note IS NULL OR length(note) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'paid')),
  reviewer_id uuid REFERENCES auth.users(id),
  review_note text CHECK (review_note IS NULL OR length(review_note) <= 400),
  reviewed_at timestamptz,
  payroll_run_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_reimb_status ON public.staff_reimbursements (status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. Commission Engine, Payroll ID (PPh 21 TER + BPJS) & EbryFlex EWA
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.staff_payroll_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_month text NOT NULL UNIQUE CHECK (period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'paid')),
  total_gross_idr bigint NOT NULL DEFAULT 0,
  total_pph21_idr bigint NOT NULL DEFAULT 0,
  total_bpjs_employee_idr bigint NOT NULL DEFAULT 0,
  total_bpjs_employer_idr bigint NOT NULL DEFAULT 0,
  total_commission_idr bigint NOT NULL DEFAULT 0,
  total_reimbursement_idr bigint NOT NULL DEFAULT 0,
  total_ewa_deduction_idr bigint NOT NULL DEFAULT 0,
  total_net_idr bigint NOT NULL DEFAULT 0,
  employee_count integer NOT NULL DEFAULT 0,
  opex_expense_id uuid REFERENCES public.platform_operating_expenses(id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users(id),
  approved_by uuid REFERENCES auth.users(id),
  approved_at timestamptz,
  paid_at timestamptz,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.staff_payslips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_run_id uuid NOT NULL REFERENCES public.staff_payroll_runs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  period_month text NOT NULL CHECK (period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  ptkp_status text NOT NULL DEFAULT 'TK/0',
  ter_category text NOT NULL DEFAULT 'A' CHECK (ter_category IN ('A', 'B', 'C')),
  ter_rate_bps integer NOT NULL DEFAULT 0,
  base_salary_idr bigint NOT NULL DEFAULT 0,
  fixed_allowance_idr bigint NOT NULL DEFAULT 0,
  overtime_idr bigint NOT NULL DEFAULT 0,
  commission_idr bigint NOT NULL DEFAULT 0,
  reimbursement_idr bigint NOT NULL DEFAULT 0,
  bpjs_employer_taxable_idr bigint NOT NULL DEFAULT 0,
  gross_idr bigint NOT NULL DEFAULT 0,
  pph21_idr bigint NOT NULL DEFAULT 0,
  bpjs_kes_employee_idr bigint NOT NULL DEFAULT 0,
  bpjs_tk_employee_idr bigint NOT NULL DEFAULT 0,
  bpjs_kes_employer_idr bigint NOT NULL DEFAULT 0,
  bpjs_tk_employer_idr bigint NOT NULL DEFAULT 0,
  ewa_deduction_idr bigint NOT NULL DEFAULT 0,
  other_deduction_idr bigint NOT NULL DEFAULT 0,
  net_pay_idr bigint NOT NULL DEFAULT 0,
  breakdown_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (period_month, user_id)
);

CREATE INDEX IF NOT EXISTS idx_staff_payslips_user ON public.staff_payslips (user_id, period_month DESC);

CREATE TABLE IF NOT EXISTS public.staff_commission_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id uuid NOT NULL,
  order_number text NOT NULL,
  service_title text NOT NULL,
  order_amount_idr bigint NOT NULL CHECK (order_amount_idr >= 0),
  commission_rate_bps integer NOT NULL CHECK (commission_rate_bps BETWEEN 0 AND 8000),
  commission_idr bigint NOT NULL CHECK (commission_idr >= 0),
  status text NOT NULL DEFAULT 'accrued' CHECK (status IN ('accrued', 'included_in_payroll', 'paid', 'reversed')),
  payroll_run_id uuid REFERENCES public.staff_payroll_runs(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, staff_user_id)
);

CREATE INDEX IF NOT EXISTS idx_staff_commission_user ON public.staff_commission_ledger (staff_user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.staff_ewa_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  period_month text NOT NULL CHECK (period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  amount_idr bigint NOT NULL CHECK (amount_idr >= 50000 AND amount_idr <= 50000000),
  eligible_cap_idr bigint NOT NULL CHECK (eligible_cap_idr >= 0),
  source_type text NOT NULL DEFAULT 'earned_wage' CHECK (source_type IN ('commission', 'earned_wage')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 400),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'disbursed', 'deducted')),
  reviewer_id uuid REFERENCES auth.users(id),
  review_note text CHECK (review_note IS NULL OR length(review_note) <= 400),
  reviewed_at timestamptz,
  payroll_run_id uuid REFERENCES public.staff_payroll_runs(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_ewa_user ON public.staff_ewa_requests (user_id, period_month DESC);

-- ----------------------------------------------------------------------------
-- 5. Real-Time Team Channels, Unified CS Inbox & Canned Replies
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.staff_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{2,40}$'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 60),
  description text NOT NULL DEFAULT '',
  department text NOT NULL DEFAULT 'all',
  is_private boolean NOT NULL DEFAULT false,
  is_default boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.staff_channel_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id uuid NOT NULL REFERENCES public.staff_channels(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  sender_name text NOT NULL DEFAULT 'Sistem EbryFlow',
  sender_role text NOT NULL DEFAULT 'staff',
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'smart_card', 'approval_card', 'flow_result', 'system')),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_ch_msg_channel ON public.staff_channel_messages (channel_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.cs_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number text NOT NULL UNIQUE CHECK (length(btrim(ticket_number)) BETWEEN 4 AND 40),
  channel text NOT NULL CHECK (channel IN ('web_chat', 'whatsapp_handover', 'po_custom', 'complaint', 'internal')),
  source_ref_id text,
  customer_name text NOT NULL CHECK (length(btrim(customer_name)) BETWEEN 1 AND 120),
  customer_contact_masked text,
  customer_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  subject text NOT NULL CHECK (length(btrim(subject)) BETWEEN 2 AND 200),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_customer', 'escalated', 'resolved', 'closed')),
  assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  department text NOT NULL DEFAULT 'customer_support',
  first_response_at timestamptz,
  sla_due_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  resolved_at timestamptz,
  csat_score integer CHECK (csat_score IS NULL OR csat_score BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cs_tickets_status_assigned ON public.cs_tickets (status, assigned_to, sla_due_at);

CREATE TABLE IF NOT EXISTS public.cs_ticket_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.cs_tickets(id) ON DELETE CASCADE,
  sender_type text NOT NULL CHECK (sender_type IN ('customer', 'staff', 'ai_draft', 'system')),
  sender_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  sender_name text NOT NULL DEFAULT 'Tim CS',
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  is_internal_note boolean NOT NULL DEFAULT false,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cs_ticket_msgs_ticket ON public.cs_ticket_messages (ticket_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.cs_canned_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shortcut text NOT NULL UNIQUE CHECK (shortcut ~ '^/[a-z0-9-]{2,32}$'),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 2 AND 100),
  category text NOT NULL DEFAULT 'general',
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 4 AND 2000),
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 6. EbryFlow Interactive Canvas (n8n-Style), EbrySkill (SKILL.md) & SOPs
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.staff_flows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{2,64}$'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 120),
  description text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'communication' CHECK (category IN ('communication', 'escalation', 'hr_approval', 'shift_handover', 'sop_tree')),
  trigger_type text NOT NULL DEFAULT 'manual',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'paused')),
  nodes_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  edges_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1,
  is_template boolean NOT NULL DEFAULT false,
  run_count integer NOT NULL DEFAULT 0,
  last_run_at timestamptz,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.staff_flow_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id uuid NOT NULL REFERENCES public.staff_flows(id) ON DELETE CASCADE,
  flow_name text NOT NULL,
  trigger_source text NOT NULL DEFAULT 'manual',
  triggered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  is_dry_run boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'waiting_approval', 'completed', 'failed')),
  input_summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  output_summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  step_count integer NOT NULL DEFAULT 0,
  duration_ms integer NOT NULL DEFAULT 0,
  error_message text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_staff_flow_runs_flow ON public.staff_flow_runs (flow_id, started_at DESC);

CREATE TABLE IF NOT EXISTS public.staff_flow_run_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.staff_flow_runs(id) ON DELETE CASCADE,
  node_id text NOT NULL,
  node_type text NOT NULL,
  node_label text NOT NULL,
  edge_id text,
  status text NOT NULL CHECK (status IN ('running', 'done', 'waiting', 'skipped', 'failed')),
  duration_ms integer NOT NULL DEFAULT 0,
  summary_text text NOT NULL DEFAULT '',
  payload_masked_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  executed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_flow_steps_run ON public.staff_flow_run_steps (run_id, executed_at ASC);

CREATE TABLE IF NOT EXISTS public.staff_skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{2,64}$'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 120),
  department text NOT NULL DEFAULT 'all',
  version text NOT NULL DEFAULT '1.0.0',
  description text NOT NULL DEFAULT '',
  skill_markdown text NOT NULL CHECK (length(skill_markdown) BETWEEN 10 AND 20000),
  allowed_mcp_tools text[] NOT NULL DEFAULT '{}',
  allowed_composio_actions text[] NOT NULL DEFAULT '{}',
  requires_human_approval boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.internal_sops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{2,64}$'),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 160),
  department text NOT NULL DEFAULT 'all',
  version integer NOT NULL DEFAULT 1,
  summary text NOT NULL DEFAULT '',
  content_markdown text NOT NULL CHECK (length(content_markdown) BETWEEN 10 AND 30000),
  flow_id uuid REFERENCES public.staff_flows(id) ON DELETE SET NULL,
  requires_ack boolean NOT NULL DEFAULT true,
  is_published boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.internal_sop_acks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sop_id uuid NOT NULL REFERENCES public.internal_sops(id) ON DELETE CASCADE,
  version integer NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  acknowledged_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sop_id, version, user_id)
);

CREATE TABLE IF NOT EXISTS public.internal_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 160),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 5 AND 4000),
  department text NOT NULL DEFAULT 'all',
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'important', 'urgent')),
  pinned boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 7. Seed Default Data (Channels, Canned Replies, 6 EbryFlow Templates, 5 Skills, 4 SOPs)
-- ----------------------------------------------------------------------------

INSERT INTO public.staff_channels (slug, name, description, department, is_private, is_default) VALUES
  ('umum',           '#umum',           'Koordinasi harian seluruh tim Ebrystore dan info lintas divisi.', 'all', false, true),
  ('cs-eskalasi',    '#cs-eskalasi',    'Eskalasi tiket pelanggan, kendala pembayaran, dan alert SLA CS.', 'customer_support', false, true),
  ('operator-jasa',  '#operator-jasa',  'Brief pengerjaan jasa akademik, revisi mendesak, dan estafet operator.', 'operations', false, true),
  ('finance-ops',    '#finance-ops',    'Verifikasi transfer manual, komplain refund, dan rekonsiliasi payout.', 'finance', false, true),
  ('handover-shift', '#handover-shift', 'Ringkasan serah-terima shift harian dan status gangguan PPOB.', 'all', false, true)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.cs_canned_replies (shortcut, title, category, body) VALUES
  ('/sapa',        'Sapaan Ramah CS Ebrystore',     'general',   'Halo Kak, terima kasih sudah menghubungi tim Ebrystore. Ada nomor pesanan atau kendala yang bisa saya bantu cek sekarang?'),
  ('/cek-qris',    'Pengecekan Pembayaran QRIS',    'payment',   'Baik Kak, pembayaran QRIS biasanya terverifikasi otomatis dalam 10-30 detik. Mohon kirimkan nomor invoice/pesanan agar saya periksa langsung di sistem.'),
  ('/ppob-delay',  'Informasi Antrean PPOB',        'ppob',      'Mohon maaf atas keterlambatannya Kak. Transaksi PPOB sedang dalam antrean operator penyedia dan akan otomatis masuk atau refund ke Saldo Ebrystore jika gagal dalam 15 menit.'),
  ('/revisi-jasa', 'Konfirmasi Permintaan Revisi',  'service',   'Permintaan revisi Kakak sudah kami teruskan ke Operator yang bertugas. Mohon cantumkan poin revisi secara rinci agar hasil perbaikan langsung sesuai harapan.'),
  ('/eskalasi',    'Eskalasi ke Finance / Lead',    'escalation','Kendala ini sudah saya eskalasikan ke tim Finance & Supervisor dengan prioritas tinggi. Kami akan menghubungi Kakak kembali maksimal dalam 30 menit.'),
  ('/selesai',     'Penutup Tiket CS',              'general',   'Terima kasih sudah bertransaksi di Ebrystore Kak. Jika ada kebutuhan lain, silakan hubungi kami kembali kapan saja.')
ON CONFLICT (shortcut) DO NOTHING;

INSERT INTO public.staff_flows (slug, name, description, category, trigger_type, status, is_template, nodes_json, edges_json) VALUES
  (
    'cs-anti-idle-escalation',
    'Eskalasi CS Anti-Dianggurkan (SLA 10 Menit)',
    'Membagi chat masuk ke CS yang sedang Online Shift; jika belum dibalas dalam 10 menit, otomatis eskalasi ke Supervisor & Telegram.',
    'escalation',
    'cs_ticket_created',
    'active',
    true,
    '[
      {"id":"n1","type":"ebryNode","position":{"x":40,"y":120},"data":{"kind":"trigger","label":"WA / Web Chat Masuk","subtitle":"Trigger: cs_ticket_created","channel":"whatsapp_handover"}},
      {"id":"n2","type":"ebryNode","position":{"x":310,"y":120},"data":{"kind":"skill","label":"AI Triage & Cek Shift","subtitle":"Skill: skill-cs-refund-triage","skillSlug":"skill-cs-refund-triage"}},
      {"id":"n3","type":"ebryNode","position":{"x":590,"y":40},"data":{"kind":"action","label":"Assign CS Paling Sepi","subtitle":"Least-Busy Online Shift + Push","actionType":"assign_least_busy_cs"}},
      {"id":"n4","type":"ebryNode","position":{"x":590,"y":210},"data":{"kind":"action","label":"Balas AI & Tiket Shift Pagi","subtitle":"Di luar jam shift aktif","actionType":"post_channel_message","targetChannel":"cs-eskalasi"}},
      {"id":"n5","type":"ebryNode","position":{"x":880,"y":40},"data":{"kind":"delay","label":"Timer SLA 10 Menit","subtitle":"Cek First Response Time","delayMinutes":10}},
      {"id":"n6","type":"ebryNode","position":{"x":1150,"y":40},"data":{"kind":"action","label":"Alert Telegram & #cs-eskalasi","subtitle":"Eskalasi ke Team Lead","actionType":"notify_telegram_and_channel","targetChannel":"cs-eskalasi"}}
    ]'::jsonb,
    '[
      {"id":"e1-2","source":"n1","target":"n2","type":"ebryEdge","data":{"label":"Masuk"}},
      {"id":"e2-3","source":"n2","target":"n3","type":"ebryEdge","data":{"label":"CS Online"}},
      {"id":"e2-4","source":"n2","target":"n4","type":"ebryEdge","data":{"label":"Offline"}},
      {"id":"e3-5","source":"n3","target":"n5","type":"ebryEdge","data":{"label":"Pantau SLA"}},
      {"id":"e5-6","source":"n5","target":"n6","type":"ebryEdge","data":{"label":"Belum Dibalas"}}
    ]'::jsonb
  ),
  (
    'operator-deadline-guardian',
    'Penjaga Deadline Operator Jasa & Akademik',
    'Memantau order jasa aktif; mengirim brief otomatis dan memperingatkan Operator + Supervisor bila progres < 80% pada H-4 jam.',
    'communication',
    'order_assigned',
    'active',
    true,
    '[
      {"id":"n1","type":"ebryNode","position":{"x":40,"y":120},"data":{"kind":"trigger","label":"Order Jasa Ditugaskan","subtitle":"Trigger: operator_assignments"}},
      {"id":"n2","type":"ebryNode","position":{"x":320,"y":120},"data":{"kind":"action","label":"Kirim Brief & Push Notif","subtitle":"Notifikasi In-App + #operator-jasa","actionType":"post_channel_message","targetChannel":"operator-jasa"}},
      {"id":"n3","type":"ebryNode","position":{"x":610,"y":120},"data":{"kind":"delay","label":"Cek Progres H-4 Jam","subtitle":"Evaluasi persentase progres","delayMinutes":240}},
      {"id":"n4","type":"ebryNode","position":{"x":900,"y":120},"data":{"kind":"condition","label":"Progres < 80%?","subtitle":"Threshold risiko SLA"}},
      {"id":"n5","type":"ebryNode","position":{"x":1180,"y":120},"data":{"kind":"action","label":"Alert Operator & Team Lead","subtitle":"Telegram + Tugas Eskalasi","actionType":"create_admin_task"}}
    ]'::jsonb,
    '[
      {"id":"e1-2","source":"n1","target":"n2","type":"ebryEdge"},
      {"id":"e2-3","source":"n2","target":"n3","type":"ebryEdge"},
      {"id":"e3-4","source":"n3","target":"n4","type":"ebryEdge"},
      {"id":"e4-5","source":"n4","target":"n5","type":"ebryEdge","data":{"label":"Ya (<80%)"}}
    ]'::jsonb
  ),
  (
    'escrow-complaint-dual-control',
    'Eskalasi Komplain Escrow & Refund > Rp250rb',
    'AI merangkum kronologi sengketa, membuat tiket prioritas tinggi, dan menahan gerbang approval untuk Finance & Founder.',
    'escalation',
    'complaint_opened',
    'active',
    true,
    '[
      {"id":"n1","type":"ebryNode","position":{"x":40,"y":120},"data":{"kind":"trigger","label":"Komplain Escrow Dibuka","subtitle":"Trigger: marketplace_service_orders"}},
      {"id":"n2","type":"ebryNode","position":{"x":330,"y":120},"data":{"kind":"skill","label":"AI Ringkas Bukti Sengketa","subtitle":"Skill: skill-escrow-dispute-brief","skillSlug":"skill-escrow-dispute-brief"}},
      {"id":"n3","type":"ebryNode","position":{"x":620,"y":120},"data":{"kind":"approval","label":"Gerbang Approval Finance/Lead","subtitle":"Human-in-the-Loop Dual Control"}},
      {"id":"n4","type":"ebryNode","position":{"x":920,"y":120},"data":{"kind":"action","label":"Posting ke #finance-ops & Telegram","subtitle":"Sertakan kartu persetujuan","actionType":"post_approval_card","targetChannel":"finance-ops"}}
    ]'::jsonb,
    '[
      {"id":"e1-2","source":"n1","target":"n2","type":"ebryEdge"},
      {"id":"e2-3","source":"n2","target":"n3","type":"ebryEdge"},
      {"id":"e3-4","source":"n3","target":"n4","type":"ebryEdge","data":{"label":"Minta Keputusan"}}
    ]'::jsonb
  ),
  (
    'shift-handover-briefing',
    'Handover Shift Harian Otomatis (15 Detik)',
    'Mengumpulkan tiket CS dan order jasa yang belum selesai saat pergantian shift, lalu memposting ringkasan ke #handover-shift.',
    'shift_handover',
    'shift_handover',
    'active',
    true,
    '[
      {"id":"n1","type":"ebryNode","position":{"x":40,"y":120},"data":{"kind":"trigger","label":"Pergantian Shift","subtitle":"Trigger: manual / jadwal shift"}},
      {"id":"n2","type":"ebryNode","position":{"x":330,"y":120},"data":{"kind":"skill","label":"AI Shift Briefing 15 Detik","subtitle":"Skill: skill-shift-handover-briefing","skillSlug":"skill-shift-handover-briefing"}},
      {"id":"n3","type":"ebryNode","position":{"x":640,"y":120},"data":{"kind":"action","label":"Kirim ke #handover-shift","subtitle":"Pin ringkasan untuk shift berikut","actionType":"post_channel_message","targetChannel":"handover-shift"}}
    ]'::jsonb,
    '[
      {"id":"e1-2","source":"n1","target":"n2","type":"ebryEdge"},
      {"id":"e2-3","source":"n2","target":"n3","type":"ebryEdge"}
    ]'::jsonb
  ),
  (
    'hr-onboarding-composio-sync',
    'Onboarding Karyawan + Arsip Composio (Drive & Calendar)',
    'Setelah kontrak PKWT/NDA ditandatangani, otomatis arsip ke Google Drive, jadwalkan onboarding Calendar, dan kirim email sambutan.',
    'hr_approval',
    'contract_signed',
    'active',
    true,
    '[
      {"id":"n1","type":"ebryNode","position":{"x":40,"y":120},"data":{"kind":"trigger","label":"Kontrak EbrySign Ditandatangani","subtitle":"SHA-256 Terverifikasi"}},
      {"id":"n2","type":"ebryNode","position":{"x":340,"y":50},"data":{"kind":"composio","label":"Composio: Google Drive","subtitle":"Arsipkan PKWT & NDA ke folder HR","toolkit":"googledrive"}},
      {"id":"n3","type":"ebryNode","position":{"x":340,"y":200},"data":{"kind":"composio","label":"Composio: Google Calendar","subtitle":"Jadwalkan sesi onboarding tim","toolkit":"googlecalendar"}},
      {"id":"n4","type":"ebryNode","position":{"x":660,"y":120},"data":{"kind":"action","label":"Sambut di #umum & Assign SOP","subtitle":"Aktifkan checklist wajib baca SOP","actionType":"post_channel_message","targetChannel":"umum"}}
    ]'::jsonb,
    '[
      {"id":"e1-2","source":"n1","target":"n2","type":"ebryEdge"},
      {"id":"e1-3","source":"n1","target":"n3","type":"ebryEdge"},
      {"id":"e2-4","source":"n2","target":"n4","type":"ebryEdge"},
      {"id":"e3-4","source":"n3","target":"n4","type":"ebryEdge"}
    ]'::jsonb
  ),
  (
    'sop-ppob-incident-tree',
    'Interactive SOP: Penanganan Gangguan PPOB / Digiflazz',
    'Diagram keputusan interaktif bagi CS untuk menangani keluhan token PLN/pulsa/top-up yang tertunda.',
    'sop_tree',
    'manual',
    'active',
    true,
    '[
      {"id":"n1","type":"ebryNode","position":{"x":40,"y":120},"data":{"kind":"trigger","label":"Pembeli Lapor PPOB Belum Masuk","subtitle":"Interactive SOP CS"}},
      {"id":"n2","type":"ebryNode","position":{"x":330,"y":120},"data":{"kind":"skill","label":"Cek Status Supplier Digiflazz","subtitle":"Skill: skill-ops-digiflazz-incident","skillSlug":"skill-ops-digiflazz-incident"}},
      {"id":"n3","type":"ebryNode","position":{"x":640,"y":50},"data":{"kind":"action","label":"Status Pending -> Kirim /ppob-delay","subtitle":"Pantau 15 menit otomatis","actionType":"post_channel_message","targetChannel":"cs-eskalasi"}},
      {"id":"n4","type":"ebryNode","position":{"x":640,"y":200},"data":{"kind":"approval","label":"Status Gagal -> Eskalasi Refund","subtitle":"Teruskan ke Finance Ops","actionType":"post_approval_card","targetChannel":"finance-ops"}}
    ]'::jsonb,
    '[
      {"id":"e1-2","source":"n1","target":"n2","type":"ebryEdge"},
      {"id":"e2-3","source":"n2","target":"n3","type":"ebryEdge","data":{"label":"Pending"}},
      {"id":"e2-4","source":"n2","target":"n4","type":"ebryEdge","data":{"label":"Gagal"}}
    ]'::jsonb
  )
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.staff_skills (slug, name, department, version, description, skill_markdown, allowed_mcp_tools, allowed_composio_actions, requires_human_approval) VALUES
  (
    'skill-cs-refund-triage',
    'CS Refund & Escalation Triage',
    'customer_support',
    '1.0.0',
    'Mengklasifikasikan niat pesan pelanggan (tanya produk, kendala QRIS, gangguan PPOB, atau refund) dan memilih agen CS online dengan beban terkecil.',
    E'---\nname: skill-cs-refund-triage\ndepartment: customer_support\nrequires_human_approval: false\n---\n# Prosedur Triage CS\n1. Ekstrak nomor pesanan dan klasifikasikan prioritas (`urgent` bila komplain dana/refund).\n2. Jangan pernah membocorkan nomor HP/email mentah pelanggan di log.\n3. Siapkan draf balasan sopan berbasis SOP dan tugaskan ke agen `availability_status = online` dengan tiket aktif paling sedikit.',
    ARRAY['get-order', 'list-orders'],
    ARRAY['GMAIL_CREATE_EMAIL_DRAFT'],
    false
  ),
  (
    'skill-finance-proof-audit',
    'Finance Transfer Proof Audit',
    'finance',
    '1.0.0',
    'Memeriksa kesesuaian nominal, referensi, dan waktu pada pengajuan verifikasi pembayaran manual & reimbursement sebelum Finance menyetujui.',
    E'---\nname: skill-finance-proof-audit\ndepartment: finance\nrequires_human_approval: true\n---\n# Prosedur Audit Bukti Transfer\n1. Bandingkan nominal pada bukti transfer dengan total tagihan termasuk kode unik.\n2. Tandai mismatch sekecil Rp1 pun untuk tinjauan manual Finance.\n3. Dilarang menyetujui pembayaran atau payout secara otomatis tanpa klik konfirmasi staf Finance ber-MFA.',
    ARRAY['list-payments', 'list-refunds'],
    ARRAY['GOOGLESHEETS_BATCH_UPDATE'],
    true
  ),
  (
    'skill-escrow-dispute-brief',
    'Escrow Dispute Chronology Brief',
    'marketplace_ops',
    '1.0.0',
    'Merangkum kronologi chat pembeli-seller, file pengiriman, dan riwayat revisi dalam 5 poin objektif untuk keputusan resolusi sengketa.',
    E'---\nname: skill-escrow-dispute-brief\ndepartment: marketplace_ops\nrequires_human_approval: true\n---\n# Prosedur Ringkasan Sengketa\n1. Kumpulkan tanggal bayar, deadline, jumlah revisi, dan bukti serah-terima.\n2. Sajikan rekomendasi netral (Release / Partial Refund / Full Refund) beserta dasar kebijakan escrow.\n3. Keputusan akhir wajib melalui dual-control moderator + Finance.',
    ARRAY['get-order', 'list-tasks'],
    ARRAY[]::text[],
    true
  ),
  (
    'skill-ops-digiflazz-incident',
    'PPOB & Digiflazz Incident Detector',
    'operations',
    '1.0.0',
    'Mendeteksi lonjakan kegagalan SKU PPOB/Digiflazz dan menyiapkan pemberitahuan dini untuk tim CS.',
    E'---\nname: skill-ops-digiflazz-incident\ndepartment: operations\nrequires_human_approval: false\n---\n# Prosedur Insiden PPOB\n1. Cek rasio gagal 15 menit terakhir per brand/kategori.\n2. Bila terjadi gangguan, posting ringkasan status ke `#cs-eskalasi` dan `#handover-shift`.\n3. Sertakan estimasi pengecekan ulang dan pastikan tidak ada saldo ganda yang terpotong.',
    ARRAY['list-jobs', 'list-orders'],
    ARRAY[]::text[],
    false
  ),
  (
    'skill-shift-handover-briefing',
    'AI 15-Second Shift Briefing',
    'all',
    '1.0.0',
    'Menyusun ringkasan 3 poin prioritas dari tiket CS terbuka, order jasa mendekati tenggat, dan catatan handover shift sebelumnya.',
    E'---\nname: skill-shift-handover-briefing\ndepartment: all\nrequires_human_approval: false\n---\n# Prosedur Briefing Shift\n1. Ambil maksimal 5 tiket CS berstatus open/escalated dan 5 order jasa dengan tenggat terdekat.\n2. Ringkas menjadi 3 butir aksi utama yang dapat dibaca dalam 15 detik saat Clock-In.\n3. Posting otomatis ke `#handover-shift`.',
    ARRAY['operator-workload', 'list-tasks'],
    ARRAY['GOOGLECALENDAR_FIND_FREE_SLOTS'],
    false
  )
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.internal_sops (slug, title, department, version, summary, content_markdown, requires_ack) VALUES
  (
    'sop-cs-sla-dan-privasi',
    'SOP Standar Respon CS (SLA 10 Menit) & Privasi Data UU PDP',
    'customer_support',
    1,
    'Aturan wajib kecepatan respon pertama, eskalasi komplain, dan larangan menyebarkan data pribadi pelanggan.',
    E'## 1. Standar SLA Respon\n- Target **First Response Time (FRT)** maksimal **10 menit** selama jam shift aktif.\n- Gunakan *Canned Replies* (`/sapa`, `/cek-qris`, `/ppob-delay`) untuk mempercepat respon awal tanpa mengurangi keramahan.\n\n## 2. Privasi Data (UU PDP)\n- Dilarang menyalin nomor WhatsApp, email, atau bukti pembayaran pelanggan ke grup WA pribadi.\n- Semua koordinasi lintas divisi wajib dilakukan di channel `#cs-eskalasi` atau `#finance-ops` pada `staff.ebrystore.com`.',
    true
  ),
  (
    'sop-operator-pengerjaan-jasa',
    'SOP Pengerjaan Order Jasa, Progres Berkala & Revisi',
    'operations',
    1,
    'Standar penerimaan tugas, pembaruan progres minimal 2x, penyerahan hasil berversi, dan SLA revisi.',
    E'## 1. Penerimaan Tugas\n- Klik **Terima Tugas** maksimal 2 jam setelah penugasan masuk.\n- Periksa kelengkapan brief dan lampiran sebelum memulai; jika kurang jelas, segera catat permintaan klarifikasi.\n\n## 2. Pembaruan Progres & Pengiriman\n- Wajib memperbarui persentase progres minimal pada **50%** dan **90%** sebelum tenggat.\n- Komisi otomatis tercatat ke buku besar komisi segera setelah order berstatus **Selesai**.',
    true
  ),
  (
    'sop-finance-dual-control',
    'SOP Verifikasi Pembayaran, Refund & Payout Dual-Control',
    'finance',
    1,
    'Prosedur verifikasi bukti transfer tanpa celah, batas nominal persetujuan ganda, dan kewajiban MFA.',
    E'## 1. Verifikasi Bukti Transfer\n- Pastikan mutasi masuk tercatat nyata di rekening/gateway sebelum menekan verifikasi.\n- Periksa nominal hingga 3 digit kode unik.\n\n## 2. Dual-Control & Anti-Self-Approval\n- Staf Finance wajib mengaktifkan **MFA TOTP**.\n- Pengajuan refund/payout di atas batas kewenangan wajib diteruskan melalui kartu persetujuan di `#finance-ops`.',
    true
  ),
  (
    'sop-absensi-shift-dan-handover',
    'SOP Presensi Shift, Status Online & Serah-Terima Shift',
    'all',
    1,
    'Kewajiban Clock-In/Out tepat waktu, mengatur status ketersediaan, dan menulis catatan handover sebelum pulang.',
    E'## 1. Presensi Harian\n- Lakukan **Clock-In** saat mulai shift dan ubah status menjadi **Online** agar routing tiket/tugas aktif.\n- Saat istirahat, ubah status ke **Istirahat** agar sistem tidak melempar chat mendesak.\n\n## 2. Serah-Terima Shift\n- 15 menit sebelum Clock-Out, wajib menulis ringkasan **Handover Shift** bila masih ada tiket atau order yang menunggu tindak lanjut.',
    true
  )
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.internal_announcements (title, body, department, priority, pinned)
SELECT
  'Selamat Datang di EbryOS Staff ERP (staff.ebrystore.com)',
  'Portal ini menjadi rumah kerja terpadu seluruh tim Ebrystore untuk Presensi Shift, Real-Time Chat Tim & Unified CS Inbox, EbryFlow Canvas, Pengerjaan Operator, SOP, serta Slip Gaji & Komisi transparan. Pastikan melakukan Clock-In dan membaca SOP divisi Anda.',
  'all',
  'important',
  true
WHERE NOT EXISTS (SELECT 1 FROM public.internal_announcements);

-- ----------------------------------------------------------------------------
-- 8. Atomic SECURITY DEFINER RPCs (Anti-Self-Approval, Offboarding, OPEX Auto-Journal)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.staff_review_leave_request(
  _request_id uuid,
  _reviewer_id uuid,
  _decision text,
  _note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.staff_leave_requests%ROWTYPE;
BEGIN
  IF _decision NOT IN ('approved', 'rejected') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Keputusan tidak valid.');
  END IF;

  SELECT * INTO v_row
  FROM public.staff_leave_requests
  WHERE id = _request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Pengajuan cuti/lembur tidak ditemukan.');
  END IF;

  IF v_row.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Pengajuan ini sudah diproses sebelumnya.');
  END IF;

  IF v_row.user_id = _reviewer_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Tidak dapat menyetujui pengajuan milik sendiri (anti-self-approval).');
  END IF;

  UPDATE public.staff_leave_requests
  SET status = _decision,
      reviewer_id = _reviewer_id,
      review_note = left(coalesce(_note, ''), 400),
      reviewed_at = now()
  WHERE id = _request_id;

  RETURN jsonb_build_object('ok', true, 'id', _request_id, 'status', _decision, 'user_id', v_row.user_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.staff_review_reimbursement(
  _reimb_id uuid,
  _reviewer_id uuid,
  _decision text,
  _note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.staff_reimbursements%ROWTYPE;
BEGIN
  IF _decision NOT IN ('approved', 'rejected') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Keputusan tidak valid.');
  END IF;

  SELECT * INTO v_row
  FROM public.staff_reimbursements
  WHERE id = _reimb_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Pengajuan reimbursement tidak ditemukan.');
  END IF;

  IF v_row.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Pengajuan reimbursement ini sudah diproses.');
  END IF;

  IF v_row.user_id = _reviewer_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Tidak dapat menyetujui klaim milik sendiri (anti-self-approval).');
  END IF;

  UPDATE public.staff_reimbursements
  SET status = _decision,
      reviewer_id = _reviewer_id,
      review_note = left(coalesce(_note, ''), 400),
      reviewed_at = now()
  WHERE id = _reimb_id;

  RETURN jsonb_build_object('ok', true, 'id', _reimb_id, 'status', _decision, 'user_id', v_row.user_id, 'amount_idr', v_row.amount_idr);
END;
$$;

CREATE OR REPLACE FUNCTION public.staff_review_ewa_request(
  _ewa_id uuid,
  _reviewer_id uuid,
  _decision text,
  _note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.staff_ewa_requests%ROWTYPE;
BEGIN
  IF _decision NOT IN ('approved', 'rejected', 'disbursed') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Keputusan EbryFlex tidak valid.');
  END IF;

  SELECT * INTO v_row
  FROM public.staff_ewa_requests
  WHERE id = _ewa_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Pengajuan EbryFlex EWA tidak ditemukan.');
  END IF;

  IF v_row.user_id = _reviewer_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Tidak dapat menyetujui pengajuan EbryFlex milik sendiri.');
  END IF;

  IF _decision IN ('approved', 'rejected') AND v_row.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Pengajuan EbryFlex sudah tidak berstatus pending.');
  END IF;

  IF _decision = 'disbursed' AND v_row.status <> 'approved' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Hanya pengajuan yang sudah disetujui yang dapat ditandai cair.');
  END IF;

  UPDATE public.staff_ewa_requests
  SET status = _decision,
      reviewer_id = _reviewer_id,
      review_note = left(coalesce(_note, ''), 400),
      reviewed_at = now()
  WHERE id = _ewa_id;

  RETURN jsonb_build_object('ok', true, 'id', _ewa_id, 'status', _decision, 'user_id', v_row.user_id, 'amount_idr', v_row.amount_idr);
END;
$$;

CREATE OR REPLACE FUNCTION public.staff_offboard_atomic(
  _target_user_id uuid,
  _actor_user_id uuid,
  _reason text,
  _fallback_supervisor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_revoked_roles text[];
  v_tasks_count integer := 0;
  v_tickets_count integer := 0;
  v_assets_count integer := 0;
  v_is_target_super boolean := false;
BEGIN
  IF _target_user_id = _actor_user_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Tidak dapat melakukan offboarding pada akun sendiri.');
  END IF;

  SELECT EXISTS(
    SELECT 1 FROM public.user_roles WHERE user_id = _target_user_id AND role = 'super_admin'
  ) INTO v_is_target_super;

  IF v_is_target_super THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Akun Super Admin dilindungi dan tidak dapat di-offboard lewat aksi ini.');
  END IF;

  SELECT coalesce(array_agg(role::text), '{}')
  INTO v_revoked_roles
  FROM public.user_roles
  WHERE user_id = _target_user_id
    AND role IN ('operator', 'support', 'finance', 'admin');

  DELETE FROM public.user_roles
  WHERE user_id = _target_user_id
    AND role IN ('operator', 'support', 'finance', 'admin');

  UPDATE public.staff_profiles
  SET status = 'offboarded',
      availability_status = 'offline',
      offboarded_at = now(),
      updated_at = now()
  WHERE user_id = _target_user_id;

  -- Alihkan admin_tasks terbuka ke supervisor fallback (atau lepas ke antrean open)
  UPDATE public.admin_tasks
  SET assignee_id = _fallback_supervisor_id,
      updated_at = now()
  WHERE assignee_id = _target_user_id
    AND status IN ('open', 'in_progress', 'blocked');
  GET DIAGNOSTICS v_tasks_count = ROW_COUNT;

  -- Alihkan tiket CS aktif ke supervisor fallback (atau lepas ke antrean open)
  UPDATE public.cs_tickets
  SET assigned_to = _fallback_supervisor_id,
      status = CASE WHEN _fallback_supervisor_id IS NULL THEN 'open' ELSE status END,
      updated_at = now()
  WHERE assigned_to = _target_user_id
    AND status IN ('open', 'in_progress', 'waiting_customer', 'escalated');
  GET DIAGNOSTICS v_tickets_count = ROW_COUNT;

  SELECT count(*)::integer INTO v_assets_count
  FROM public.staff_assets
  WHERE user_id = _target_user_id AND status = 'assigned';

  INSERT INTO public.staff_offboarding_logs (
    target_user_id, actor_user_id, reason, revoked_roles,
    reassigned_tasks_count, reassigned_tickets_count, pending_assets_count
  ) VALUES (
    _target_user_id, _actor_user_id, left(btrim(_reason), 400), v_revoked_roles,
    v_tasks_count, v_tickets_count, v_assets_count
  );

  RETURN jsonb_build_object(
    'ok', true,
    'revoked_roles', v_revoked_roles,
    'reassigned_tasks_count', v_tasks_count,
    'reassigned_tickets_count', v_tickets_count,
    'pending_assets_count', v_assets_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.staff_post_payroll_to_opex(
  _payroll_run_id uuid,
  _actor_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run public.staff_payroll_runs%ROWTYPE;
  v_total_company_cost bigint;
  v_opex_id uuid;
BEGIN
  SELECT * INTO v_run
  FROM public.staff_payroll_runs
  WHERE id = _payroll_run_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Run payroll tidak ditemukan.');
  END IF;

  IF v_run.status = 'paid' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Payroll periode ini sudah berstatus lunas & terposting.');
  END IF;

  v_total_company_cost := GREATEST(
    1,
    coalesce(v_run.total_gross_idr, 0) + coalesce(v_run.total_bpjs_employer_idr, 0) + coalesce(v_run.total_reimbursement_idr, 0)
  );

  INSERT INTO public.platform_operating_expenses (
    period_month, category, label, amount_idr, is_recurring, note, created_by, updated_by
  ) VALUES (
    v_run.period_month,
    'support_ops',
    'Payroll & Komisi Tim ' || v_run.period_month,
    v_total_company_cost,
    false,
    'Auto-journal dari EbryOS Staff ERP (' || v_run.employee_count || ' karyawan, Net Rp' || v_run.total_net_idr || ', PPh21 Rp' || v_run.total_pph21_idr || ')',
    _actor_user_id,
    _actor_user_id
  )
  RETURNING id INTO v_opex_id;

  UPDATE public.staff_payroll_runs
  SET status = 'paid',
      approved_by = coalesce(approved_by, _actor_user_id),
      approved_at = coalesce(approved_at, now()),
      paid_at = now(),
      opex_expense_id = v_opex_id,
      updated_at = now()
  WHERE id = _payroll_run_id;

  UPDATE public.staff_payslips
  SET status = 'paid'
  WHERE payroll_run_id = _payroll_run_id;

  UPDATE public.staff_commission_ledger
  SET status = 'paid'
  WHERE payroll_run_id = _payroll_run_id;

  UPDATE public.staff_reimbursements
  SET status = 'paid'
  WHERE payroll_run_id = _payroll_run_id AND status = 'approved';

  UPDATE public.staff_ewa_requests
  SET status = 'deducted'
  WHERE payroll_run_id = _payroll_run_id AND status IN ('approved', 'disbursed');

  RETURN jsonb_build_object(
    'ok', true,
    'payroll_run_id', _payroll_run_id,
    'opex_expense_id', v_opex_id,
    'total_company_cost_idr', v_total_company_cost
  );
END;
$$;

REVOKE ALL ON FUNCTION public.staff_review_leave_request(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_review_reimbursement(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_review_ewa_request(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_offboard_atomic(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_post_payroll_to_opex(uuid, uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.staff_review_leave_request(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.staff_review_reimbursement(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.staff_review_ewa_request(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.staff_offboard_atomic(uuid, uuid, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.staff_post_payroll_to_opex(uuid, uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 9. Row-Level Security (FORCE RLS) & Least-Privilege Grants (OWASP + UU PDP)
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  tbl text;
  all_tables text[] := ARRAY[
    'staff_profiles', 'staff_contracts', 'staff_assets', 'staff_offboarding_logs',
    'staff_shifts', 'staff_attendance', 'staff_shift_handovers', 'staff_leave_requests', 'staff_reimbursements',
    'staff_payroll_runs', 'staff_payslips', 'staff_commission_ledger', 'staff_ewa_requests',
    'staff_channels', 'staff_channel_messages', 'cs_tickets', 'cs_ticket_messages', 'cs_canned_replies',
    'staff_flows', 'staff_flow_runs', 'staff_flow_run_steps', 'staff_skills',
    'internal_sops', 'internal_sop_acks', 'internal_announcements'
  ];
BEGIN
  FOREACH tbl IN ARRAY all_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', tbl);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', tbl);
  END LOOP;
END $$;

-- Akses baca terbatas authenticated HANYA pada tabel yang dipakai Supabase Realtime Client (tanpa kolom PII sensitif!)
GRANT SELECT (id, channel_id, sender_id, sender_name, sender_role, message_type, body, metadata_json, created_at)
  ON public.staff_channel_messages TO authenticated;
GRANT SELECT (id, ticket_number, channel, customer_name, customer_contact_masked, subject, priority, status, assigned_to, department, sla_due_at, created_at, updated_at)
  ON public.cs_tickets TO authenticated;
GRANT SELECT (id, ticket_id, sender_type, sender_id, sender_name, body, is_internal_note, metadata_json, created_at)
  ON public.cs_ticket_messages TO authenticated;
GRANT SELECT (id, flow_id, flow_name, trigger_source, is_dry_run, status, step_count, duration_ms, started_at, finished_at)
  ON public.staff_flow_runs TO authenticated;
GRANT SELECT (id, run_id, node_id, node_type, node_label, edge_id, status, duration_ms, summary_text, executed_at)
  ON public.staff_flow_run_steps TO authenticated;
GRANT SELECT (user_id, employee_code, full_name, department, job_title, status, availability_status, availability_note, updated_at)
  ON public.staff_profiles TO authenticated;

DROP POLICY IF EXISTS staff_ch_msg_select_staff ON public.staff_channel_messages;
CREATE POLICY staff_ch_msg_select_staff ON public.staff_channel_messages
  FOR SELECT TO authenticated
  USING (public.is_staff((SELECT auth.uid())));

DROP POLICY IF EXISTS cs_tickets_select_staff ON public.cs_tickets;
CREATE POLICY cs_tickets_select_staff ON public.cs_tickets
  FOR SELECT TO authenticated
  USING (public.is_staff((SELECT auth.uid())));

DROP POLICY IF EXISTS cs_ticket_msgs_select_staff ON public.cs_ticket_messages;
CREATE POLICY cs_ticket_msgs_select_staff ON public.cs_ticket_messages
  FOR SELECT TO authenticated
  USING (public.is_staff((SELECT auth.uid())));

DROP POLICY IF EXISTS staff_flow_runs_select_staff ON public.staff_flow_runs;
CREATE POLICY staff_flow_runs_select_staff ON public.staff_flow_runs
  FOR SELECT TO authenticated
  USING (public.is_staff((SELECT auth.uid())));

DROP POLICY IF EXISTS staff_flow_steps_select_staff ON public.staff_flow_run_steps;
CREATE POLICY staff_flow_steps_select_staff ON public.staff_flow_run_steps
  FOR SELECT TO authenticated
  USING (public.is_staff((SELECT auth.uid())));

DROP POLICY IF EXISTS staff_profiles_select_staff ON public.staff_profiles;
CREATE POLICY staff_profiles_select_staff ON public.staff_profiles
  FOR SELECT TO authenticated
  USING (public.is_staff((SELECT auth.uid())));

-- ----------------------------------------------------------------------------
-- 10. Column-Restricted Supabase Realtime Publication & Private Channel RLS
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'staff_channel_messages'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.staff_channel_messages (
        id, channel_id, sender_id, sender_name, sender_role, message_type, body, metadata_json, created_at
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'cs_tickets'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.cs_tickets (
        id, ticket_number, channel, customer_name, subject, priority, status, assigned_to, department, sla_due_at, updated_at
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'cs_ticket_messages'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.cs_ticket_messages (
        id, ticket_id, sender_type, sender_id, sender_name, body, is_internal_note, created_at
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'staff_flow_runs'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.staff_flow_runs (
        id, flow_id, flow_name, is_dry_run, status, step_count, duration_ms, started_at, finished_at
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'staff_flow_run_steps'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.staff_flow_run_steps (
        id, run_id, node_id, node_type, node_label, edge_id, status, duration_ms, summary_text, executed_at
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'staff_profiles'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.staff_profiles (
        user_id, employee_code, full_name, department, status, availability_status, updated_at
      );
    END IF;
  END IF;
END $$;

-- Proteksi kanal Realtime privat `staff:*` (Presence & Live Flow Broadcast) hanya bagi staf aktif
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'realtime' AND table_name = 'messages'
  ) THEN
    DROP POLICY IF EXISTS staff_private_realtime_select ON realtime.messages;
    CREATE POLICY staff_private_realtime_select ON realtime.messages
      FOR SELECT TO authenticated
      USING (
        topic LIKE 'staff:%'
        AND public.is_staff((SELECT auth.uid()))
      );

    DROP POLICY IF EXISTS staff_private_realtime_insert ON realtime.messages;
    CREATE POLICY staff_private_realtime_insert ON realtime.messages
      FOR INSERT TO authenticated
      WITH CHECK (
        topic LIKE 'staff:%'
        AND public.is_staff((SELECT auth.uid()))
      );
  END IF;
END $$;
