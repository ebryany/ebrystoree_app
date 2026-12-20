import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Calendar, Check, Clock, Receipt, Send, X } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { formatRupiah } from "@/lib/format";
import {
  createShiftHandover,
  createStaffShift,
  listStaffAttendanceWorkspace,
  reviewLeaveRequest,
  reviewReimbursement,
  submitLeaveRequest,
  submitReimbursement,
} from "@/lib/staff/staff-erp.functions";
import { getCurrentJakartaDate } from "@/lib/staff/staff.shared";
import { cn } from "@/lib/utils";

export function StaffAttendanceView() {
  const queryClient = useQueryClient();
  const fetchFn = useServerFn(listStaffAttendanceWorkspace);
  const createShiftFn = useServerFn(createStaffShift);
  const handoverFn = useServerFn(createShiftHandover);
  const leaveFn = useServerFn(submitLeaveRequest);
  const reviewLeaveFn = useServerFn(reviewLeaveRequest);
  const reimbFn = useServerFn(submitReimbursement);
  const reviewReimbFn = useServerFn(reviewReimbursement);

  const [tab, setTab] = useState<"attendance" | "handover" | "approvals">("attendance");
  const today = getCurrentJakartaDate();

  // Shift form
  const [shiftUserId, setShiftUserId] = useState("");
  const [shiftDate, setShiftDate] = useState(today);
  const [shiftName, setShiftName] = useState("Shift Pagi");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");

  // Handover form
  const [hoLabel, setHoLabel] = useState("Shift Pagi -> Sore");
  const [hoDept, setHoDept] = useState("customer_support");
  const [hoSummary, setHoSummary] = useState("");

  // Leave form
  const [leaveType, setLeaveType] = useState<"annual" | "sick" | "permit" | "overtime">("annual");
  const [leaveStart, setLeaveStart] = useState(today);
  const [leaveEnd, setLeaveEnd] = useState(today);
  const [otHours, setOtHours] = useState(0);
  const [leaveReason, setLeaveReason] = useState("");

  // Reimbursement form
  const [reimbCat, setReimbCat] = useState<"internet" | "transport" | "software" | "operations" | "client_meeting" | "other">("internet");
  const [reimbTitle, setReimbTitle] = useState("");
  const [reimbAmount, setReimbAmount] = useState("150000");

  const { data, isPending } = useQuery({
    queryKey: ["staff-attendance-workspace"],
    queryFn: () => fetchFn(),
    staleTime: 15_000,
  });

  const shiftMut = useMutation({
    mutationFn: () =>
      createShiftFn({
        data: {
          userId: shiftUserId,
          shiftDate,
          shiftName,
          startTime,
          endTime,
          workMode: "wfh",
          department: "operations",
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Jadwal shift disimpan.");
      void queryClient.invalidateQueries({ queryKey: ["staff-attendance-workspace"] });
    },
  });

  const hoMut = useMutation({
    mutationFn: () => handoverFn({ data: { department: hoDept, shiftLabel: hoLabel, summary: hoSummary } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Handover shift tersimpan & diposting ke #handover-shift.");
      setHoSummary("");
      void queryClient.invalidateQueries({ queryKey: ["staff-attendance-workspace"] });
    },
  });

  const leaveMut = useMutation({
    mutationFn: () =>
      leaveFn({
        data: {
          requestType: leaveType,
          startDate: leaveStart,
          endDate: leaveEnd,
          overtimeHours: Number(otHours) || 0,
          reason: leaveReason,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Pengajuan terkirim & kartu persetujuan dikirim ke #umum.");
      setLeaveReason("");
      void queryClient.invalidateQueries({ queryKey: ["staff-attendance-workspace"] });
    },
  });

  const reimbMut = useMutation({
    mutationFn: () =>
      reimbFn({
        data: {
          category: reimbCat,
          title: reimbTitle,
          amountIdr: Math.max(1000, Number(reimbAmount) || 0),
          expenseDate: today,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Klaim reimbursement dikirim ke #finance-ops.");
      setReimbTitle("");
      void queryClient.invalidateQueries({ queryKey: ["staff-attendance-workspace"] });
    },
  });

  if (isPending || !data) {
    return <div className="h-96 animate-pulse rounded-2xl bg-[var(--staff-surface)]" />;
  }

  const nameByUser = new Map<string, string>(
    (data.staffList as Array<{ user_id: string; full_name: string }>).map((s) => [
      s.user_id,
      s.full_name,
    ]),
  );

  return (
    <div className="space-y-5">
      <div className="staff-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3B6300] dark:text-[#C6F432]">
            Time Management &amp; Approval Hub (ala Mekari Talenta &amp; Expense)
          </p>
          <h1 className="font-display text-xl font-bold">Absensi, Jadwal Shift, Handover &amp; Persetujuan</h1>
        </div>
        <div className="inline-flex rounded-full border border-[var(--staff-border)] bg-[var(--staff-surface)] p-1">
          {(
            [
              ["attendance", "Presensi & Shift"],
              ["handover", "Handover Shift"],
              ["approvals", "Cuti, Lembur & Klaim"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={cn(
                "min-h-8 rounded-full px-3.5 text-xs font-semibold",
                tab === id ? "bg-[#C6F432] text-[#08090A]" : "text-[var(--staff-ink-muted)]",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === "attendance" ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="staff-card p-5 lg:col-span-7">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold">
              <Clock className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
              <span>Riwayat Presensi Harian</span>
            </h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--staff-border)] text-[11px] text-[var(--staff-ink-muted)]">
                  <tr>
                    <th className="py-2 pr-3">Tanggal</th>
                    <th className="py-2 pr-3">Karyawan</th>
                    <th className="py-2 pr-3">Masuk</th>
                    <th className="py-2 pr-3">Pulang</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--staff-border)]">
                  {(data.attendance as Array<{
                    id: string;
                    user_id: string;
                    work_date: string;
                    clock_in_at: string | null;
                    clock_out_at: string | null;
                    status: string;
                    late_minutes: number;
                  }>).map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 pr-3 font-mono">{a.work_date}</td>
                      <td className="py-2.5 pr-3 font-semibold">{nameByUser.get(a.user_id) ?? "Staf"}</td>
                      <td className="py-2.5 pr-3 tabular-nums">
                        {a.clock_in_at
                          ? new Date(a.clock_in_at).toLocaleTimeString("id-ID", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "-"}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums">
                        {a.clock_out_at
                          ? new Date(a.clock_out_at).toLocaleTimeString("id-ID", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "-"}
                      </td>
                      <td className="py-2.5">
                        <span className="rounded-full bg-[#C6F432]/25 px-2 py-0.5 text-[10.5px] font-semibold text-[#2E4D00] dark:text-[#C6F432]">
                          {a.status}
                          {a.late_minutes > 0 ? ` (${a.late_minutes}m)` : ""}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="staff-card space-y-4 p-5 lg:col-span-5">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold">
              <Calendar className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
              <span>Jadwal Shift Tim</span>
            </h2>
            {data.canManageShifts ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  shiftMut.mutate();
                }}
                className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3"
              >
                <select
                  required
                  value={shiftUserId}
                  onChange={(e) => setShiftUserId(e.target.value)}
                  className="col-span-2 min-h-9 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 text-xs"
                >
                  <option value="">Pilih karyawan...</option>
                  {(data.staffList as Array<{ user_id: string; full_name: string }>).map((s) => (
                    <option key={s.user_id} value={s.user_id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={shiftDate}
                  onChange={(e) => setShiftDate(e.target.value)}
                  className="min-h-9 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 text-xs"
                />
                <input
                  type="text"
                  value={shiftName}
                  onChange={(e) => setShiftName(e.target.value)}
                  placeholder="Nama shift"
                  className="min-h-9 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 text-xs"
                />
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="min-h-9 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 text-xs"
                />
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="min-h-9 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={shiftMut.isPending}
                  className="col-span-2 min-h-9 rounded-full bg-[#C6F432] text-xs font-semibold text-[#08090A]"
                >
                  Tambah Jadwal Shift
                </button>
              </form>
            ) : null}

            <div className="space-y-2">
              {(data.shifts as Array<{
                id: string;
                user_id: string;
                shift_date: string;
                shift_name: string;
                start_time: string;
                end_time: string;
              }>).map((sh) => (
                <div
                  key={sh.id}
                  className="flex items-center justify-between rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-semibold">{nameByUser.get(sh.user_id) ?? "Staf"}</p>
                    <p className="text-[11px] text-[var(--staff-ink-muted)]">
                      {sh.shift_date} · {sh.shift_name}
                    </p>
                  </div>
                  <span className="font-mono font-semibold">
                    {sh.start_time} - {sh.end_time}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : tab === "handover" ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              hoMut.mutate();
            }}
            className="staff-card space-y-3 p-5 lg:col-span-5"
          >
            <h2 className="font-display text-sm font-bold">Tulis Serah-Terima Shift</h2>
            <input
              required
              value={hoLabel}
              onChange={(e) => setHoLabel(e.target.value)}
              placeholder="Label shift (mis. Shift Sore -> Malam)"
              className="min-h-9 w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
            />
            <select
              value={hoDept}
              onChange={(e) => setHoDept(e.target.value)}
              className="min-h-9 w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
            >
              <option value="customer_support">Customer Support</option>
              <option value="operations">Operator Jasa</option>
              <option value="finance">Finance Ops</option>
              <option value="marketplace_ops">Marketplace Ops</option>
            </select>
            <textarea
              required
              rows={4}
              value={hoSummary}
              onChange={(e) => setHoSummary(e.target.value)}
              placeholder="Catat tiket belum tuntas, order deadline dekat, atau kendala PPOB..."
              className="w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3 text-xs"
            />
            <button
              type="submit"
              disabled={hoMut.isPending}
              className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full bg-[#C6F432] text-xs font-semibold text-[#08090A]"
            >
              <Send className="size-3.5" aria-hidden="true" />
              <span>Kirim &amp; Broadcast ke #handover-shift</span>
            </button>
          </form>

          <div className="staff-card space-y-2.5 p-5 lg:col-span-7">
            <h2 className="font-display text-sm font-bold">Log Handover Shift Terbaru</h2>
            {(data.handovers as Array<{ id: string; from_user_id: string; shift_label: string; summary: string; created_at: string }>).map(
              (h) => (
                <div
                  key={h.id}
                  className="rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold">
                      {h.shift_label} · {nameByUser.get(h.from_user_id) ?? "Tim"}
                    </span>
                    <span className="font-mono text-[10.5px] text-[var(--staff-ink-muted)]">
                      {new Date(h.created_at).toLocaleString("id-ID")}
                    </span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[var(--staff-ink-muted)]">{h.summary}</p>
                </div>
              ),
            )}
          </div>
        </div>
      ) : (
        /* Approval Hub: Cuti, Lembur & Reimbursement */
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="staff-card space-y-4 p-5">
            <h2 className="font-display text-sm font-bold">Pengajuan Cuti, Izin, Sakit &amp; Lembur</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                leaveMut.mutate();
              }}
              className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3"
            >
              <select
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value as typeof leaveType)}
                className="min-h-9 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2 text-xs"
              >
                <option value="annual">Cuti Tahunan</option>
                <option value="sick">Izin Sakit</option>
                <option value="permit">Izin Pribadi</option>
                <option value="overtime">Lembur (UU Cipta Kerja)</option>
              </select>
              <input
                type="number"
                min={0}
                max={40}
                step="0.5"
                value={otHours}
                onChange={(e) => setOtHours(Number(e.target.value))}
                placeholder="Jam lembur"
                className="min-h-9 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 text-xs"
              />
              <input
                type="date"
                value={leaveStart}
                onChange={(e) => setLeaveStart(e.target.value)}
                className="min-h-9 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2 text-xs"
              />
              <input
                type="date"
                value={leaveEnd}
                onChange={(e) => setLeaveEnd(e.target.value)}
                className="min-h-9 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2 text-xs"
              />
              <input
                required
                value={leaveReason}
                onChange={(e) => setLeaveReason(e.target.value)}
                placeholder="Alasan pengajuan..."
                className="col-span-2 min-h-9 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 text-xs"
              />
              <button
                type="submit"
                disabled={leaveMut.isPending}
                className="col-span-2 min-h-9 rounded-full bg-[#C6F432] text-xs font-semibold text-[#08090A]"
              >
                Ajukan Sekarang
              </button>
            </form>

            <div className="space-y-2">
              {(data.leaves as Array<{
                id: string;
                user_id: string;
                request_type: string;
                start_date: string;
                end_date: string;
                reason: string;
                status: string;
              }>).map((l) => (
                <div
                  key={l.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3 text-xs"
                >
                  <div>
                    <p className="font-bold">
                      {nameByUser.get(l.user_id) ?? "Staf"} · {l.request_type.toUpperCase()}
                    </p>
                    <p className="text-[11px] text-[var(--staff-ink-muted)]">
                      {l.start_date} s.d. {l.end_date} · {l.reason}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {l.status === "pending" && data.canApprove ? (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await reviewLeaveFn({ data: { requestId: l.id, decision: "approved" } });
                            if (!r.ok) toast.error(r.error);
                            else {
                              toast.success("Disetujui.");
                              void queryClient.invalidateQueries({ queryKey: ["staff-attendance-workspace"] });
                            }
                          }}
                          className="grid size-8 place-items-center rounded-full bg-[#C6F432] text-[#08090A]"
                          aria-label="Setujui pengajuan"
                        >
                          <Check className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await reviewLeaveFn({ data: { requestId: l.id, decision: "rejected" } });
                            if (!r.ok) toast.error(r.error);
                            else {
                              toast.success("Ditolak.");
                              void queryClient.invalidateQueries({ queryKey: ["staff-attendance-workspace"] });
                            }
                          }}
                          className="grid size-8 place-items-center rounded-full border border-destructive/40 text-destructive"
                          aria-label="Tolak pengajuan"
                        >
                          <X className="size-3.5" />
                        </button>
                      </>
                    ) : (
                      <span className="rounded-full bg-foreground/10 px-2.5 py-0.5 text-[10.5px] font-semibold">
                        {l.status}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="staff-card space-y-4 p-5">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold">
              <Receipt className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
              <span>Reimbursement &amp; Klaim Biaya (Mekari Expense)</span>
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                reimbMut.mutate();
              }}
              className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3"
            >
              <select
                value={reimbCat}
                onChange={(e) => setReimbCat(e.target.value as typeof reimbCat)}
                className="min-h-9 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2 text-xs"
              >
                <option value="internet">Tunjangan Internet</option>
                <option value="software">Software / Lisensi</option>
                <option value="transport">Transportasi</option>
                <option value="operations">Operasional</option>
                <option value="client_meeting">Pertemuan Klien</option>
                <option value="other">Lainnya</option>
              </select>
              <input
                type="number"
                required
                min={1000}
                value={reimbAmount}
                onChange={(e) => setReimbAmount(e.target.value)}
                placeholder="Nominal Rp"
                className="min-h-9 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 text-xs"
              />
              <input
                required
                value={reimbTitle}
                onChange={(e) => setReimbTitle(e.target.value)}
                placeholder="Keterangan klaim (mis. Paket internet shift bulan ini)"
                className="col-span-2 min-h-9 rounded-lg border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 text-xs"
              />
              <button
                type="submit"
                disabled={reimbMut.isPending}
                className="col-span-2 min-h-9 rounded-full bg-[#C6F432] text-xs font-semibold text-[#08090A]"
              >
                Ajukan Klaim Biaya
              </button>
            </form>

            <div className="space-y-2">
              {(data.reimbursements as Array<{
                id: string;
                user_id: string;
                title: string;
                amount_idr: number;
                category: string;
                status: string;
              }>).map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3 text-xs"
                >
                  <div>
                    <p className="font-bold">
                      {r.title} · {formatRupiah(r.amount_idr)}
                    </p>
                    <p className="text-[11px] text-[var(--staff-ink-muted)]">
                      {nameByUser.get(r.user_id) ?? "Staf"} · {r.category}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {r.status === "pending" && data.canApprove ? (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await reviewReimbFn({
                              data: { reimbursementId: r.id, decision: "approved" },
                            });
                            if (!res.ok) toast.error(res.error);
                            else {
                              toast.success("Reimbursement disetujui.");
                              void queryClient.invalidateQueries({
                                queryKey: ["staff-attendance-workspace"],
                              });
                            }
                          }}
                          className="grid size-8 place-items-center rounded-full bg-[#C6F432] text-[#08090A]"
                          aria-label="Setujui klaim"
                        >
                          <Check className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await reviewReimbFn({
                              data: { reimbursementId: r.id, decision: "rejected" },
                            });
                            if (!res.ok) toast.error(res.error);
                            else {
                              toast.success("Reimbursement ditolak.");
                              void queryClient.invalidateQueries({
                                queryKey: ["staff-attendance-workspace"],
                              });
                            }
                          }}
                          className="grid size-8 place-items-center rounded-full border border-destructive/40 text-destructive"
                          aria-label="Tolak klaim"
                        >
                          <X className="size-3.5" />
                        </button>
                      </>
                    ) : (
                      <span className="rounded-full bg-foreground/10 px-2.5 py-0.5 text-[10.5px] font-semibold">
                        {r.status}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
