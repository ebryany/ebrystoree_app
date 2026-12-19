import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlarmClock,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  FileCheck2,
  Inbox,
  Info,
  ListChecks,
  Lock,
  MessageSquareWarning,
  RefreshCw,
  UserCheck,
  Wrench,
} from "@/components/icons/lucide-compat";

import {
  AdminPageHeader,
  SearchField,
  StatStrip,
} from "@/components/admin/admin-ui";
import { formatIDR } from "@/components/ebry/cards";
import { CardSkeleton, EmptyState, ErrorState } from "@/components/ebry/states";
import { StatusPill } from "@/components/ebry/status";
import { LiveOrderTimeline } from "@/components/ebry/live-timeline";
import { PendingAssignmentQueue } from "@/components/fulfillment/pending-queue";
import {
  AssignmentSummary,
  ProgressList,
  ResultList,
  RevisionList,
  formatWhen,
} from "@/components/fulfillment/fulfillment-panel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import {
  getOrderFulfillment,
  listMyAssignments,
  operatorAction,
  submitJobResult,
} from "@/lib/fulfillment.functions";
import { cn, toSafeUiErrorMessage } from "@/lib/utils";

export type WorkspaceBase = "admin" | "operator";

const FILTERS = [
  { key: "active", label: "Aktif" },
  { key: "done", label: "Selesai" },
  { key: "all", label: "Semua" },
] as const;

const ASSIGNMENT_LABEL: Record<string, string> = {
  assigned: "Perlu diterima",
  accepted: "Diterima",
  in_progress: "Dikerjakan",
  completed: "Selesai",
  released: "Dirilis",
  cancelled: "Dibatalkan",
  rejected: "Ditolak",
};

function deadlineState(deadline: string | null) {
  if (!deadline) return { tone: "muted", text: "Tanpa tenggat" } as const;
  const diffH = (new Date(deadline).getTime() - Date.now()) / 36e5;
  if (diffH < 0)
    return { tone: "danger", text: `Lewat tenggat · ${formatWhen(deadline)}` } as const;
  if (diffH < 24)
    return { tone: "warn", text: `Sisa ${Math.max(1, Math.round(diffH))} jam` } as const;
  return { tone: "muted", text: `Tenggat ${formatWhen(deadline)}` } as const;
}

function DetailLink({
  base,
  id,
  children,
  className,
}: {
  base: WorkspaceBase;
  id: string;
  children: React.ReactNode;
  className?: string;
}) {
  return base === "admin" ? (
    <Link to="/admin/pengerjaan/$id" params={{ id }} className={className}>
      {children}
    </Link>
  ) : (
    <Link to="/operator/$id" params={{ id }} className={className}>
      {children}
    </Link>
  );
}

function ListLink({
  base,
  children,
  className,
}: {
  base: WorkspaceBase;
  children: React.ReactNode;
  className?: string;
}) {
  return base === "admin" ? (
    <Link to="/admin/pengerjaan" className={className}>
      {children}
    </Link>
  ) : (
    <Link to="/operator" className={className}>
      {children}
    </Link>
  );
}

/** Daftar tugas pengerjaan jasa milik user aktif (operator/admin). */
export function FulfillmentBoard({ base, hero = true }: { base: WorkspaceBase; hero?: boolean }) {
  const [filter, setFilter] = useState<"active" | "done" | "all">("active");
  const [search, setSearch] = useState("");
  const fetchAssignments = useServerFn(listMyAssignments);
  const scope = base === "admin" ? ("all" as const) : ("mine" as const);
  const isAdmin = base === "admin";

  const { data, isPending, error, refetch, isFetching } = useQuery({
    queryKey: ["my-assignments", scope, filter],
    queryFn: () => fetchAssignments({ data: { filter, scope } }),
  });

  // Statistik selalu dihitung dari seluruh tugas, bukan hanya filter aktif.
  const { data: allData } = useQuery({
    queryKey: ["my-assignments", scope, "all"],
    queryFn: () => fetchAssignments({ data: { filter: "all" as const, scope } }),
  });

  useRealtimeRefresh({
    channel: `fulfillment-board-${base}`,
    tables: ["operator_assignments", "orders", "job_progress", "job_results", "job_revisions"],
    keys: [["my-assignments"]],
  });

  const forbidden = Boolean((data as any)?.forbidden);
  const serverError = !forbidden ? ((data as any)?.error as string | null | undefined) : null;
  const rawItems: any[] = forbidden || serverError ? [] : ((data as any)?.items ?? []);
  const statItems: any[] = forbidden ? [] : ((allData as any)?.items ?? []);

  const items = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return rawItems;
    return rawItems.filter((a) =>
      [a.order?.order_number, a.serviceName, a.operatorName, a.status]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term)),
    );
  }, [rawItems, search]);

  const needAction = statItems.filter((a) => a.status === "assigned").length;
  const running = statItems.filter((a) => ["accepted", "in_progress"].includes(a.status)).length;
  const dueSoon = statItems.filter(
    (a) =>
      a.deadline_at &&
      new Date(a.deadline_at).getTime() - Date.now() < 24 * 36e5 &&
      !["completed", "released", "cancelled"].includes(a.status),
  ).length;
  const openRevisionsTotal = statItems.reduce(
    (sum, a) => sum + Math.max(0, Number(a.openRevisions ?? 0)),
    0,
  );
  const done = statItems.filter((a) => ["completed", "released"].includes(a.status)).length;

  const emptyCopy = {
    active: {
      title: "Belum ada tugas aktif",
      description: statItems.length
        ? "Tidak ada pekerjaan yang sedang berjalan. Periksa tab Selesai atau Semua untuk melihat tugas lainnya."
        : "Tugas yang perlu ditangani akan muncul setelah order jasa ditugaskan kepada operator.",
    },
    done: {
      title: "Belum ada tugas selesai",
      description: "Tugas yang telah diselesaikan atau dirilis akan tercatat di sini.",
    },
    all: {
      title: "Belum ada tugas pengerjaan",
      description: "Tugas akan muncul setelah order jasa ditugaskan kepada operator.",
    },
  }[filter];

  return (
    <div className="min-w-0 space-y-5">
      {isAdmin ? (
        <AdminPageHeader
          crumb="Pengerjaan Jasa"
          title="Pengerjaan Jasa"
          description="Pantau antrean review scope akademik, penugasan operator, progres pengerjaan, dan permintaan revisi secara real-time."
          actions={
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 shrink-0"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              <RefreshCw className={cn("size-4", isFetching && "animate-spin")} aria-hidden="true" />
              {isFetching ? "Menyegarkan…" : "Segarkan"}
            </Button>
          }
        />
      ) : hero ? (
        <header className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Workspace operator
            </p>
            <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
              Tugas pengerjaan jasa
            </h1>
            <p className="max-w-xl text-sm text-muted-foreground">
              Terima tugas, catat progres, lalu kirim hasil. Semua status tersinkron real-time
              dengan pelanggan dan admin.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 shrink-0"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={cn("size-4", isFetching && "animate-spin")} aria-hidden="true" />
            {isFetching ? "Menyegarkan…" : "Segarkan"}
          </Button>
        </header>
      ) : null}

      <StatStrip
        items={[
          {
            label: "Perlu diterima",
            value: allData ? needAction : "-",
            tone: needAction > 0 ? "accent" : "neutral",
          },
          {
            label: "Sedang dikerjakan",
            value: allData ? running : "-",
            tone: running > 0 ? "accent" : "neutral",
          },
          {
            label: "Tenggat < 24 jam",
            value: allData ? dueSoon : "-",
            tone: dueSoon > 0 ? "warning" : "neutral",
            hint: openRevisionsTotal > 0 ? `${openRevisionsTotal} revisi aktif` : undefined,
          },
          {
            label: "Selesai",
            value: allData ? done : "-",
            tone: done > 0 ? "success" : "neutral",
          },
        ]}
      />

      {isAdmin ? <PendingAssignmentQueue /> : null}

      <section aria-label="Daftar tugas pengerjaan" className="space-y-4">
        <div className="flex flex-col gap-3 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label="Filter status tugas"
            className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-surface p-1 sm:inline-flex"
          >
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={filter === f.key}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "min-h-11 rounded-md px-4 text-sm font-medium transition-colors sm:min-h-9",
                  filter === f.key
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>

          <SearchField
            id={`fulfillment-search-${base}`}
            label="Cari nomor order, layanan, atau operator"
            value={search}
            onChange={setSearch}
            placeholder={
              isAdmin ? "Cari no. order, layanan, operator…" : "Cari no. order atau layanan…"
            }
            className="sm:w-72"
          />
        </div>

        {isPending ? (
          <CardSkeleton rows={3} />
        ) : error || serverError ? (
          <ErrorState
            title="Daftar tugas belum bisa dimuat"
            description={
              serverError ??
              toSafeUiErrorMessage(error, "Periksa koneksi, lalu coba muat ulang daftar tugas.")
            }
            onRetry={() => void refetch()}
            className="rounded-xl py-6"
          />
        ) : forbidden ? (
          <EmptyState
            className="rounded-xl py-8"
            icon={Lock}
            title="Akses pengerjaan dibutuhkan"
            description="Akun Anda belum memiliki akses pengerjaan. Hubungi administrator untuk penugasan peran operator."
          />
        ) : !items.length ? (
          <EmptyState
            className="rounded-xl px-5 py-8"
            icon={Inbox}
            title={
              search.trim()
                ? "Tidak ada tugas yang cocok"
                : isAdmin
                  ? emptyCopy.title
                  : "Belum ada tugas di filter ini"
            }
            description={
              search.trim()
                ? "Ubah kata kunci pencarian atau pilih tab filter lain."
                : isAdmin
                  ? emptyCopy.description
                  : "Tugas baru muncul otomatis di sini begitu order jasa ditugaskan kepada Anda."
            }
          />
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {items.map((a) => {
              const dl = deadlineState(a.deadline_at);
              const isNew = a.status === "assigned";
              const canTake = isNew && Boolean(a.isMine);

              return (
                <li
                  key={a.id}
                  className={cn(
                    "flex min-w-0 flex-col justify-between gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-foreground/20",
                    isNew ? "border-primary/40" : "border-border",
                  )}
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-muted-foreground">
                        {a.order?.order_number ?? "-"}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {a.openRevisions > 0 ? (
                          <Badge variant="destructive" className="tabular-nums">
                            {a.openRevisions} revisi
                          </Badge>
                        ) : null}
                        <Badge variant={isNew ? "default" : "secondary"}>
                          {ASSIGNMENT_LABEL[a.status] ?? a.status}
                        </Badge>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <p className="break-words text-sm font-semibold leading-snug text-foreground">
                        {a.serviceName ?? "Layanan jasa"}
                      </p>
                      {isAdmin && a.operatorName ? (
                        <p className="text-xs text-muted-foreground">
                          Operator:{" "}
                          <span className="font-medium text-foreground">{a.operatorName}</span>
                          {a.isMine ? " (Anda)" : ""}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {a.order?.status ? <StatusPill value={a.order.status} kind="order" /> : null}
                      <span className="text-sm font-semibold tabular-nums text-foreground">
                        {formatIDR(a.order?.total)}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Progres</span>
                        <span className="font-semibold tabular-nums text-foreground">
                          {a.percent ?? 0}%
                        </span>
                      </div>
                      <Progress value={a.percent ?? 0} className="h-1.5" />
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
                    <p
                      className={cn(
                        "inline-flex items-center gap-1.5 text-xs",
                        dl.tone === "danger"
                          ? "font-semibold text-destructive"
                          : dl.tone === "warn"
                            ? "font-semibold text-warning-foreground dark:text-warning"
                            : "text-muted-foreground",
                      )}
                    >
                      <AlarmClock className="size-3.5 shrink-0" aria-hidden="true" />
                      {dl.text}
                    </p>

                    <Button
                      asChild
                      size="sm"
                      variant={canTake ? "default" : "outline"}
                      className="min-h-11 w-full sm:w-auto"
                    >
                      <DetailLink base={base} id={a.order_id}>
                        {canTake ? "Terima tugas" : isAdmin && !a.isMine ? "Pantau tugas" : "Buka tugas"}
                        <ArrowRight className="size-4" aria-hidden="true" />
                      </DetailLink>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Panel({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon?: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {Icon ? <Icon className="size-4" aria-hidden="true" /> : null}
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Detail pengerjaan satu order + timeline realtime. */
export function FulfillmentDetail({ base, orderId }: { base: WorkspaceBase; orderId: string }) {
  const id = orderId;
  const queryClient = useQueryClient();
  const fetchDetail = useServerFn(getOrderFulfillment);
  const act = useServerFn(operatorAction);
  const submitResult = useServerFn(submitJobResult);

  const [busy, setBusy] = useState(false);
  const [percent, setPercent] = useState("50");
  const [note, setNote] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [summary, setSummary] = useState("");
  const [deliveryNote, setDeliveryNote] = useState("");
  const [resultUrl, setResultUrl] = useState("");

  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["order-fulfillment", id],
    queryFn: () => fetchDetail({ data: { orderId: id } }),
  });

  useRealtimeRefresh({
    channel: `fulfillment-detail-${base}-${id}`,
    tables: ["orders", "operator_assignments", "job_progress", "job_results", "job_revisions"],
    keys: [["order-fulfillment", id], ["my-assignments"]],
  });

  if (isPending) return <CardSkeleton rows={4} />;
  if (error) {
    return (
      <ErrorState
        title="Detail pengerjaan gagal dimuat"
        description={toSafeUiErrorMessage(error, "Periksa koneksi lalu coba muat ulang.")}
        onRetry={() => void refetch()}
      />
    );
  }
  const d = data as any;
  if (!d?.order) {
    return (
      <EmptyState
        title="Tugas tidak ditemukan"
        description="Order ini tidak ada atau bukan tugas yang ditugaskan kepada Anda."
        action={
          <Button asChild variant="outline" size="sm" className="min-h-11">
            <ListLink base={base}>Kembali ke daftar tugas</ListLink>
          </Button>
        }
      />
    );
  }

  const assignment = d.assignment;
  const isMine = Boolean(d.isMine);
  const status = d.order.status as string;
  const canAccept = isMine && assignment?.status === "assigned";
  const canStart = isMine && assignment && ["assigned", "accepted"].includes(assignment.status);
  const canProgress = isMine && assignment?.status === "in_progress" && status === "in_progress";
  const canSubmit =
    isMine &&
    assignment &&
    ["accepted", "in_progress"].includes(assignment.status) &&
    ["queued", "in_progress", "revision_requested"].includes(status);

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["order-fulfillment", id] }),
      queryClient.invalidateQueries({ queryKey: ["my-assignments"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] }),
    ]);
  }

  async function run(action: "accept" | "start" | "progress") {
    setBusy(true);
    try {
      const result: any = await act({
        data: {
          orderId: id,
          action,
          note: note.trim() || null,
          percent: action === "progress" ? Number(percent) : null,
          isPublic,
        },
      });
      if (!result?.ok) return toast.error(result?.error ?? "Gagal memperbarui progres.");
      toast.success(
        action === "accept"
          ? "Tugas diterima."
          : action === "start"
            ? "Pengerjaan dimulai."
            : "Progres tersimpan.",
      );
      setNote("");
      await refresh();
    } catch (err) {
      toast.error(toSafeUiErrorMessage(err, "Gagal menghubungi server. Coba lagi."));
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitResult(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const result: any = await submitResult({
        data: {
          orderId: id,
          summary: summary.trim(),
          deliveryNote: deliveryNote.trim() || null,
          resultUrl: resultUrl.trim() || null,
        },
      });
      if (!result?.ok) return toast.error(result?.error ?? "Gagal mengirim hasil.");
      toast.success(`Hasil versi ${result.data.version} dikirim ke pelanggan.`);
      setSummary("");
      setDeliveryNote("");
      setResultUrl("");
      await refresh();
    } catch (err) {
      toast.error(toSafeUiErrorMessage(err, "Gagal mengirim hasil. Periksa koneksi Anda."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-w-0 space-y-5">
      <header className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ListLink
            base={base}
            className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Kembali ke daftar tugas
          </ListLink>
          {base === "admin" ? (
            <Button asChild variant="outline" size="sm" className="min-h-9">
              <Link to="/admin/orders/$id" params={{ id: d.order.id }}>
                Buka detail order
                <ExternalLink className="ml-1 size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          ) : null}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-xl font-bold tracking-tight sm:text-2xl">
            {d.order.order_number}
          </h1>
          <StatusPill value={status} kind="order" />
        </div>
      </header>

      <LiveOrderTimeline
        order={d.order}
        histories={d.histories ?? []}
        fulfillment={{
          progress: d.progress,
          results: d.results,
          revisions: d.revisions,
          assignment: d.assignment,
          operatorName: d.operatorName,
        }}
      />

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <Panel title="Kebutuhan pelanggan" icon={ListChecks}>
            {!d.serviceDetail ? (
              <p className="text-sm text-muted-foreground">Tidak ada detail layanan.</p>
            ) : (
              <div className="space-y-2 text-sm">
                <p className="font-medium text-foreground">
                  {(d.serviceDetail.package_snapshot as any)?.service_name ?? "Layanan"}
                  {(d.serviceDetail.package_snapshot as any)?.name
                    ? ` · ${(d.serviceDetail.package_snapshot as any).name}`
                    : ""}
                </p>
                <p className="text-muted-foreground tabular-nums">
                  Estimasi {d.serviceDetail.estimated_days} hari · jatah revisi{" "}
                  {d.serviceDetail.revision_allowance}
                </p>
                {d.serviceDetail.requirements_note ? (
                  <p className="whitespace-pre-wrap rounded-lg border border-border bg-surface p-3 text-foreground">
                    {d.serviceDetail.requirements_note}
                  </p>
                ) : null}
                {d.order.customer_note ? (
                  <p className="text-muted-foreground">Catatan order: {d.order.customer_note}</p>
                ) : null}
              </div>
            )}
          </Panel>

          <Panel title="Tindakan pengerjaan" icon={Wrench}>
            {!assignment || ["completed", "cancelled", "released"].includes(assignment.status) ? (
              <p className="text-sm text-muted-foreground">Tugas ini sudah ditutup.</p>
            ) : !isMine ? (
              <Alert>
                <Info className="size-4" aria-hidden="true" />
                <AlertDescription className="text-sm">
                  Tugas ini sedang ditangani oleh{" "}
                  <span className="font-semibold">{d.operatorName ?? "operator lain"}</span>.
                  Tombol terima tugas, pembaruan progres, dan pengiriman hasil hanya aktif untuk
                  operator yang ditugaskan.
                  {base === "admin" ? (
                    <>
                      {" "}
                      Gunakan halaman{" "}
                      <Link
                        to="/admin/orders/$id"
                        params={{ id: d.order.id }}
                        className="font-medium text-primary underline"
                      >
                        Detail Order
                      </Link>{" "}
                      bila perlu menugaskan ulang operator.
                    </>
                  ) : null}
                </AlertDescription>
              </Alert>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {canAccept ? (
                    <Button size="sm" className="min-h-11" disabled={busy} onClick={() => run("accept")}>
                      Terima tugas
                    </Button>
                  ) : null}
                  {canStart ? (
                    <Button
                      size="sm"
                      className="min-h-11"
                      variant={canAccept ? "outline" : "default"}
                      disabled={busy}
                      onClick={() => run("start")}
                    >
                      Mulai kerjakan
                    </Button>
                  ) : null}
                </div>

                {canProgress ? (
                  <div className="space-y-3 rounded-lg border border-border p-3.5">
                    <div>
                      <Label htmlFor="percent">Persentase progres</Label>
                      <Input
                        id="percent"
                        type="number"
                        min={0}
                        max={100}
                        value={percent}
                        onChange={(e) => setPercent(e.target.value)}
                        className="mt-1 min-h-11 tabular-nums"
                      />
                    </div>
                    <div>
                      <Label htmlFor="note">Catatan progres</Label>
                      <Textarea
                        id="note"
                        maxLength={1000}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className="mt-1"
                        placeholder="Contoh: Outline dan struktur tugas selesai diperiksa, lanjut ke penyusunan bab 2"
                      />
                    </div>
                    <label className="flex min-h-11 items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={isPublic}
                        onChange={(e) => setIsPublic(e.target.checked)}
                        className="size-4"
                      />
                      Tampilkan ke pelanggan
                    </label>
                    <Button
                      size="sm"
                      className="min-h-11"
                      disabled={busy || note.trim().length < 3}
                      onClick={() => run("progress")}
                    >
                      Simpan progres
                    </Button>
                  </div>
                ) : null}

                {canSubmit ? (
                  <form
                    onSubmit={handleSubmitResult}
                    className="space-y-3 rounded-lg border border-border p-3.5"
                  >
                    <p className="text-sm font-semibold text-foreground">Kirim hasil pekerjaan</p>
                    <div>
                      <Label htmlFor="summary">Ringkasan hasil</Label>
                      <Textarea
                        id="summary"
                        required
                        minLength={5}
                        maxLength={2000}
                        value={summary}
                        onChange={(e) => setSummary(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <Label htmlFor="result-url">Tautan hasil (opsional)</Label>
                      <Input
                        id="result-url"
                        type="url"
                        value={resultUrl}
                        onChange={(e) => setResultUrl(e.target.value)}
                        className="mt-1 min-h-11"
                        placeholder="https://drive.google.com/..."
                      />
                    </div>
                    <div>
                      <Label htmlFor="delivery-note">Catatan pengiriman (opsional)</Label>
                      <Textarea
                        id="delivery-note"
                        maxLength={2000}
                        value={deliveryNote}
                        onChange={(e) => setDeliveryNote(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                    <Button
                      type="submit"
                      size="sm"
                      className="min-h-11"
                      disabled={busy || summary.trim().length < 5}
                    >
                      {busy ? "Mengirim…" : "Kirim hasil ke pelanggan"}
                    </Button>
                  </form>
                ) : null}
              </div>
            )}
          </Panel>

          <Panel title="Riwayat progres" icon={ListChecks}>
            <ProgressList items={d.progress} showInternal />
          </Panel>
        </div>

        <aside className="space-y-5">
          <Panel title="Penugasan" icon={UserCheck}>
            <AssignmentSummary assignment={assignment} operatorName={d.operatorName} />
          </Panel>
          <Panel title="Hasil pekerjaan" icon={FileCheck2}>
            <ResultList items={d.results} />
          </Panel>
          <Panel title="Permintaan revisi" icon={MessageSquareWarning}>
            <RevisionList items={d.revisions} />
          </Panel>
        </aside>
      </div>
    </div>
  );
}
