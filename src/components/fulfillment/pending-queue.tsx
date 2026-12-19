import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  CalendarClock,
  ExternalLink,
  HelpCircle,
  Inbox,
  ShieldCheck,
  XCircle,
} from "@/components/icons/lucide-compat";

import { AdminError, useCan } from "@/components/admin/admin-ui";
import { formatIDR } from "@/components/ebry/cards";
import { StatusPill } from "@/components/ebry/status";
import { AssignOperatorDialog } from "@/components/admin/assign-operator-dialog";
import { formatWhen } from "@/components/fulfillment/fulfillment-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { listPendingAssignment, reviewAcademicScope } from "@/lib/fulfillment.functions";
import { toSafeUiErrorMessage } from "@/lib/utils";

const SCOPE_LABEL: Record<string, string> = {
  pending: "Scope belum ditinjau",
  approved: "Scope disetujui",
  needs_clarification: "Perlu klarifikasi",
  rejected: "Scope ditolak",
};

type ScopeDecision = "approved" | "needs_clarification" | "rejected";

/** Antrean order jasa berbayar yang belum punya operator aktif. */
export function PendingAssignmentQueue() {
  const queryClient = useQueryClient();
  const canAssign = useCan("orders.assign");
  const canReviewScope = useCan("orders.update");
  const fetchPending = useServerFn(listPendingAssignment);
  const review = useServerFn(reviewAcademicScope);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["pending-assignment"],
    queryFn: () => fetchPending(),
    enabled: canAssign,
  });

  useRealtimeRefresh({
    channel: "pending-assignment",
    tables: ["orders", "operator_assignments", "service_order_details"],
    keys: [["pending-assignment"]],
    enabled: canAssign,
  });

  if (!canAssign) return null;

  const forbidden = Boolean((data as any)?.forbidden);
  const queryError =
    error || (data as any)?.error
      ? ((data as any)?.error ?? toSafeUiErrorMessage(error, "Antrean penugasan gagal dimuat."))
      : null;
  const items: any[] = forbidden || queryError ? [] : ((data as any)?.items ?? []);

  async function decideScope(orderId: string, decision: ScopeDecision) {
    const trimmed = (notes[orderId] ?? "").trim();
    if (decision !== "approved" && trimmed.length < 5) {
      toast.error("Tulis catatan minimal 5 karakter untuk klarifikasi atau penolakan scope.");
      return;
    }
    setBusyId(orderId);
    try {
      const res: any = await review({
        data: { orderId, decision, note: trimmed || null },
      });
      if (!res?.ok) {
        toast.error(res?.error ?? "Review scope gagal disimpan.");
        return;
      }
      toast.success(
        decision === "approved"
          ? "Scope akademik disetujui. Pesanan siap ditugaskan ke operator."
          : decision === "needs_clarification"
            ? "Permintaan klarifikasi scope dikirim ke pelanggan."
            : "Scope akademik ditolak dan status pesanan diperbarui.",
      );
      setNotes((prev) => {
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pending-assignment"] }),
        queryClient.invalidateQueries({ queryKey: ["my-assignments"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-overview"] }),
      ]);
    } catch (err) {
      toast.error(toSafeUiErrorMessage(err, "Gagal menghubungi server saat memproses review scope."));
    } finally {
      setBusyId(null);
    }
  }

  if (forbidden) return null;

  if (queryError) {
    return (
      <section aria-label="Antrean penugasan operator" className="space-y-2">
        <AdminError message={queryError} />
        <Button variant="outline" size="sm" className="min-h-11" onClick={() => void refetch()}>
          Muat ulang antrean penugasan
        </Button>
      </section>
    );
  }

  if (!isPending && !items.length) return null;

  return (
    <section
      aria-label="Antrean menunggu penugasan"
      className="rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <Inbox className="size-4 text-primary" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-foreground">
            Antrean review scope &amp; penugasan operator
          </h2>
        </div>
        <Badge variant="secondary" className="tabular-nums">
          {isPending ? "…" : `${items.length} pesanan`}
        </Badge>
      </div>

      <ul className="mt-4 grid gap-3 lg:grid-cols-2">
        {items.map((o) => {
          const needScope = o.status === "academic_review" && o.scopeStatus !== "approved";
          const noteValue = notes[o.id] ?? "";
          const noteReady = noteValue.trim().length >= 5;
          const isBusy = busyId === o.id;

          return (
            <li
              key={o.id}
              className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-border bg-surface/50 p-4"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    to="/admin/orders/$id"
                    params={{ id: o.id }}
                    className="inline-flex items-center gap-1 font-mono text-xs font-medium text-primary hover:underline"
                  >
                    {o.order_number}
                    <ExternalLink className="size-3" aria-hidden="true" />
                  </Link>
                  <StatusPill value={o.status} kind="order" />
                </div>

                <p className="break-words text-sm font-semibold leading-snug text-foreground">
                  {o.serviceName ?? "Layanan jasa"}
                </p>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span className="font-semibold text-foreground tabular-nums">
                    {formatIDR(o.total)}
                  </span>
                  <span>{SCOPE_LABEL[o.scopeStatus] ?? o.scopeStatus}</span>
                  {o.estimatedDays ? <span>Estimasi {o.estimatedDays} hari</span> : null}
                </div>

                {o.customerDeadline ? (
                  <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
                    Target pelanggan: {formatWhen(o.customerDeadline)}
                  </p>
                ) : null}

                {o.requirementsNote ? (
                  <div className="rounded-lg border border-border/80 bg-card px-3 py-2 text-xs text-muted-foreground">
                    <p className="font-medium text-foreground">Ringkasan brief pelanggan</p>
                    <p className="mt-0.5 line-clamp-3 whitespace-pre-wrap break-words">
                      {o.requirementsNote}
                    </p>
                  </div>
                ) : null}

                {o.scopeNote ? (
                  <p className="text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">Catatan review sebelumnya:</span>{" "}
                    {o.scopeNote}
                  </p>
                ) : null}
              </div>

              {needScope ? (
                canReviewScope ? (
                  <div className="space-y-2.5 border-t border-border pt-3">
                    <div className="space-y-1">
                      <Label htmlFor={`scope-note-${o.id}`} className="text-xs">
                        Catatan review scope (opsional untuk setuju, wajib min. 5 karakter untuk
                        klarifikasi/tolak)
                      </Label>
                      <Textarea
                        id={`scope-note-${o.id}`}
                        rows={2}
                        maxLength={1000}
                        disabled={isBusy}
                        value={noteValue}
                        onChange={(e) =>
                          setNotes((prev) => ({ ...prev, [o.id]: e.target.value }))
                        }
                        placeholder="Tulis catatan ruang lingkup, kekurangan brief, atau alasan penolakan…"
                        className="bg-card text-xs"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        className="min-h-11"
                        disabled={isBusy}
                        onClick={() => void decideScope(o.id, "approved")}
                      >
                        <ShieldCheck className="size-4" aria-hidden="true" />
                        {isBusy ? "Memproses…" : "Setujui scope"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-11"
                        disabled={isBusy || !noteReady}
                        onClick={() => void decideScope(o.id, "needs_clarification")}
                      >
                        <HelpCircle className="size-4" aria-hidden="true" />
                        Minta klarifikasi
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-11 border-destructive/30 text-destructive hover:bg-destructive/5"
                        disabled={isBusy || !noteReady}
                        onClick={() => void decideScope(o.id, "rejected")}
                      >
                        <XCircle className="size-4" aria-hidden="true" />
                        Tolak scope
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="border-t border-border pt-2.5 text-xs text-muted-foreground">
                    Menunggu tinjauan scope akademik (butuh izin orders.update).
                  </p>
                )
              ) : (
                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <AssignOperatorDialog orderId={o.id} orderNumber={o.order_number} />
                  <Button asChild variant="outline" size="sm" className="min-h-11">
                    <Link to="/admin/orders/$id" params={{ id: o.id }}>
                      Detail order
                    </Link>
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
