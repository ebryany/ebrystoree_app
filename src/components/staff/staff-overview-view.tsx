import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  GitBranch,
  LogIn,
  LogOut,
  Megaphone,
  MessageSquare,
  ShieldCheck,
  Users,
  Wallet,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { formatRupiah } from "@/lib/format";
import {
  getStaffDashboardOverview,
  staffClockIn,
  staffClockOut,
} from "@/lib/staff/staff-erp.functions";
import {
  STAFF_AVAILABILITY_META,
  STAFF_DEPARTMENT_LABELS,
  type StaffAvailability,
  type StaffDepartment,
} from "@/lib/staff/staff.shared";
import { cn } from "@/lib/utils";

export function StaffOverviewView() {
  const queryClient = useQueryClient();
  const fetchOverview = useServerFn(getStaffDashboardOverview);
  const clockInFn = useServerFn(staffClockIn);
  const clockOutFn = useServerFn(staffClockOut);

  const [workMode, setWorkMode] = useState<"wfh" | "wfo" | "hybrid">("wfh");
  const [dailySummary, setDailySummary] = useState("");
  const [clockDisplay, setClockDisplay] = useState("--:--:-- WIB");

  useEffect(() => {
    const tick = () => {
      try {
        setClockDisplay(
          `${new Intl.DateTimeFormat("id-ID", {
            timeZone: "Asia/Jakarta",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: false,
          }).format(new Date())} WIB`,
        );
      } catch {
        setClockDisplay(new Date().toLocaleTimeString("id-ID"));
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const { data, isPending } = useQuery({
    queryKey: ["staff-overview"],
    queryFn: () => fetchOverview(),
    staleTime: 20_000,
  });

  const clockInMut = useMutation({
    mutationFn: () => clockInFn({ data: { workMode } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Clock-In tercatat. Status shift Anda kini Online.");
      void queryClient.invalidateQueries({ queryKey: ["staff-overview"] });
    },
  });

  const clockOutMut = useMutation({
    mutationFn: () => clockOutFn({ data: { dailySummary: dailySummary.trim() || undefined } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Clock-Out berhasil. Terima kasih atas kerja keras Anda hari ini.");
      setDailySummary("");
      void queryClient.invalidateQueries({ queryKey: ["staff-overview"] });
    },
  });

  if (isPending || !data) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-2xl bg-[var(--staff-surface)]" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-[var(--staff-surface)]" />
          ))}
        </div>
      </div>
    );
  }

  const att = data.todayAttendance as
    | { clock_in_at?: string | null; clock_out_at?: string | null; work_mode?: string; late_minutes?: number }
    | null;
  const hasClockedIn = Boolean(att?.clock_in_at);
  const hasClockedOut = Boolean(att?.clock_out_at);

  return (
    <div className="space-y-6">
      {/* Hero Shift Command & AI 15-Second Briefing (Light Precision, bebas blok hitam) */}
      <section className="grid gap-4 lg:grid-cols-12">
        <div className="staff-card p-5 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3B6300] dark:text-[#C6F432]">
                Hari Ini Saya · {data.today}
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold tracking-[-0.03em]">
                Halo, {data.profile.full_name}
              </h1>
              <p className="mt-0.5 text-xs text-[var(--staff-ink-muted)]">
                {data.profile.job_title} ·{" "}
                {STAFF_DEPARTMENT_LABELS[data.profile.department as StaffDepartment] ??
                  data.profile.department}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3.5 py-2 text-right">
              <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--staff-ink-muted)]">
                Waktu Server
              </p>
              <p className="font-mono text-sm font-bold tabular-nums">{clockDisplay}</p>
            </div>
          </div>

          {/* Live Clock-In / Clock-Out Controls */}
          <div className="mt-4 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3.5">
            {!hasClockedIn ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  {(["wfh", "wfo", "hybrid"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setWorkMode(m)}
                      className={cn(
                        "min-h-8 rounded-lg border px-2.5 text-xs font-semibold uppercase transition-colors",
                        workMode === m
                          ? "border-[#3B6300] bg-[#C6F432]/30 text-[#0A0A0B] dark:border-[#C6F432] dark:text-[#C6F432]"
                          : "border-[var(--staff-border)] bg-[var(--staff-card)] text-[var(--staff-ink-muted)]",
                      )}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={clockInMut.isPending}
                  onClick={() => clockInMut.mutate()}
                  className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[#C6F432] px-5 text-xs font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] disabled:opacity-50"
                >
                  <LogIn className="size-4" aria-hidden="true" />
                  <span>{clockInMut.isPending ? "Mencatat..." : "Clock-In Mulai Shift"}</span>
                </button>
              </div>
            ) : !hasClockedOut ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#3B6300] dark:text-[#C6F432]">
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    Masuk pukul{" "}
                    {new Date(att!.clock_in_at!).toLocaleTimeString("id-ID", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}{" "}
                    ({String(att?.work_mode ?? "wfh").toUpperCase()})
                  </span>
                  {Number(att?.late_minutes ?? 0) > 0 ? (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      Terlambat {att?.late_minutes} mnt
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={dailySummary}
                    onChange={(e) => setDailySummary(e.target.value)}
                    placeholder="Ringkasan singkat pekerjaan hari ini sebelum Clock-Out..."
                    className="min-h-9 flex-1 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-card)] px-3 text-xs outline-none focus:border-[#3B6300] dark:focus:border-[#C6F432]"
                  />
                  <button
                    type="button"
                    disabled={clockOutMut.isPending}
                    onClick={() => clockOutMut.mutate()}
                    className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-card)] px-4 text-xs font-semibold hover:bg-destructive/10 hover:text-destructive"
                  >
                    <LogOut className="size-3.5" aria-hidden="true" />
                    <span>Clock-Out</span>
                  </button>
                </div>
              </div>
            ) : (
              <p className="flex items-center gap-2 text-xs font-medium text-[var(--staff-ink-muted)]">
                <ShieldCheck className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
                Shift hari ini selesai (
                {new Date(att!.clock_in_at!).toLocaleTimeString("id-ID", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                -{" "}
                {new Date(att!.clock_out_at!).toLocaleTimeString("id-ID", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                ).
              </p>
            )}
          </div>
        </div>

        {/* AI 15-Second Shift Briefing */}
        <div className="staff-card flex flex-col justify-between p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3B6300] dark:text-[#C6F432]">
                <Activity className="size-3.5" aria-hidden="true" />
                <span>AI 15-Second Shift Briefing</span>
              </p>
              <Link
                to="/staff/flow"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3B6300] hover:underline dark:text-[#C6F432]"
              >
                <span>Buka EbryFlow</span>
                <ArrowRight className="size-3" aria-hidden="true" />
              </Link>
            </div>
            <ul className="mt-3 space-y-2.5 text-xs leading-relaxed">
              {data.briefingPoints.map((point: string, idx: number) => (
                <li
                  key={idx}
                  className="flex items-start gap-2 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2"
                >
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-[#C6F432] text-[10px] font-bold text-[#08090A]">
                    {idx + 1}
                  </span>
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* 4 KPI Strip */}
      <section className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <Link to="/staff/karyawan" className="staff-card p-4 transition-colors hover:border-[#3B6300]/40">
          <div className="flex items-center justify-between text-xs text-[var(--staff-ink-muted)]">
            <span>Tim Online Shift</span>
            <Users className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums">
            {data.kpis.onlineStaff}{" "}
            <span className="text-sm font-medium text-[var(--staff-ink-muted)]">
              / {data.kpis.totalActiveStaff}
            </span>
          </p>
        </Link>

        <Link to="/staff/chat" className="staff-card p-4 transition-colors hover:border-[#3B6300]/40">
          <div className="flex items-center justify-between text-xs text-[var(--staff-ink-muted)]">
            <span>Tiket CS Aktif</span>
            <MessageSquare className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums">
            {data.kpis.openTickets}
          </p>
        </Link>

        <Link to="/staff/tugas" className="staff-card p-4 transition-colors hover:border-[#3B6300]/40">
          <div className="flex items-center justify-between text-xs text-[var(--staff-ink-muted)]">
            <span>Tugas &amp; Order Jasa Aktif</span>
            <Clock className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums">
            {data.kpis.openTasks + data.kpis.activeOperatorJobs}
          </p>
        </Link>

        <Link to="/staff/payroll" className="staff-card p-4 transition-colors hover:border-[#3B6300]/40">
          <div className="flex items-center justify-between text-xs text-[var(--staff-ink-muted)]">
            <span>Komisi Accrued Saya</span>
            <Wallet className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#3B6300] dark:text-[#C6F432]">
            {formatRupiah(data.kpis.accruedCommissionIdr)}
          </p>
        </Link>
      </section>

      {/* Burnout Radar & Beban Kerja Tim + Pengumuman & Riwayat Flow */}
      <section className="grid gap-5 lg:grid-cols-12">
        <div className="staff-card p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold">Burnout Radar &amp; Beban Kerja Live</h2>
              <p className="text-xs text-[var(--staff-ink-muted)]">
                Pemantauan otomatis dari jumlah tiket aktif, tugas, order jasa, dan jam lembur bulan ini.
              </p>
            </div>
            <Link
              to="/staff/flow"
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--staff-border)] px-3 text-xs font-semibold hover:bg-[var(--staff-surface)]"
            >
              <GitBranch className="size-3.5" aria-hidden="true" />
              <span>Living Org Map</span>
            </Link>
          </div>

          <div className="mt-4 divide-y divide-[var(--staff-border)]">
            {data.burnoutRadar.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--staff-ink-muted)]">
                Belum ada karyawan aktif terdaftar.
              </p>
            ) : (
              data.burnoutRadar.map(
                (m: {
                  userId: string;
                  employeeCode: string;
                  fullName: string;
                  department: string;
                  availabilityStatus: string;
                  activeTickets: number;
                  activeTasks: number;
                  activeJobs: number;
                  overtimeHours: number;
                  burnoutIndex: number;
                  riskLevel: string;
                }) => {
                  const meta =
                    STAFF_AVAILABILITY_META[m.availabilityStatus as StaffAvailability] ??
                    STAFF_AVAILABILITY_META.offline;
                  return (
                    <div
                      key={m.userId}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className={cn("size-2 rounded-full", meta.dotClass)} />
                          <p className="truncate text-sm font-semibold">{m.fullName}</p>
                          <span className="font-mono text-[10.5px] text-[var(--staff-ink-muted)]">
                            {m.employeeCode}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-[var(--staff-ink-muted)] tabular-nums">
                          {m.activeTickets} tiket · {m.activeTasks} tugas · {m.activeJobs} jasa ·{" "}
                          {m.overtimeHours}j lembur
                        </p>
                      </div>
                      <div className="w-36 shrink-0">
                        <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums">
                          <span
                            className={cn(
                              m.riskLevel === "high"
                                ? "text-destructive"
                                : m.riskLevel === "moderate"
                                  ? "text-amber-600 dark:text-amber-400"
                                  : "text-[#3B6300] dark:text-[#C6F432]",
                            )}
                          >
                            {m.riskLevel === "high"
                              ? "Risiko Tinggi"
                              : m.riskLevel === "moderate"
                                ? "Moderat"
                                : "Sehat"}
                          </span>
                          <span>{m.burnoutIndex}%</span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--staff-surface)]">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all",
                              m.riskLevel === "high"
                                ? "bg-destructive"
                                : m.riskLevel === "moderate"
                                  ? "bg-amber-500"
                                  : "bg-[#3B6300] dark:bg-[#C6F432]",
                            )}
                            style={{ width: `${Math.max(6, m.burnoutIndex)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                },
              )
            )}
          </div>
        </div>

        {/* Pengumuman Internal & Aktivitas EbryFlow Terbaru */}
        <div className="space-y-5 lg:col-span-5">
          <div className="staff-card p-5">
            <h2 className="flex items-center gap-2 font-display text-base font-bold">
              <Megaphone className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
              <span>Pengumuman Internal</span>
            </h2>
            <div className="mt-3 space-y-2.5">
              {(data.announcements as Array<{ id: string; title: string; body: string; priority: string }>).map(
                (a) => (
                  <article
                    key={a.id}
                    className="rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3"
                  >
                    <div className="flex items-center gap-1.5">
                      {a.priority === "urgent" ? (
                        <AlertTriangle className="size-3.5 text-destructive" aria-hidden="true" />
                      ) : null}
                      <h3 className="text-xs font-bold">{a.title}</h3>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--staff-ink-muted)]">
                      {a.body}
                    </p>
                  </article>
                ),
              )}
            </div>
          </div>

          <div className="staff-card p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold">Eksekusi EbryFlow Terbaru</h2>
              <Link
                to="/staff/flow"
                className="text-xs font-semibold text-[#3B6300] hover:underline dark:text-[#C6F432]"
              >
                Lihat kanvas
              </Link>
            </div>
            <div className="mt-3 space-y-2">
              {(data.recentFlowRuns as Array<{
                id: string;
                flow_name: string;
                status: string;
                is_dry_run: boolean;
                step_count: number;
                duration_ms: number;
              }>).length === 0 ? (
                <p className="text-xs text-[var(--staff-ink-muted)]">
                  Belum ada eksekusi flow. Coba jalankan Dry-Run di EbryFlow Studio.
                </p>
              ) : (
                (data.recentFlowRuns as Array<{
                  id: string;
                  flow_name: string;
                  status: string;
                  is_dry_run: boolean;
                  step_count: number;
                  duration_ms: number;
                }>).map((run) => (
                  <div
                    key={run.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{run.flow_name}</p>
                      <p className="text-[11px] text-[var(--staff-ink-muted)] tabular-nums">
                        {run.step_count} node · {run.duration_ms} ms
                        {run.is_dry_run ? " · Dry-Run" : " · Live"}
                      </p>
                    </div>
                    <span className="rounded-full bg-[#C6F432]/25 px-2 py-0.5 text-[10.5px] font-semibold text-[#2E4D00] dark:text-[#C6F432]">
                      {run.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
