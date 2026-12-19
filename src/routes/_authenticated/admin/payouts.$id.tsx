import { useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, ExternalLink } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  ForbiddenState,
  useCan,
} from "@/components/admin/admin-ui";
import { DetailCard, Field, StatusBadge, formatDateTime } from "@/components/admin/tx-ui";
import { useSession } from "@/hooks/use-session";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  cancelApprovedPayout,
  completePayout,
  decidePayout,
  getPayoutDetail,
  markPayoutReconciliation,
  recordPayoutTransfer,
  resolvePayoutReconciliation,
} from "@/lib/admin-payout.functions";
import { formatRupiah } from "@/lib/format";
import { toSafeUiErrorMessage } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/payouts/$id")({
  head: () => ({
    meta: [
      { title: "Detail Payout | Admin Ebrystore" },
      {
        name: "description",
        content: "Review pengajuan penarikan seller, catat transfer manual, dan rekonsiliasi.",
      },
      { property: "og:title", content: "Detail Payout | Admin Ebrystore" },
      { property: "og:description", content: "Rincian satu pengajuan penarikan saldo seller." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminPayoutDetail,
});

function CopyInlineButton({
  value,
  label,
}: {
  value: string;
  label: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAnnouncementRef = useRef("");

  const handleCopy = async () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    let ok = false;
    try {
      await navigator.clipboard.writeText(value);
      ok = true;
    } catch {
      ok = false;
    }
    setState(ok ? "copied" : "failed");
    let msg = ok ? "Disalin" : "Gagal menyalin";
    if (msg === lastAnnouncementRef.current) msg += "\u00A0";
    lastAnnouncementRef.current = msg;
    setAnnouncement(msg);
    timerRef.current = setTimeout(() => {
      setState("idle");
      setAnnouncement("");
    }, 2000);
  };

  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={label}
        data-copied={state === "copied" ? "" : undefined}
        data-failed={state === "failed" ? "" : undefined}
        className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-md border border-border bg-card px-1.5 text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {state === "copied" ? (
          <Check className="size-3.5 text-success" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
      </button>
      <span
        role="status"
        className={
          state === "idle"
            ? "sr-only"
            : state === "copied"
              ? "text-xs font-medium text-success"
              : "text-xs font-medium text-destructive"
        }
      >
        {announcement}
      </span>
    </span>
  );
}

function AdminPayoutDetail() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const { user } = useSession();
  const canView = useCan("payouts.view");
  const canApprove = useCan("payouts.approve");
  const canProcess = useCan("payouts.process");

  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");

  const fetchDetail = useServerFn(getPayoutDetail);
  const decide = useServerFn(decidePayout);
  const transfer = useServerFn(recordPayoutTransfer);
  const complete = useServerFn(completePayout);
  const cancelApproved = useServerFn(cancelApprovedPayout);
  const markRecon = useServerFn(markPayoutReconciliation);
  const resolveRecon = useServerFn(resolvePayoutReconciliation);

  const { data, isPending, error } = useQuery({
    queryKey: ["admin-payout", id],
    queryFn: () => fetchDetail({ data: { id } }),
    enabled: canView,
  });

  useRealtimeRefresh({
    channel: `admin-payout-${id}`,
    tables: ["withdrawals", "withdrawal_events"],
    keys: [["admin-payout", id], ["admin-payouts"]],
    enabled: canView,
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["admin-payout", id] });
    void qc.invalidateQueries({ queryKey: ["admin-payouts"] });
    void qc.invalidateQueries({ queryKey: ["admin-tasks"] });
    void qc.invalidateQueries({ queryKey: ["admin-sidebar-badges"] });
    void qc.invalidateQueries({ queryKey: ["admin-overview"] });
  };

  const handle = (res: any, okMessage: string) => {
    if (res?.forbidden) return toast.error(`Izin ${res.permission} dibutuhkan.`);
    if (!res.ok) return toast.error(res.error);
    toast.success(okMessage);
    setReason("");
    setReference("");
    setNote("");
    invalidate();
  };

  const decideMutation = useMutation({
    mutationFn: (decision: "approve" | "reject") =>
      decide({ data: { withdrawal_id: id, decision, reason } }),
    onSuccess: (res: any, decision) =>
      handle(
        res,
        decision === "approve" ? "Payout disetujui." : "Payout ditolak; saldo dikembalikan.",
      ),
    onError: (e: unknown) => toast.error(toSafeUiErrorMessage(e, "Gagal menyimpan keputusan.")),
  });

  const transferMutation = useMutation({
    mutationFn: () => transfer({ data: { withdrawal_id: id, bank_reference: reference, note } }),
    onSuccess: (res: any) => handle(res, "Transfer manual dicatat."),
    onError: (e: unknown) => toast.error(toSafeUiErrorMessage(e, "Gagal mencatat transfer.")),
  });

  const cancelApprovedMutation = useMutation({
    mutationFn: () => cancelApproved({ data: { withdrawal_id: id, reason: note } }),
    onSuccess: (res: any) =>
      handle(res, "Payout dibatalkan sebelum transfer; saldo bruto seller dikembalikan."),
    onError: (e: unknown) => toast.error(toSafeUiErrorMessage(e, "Gagal membatalkan payout.")),
  });

  const completeMutation = useMutation({
    mutationFn: () => complete({ data: { withdrawal_id: id, note } }),
    onSuccess: (res: any) => handle(res, "Payout ditandai selesai."),
    onError: (e: unknown) => toast.error(toSafeUiErrorMessage(e, "Gagal menyelesaikan payout.")),
  });

  const reconMutation = useMutation({
    mutationFn: () => markRecon({ data: { withdrawal_id: id, note } }),
    onSuccess: (res: any) => handle(res, "Payout masuk status rekonsiliasi."),
    onError: (e: unknown) => toast.error(toSafeUiErrorMessage(e, "Gagal membuka rekonsiliasi.")),
  });

  const resolveMutation = useMutation({
    mutationFn: (outcome: "completed" | "cancelled") =>
      resolveRecon({ data: { withdrawal_id: id, outcome, note } }),
    onSuccess: (res: any) =>
      handle(
        res,
        res?.status === "completed"
          ? "Rekonsiliasi selesai: transfer terkonfirmasi."
          : "Rekonsiliasi ditutup: saldo dikembalikan.",
      ),
    onError: (e: unknown) =>
      toast.error(toSafeUiErrorMessage(e, "Gagal menyelesaikan rekonsiliasi.")),
  });

  if (!canView) return <ForbiddenState permission="payouts.view" />;
  if (isPending) return <AdminLoading />;
  if ((data as any)?.forbidden) return <ForbiddenState permission={(data as any).permission} />;
  if (error || (data as any)?.error)
    return <AdminError message={(data as any)?.error ?? "Payout tidak dapat dimuat."} />;

  const w = (data as any)?.detail;
  if (!w) return <AdminError message="Payout tidak ditemukan." />;

  const reviewable = w.status === "requested";
  const transferable = w.status === "approved";
  const confirmable = w.status === "transferred";
  const resolvable = w.status === "needs_reconciliation";
  const isOwnStore = Boolean(user?.id && w.store_owner_id === user.id);
  const viewerIsSuperAdmin = Boolean(w.viewer_is_super_admin);
  const dualControlTransferBlocked = Boolean(
    !viewerIsSuperAdmin && user?.id && w.decided_by === user.id,
  );
  const dualControlFinalizeBlocked = Boolean(
    !viewerIsSuperAdmin && user?.id && w.transferred_by === user.id,
  );
  const anyBusy =
    decideMutation.isPending ||
    transferMutation.isPending ||
    cancelApprovedMutation.isPending ||
    completeMutation.isPending ||
    reconMutation.isPending ||
    resolveMutation.isPending;

  const feeSummary = (() => {
    const parts: string[] = [];
    if (Number(w.fee_bps ?? 0) > 0) parts.push(`${(Number(w.fee_bps) / 100).toLocaleString("id-ID")}%`);
    if (Number(w.fee_flat_amount ?? 0) > 0) parts.push(formatRupiah(Number(w.fee_flat_amount)));
    return parts.length > 0 ? ` (${parts.join(" + ")})` : "";
  })();

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={w.withdrawal_number}
        crumbs={[
          { label: "Payout Seller", to: "/admin/payouts" },
          { label: w.withdrawal_number },
        ]}
        description={`Toko ${w.stores?.name ?? "-"}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {w.store_id ? (
              <Button asChild size="sm" variant="outline" className="min-h-11">
                <Link to="/admin/seller/$id" params={{ id: w.store_id }}>
                  <ExternalLink className="mr-1.5 size-3.5" aria-hidden="true" />
                  Profil &amp; saldo toko
                </Link>
              </Button>
            ) : null}
            <Button asChild size="sm" variant="outline" className="min-h-11">
              <Link to="/admin/payouts">Kembali</Link>
            </Button>
          </div>
        }
      />

      <DetailCard title="Ringkasan">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Status">
            <StatusBadge value={w.status} kind="raw" />
          </Field>
          <Field label="Bruto">
            <span className="tabular-nums">{formatRupiah(w.gross_amount)}</span>
          </Field>
          <Field label="Fee penarikan">
            <span className="tabular-nums">
              {formatRupiah(w.fee_amount)}
              {feeSummary ? <span className="text-xs text-muted-foreground">{feeSummary}</span> : null}
            </span>
          </Field>
          <Field label="Neto ke seller">
            <span className="inline-flex items-center gap-2 font-mono font-semibold tabular-nums">
              {formatRupiah(w.net_amount)}
              <CopyInlineButton value={String(w.net_amount)} label="Salin nominal transfer neto" />
            </span>
          </Field>
          <Field label="Diajukan">{formatDateTime(w.created_at)}</Field>
          <Field label="Ditinjau">
            <span>{formatDateTime(w.decided_at)}</span>
            {w.decided_by_profile?.full_name ? (
              <span className="block text-xs text-muted-foreground">
                oleh {w.decided_by_profile.full_name}
              </span>
            ) : null}
          </Field>
          <Field label="Transfer dicatat">
            <span>{formatDateTime(w.transferred_at)}</span>
            {w.transferred_by_profile?.full_name ? (
              <span className="block text-xs text-muted-foreground">
                oleh {w.transferred_by_profile.full_name}
              </span>
            ) : null}
          </Field>
          <Field label="Selesai">
            <span>{formatDateTime(w.completed_at)}</span>
            {w.completed_by_profile?.full_name ? (
              <span className="block text-xs text-muted-foreground">
                oleh {w.completed_by_profile.full_name}
              </span>
            ) : null}
          </Field>
          <Field label="Referensi transfer">{w.bank_reference ?? "-"}</Field>
          <Field label="Pengaju">{w.requested_by_profile?.full_name ?? "-"}</Field>
        </dl>
        <div className="mt-4 grid gap-4">
          <Field label="Catatan keputusan">{w.decision_note ?? "-"}</Field>
          <Field label="Catatan transfer">{w.transfer_note ?? "-"}</Field>
        </div>
      </DetailCard>

      <DetailCard title="Rekening tujuan (snapshot saat pengajuan)">
        <dl className="grid gap-4 sm:grid-cols-3">
          <Field label="Bank">{w.bank_name}</Field>
          <Field label="Nomor rekening">
            <span className="inline-flex items-center gap-2 font-mono tabular-nums">
              {w.bank_account_number}
              {!w.bank_account_redacted ? (
                <CopyInlineButton
                  value={String(w.bank_account_number)}
                  label="Salin nomor rekening tujuan"
                />
              ) : null}
            </span>
          </Field>
          <Field label="Nama pemilik">{w.bank_account_holder}</Field>
        </dl>
        <p className="mt-3 text-xs text-muted-foreground">
          {w.bank_account_redacted
            ? "Nomor rekening penuh disamarkan; izin payouts.process diperlukan untuk melihat nomor rekening lengkap."
            : "Perubahan rekening setelah pengajuan tidak mengubah tujuan transfer ini. Verifikasi kecocokan nama pemilik sebelum mentransfer."}
        </p>
      </DetailCard>

      <DetailCard title="Tindakan">
        {reviewable ? (
          <div className="space-y-3">
            <div>
              <Label htmlFor="payout-reason">Alasan keputusan (wajib saat menolak)</Label>
              <Textarea
                id="payout-reason"
                value={reason}
                disabled={anyBusy || isOwnStore}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                className="min-h-11"
                disabled={!canApprove || isOwnStore || anyBusy}
                onClick={() => decideMutation.mutate("approve")}
              >
                Setujui
              </Button>
              <Button
                variant="destructive"
                className="min-h-11"
                disabled={!canApprove || isOwnStore || reason.trim().length < 5 || anyBusy}
                onClick={() => decideMutation.mutate("reject")}
              >
                Tolak &amp; kembalikan saldo
              </Button>
            </div>
          </div>
        ) : transferable ? (
          <div className="space-y-3">
            {dualControlTransferBlocked ? (
              <p role="alert" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning-foreground dark:text-warning">
                Dual-control aktif: Anda yang menyetujui payout ini. Pencatatan transfer keluar harus dilakukan staf finance berbeda atau Super Admin.
              </p>
            ) : null}
            <div>
              <Label htmlFor="payout-ref">Referensi transfer bank (wajib)</Label>
              <Input
                id="payout-ref"
                value={reference}
                disabled={anyBusy || isOwnStore || dualControlTransferBlocked}
                placeholder="mis. BCA-20261027-000123"
                onChange={(e) => setReference(e.target.value)}
                className="tabular-nums"
              />
            </div>
            <div>
              <Label htmlFor="payout-note">Catatan / alasan pembatalan (min. 5 karakter bila membatalkan)</Label>
              <Textarea
                id="payout-note"
                value={note}
                disabled={anyBusy || isOwnStore}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                className="min-h-11"
                disabled={
                  !canProcess ||
                  isOwnStore ||
                  dualControlTransferBlocked ||
                  reference.trim().length < 3 ||
                  anyBusy
                }
                onClick={() => transferMutation.mutate()}
              >
                Catat transfer keluar
              </Button>
              {canApprove && (
                <Button
                  variant="destructive"
                  className="min-h-11"
                  disabled={isOwnStore || note.trim().length < 5 || anyBusy}
                  onClick={() => cancelApprovedMutation.mutate()}
                >
                  Batalkan sebelum transfer &amp; kembalikan saldo
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Isi hanya SETELAH transfer benar-benar dikirim dari rekening platform. Status belum
              final sampai dikonfirmasi selesai.
            </p>
          </div>
        ) : confirmable ? (
          <div className="space-y-3">
            {dualControlFinalizeBlocked ? (
              <p role="alert" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning-foreground dark:text-warning">
                Dual-control aktif: Anda yang mencatat transfer keluar. Konfirmasi selesai harus dilakukan staf finance berbeda atau Super Admin.
              </p>
            ) : null}
            <div>
              <Label htmlFor="payout-note">Catatan (opsional, min. 5 karakter bila buka rekonsiliasi)</Label>
              <Textarea
                id="payout-note"
                value={note}
                disabled={anyBusy || isOwnStore}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                className="min-h-11"
                disabled={!canProcess || isOwnStore || dualControlFinalizeBlocked || anyBusy}
                onClick={() => completeMutation.mutate()}
              >
                Konfirmasi selesai
              </Button>
              <Button
                variant="outline"
                className="min-h-11"
                disabled={!canProcess || isOwnStore || note.trim().length < 5 || anyBusy}
                onClick={() => reconMutation.mutate()}
              >
                Status tak pasti: buka rekonsiliasi
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Bila status transfer di bank belum pasti, jangan konfirmasi selesai dan jangan
              mengulang transfer. Buka rekonsiliasi terlebih dahulu.
            </p>
          </div>
        ) : resolvable ? (
          <div className="space-y-3">
            {dualControlFinalizeBlocked ? (
              <p role="alert" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning-foreground dark:text-warning">
                Dual-control aktif: pencatat transfer keluar tidak dapat menyelesaikan maupun membatalkan rekonsiliasi sendiri. Minta staf finance berbeda atau Super Admin.
              </p>
            ) : null}
            <div>
              <Label htmlFor="payout-resolve">Keputusan rekonsiliasi (min. 5 karakter)</Label>
              <Textarea
                id="payout-resolve"
                value={note}
                disabled={anyBusy || isOwnStore || dualControlFinalizeBlocked}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                className="min-h-11"
                disabled={
                  !canApprove ||
                  isOwnStore ||
                  dualControlFinalizeBlocked ||
                  note.trim().length < 5 ||
                  anyBusy
                }
                onClick={() => resolveMutation.mutate("completed")}
              >
                Transfer terkonfirmasi (selesai)
              </Button>
              <Button
                variant="destructive"
                className="min-h-11"
                disabled={
                  !canApprove ||
                  isOwnStore ||
                  dualControlFinalizeBlocked ||
                  note.trim().length < 5 ||
                  anyBusy
                }
                onClick={() => resolveMutation.mutate("cancelled")}
              >
                Dana tidak keluar: batalkan &amp; kembalikan saldo
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Payout berstatus final, tidak ada tindakan tersedia.
          </p>
        )}
        {isOwnStore && (
          <p role="alert" className="mt-3 text-xs text-destructive">
            Pengaju adalah pemilik toko ini. Database menolak pemrosesan payout toko sendiri.
          </p>
        )}
      </DetailCard>

      <DetailCard title="Timeline">
        {!(w.events ?? []).length ? (
          <p className="text-sm text-muted-foreground">Belum ada event tercatat.</p>
        ) : (
          <ol className="divide-y divide-border/70 text-sm">
            {(w.events as any[]).map((ev) => (
              <li key={ev.id} className="py-2.5 first:pt-0 last:pb-0">
                <p className="font-medium">{ev.event_type.replace(/_/g, " ")}</p>
                <p className="text-xs text-muted-foreground tabular-nums">{formatDateTime(ev.created_at)}</p>
                {ev.note && <p className="mt-1 text-xs text-muted-foreground">{ev.note}</p>}
              </li>
            ))}
          </ol>
        )}
      </DetailCard>
    </div>
  );
}
