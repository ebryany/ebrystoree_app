import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Moon,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sun,
  X,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  decideAiStaffApprovalFn,
  getAiWorkforceWorkspaceFn,
  testRunAiStaffAgentFn,
  toggleAiStaffKillSwitchFn,
  triggerAiShiftRotationNowFn,
  upsertAiStaffAgentFn,
} from "@/lib/staff/ai-workforce.functions";
import {
  AI_SHIFT_SLOT_META,
  AI_STAFF_TOOL_CATALOG,
  STAFF_DEPARTMENT_LABELS,
  type AiShiftSlot,
  type StaffDepartment,
} from "@/lib/staff/staff.shared";
import { cn } from "@/lib/utils";

type WorkforceTab = "roster" | "sandbox" | "approvals" | "runs";

const TEST_PRESETS = [
  {
    label: "Snapshot Ops Ebrystore & Nata",
    agentHandle: "raka-ops",
    prompt: "Cek kesehatan transaksi hari ini: tiket CS terbuka, antrean Digiflazz, QRIS pending, dan top-up saldo NataGamestore. Berikan ringkasan singkat dan apa yang perlu ditangani.",
  },
  {
    label: "Simulasi CS Shift Malam",
    agentHandle: "nadia-cs",
    prompt: "Kak, saya barusan top up MLBB di NataGamestore pakai saldo member, kalau gagal bagaimana nasib saldo saya? Dan bagaimana cara cek status pesanan?",
  },
  {
    label: "Audit Keamanan SOC 8 Jam",
    agentHandle: "seno-sec",
    prompt: "Periksa ringkasan event keamanan SOC 8 jam terakhir dan laporkan apakah ada anomali yang perlu ditindaklanjuti Owner.",
  },
  {
    label: "Briefing Handover Shift",
    agentHandle: "bima-shiftlead",
    prompt: "Susun laporan Handover Shift eksekutif untuk Owner berdasarkan kondisi bisnis & keamanan aktual saat ini.",
  },
];

export function StaffAiWorkforceView() {
  const queryClient = useQueryClient();
  const fetchWorkspace = useServerFn(getAiWorkforceWorkspaceFn);
  const upsertAgent = useServerFn(upsertAiStaffAgentFn);
  const killSwitchFn = useServerFn(toggleAiStaffKillSwitchFn);
  const rotateShiftsFn = useServerFn(triggerAiShiftRotationNowFn);
  const testRunFn = useServerFn(testRunAiStaffAgentFn);
  const decideApprovalFn = useServerFn(decideAiStaffApprovalFn);

  const [activeTab, setActiveTab] = useState<WorkforceTab>("roster");
  const [editorOpen, setEditorOpen] = useState(false);

  // Agent form state (create or edit)
  const [editId, setEditId] = useState<string | undefined>(undefined);
  const [agentCode, setAgentCode] = useState("EMP-AI-005");
  const [handle, setHandle] = useState("mila-growth");
  const [fullName, setFullName] = useState("Mila-Growth (AI Marketing & SEO)");
  const [department, setDepartment] = useState<StaffDepartment>("growth");
  const [jobTitle, setJobTitle] = useState("AI Growth, SEO & Ads Copilot");
  const [brandScope, setBrandScope] = useState<"ebrystore" | "natagamestore" | "both">("both");
  const [modelPrimary, setModelPrimary] = useState("gpt-4.1-mini");
  const [modelFallback, setModelFallback] = useState("gemini-2.5-flash");
  const [systemPrompt, setSystemPrompt] = useState(
    "Kamu adalah Karyawan AI spesialis startup Ebrystore & NataGamestore. Selalu gunakan tool nyata sebelum menyimpulkan data, bicara ringkas dalam Bahasa Indonesia, dan ajukan approval Owner untuk aksi berisiko.",
  );
  const [allowedTools, setAllowedTools] = useState<string[]>([
    "get_ops_health_snapshot",
    "search_ebrystore_knowledge",
    "post_staff_channel",
    "create_staff_task",
  ]);
  const [shiftSlots, setShiftSlots] = useState<AiShiftSlot[]>(["pagi", "siang", "malam"]);
  const [autoReplyLiveChat, setAutoReplyLiveChat] = useState(false);
  const [nightLockdown, setNightLockdown] = useState(true);
  const [dailyTokenCap, setDailyTokenCap] = useState(150000);
  const [dailyBudgetUsd, setDailyBudgetUsd] = useState("1.50");

  // Sandbox test state
  const [testHandle, setTestHandle] = useState("raka-ops");
  const [testModel, setTestModel] = useState("");
  const [testPrompt, setTestPrompt] = useState(TEST_PRESETS[0].prompt);
  const [lastTestOutput, setLastTestOutput] = useState<Record<string, any> | null>(null);

  // Approval notes map
  const [approvalNotes, setApprovalNotes] = useState<Record<string, string>>({});

  const { data, isPending, refetch, isFetching } = useQuery({
    queryKey: ["staff-ai-workforce"],
    queryFn: () => fetchWorkspace(),
    staleTime: 10_000,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["staff-ai-workforce"] });
    void queryClient.invalidateQueries({ queryKey: ["staff-flows-workspace"] });
  };

  const upsertMut = useMutation({
    mutationFn: () =>
      upsertAgent({
        data: {
          id: editId,
          agentCode: agentCode.trim().toUpperCase(),
          handle: handle.trim().toLowerCase(),
          fullName: fullName.trim(),
          department,
          jobTitle: jobTitle.trim(),
          brandScope,
          routerModelPrimary: modelPrimary.trim(),
          routerModelFallback: modelFallback.trim(),
          systemPrompt: systemPrompt.trim(),
          allowedTools,
          autonomyLevel: 2,
          autoReplyLiveChat,
          nightLockdownEnabled: nightLockdown,
          dailyTokenCap: Math.max(1000, Number(dailyTokenCap) || 150000),
          dailyBudgetMicrousd: Math.max(10_000, Math.round((Number(dailyBudgetUsd) || 1.5) * 1_000_000)),
          shiftSlots: shiftSlots.length > 0 ? shiftSlots : ["pagi"],
          isActive: true,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success(editId ? "Karyawan AI diperbarui & jadwal shift disinkronkan." : "Karyawan AI baru direkrut & aktif di jadwal shift.");
      setEditorOpen(false);
      setEditId(undefined);
      invalidate();
    },
  });

  const killMut = useMutation({
    mutationFn: (vars: { agentId?: string; killSwitched: boolean; resetCircuitBreaker?: boolean }) =>
      killSwitchFn({ data: vars }),
    onSuccess: (_res, vars) => {
      toast.success(
        vars.agentId
          ? vars.killSwitched
            ? "Karyawan AI dijeda (Kill-Switch aktif)."
            : "Karyawan AI diaktifkan kembali."
          : vars.killSwitched
            ? "Emergency Kill-Switch: seluruh Karyawan AI dihentikan."
            : "Seluruh Karyawan AI dibuka kembali.",
      );
      invalidate();
    },
  });

  const rotateMut = useMutation({
    mutationFn: () => rotateShiftsFn({ data: { forceGenerateBriefing: true } }),
    onSuccess: (res) => {
      toast.success(
        `Shift ${AI_SHIFT_SLOT_META[res.activeSlot].label} aktif (${res.onlineAgents.length} AI online). Briefing diposting ke #handover-shift.`,
      );
      invalidate();
    },
    onError: () => toast.error("Gagal menjalankan rotasi shift AI."),
  });

  const testMut = useMutation({
    mutationFn: () =>
      testRunFn({
        data: {
          agentHandle: testHandle,
          prompt: testPrompt.trim(),
          modelOverride: testModel.trim() || undefined,
        },
      }),
    onSuccess: (res) => {
      setLastTestOutput(res as Record<string, any>);
      if (!res.ok) {
        toast.error(res.error);
      } else {
        toast.success(`Dijawab ${res.agentName} via 9Router (${res.modelUsed}) dalam ${res.durationMs} ms.`);
      }
      invalidate();
    },
  });

  const approvalMut = useMutation({
    mutationFn: (vars: { approvalId: string; decision: "approved" | "rejected"; expectedSha256: string }) =>
      decideApprovalFn({
        data: {
          approvalId: vars.approvalId,
          decision: vars.decision,
          expectedSha256: vars.expectedSha256,
          note: approvalNotes[vars.approvalId]?.trim() || undefined,
        },
      }),
    onSuccess: (res, vars) => {
      if (!res.ok) return toast.error(res.error);
      toast.success(vars.decision === "approved" ? "Aksi HITL disetujui & tugas tindak lanjut dibuat." : "Permintaan HITL ditolak.");
      invalidate();
    },
  });

  function openNewAgentForm() {
    const nextNum = String((data?.agents.length ?? 4) + 1).padStart(3, "0");
    setEditId(undefined);
    setAgentCode(`EMP-AI-${nextNum}`);
    setHandle(`ai-staff-${nextNum}`);
    setFullName("Karyawan AI Baru");
    setDepartment("operations");
    setJobTitle("AI Operations Specialist");
    setBrandScope("both");
    setModelPrimary(data?.routerStatus.models[0] || "gpt-4.1-mini");
    setModelFallback(data?.routerStatus.models[1] || "gemini-2.5-flash");
    setSystemPrompt(
      "Kamu adalah Karyawan AI startup Ebrystore & NataGamestore. Gunakan tool nyata untuk memeriksa data sebelum menjawab. Gunakan Bahasa Indonesia yang singkat, faktual, dan selalu ajukan approval Owner untuk aksi finansial.",
    );
    setAllowedTools(["get_ops_health_snapshot", "lookup_order_status", "post_staff_channel", "create_staff_task"]);
    setShiftSlots(["pagi", "siang", "malam"]);
    setAutoReplyLiveChat(false);
    setNightLockdown(true);
    setDailyTokenCap(150000);
    setDailyBudgetUsd("1.50");
    setEditorOpen(true);
  }

  function openEditAgent(ag: NonNullable<typeof data>["agents"][number]) {
    setEditId(ag.id);
    setAgentCode(ag.agentCode);
    setHandle(ag.handle);
    setFullName(ag.fullName);
    setDepartment(ag.department as StaffDepartment);
    setJobTitle(ag.jobTitle);
    setBrandScope(ag.brandScope);
    setModelPrimary(ag.routerModelPrimary);
    setModelFallback(ag.routerModelFallback);
    setSystemPrompt(ag.systemPrompt);
    setAllowedTools(ag.allowedTools);
    setShiftSlots(ag.shiftSlots.length > 0 ? ag.shiftSlots : ["pagi"]);
    setAutoReplyLiveChat(ag.autoReplyLiveChat);
    setNightLockdown(ag.nightLockdownEnabled);
    setDailyTokenCap(ag.dailyTokenCap);
    setDailyBudgetUsd((ag.dailyBudgetMicrousd / 1_000_000).toFixed(2));
    setEditorOpen(true);
  }

  function toggleShiftSlot(slot: AiShiftSlot) {
    setShiftSlots((prev) =>
      prev.includes(slot) ? (prev.length > 1 ? prev.filter((s) => s !== slot) : prev) : [...prev, slot],
    );
  }

  function toggleTool(toolId: string) {
    setAllowedTools((prev) => (prev.includes(toolId) ? prev.filter((t) => t !== toolId) : [...prev, toolId]));
  }

  if (isPending || !data) {
    return (
      <div className="staff-card grid h-64 place-items-center text-xs text-[var(--staff-ink-muted)]">
        <span className="inline-flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" />
          Memuat 9Router &amp; Karyawan AI 24/7...
        </span>
      </div>
    );
  }

  const liveModels = data.routerStatus.models.length > 0 ? data.routerStatus.models : ["gpt-4.1-mini", "gemini-2.5-flash"];

  return (
    <div className="space-y-5">
      {/* Header Komando: Status 9Router Live + Shift WIB 24/7 + Emergency Kill-Switch */}
      <section className="staff-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C6F432] px-2.5 py-0.5 text-[11px] font-extrabold text-[#08090A]">
                <Bot className="size-3.5" aria-hidden="true" />
                <span>AI WORKFORCE 24/7</span>
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                  data.routerStatus.connected
                    ? "border-[#3B6300]/30 bg-[#C6F432]/20 text-[#2E4D00] dark:text-[#C6F432]"
                    : "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300",
                )}
              >
                <span
                  className={cn(
                    "size-2 rounded-full",
                    data.routerStatus.connected ? "bg-[#3B6300] dark:bg-[#C6F432]" : "bg-amber-500",
                  )}
                />
                <span>
                  9Router: {data.routerStatus.connected ? `Terhubung (${data.routerStatus.latencyMs} ms · ${liveModels.length} model)` : data.routerStatus.error || "Belum Terhubung"}
                </span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--staff-ink)]">
                {data.wibClock.shiftSlot === "malam" ? (
                  <Moon className="size-3 text-amber-500" aria-hidden="true" />
                ) : (
                  <Sun className="size-3 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
                )}
                <span>
                  {data.wibClock.hhmm} WIB · {data.wibClock.shiftLabel} ({data.wibClock.shiftWindow})
                </span>
              </span>
            </div>

            <h1 className="mt-2.5 text-xl font-extrabold tracking-tight text-[var(--staff-ink)]">
              Karyawan AI &amp; 9Router Shift Otomatis
            </h1>
            <p className="mt-1 text-xs text-[var(--staff-ink-muted)]">
              Kelola staf AI nyata untuk Ebrystore &amp; NataGamestore (CS Live Chat 24/7, Ops Digiflazz/QRIS, SOC Malam, &amp; Handover Shift) terhubung ke <code className="font-mono">{data.routerStatus.endpointLabel}</code>.
            </p>
          </div>

          <div
            role="toolbar"
            aria-label="Kontrol AI Workforce"
            className="flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              onClick={() => void refetch()}
              disabled={isFetching}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--staff-ink)] hover:bg-[var(--staff-card)]"
            >
              <RefreshCw className={cn("size-3.5", isFetching && "animate-spin")} aria-hidden="true" />
              <span>Cek 9Router</span>
            </button>
            <button
              type="button"
              onClick={() => rotateMut.mutate()}
              disabled={rotateMut.isPending}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#0A0A0B] px-3.5 py-1.5 text-xs font-bold text-white hover:opacity-90 dark:bg-[#C6F432] dark:text-[#08090A]"
            >
              {rotateMut.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Clock className="size-3.5" />}
              <span>Rotasi Shift &amp; Handover</span>
            </button>
            {data.canManage ? (
              <>
                <button
                  type="button"
                  onClick={openNewAgentForm}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#C6F432] px-3.5 py-1.5 text-xs font-bold text-[#08090A] hover:brightness-95"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>Rekrut AI Baru</span>
                </button>
                <button
                  type="button"
                  onClick={() => killMut.mutate({ killSwitched: true })}
                  disabled={killMut.isPending}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
                >
                  <ShieldAlert className="size-3.5" aria-hidden="true" />
                  <span>Kill-Switch Semua</span>
                </button>
              </>
            ) : null}
          </div>
        </div>

        {/* 4 KPI Strip */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="staff-surface rounded-xl p-3">
            <p className="text-[11px] font-semibold text-[var(--staff-ink-muted)]">AI On-Shift Saat Ini</p>
            <p className="mt-1 text-xl font-extrabold tabular-nums text-[var(--staff-ink)]">
              {data.summary.onlineAgents} <span className="text-xs font-medium text-[var(--staff-ink-muted)]">/ {data.summary.totalAgents} agen</span>
            </p>
          </div>
          <div className="staff-surface rounded-xl p-3">
            <p className="text-[11px] font-semibold text-[var(--staff-ink-muted)]">Kondisi Ops Live</p>
            <p className="mt-1 text-xl font-extrabold tabular-nums text-[var(--staff-ink)]">
              {data.opsSnap.openCsTickets} CS · {data.opsSnap.issueCount} Isu Ops
            </p>
          </div>
          <div className="staff-surface rounded-xl p-3">
            <p className="text-[11px] font-semibold text-[var(--staff-ink-muted)]">Antrean Approval Owner (HITL)</p>
            <p className="mt-1 text-xl font-extrabold tabular-nums text-[var(--staff-ink)]">
              {data.summary.pendingApprovals} <span className="text-xs font-medium text-[var(--staff-ink-muted)]">menunggu</span>
            </p>
          </div>
          <div className="staff-surface rounded-xl p-3">
            <p className="text-[11px] font-semibold text-[var(--staff-ink-muted)]">Pemakaian 9Router Hari Ini</p>
            <p className="mt-1 text-xl font-extrabold tabular-nums text-[var(--staff-ink)]">
              {data.summary.todayTotalTokens.toLocaleString("id-ID")} tok · ${data.summary.todayTotalCostUsd.toFixed(4)}
            </p>
          </div>
        </div>
      </section>

      {/* Accessible Single-Row Tabs (Modern Web Guidance `tabs`: aria-selected + ::after underline) */}
      <div
        role="tablist"
        aria-label="Panel AI Workforce"
        className="staff-tabs-row flex items-center gap-1 overflow-x-auto border-b border-[var(--staff-border)] pb-0"
      >
        {(
          [
            ["roster", `Karyawan AI & Shift (${data.agents.length})`],
            ["sandbox", "Uji Langsung 9Router"],
            ["approvals", `Approval HITL Owner (${data.summary.pendingApprovals})`],
            ["runs", `Audit Log Eksekusi (${data.runs.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
            className="staff-tab-btn shrink-0 px-3.5 py-2.5 text-xs font-bold text-[var(--staff-ink-muted)] transition-colors hover:text-[var(--staff-ink)] aria-selected:text-[var(--staff-ink)]"
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: ROSTER KARYAWAN AI & JADWAL SHIFT PAGI / SIANG / MALAM */}
      {activeTab === "roster" ? (
        <div className="space-y-4">
          {editorOpen ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                upsertMut.mutate();
              }}
              className="staff-card space-y-4 p-5"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--staff-border)] pb-3">
                <h2 className="text-sm font-extrabold text-[var(--staff-ink)]">
                  {editId ? `Edit Karyawan AI (${agentCode})` : "Rekrut Karyawan AI Baru (Terhubung 9Router)"}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="rounded-lg p-1 text-[var(--staff-ink-muted)] hover:bg-[var(--staff-surface)]"
                  aria-label="Tutup form"
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                <label className="space-y-1 text-xs">
                  <span className="font-semibold">Kode Karyawan AI</span>
                  <input
                    value={agentCode}
                    onChange={(e) => setAgentCode(e.target.value)}
                    placeholder="EMP-AI-005"
                    required
                    className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold">@Handle (untuk mention chat)</span>
                  <input
                    value={handle}
                    onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                    placeholder="mila-growth"
                    required
                    className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold">Nama Lengkap</span>
                  <input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                    className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 text-xs"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold">Departemen</span>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value as StaffDepartment)}
                    className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 text-xs"
                  >
                    {Object.entries(STAFF_DEPARTMENT_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold">Jabatan</span>
                  <input
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    required
                    className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 text-xs"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold">Cakupan Brand</span>
                  <select
                    value={brandScope}
                    onChange={(e) => setBrandScope(e.target.value as "ebrystore" | "natagamestore" | "both")}
                    className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 text-xs"
                  >
                    <option value="both">Ebrystore + NataGamestore</option>
                    <option value="ebrystore">Khusus Ebrystore</option>
                    <option value="natagamestore">Khusus NataGamestore</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold">Model Utama 9Router</span>
                  <input
                    list="ninerouter-models-list"
                    value={modelPrimary}
                    onChange={(e) => setModelPrimary(e.target.value)}
                    required
                    className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold">Model Fallback 9Router</span>
                  <input
                    list="ninerouter-models-list"
                    value={modelFallback}
                    onChange={(e) => setModelFallback(e.target.value)}
                    required
                    className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 font-mono text-xs"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold">Batas Token/Hari</span>
                    <input
                      type="number"
                      min={1000}
                      value={dailyTokenCap}
                      onChange={(e) => setDailyTokenCap(Number(e.target.value))}
                      className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 font-mono text-xs"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold">Plafon USD/Hari</span>
                    <input
                      type="number"
                      step="0.1"
                      min="0.05"
                      value={dailyBudgetUsd}
                      onChange={(e) => setDailyBudgetUsd(e.target.value)}
                      className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 font-mono text-xs"
                    />
                  </label>
                </div>
              </div>

              <datalist id="ninerouter-models-list">
                {liveModels.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>

              {/* Jadwal Shift Otomatis 24/7 WIB */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-[var(--staff-ink)]">Jadwal Shift Otomatis 24/7 (WIB)</p>
                <div className="grid gap-2 md:grid-cols-3">
                  {(["pagi", "siang", "malam"] as AiShiftSlot[]).map((slot) => {
                    const checked = shiftSlots.includes(slot);
                    const meta = AI_SHIFT_SLOT_META[slot];
                    return (
                      <label
                        key={slot}
                        className={cn(
                          "flex cursor-pointer items-start gap-2.5 rounded-xl border-2 p-3 text-xs transition-colors",
                          checked
                            ? "border-[#3B6300] bg-[#C6F432]/15 dark:border-[#C6F432]"
                            : "border-[var(--staff-border)] bg-[var(--staff-surface)]",
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleShiftSlot(slot)}
                          className="mt-0.5 accent-[#3B6300]"
                        />
                        <div>
                          <p className="font-bold text-[var(--staff-ink)]">{meta.label}</p>
                          <p className="font-mono text-[10.5px] text-[var(--staff-ink-muted)]">{meta.windowLabel}</p>
                          <p className="mt-0.5 text-[10.5px] text-[var(--staff-ink-muted)]">{meta.description}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Izin Tool Nyata (Least Agency OWASP ASI03) */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-[var(--staff-ink)]">Izin Tool Bisnis Nyata (Server-Enforced RBAC)</p>
                <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-4">
                  {AI_STAFF_TOOL_CATALOG.map((tool) => {
                    const active = allowedTools.includes(tool.id);
                    return (
                      <label
                        key={tool.id}
                        className={cn(
                          "flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 text-[11px]",
                          active
                            ? "border-[#3B6300]/50 bg-[#C6F432]/10 dark:border-[#C6F432]/50"
                            : "border-[var(--staff-border)] bg-[var(--staff-surface)]",
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() => toggleTool(tool.id)}
                          className="mt-0.5 accent-[#3B6300]"
                        />
                        <div>
                          <p className="font-bold text-[var(--staff-ink)]">
                            {tool.label} <span className="font-mono text-[10px] text-[var(--staff-ink-muted)]">[{tool.tier}]</span>
                          </p>
                          <p className="text-[10.5px] text-[var(--staff-ink-muted)]">{tool.description}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap gap-4">
                <label className="inline-flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={autoReplyLiveChat}
                    onChange={(e) => setAutoReplyLiveChat(e.target.checked)}
                    className="accent-[#3B6300]"
                  />
                  <span>Auto-Reply Live Chat Pelanggan (/bantuan) saat On-Shift</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={nightLockdown}
                    onChange={(e) => setNightLockdown(e.target.checked)}
                    className="accent-[#3B6300]"
                  />
                  <span>Night Lockdown (23:00-07:00 WIB: wajib HITL untuk aksi berisiko)</span>
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="font-semibold">System Prompt &amp; SOP Peran Startup</span>
                <textarea
                  rows={4}
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3 text-xs leading-relaxed"
                />
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="rounded-xl border border-[var(--staff-border)] px-4 py-2 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={upsertMut.isPending}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#C6F432] px-4 py-2 text-xs font-extrabold text-[#08090A]"
                >
                  {upsertMut.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                  <span>Simpan Karyawan AI</span>
                </button>
              </div>
            </form>
          ) : null}

          {/* Kartu Daftar Karyawan AI */}
          <div className="grid gap-4 lg:grid-cols-2">
            {data.agents.map((ag) => {
              const budgetPct = Math.min(100, Math.round((ag.todayTokensUsed / Math.max(1, ag.dailyTokenCap)) * 100));
              const isOnline = ag.availabilityStatus === "online" && ag.isActive && !ag.killSwitched;
              return (
                <article key={ag.id} className="staff-card flex flex-col justify-between gap-4 p-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-[var(--staff-surface)] px-2 py-0.5 font-mono text-[10.5px] font-bold text-[var(--staff-ink)]">
                            {ag.agentCode}
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-[#3B6300] dark:text-[#C6F432]">
                            @{ag.handle}
                          </span>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold",
                              ag.killSwitched
                                ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                : isOnline
                                  ? "bg-[#C6F432]/25 text-[#2E4D00] dark:text-[#C6F432]"
                                  : "bg-[var(--staff-surface)] text-[var(--staff-ink-muted)]",
                            )}
                          >
                            <span
                              className={cn(
                                "size-1.5 rounded-full",
                                ag.killSwitched ? "bg-rose-500" : isOnline ? "bg-[#3B6300] dark:bg-[#C6F432]" : "bg-muted-foreground",
                              )}
                            />
                            <span>
                              {ag.killSwitched
                                ? "Kill-Switched"
                                : isOnline
                                  ? `Online · ${ag.currentShiftSlot ? AI_SHIFT_SLOT_META[ag.currentShiftSlot].label : "Shift"}`
                                  : "Standby"}
                            </span>
                          </span>
                        </div>
                        <h3 className="mt-1.5 text-sm font-extrabold text-[var(--staff-ink)]">{ag.fullName}</h3>
                        <p className="text-[11.5px] text-[var(--staff-ink-muted)]">
                          {ag.jobTitle} · Brand: <strong className="uppercase">{ag.brandScope}</strong>
                        </p>
                      </div>

                      {ag.consecutiveFailures >= 3 ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-1 text-[10.5px] font-bold text-amber-800 dark:text-amber-300">
                          <AlertTriangle className="size-3" />
                          <span>Gagal {ag.consecutiveFailures}x</span>
                        </span>
                      ) : null}
                    </div>

                    {/* Shift Badges & Model Info */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {(["pagi", "siang", "malam"] as AiShiftSlot[]).map((slot) => {
                        const on = ag.shiftSlots.includes(slot);
                        return (
                          <span
                            key={slot}
                            className={cn(
                              "rounded-lg border px-2 py-0.5 font-semibold",
                              on
                                ? "border-[#3B6300]/35 bg-[#C6F432]/15 text-[#2E4D00] dark:border-[#C6F432]/40 dark:text-[#C6F432]"
                                : "border-[var(--staff-border)] text-[var(--staff-ink-muted)] opacity-50",
                            )}
                          >
                            {AI_SHIFT_SLOT_META[slot].label}
                          </span>
                        );
                      })}
                      {ag.autoReplyLiveChat ? (
                        <span className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-bold text-emerald-700 dark:text-emerald-300">
                          Auto-Reply Live Chat
                        </span>
                      ) : null}
                      {ag.nightLockdownEnabled ? (
                        <span className="rounded-lg border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2 py-0.5 font-semibold text-[var(--staff-ink-muted)]">
                          Night Lockdown
                        </span>
                      ) : null}
                    </div>

                    <div className="staff-surface rounded-xl p-2.5 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[var(--staff-ink)]">
                          9Router: <strong>{ag.routerModelPrimary}</strong> → {ag.routerModelFallback}
                        </span>
                        <span className="tabular-nums text-[var(--staff-ink-muted)]">
                          {ag.todayTokensUsed.toLocaleString("id-ID")} / {ag.dailyTokenCap.toLocaleString("id-ID")} tok (${(ag.todayCostMicrousd / 1_000_000).toFixed(4)})
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                        <div className="h-full rounded-full bg-[#3B6300] dark:bg-[#C6F432]" style={{ width: `${budgetPct}%` }} />
                      </div>
                      <p className="mt-1.5 text-[10.5px] text-[var(--staff-ink-muted)]">
                        Tools ({ag.allowedTools.length}): {ag.allowedTools.join(", ") || "tidak ada"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--staff-border)] pt-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setTestHandle(ag.handle);
                          setActiveTab("sandbox");
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0A0A0B] px-2.5 py-1.5 text-[11px] font-bold text-white dark:bg-[#C6F432] dark:text-[#08090A]"
                      >
                        <Play className="size-3" />
                        <span>Uji 9Router</span>
                      </button>
                      {data.canManage ? (
                        <button
                          type="button"
                          onClick={() => openEditAgent(ag)}
                          className="rounded-lg border border-[var(--staff-border)] px-2.5 py-1.5 text-[11px] font-semibold hover:bg-[var(--staff-surface)]"
                        >
                          Edit Jadwal &amp; Tool
                        </button>
                      ) : null}
                    </div>

                    {data.canManage ? (
                      <button
                        type="button"
                        onClick={() =>
                          killMut.mutate({
                            agentId: ag.id,
                            killSwitched: !ag.killSwitched,
                            resetCircuitBreaker: true,
                          })
                        }
                        className={cn(
                          "rounded-lg border px-2.5 py-1.5 text-[11px] font-bold",
                          ag.killSwitched
                            ? "border-[#3B6300]/40 bg-[#C6F432]/20 text-[#2E4D00] dark:text-[#C6F432]"
                            : "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300",
                        )}
                      >
                        {ag.killSwitched ? "Aktifkan Kembali" : "Pause / Kill-Switch"}
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* TAB 2: UJI LANGSUNG 9ROUTER + TOOL CALLING NYATA */}
      {activeTab === "sandbox" ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="staff-card space-y-4 p-5 lg:col-span-5">
            <h2 className="text-sm font-extrabold text-[var(--staff-ink)]">
              Konsol Uji Tugas Nyata (9Router + Supabase Tools)
            </h2>
            <p className="text-xs text-[var(--staff-ink-muted)]">
              Mengirim perintah nyata ke Karyawan AI via 9Router. Agen akan benar-benar memanggil tool DB Ebrystore/NataGamestore dan menampilkan jejak tool &amp; biaya token.
            </p>

            <div className="flex flex-wrap gap-1.5">
              {TEST_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setTestHandle(p.agentHandle);
                    setTestPrompt(p.prompt);
                  }}
                  className="rounded-lg border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1 text-[11px] font-semibold hover:border-[#3B6300]"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="font-semibold">Pilih Karyawan AI</span>
                <select
                  value={testHandle}
                  onChange={(e) => setTestHandle(e.target.value)}
                  className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 text-xs"
                >
                  {data.agents.map((a) => (
                    <option key={a.id} value={a.handle}>
                      {a.fullName} (@{a.handle})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-semibold">Override Model 9Router (Opsional)</span>
                <select
                  value={testModel}
                  onChange={(e) => setTestModel(e.target.value)}
                  className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 font-mono text-xs"
                >
                  <option value="">Default agen</option>
                  {liveModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold">Perintah / Simulasi Pesan Pelanggan</span>
              <textarea
                rows={4}
                value={testPrompt}
                onChange={(e) => setTestPrompt(e.target.value)}
                className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3 text-xs"
              />
            </label>

            <button
              type="button"
              onClick={() => testMut.mutate()}
              disabled={testMut.isPending || testPrompt.trim().length < 2}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#C6F432] px-4 py-2.5 text-xs font-extrabold text-[#08090A] disabled:opacity-50"
            >
              {testMut.isPending ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
              <span>Jalankan Tugas Nyata via 9Router</span>
            </button>
          </div>

          <div className="staff-card space-y-3 p-5 lg:col-span-7">
            <h3 className="text-sm font-extrabold text-[var(--staff-ink)]">Hasil Eksekusi &amp; Jejak Tool Calling</h3>
            {!lastTestOutput ? (
              <p className="rounded-xl border border-dashed border-[var(--staff-border)] p-6 text-center text-xs text-[var(--staff-ink-muted)]">
                Klik tombol <strong>Jalankan Tugas Nyata via 9Router</strong> untuk melihat jawaban aktual, tool DB yang dipanggil, latensi, dan biaya token.
              </p>
            ) : !lastTestOutput.ok ? (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-300">
                <p className="font-bold">Gagal ({String(lastTestOutput.errorCode ?? "ERROR")})</p>
                <p className="mt-1">{String(lastTestOutput.error ?? "Terjadi kesalahan.")}</p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded-full bg-[#C6F432]/25 px-2.5 py-0.5 font-bold text-[#2E4D00] dark:text-[#C6F432]">
                    {String(lastTestOutput.agentName)}
                  </span>
                  <span className="rounded-full border border-[var(--staff-border)] px-2.5 py-0.5 font-mono">
                    {String(lastTestOutput.modelUsed)}
                  </span>
                  <span className="rounded-full border border-[var(--staff-border)] px-2.5 py-0.5 tabular-nums">
                    {Number(lastTestOutput.durationMs)} ms · {Number(lastTestOutput.promptTokens) + Number(lastTestOutput.completionTokens)} tok · $
                    {(Number(lastTestOutput.costMicrousd) / 1_000_000).toFixed(5)}
                  </span>
                </div>

                <div className="staff-surface whitespace-pre-wrap rounded-xl p-4 text-xs leading-relaxed text-[var(--staff-ink)]">
                  {String(lastTestOutput.reply)}
                </div>

                {Array.isArray(lastTestOutput.toolCalls) && lastTestOutput.toolCalls.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-bold text-[var(--staff-ink-muted)]">
                      Tool Bisnis yang Dipanggil ({lastTestOutput.toolCalls.length}):
                    </p>
                    {lastTestOutput.toolCalls.map((tc: any, idx: number) => (
                      <div key={idx} className="rounded-lg border border-[var(--staff-border)] bg-[var(--staff-surface)] p-2.5 text-[11px]">
                        <div className="flex items-center justify-between font-mono font-bold">
                          <span>{String(tc.tool)}</span>
                          <span className={tc.ok ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600"}>
                            {tc.ok ? `OK · ${tc.durationMs}ms` : "BLOCKED"}
                          </span>
                        </div>
                        <p className="mt-1 text-[var(--staff-ink-muted)]">{String(tc.summary)}</p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* TAB 3: ANTREAN APPROVAL OWNER (HITL BER-SHA-256 OWASP ASI09) */}
      {activeTab === "approvals" ? (
        <div className="space-y-3">
          {data.approvals.length === 0 ? (
            <div className="staff-card p-8 text-center text-xs text-[var(--staff-ink-muted)]">
              Belum ada permintaan persetujuan Human-in-the-Loop (HITL) dari Karyawan AI.
            </div>
          ) : (
            data.approvals.map((ap) => {
              const isPendingRow = ap.status === "pending";
              const isCustomerUntrusted = ap.triggerOrigin === "customer_untrusted";
              return (
                <article key={ap.id} className="staff-card space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 font-extrabold uppercase",
                            ap.riskLevel === "critical"
                              ? "bg-rose-500/20 text-rose-700 dark:text-rose-300"
                              : "bg-amber-500/20 text-amber-800 dark:text-amber-300",
                          )}
                        >
                          RISIKO {ap.riskLevel}
                        </span>
                        <span className="font-mono font-bold text-[var(--staff-ink)]">{ap.actionTool}</span>
                        <span className="text-[var(--staff-ink-muted)]">oleh @{ap.agentHandle}</span>
                        {isCustomerUntrusted ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 font-bold text-rose-700 dark:text-rose-300">
                            <ShieldAlert className="size-3" />
                            <span>Dipicu input pelanggan (cek teliti!)</span>
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1.5 text-sm font-bold text-[var(--staff-ink)]">{ap.actionSummary}</p>
                    </div>
                    <span className="rounded-lg border border-[var(--staff-border)] px-2 py-1 font-mono text-[10.5px] font-bold uppercase">
                      {ap.status}
                    </span>
                  </div>

                  <pre className="staff-surface max-h-40 overflow-auto rounded-xl p-3 font-mono text-[11px] text-[var(--staff-ink)]">
                    {ap.argumentsJsonText}
                  </pre>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--staff-ink-muted)]">
                    <span className="font-mono">SHA-256 Binding: {ap.argumentsSha256.slice(0, 18)}...</span>
                    <span>{new Date(ap.createdAt).toLocaleString("id-ID")}</span>
                  </div>

                  {isPendingRow && data.canApprove ? (
                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--staff-border)] pt-3">
                      <input
                        value={approvalNotes[ap.id] ?? ""}
                        onChange={(e) => setApprovalNotes((prev) => ({ ...prev, [ap.id]: e.target.value }))}
                        placeholder="Catatan keputusan Owner (opsional)..."
                        className="min-w-[220px] flex-1 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={approvalMut.isPending}
                        onClick={() =>
                          approvalMut.mutate({
                            approvalId: ap.id,
                            decision: "rejected",
                            expectedSha256: ap.argumentsSha256,
                          })
                        }
                        className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300"
                      >
                        Tolak
                      </button>
                      <button
                        type="button"
                        disabled={approvalMut.isPending}
                        onClick={() =>
                          approvalMut.mutate({
                            approvalId: ap.id,
                            decision: "approved",
                            expectedSha256: ap.argumentsSha256,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-[#C6F432] px-3.5 py-1.5 text-xs font-extrabold text-[#08090A]"
                      >
                        <ShieldCheck className="size-3.5" />
                        <span>Setujui &amp; Catat Eksekusi</span>
                      </button>
                    </div>
                  ) : null}
                </article>
              );
            })
          )}
        </div>
      ) : null}

      {/* TAB 4: AUDIT LOG EKSEKUSI & RIWAYAT SESI SHIFT */}
      {activeTab === "runs" ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="staff-card space-y-2.5 p-4 lg:col-span-8">
            <h2 className="text-sm font-extrabold text-[var(--staff-ink)]">Jejak Eksekusi Karyawan AI (Immutable)</h2>
            {data.runs.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--staff-ink-muted)]">Belum ada eksekusi tercatat.</p>
            ) : (
              <div className="divide-y divide-[var(--staff-border)]">
                {data.runs.map((r) => (
                  <div key={r.id} className="space-y-1 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#3B6300] dark:text-[#C6F432]">@{r.agentHandle}</span>
                        <span className="rounded bg-[var(--staff-surface)] px-1.5 py-0.5 font-mono text-[10.5px]">
                          {r.modelUsed || "-"}
                        </span>
                        <span className="text-[11px] text-[var(--staff-ink-muted)]">{r.triggerSource}</span>
                      </div>
                      <span className="font-mono text-[10.5px] tabular-nums text-[var(--staff-ink-muted)]">
                        {r.status} · {r.durationMs}ms · {r.promptTokens + r.completionTokens} tok
                      </span>
                    </div>
                    <p className="line-clamp-2 text-[11.5px] text-[var(--staff-ink)]">{r.outputPreview}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="staff-card space-y-2.5 p-4 lg:col-span-4">
            <h2 className="text-sm font-extrabold text-[var(--staff-ink)]">Riwayat Presensi Shift AI</h2>
            {data.sessions.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--staff-ink-muted)]">
                Klik <strong>Rotasi Shift &amp; Handover</strong> untuk memulai sesi shift pertama.
              </p>
            ) : (
              <div className="divide-y divide-[var(--staff-border)]">
                {data.sessions.map((s) => (
                  <div key={s.id} className="py-2 text-xs">
                    <div className="flex items-center justify-between font-bold">
                      <span>@{s.agentHandle}</span>
                      <span className="inline-flex items-center gap-1 text-[10.5px] text-[#3B6300] dark:text-[#C6F432]">
                        {s.status === "active" ? <CheckCircle2 className="size-3" /> : <Activity className="size-3" />}
                        {AI_SHIFT_SLOT_META[s.shiftSlot].label}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[10.5px] text-[var(--staff-ink-muted)]">
                      {s.shiftDate} · {s.runsCount} run · {s.tokensUsed.toLocaleString("id-ID")} tok
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
