import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, BadgeCheck, ChevronRight, Hand } from "@/components/icons/lucide-compat";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  EmptyRow,
  ForbiddenState,
  Pager,
  SearchField,
  StatusTabs,
  useCan,
} from "@/components/admin/admin-ui";
import { StatusBadge, formatDateTime } from "@/components/admin/tx-ui";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listTasks, updateTask } from "@/lib/admin-transaction.functions";
import { TASK_TYPE_LABEL } from "@/lib/transaction-labels";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/tasks/")({
  head: () => ({
    meta: [
      { title: "Task Operasional | Admin Ebrystore" },
      {
        name: "description",
        content: "Antrean pekerjaan operasional Ebrystore: verifikasi, penugasan, dan refund.",
      },
      { property: "og:title", content: "Task Operasional | Admin Ebrystore" },
      { property: "og:description", content: "Kelola task operasional Ebrystore." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminTasks,
});

const PAGE_SIZE = 15;

const STATUS_TABS = [
  { value: "open", label: "Terbuka" },
  { value: "in_progress", label: "Dikerjakan" },
  { value: "blocked", label: "Terhambat" },
  { value: "completed", label: "Selesai" },
  { value: "cancelled", label: "Dibatalkan" },
  { value: "all", label: "Semua" },
];

const PRIORITY: Record<string, { label: string; className: string; rank: number }> = {
  urgent: {
    label: "Mendesak",
    className: "border-destructive/40 bg-destructive/10 text-destructive",
    rank: 0,
  },
  high: {
    label: "Tinggi",
    className: "border-warning/50 bg-warning/15 text-warning-foreground dark:text-warning",
    rank: 1,
  },
  normal: { label: "Normal", className: "border-border bg-muted text-muted-foreground", rank: 2 },
  low: { label: "Rendah", className: "border-border bg-card text-muted-foreground", rank: 3 },
};

const ACTIVE = ["open", "in_progress", "blocked"];

function AdminTasks() {
  const qc = useQueryClient();
  const canView = useCan("tasks.view");
  const [status, setStatus] = useState("open");
  const [search, setSearch] = useState("");
  const [priority, setPriority] = useState("all");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  const fetchTasks = useServerFn(listTasks);
  const update = useServerFn(updateTask);

  const debouncedSearch = useDebouncedValue(search, 300).trim();

  const { data, isPending, error } = useQuery({
    queryKey: ["admin-tasks", status, priority, debouncedSearch, page],
    queryFn: () => fetchTasks({ data: { status, priority, search: debouncedSearch, page } }),
    enabled: canView,
  });

  useRealtimeRefresh({
    channel: "admin-tasks",
    tables: ["admin_tasks"],
    keys: [["admin-tasks"]],
    enabled: canView,
  });

  const mutation = useMutation({
    mutationFn: (input: { taskId: string; action: "claim" | "complete" | "cancel" | "reopen" }) =>
      update({ data: input }),
    onSuccess: (res: any) => {
      if (res?.forbidden) return toast.error(`Izin ${res.permission} dibutuhkan.`);
      if (!res.ok) return toast.error(res.error);
      toast.success("Task diambil.");
      void qc.invalidateQueries({ queryKey: ["admin-tasks"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "Gagal memperbarui task."),
  });

  const items = useMemo(() => {
    const all: any[] = (data as any)?.items ?? [];
    const q = search.trim().toLowerCase();
    return all
      .filter(
        (t) =>
          (priority === "all" || t.priority === priority) &&
          (!q || t.task_number.toLowerCase().includes(q) || t.title.toLowerCase().includes(q)),
      )
      .sort((a, b) => (PRIORITY[a.priority]?.rank ?? 9) - (PRIORITY[b.priority]?.rank ?? 9));
  }, [data, search, priority]);

  const claimableSelected = useMemo(
    () => items.filter((t) => t.status === "open" && selectedIds.includes(t.id)),
    [items, selectedIds],
  );

  async function bulkClaim() {
    if (!claimableSelected.length || bulkBusy) return;
    setBulkBusy(true);
    let ok = 0;
    try {
      for (const task of claimableSelected) {
        const res: any = await update({ data: { taskId: task.id, action: "claim" } });
        if (res?.ok) ok += 1;
      }
      setSelectedIds([]);
      if (ok > 0) toast.success(`${ok} task berhasil diambil.`);
      else toast.error("Tidak ada task yang dapat diambil.");
      void qc.invalidateQueries({ queryKey: ["admin-tasks"] });
    } finally {
      setBulkBusy(false);
    }
  }

  if (!canView) return <ForbiddenState permission="tasks.view" />;
  if ((data as any)?.forbidden) return <ForbiddenState permission={(data as any).permission} />;

  const now = Date.now();
  const openIds = items.filter((t) => t.status === "open").map((t) => t.id as string);
  const allOpenSelected = openIds.length > 0 && openIds.every((id) => selectedIds.includes(id));

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Task Operasional"
        crumb="Task"
        description="Antrean pekerjaan tim operasional. Diperbarui otomatis."
      />

      <StatusTabs
        label="Status task"
        value={status}
        options={STATUS_TABS}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
          setSelectedIds([]);
        }}
      />

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_200px]">
        <SearchField
          id="task-search"
          label="Cari task"
          value={search}
          onChange={setSearch}
          placeholder="TSK-… atau judul"
        />
        <Select value={priority} onValueChange={setPriority}>
          <SelectTrigger aria-label="Filter prioritas" className="min-h-11 bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua prioritas</SelectItem>
            {Object.entries(PRIORITY).map(([k, v]) => (
              <SelectItem key={k} value={k}>
                {v.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Contextual Bulk Action Bar */}
      {claimableSelected.length > 0 ? (
        <div
          role="region"
          aria-label="Aksi massal task"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-foreground/20 bg-surface-selected px-4 py-2.5 text-sm"
        >
          <span className="font-medium text-foreground tabular-nums">
            {claimableSelected.length} task terbuka dipilih
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              className="min-h-10"
              disabled={bulkBusy}
              onClick={() => setSelectedIds([])}
            >
              Batal pilih
            </Button>
            <Button size="sm" className="min-h-10" disabled={bulkBusy} onClick={() => void bulkClaim()}>
              <Hand className="size-4" aria-hidden="true" />
              {bulkBusy ? "Mengambil…" : `Ambil ${claimableSelected.length} task`}
            </Button>
          </div>
        </div>
      ) : null}

      {isPending ? (
        <AdminLoading />
      ) : error || (data as any)?.error ? (
        <AdminError message={(data as any)?.error ?? "Data task tidak dapat dimuat."} />
      ) : !items.length ? (
        <EmptyRow
          message={
            status === "open" && !search && priority === "all"
              ? "Antrean kosong. Tidak ada task terbuka."
              : "Tidak ada task pada filter ini."
          }
        />
      ) : (
        <>
          {/* Mobile cards */}
          <ul className="space-y-2 md:hidden" aria-label="Daftar task">
            {items.map((t) => {
              const prio = PRIORITY[t.priority] ?? PRIORITY.normal;
              const overdue =
                ACTIVE.includes(t.status) && t.due_at && new Date(t.due_at).getTime() < now;
              const busy = mutation.isPending && mutation.variables?.taskId === t.id;
              return (
                <li
                  key={t.id}
                  className={cn(
                    "space-y-2.5 rounded-xl border bg-card p-4",
                    overdue
                      ? "border-destructive/40"
                      : t.priority === "urgent" && ACTIVE.includes(t.status)
                        ? "border-warning/50"
                        : "border-border",
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">{t.task_number}</span>
                    <span
                      className={cn(
                        "rounded-full border px-2 py-px text-[11px] font-semibold",
                        prio.className,
                      )}
                    >
                      {prio.label}
                    </span>
                    <StatusBadge value={t.status} kind="raw" />
                  </div>
                  <Link
                    to="/admin/tasks/$id"
                    params={{ id: t.id }}
                    className="block text-sm font-semibold hover:underline"
                  >
                    {t.title}
                  </Link>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{TASK_TYPE_LABEL[t.task_type] ?? t.task_type}</span>
                    {t.due_at ? (
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 tabular-nums",
                          overdue && "font-semibold text-destructive",
                        )}
                      >
                        {overdue ? <AlertTriangle className="size-3.5" aria-hidden="true" /> : null}
                        {overdue ? "Lewat tenggat" : "Tenggat"} {formatDateTime(t.due_at)}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex gap-2 pt-1">
                    {t.status === "open" ? (
                      <Button
                        size="sm"
                        className="min-h-11 flex-1"
                        disabled={busy}
                        onClick={() => mutation.mutate({ taskId: t.id, action: "claim" })}
                      >
                        <Hand className="size-4" aria-hidden="true" />
                        {busy ? "Mengambil…" : "Ambil"}
                      </Button>
                    ) : null}
                    <Button asChild size="sm" variant="outline" className="min-h-11 flex-1">
                      <Link to="/admin/tasks/$id" params={{ id: t.id }}>
                        Detail <ChevronRight className="size-4" aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Desktop High-Density Table */}
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-10">
                    {openIds.length > 0 ? (
                      <Checkbox
                        checked={allOpenSelected}
                        aria-label="Pilih semua task terbuka"
                        onCheckedChange={(checked) =>
                          setSelectedIds(checked ? openIds : [])
                        }
                      />
                    ) : null}
                  </TableHead>
                  <TableHead>Task</TableHead>
                  <TableHead>Prioritas</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Tenggat</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((t) => {
                  const prio = PRIORITY[t.priority] ?? PRIORITY.normal;
                  const overdue =
                    ACTIVE.includes(t.status) && t.due_at && new Date(t.due_at).getTime() < now;
                  const busy = mutation.isPending && mutation.variables?.taskId === t.id;
                  const checked = selectedIds.includes(t.id);
                  return (
                    <TableRow
                      key={t.id}
                      className={cn(overdue && "bg-destructive/5 hover:bg-destructive/10")}
                    >
                      <TableCell className="py-2.5">
                        {t.status === "open" ? (
                          <Checkbox
                            checked={checked}
                            aria-label={`Pilih task ${t.task_number}`}
                            onCheckedChange={(val) =>
                              setSelectedIds((prev) =>
                                val ? [...prev, t.id] : prev.filter((id) => id !== t.id),
                              )
                            }
                          />
                        ) : null}
                      </TableCell>
                      <TableCell className="max-w-sm py-2.5">
                        <Link
                          to="/admin/tasks/$id"
                          params={{ id: t.id }}
                          className="block truncate text-sm font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
                        >
                          {t.title}
                        </Link>
                        <p className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                          <span className="font-mono">{t.task_number}</span>
                          <span>·</span>
                          <span>{TASK_TYPE_LABEL[t.task_type] ?? t.task_type}</span>
                          {t.assignee_id && t.status === "in_progress" ? (
                            <span className="inline-flex items-center gap-1 text-foreground">
                              <BadgeCheck className="size-3" aria-hidden="true" />
                              Diambil
                            </span>
                          ) : null}
                        </p>
                      </TableCell>
                      <TableCell className="py-2.5">
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                            prio.className,
                          )}
                        >
                          {prio.label}
                        </span>
                      </TableCell>
                      <TableCell className="py-2.5">
                        <StatusBadge value={t.status} kind="raw" />
                      </TableCell>
                      <TableCell
                        className={cn(
                          "py-2.5 text-xs tabular-nums",
                          overdue ? "font-semibold text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {t.due_at ? formatDateTime(t.due_at) : "-"}
                      </TableCell>
                      <TableCell className="py-2.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          {t.status === "open" ? (
                            <Button
                              size="sm"
                              className="min-h-9"
                              disabled={busy}
                              onClick={() => mutation.mutate({ taskId: t.id, action: "claim" })}
                            >
                              <Hand className="size-3.5" aria-hidden="true" />
                              {busy ? "…" : "Ambil"}
                            </Button>
                          ) : null}
                          <Button asChild size="sm" variant="outline" className="min-h-9">
                            <Link to="/admin/tasks/$id" params={{ id: t.id }}>
                              Detail
                            </Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <Pager
            page={page}
            pageSize={PAGE_SIZE}
            total={(data as any)?.total ?? 0}
            onChange={setPage}
          />
        </>
      )}
    </div>
  );
}
