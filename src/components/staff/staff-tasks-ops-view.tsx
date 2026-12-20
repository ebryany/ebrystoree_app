import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Briefcase, CheckCircle2, Plus } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { formatRupiah } from "@/lib/format";
import {
  createStaffTask,
  listStaffTasksWorkspace,
  updateStaffTaskAction,
} from "@/lib/staff/staff-erp.functions";

export function StaffTasksOpsView() {
  const queryClient = useQueryClient();
  const fetchFn = useServerFn(listStaffTasksWorkspace);
  const createFn = useServerFn(createStaffTask);
  const updateFn = useServerFn(updateStaffTaskAction);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<"low" | "normal" | "high" | "urgent">("normal");
  const [assigneeId, setAssigneeId] = useState("");

  const { data, isPending } = useQuery({
    queryKey: ["staff-tasks-workspace"],
    queryFn: () => fetchFn(),
    staleTime: 15_000,
  });

  const createMut = useMutation({
    mutationFn: () =>
      createFn({
        data: {
          title: title.trim(),
          description: description.trim() || undefined,
          priority,
          assigneeId: assigneeId || undefined,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success(`Tugas ${res.task.task_number} berhasil dibuat.`);
      setTitle("");
      setDescription("");
      void queryClient.invalidateQueries({ queryKey: ["staff-tasks-workspace"] });
    },
  });

  const actionMut = useMutation({
    mutationFn: (payload: {
      taskId: string;
      action: "claim" | "assign" | "complete" | "reopen";
      assigneeId?: string;
    }) => updateFn({ data: payload }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Status tugas diperbarui.");
      void queryClient.invalidateQueries({ queryKey: ["staff-tasks-workspace"] });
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
      <div className="staff-card p-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3B6300] dark:text-[#C6F432]">
          Operational Task Delegation &amp; Operator Fulfillment Desk
        </p>
        <h1 className="font-display text-xl font-bold">Papan Tugas Tim &amp; Pengerjaan Jasa</h1>
      </div>

      {/* Buat Tugas Manual & Delegasi */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          createMut.mutate();
        }}
        className="staff-card grid gap-2.5 p-4 lg:grid-cols-12"
      >
        <input
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Judul tugas operasional baru..."
          className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs lg:col-span-4"
        />
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Catatan / konteks singkat (opsional)"
          className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs lg:col-span-3"
        />
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value as typeof priority)}
          className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 text-xs lg:col-span-2"
        >
          <option value="normal">Prioritas Normal</option>
          <option value="high">Tinggi</option>
          <option value="urgent">Mendesak (Urgent)</option>
          <option value="low">Rendah</option>
        </select>
        <select
          value={assigneeId}
          onChange={(e) => setAssigneeId(e.target.value)}
          className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 text-xs lg:col-span-2"
        >
          <option value="">Antrean Bebas</option>
          {(data.staffList as Array<{ user_id: string; full_name: string }>).map((s) => (
            <option key={s.user_id} value={s.user_id}>
              {s.full_name}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={createMut.isPending}
          className="inline-flex min-h-9 items-center justify-center gap-1 rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] lg:col-span-1"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          <span>Buat</span>
        </button>
      </form>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Daftar Tugas Tim */}
        <div className="staff-card space-y-2.5 p-5 lg:col-span-7">
          <h2 className="font-display text-sm font-bold">Antrean Tugas Tim ({data.tasks.length})</h2>
          {(data.tasks as Array<{
            id: string;
            task_number: string;
            title: string;
            description: string | null;
            priority: string;
            status: string;
            assignee_id: string | null;
          }>).map((t) => (
            <div
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3 text-xs"
            >
              <div className="min-w-0 flex-1">
                <p className="font-bold">
                  <span className="font-mono text-[10.5px] text-[var(--staff-ink-muted)]">
                    {t.task_number}
                  </span>{" "}
                  · {t.title}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--staff-ink-muted)]">
                  PIC: {t.assignee_id ? (nameByUser.get(t.assignee_id) ?? "Staf") : "Belum diambil"} ·
                  Prioritas: {t.priority} · Status: {t.status}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {t.status !== "completed" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => actionMut.mutate({ taskId: t.id, action: "claim" })}
                      className="min-h-8 rounded-full border border-[var(--staff-border)] bg-[var(--staff-card)] px-3 text-[11px] font-semibold"
                    >
                      Ambil
                    </button>
                    <button
                      type="button"
                      onClick={() => actionMut.mutate({ taskId: t.id, action: "complete" })}
                      className="inline-flex min-h-8 items-center gap-1 rounded-full bg-[#C6F432] px-3 text-[11px] font-bold text-[#08090A]"
                    >
                      <CheckCircle2 className="size-3.5" aria-hidden="true" />
                      <span>Selesai</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => actionMut.mutate({ taskId: t.id, action: "reopen" })}
                    className="min-h-8 rounded-full border border-[var(--staff-border)] px-3 text-[11px] font-semibold"
                  >
                    Buka Lagi
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Order Jasa Operator */}
        <div className="staff-card space-y-2.5 p-5 lg:col-span-5">
          <h2 className="flex items-center gap-2 font-display text-sm font-bold">
            <Briefcase className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
            <span>Pengerjaan Jasa Operator ({data.operatorJobs.length})</span>
          </h2>
          {(data.operatorJobs as Array<{
            id: string;
            order_id: string;
            operator_id: string;
            status: string;
            deadline_at: string | null;
            orders?: { order_number?: string; total_amount?: number };
          }>).length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--staff-ink-muted)]">
              Belum ada penugasan order jasa aktif.
            </p>
          ) : (
            (data.operatorJobs as Array<{
              id: string;
              order_id: string;
              operator_id: string;
              status: string;
              deadline_at: string | null;
              orders?: { order_number?: string; total_amount?: number };
            }>).map((j) => (
              <div
                key={j.id}
                className="rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3 text-xs"
              >
                <div className="flex items-center justify-between font-bold">
                  <span className="font-mono">{j.orders?.order_number ?? j.order_id.slice(0, 8)}</span>
                  <span className="rounded-full bg-[#C6F432]/25 px-2 py-0.5 text-[10px] text-[#2E4D00] dark:text-[#C6F432]">
                    {j.status}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[var(--staff-ink-muted)]">
                  Operator: {nameByUser.get(j.operator_id) ?? "Operator"} · Nilai:{" "}
                  {formatRupiah(Number(j.orders?.total_amount ?? 0))}
                </p>
                {j.deadline_at ? (
                  <p className="mt-0.5 font-mono text-[10.5px] text-[var(--staff-ink-muted)]">
                    Deadline: {new Date(j.deadline_at).toLocaleString("id-ID")}
                  </p>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
