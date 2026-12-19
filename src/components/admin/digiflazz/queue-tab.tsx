import { useMemo, useState } from "react";
import { CheckCircle2, RefreshCw, ShieldAlert, Undo2 } from "@/components/icons/lucide-compat";

import { AdminTableEmptyRow, SearchField, StatusTabs } from "@/components/admin/admin-ui";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  describeDigiflazzRc,
  getStatusPollCooldownRemainingSeconds,
  isWithinDigiflazzStatusWindow,
} from "@/lib/digiflazz";
import type { DigiflazzAdminCommand, DigiflazzJobRow } from "@/lib/digiflazz-admin.functions";
import {
  CopyInlineControl,
  formatDateTimeId,
  formatRupiah,
  JobStateBadge,
  ResponsiveTableWrap,
} from "./shared";

interface QueueTabProps {
  jobs: DigiflazzJobRow[];
  configured: boolean;
  busy: boolean;
  onCommand: (cmd: DigiflazzAdminCommand) => Promise<{ ok: boolean; message?: string; error?: string }>;
}

type QueueFilter = "all" | "pending" | "review" | "succeeded" | "failed_refunded";

interface ConfirmJobAction {
  job: DigiflazzJobRow;
  action: "refund_to_balance" | "mark_succeeded";
}

export function DigiflazzQueueTab({ jobs, configured, busy, onCommand }: QueueTabProps) {
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [search, setSearch] = useState("");
  const [confirmAction, setConfirmAction] = useState<ConfirmJobAction | null>(null);
  const [note, setNote] = useState("");
  const [manualSn, setManualSn] = useState("");

  const counts = useMemo(() => {
    let pending = 0;
    let review = 0;
    let succeeded = 0;
    let failedRefunded = 0;
    for (const j of jobs) {
      if (j.state === "queued" || j.state === "dispatching" || j.state === "pending") pending += 1;
      else if (j.state === "review") review += 1;
      else if (j.state === "succeeded") succeeded += 1;
      else if (j.state === "failed_refunded") failedRefunded += 1;
    }
    return { all: jobs.length, pending, review, succeeded, failedRefunded };
  }, [jobs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((j) => {
      if (filter === "pending" && !["queued", "dispatching", "pending"].includes(j.state)) return false;
      if (filter === "review" && j.state !== "review") return false;
      if (filter === "succeeded" && j.state !== "succeeded") return false;
      if (filter === "failed_refunded" && j.state !== "failed_refunded") return false;
      if (!q) return true;
      return (
        j.ref_id.toLowerCase().includes(q) ||
        j.customer_no.toLowerCase().includes(q) ||
        j.buyer_sku_code.toLowerCase().includes(q) ||
        (j.order_number ?? "").toLowerCase().includes(q) ||
        (j.provider_sn ?? "").toLowerCase().includes(q)
      );
    });
  }, [jobs, filter, search]);

  const openConfirm = (job: DigiflazzJobRow, action: "refund_to_balance" | "mark_succeeded") => {
    setConfirmAction({ job, action });
    setNote("");
    setManualSn(job.provider_sn ?? "");
  };

  const executeJobAction = async () => {
    if (!confirmAction) return;
    const res = await onCommand({
      action: "job_action",
      jobId: confirmAction.job.id,
      jobAction: confirmAction.action,
      note: note.trim(),
      manualSn: confirmAction.action === "mark_succeeded" ? manualSn.trim() : undefined,
    });
    if (res.ok) {
      setConfirmAction(null);
      setNote("");
      setManualSn("");
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
        <p className="flex items-center gap-2 font-medium text-foreground">
          <ShieldAlert className="size-4 text-accent" aria-hidden="true" />
          Aturan Keselamatan Rekonsiliasi Digiflazz
        </p>
        <p className="mt-1">
          Tombol <strong>Cek Status</strong> memanggil ulang <code>/v1/transaction</code> dengan{" "}
          <code>ref_id</code> sama. Sistem memblokir otomatis transaksi berumur 85 hari atau lebih
          (mencegah transaksi ganda di Digiflazz) dan memaksa jeda minimal 65 detik antar pengecekan.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusTabs
          label="Filter status antrean transaksi Digiflazz"
          value={filter}
          onChange={(v) => setFilter(v as QueueFilter)}
          options={[
            { value: "all", label: "Semua", count: counts.all },
            { value: "pending", label: "Pending", count: counts.pending },
            { value: "review", label: "Perlu Tinjauan", count: counts.review },
            { value: "succeeded", label: "Sukses", count: counts.succeeded },
            { value: "failed_refunded", label: "Gagal / Refund", count: counts.failedRefunded },
          ]}
        />
        <SearchField
          id="df-queue-search"
          label="Cari ref_id, nomor tujuan, SKU, atau SN"
          placeholder="Cari ref_id, nomor HP/PLN, SKU, atau SN..."
          value={search}
          onChange={setSearch}
          className="w-full sm:w-80"
        />
      </div>

      <ResponsiveTableWrap label="Daftar antrean transaksi Digiflazz">
        <table className="w-full min-w-[920px] border-collapse text-left text-sm">
          <thead className="border-b border-border bg-muted/50 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-3">Ref ID & Order</th>
              <th scope="col" className="px-3 py-3">SKU & Tujuan</th>
              <th scope="col" className="px-3 py-3">Status & RC</th>
              <th scope="col" className="px-3 py-3">Serial Number (SN)</th>
              <th scope="col" className="px-3 py-3 text-right">Harga / Modal</th>
              <th scope="col" className="px-4 py-3 text-right">Tindakan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {filtered.length === 0 ? (
              <AdminTableEmptyRow
                colSpan={6}
                message={
                  jobs.length === 0
                    ? "Belum ada transaksi produksi Digiflazz. Gunakan Tab Sandbox Tester untuk menguji alur end-to-end lebih dulu."
                    : "Tidak ada transaksi yang cocok dengan filter."
                }
              />
            ) : (
              filtered.map((job) => {
                const ageCheck = isWithinDigiflazzStatusWindow(job.dispatched_at);
                const pollWait = getStatusPollCooldownRemainingSeconds(job.last_polled_at);
                const canPoll =
                  configured &&
                  (job.state === "pending" || job.state === "review") &&
                  ageCheck.safe &&
                  pollWait === 0;

                return (
                  <tr key={job.id} className="hover:bg-muted/25">
                    <td className="px-4 py-3 align-top">
                      <div className="flex items-center gap-1.5">
                        <code className="font-mono text-xs font-semibold text-foreground">
                          {job.ref_id}
                        </code>
                        <CopyInlineControl value={job.ref_id} label={`Salin Ref ID ${job.ref_id}`} />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {job.order_number ? `Order ${job.order_number}` : job.order_id.slice(0, 8)} ·{" "}
                        {formatDateTimeId(job.created_at)}
                      </p>
                    </td>
                    <td className="px-3 py-3 align-top text-xs">
                      <p className="font-mono font-semibold text-foreground">{job.buyer_sku_code}</p>
                      <p className="mt-0.5 font-mono text-muted-foreground">{job.customer_no}</p>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <JobStateBadge state={job.state} />
                      <p className="mt-1 text-xs text-muted-foreground">
                        {job.provider_rc ? `RC ${job.provider_rc}: ${describeDigiflazzRc(job.provider_rc)}` : "Menunggu respons"}
                      </p>
                      {job.reason ? (
                        <p className="mt-0.5 text-[11px] text-warning-foreground dark:text-warning">
                          Catatan: {job.reason}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 align-top text-xs">
                      {job.provider_sn ? (
                        <div className="flex items-center gap-1.5">
                          <code className="max-w-44 truncate rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
                            {job.provider_sn}
                          </code>
                          <CopyInlineControl
                            value={job.provider_sn}
                            label={`Salin SN transaksi ${job.ref_id}`}
                          />
                        </div>
                      ) : (
                        <span className="text-muted-foreground">Belum ada SN</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right align-top font-mono text-xs tabular-nums">
                      <p className="font-semibold text-foreground">
                        {formatRupiah(job.selling_price_idr)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Modal {formatRupiah(job.actual_cost_idr ?? job.max_cost_idr)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right align-top">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {(job.state === "pending" || job.state === "review") ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy || !canPoll}
                            title={
                              !ageCheck.safe
                                ? "Diblokir guard 85 hari Digiflazz"
                                : pollWait > 0
                                  ? `Tunggu ${pollWait} detik lagi`
                                  : "Cek status terbaru ke Digiflazz"
                            }
                            className="min-h-9 gap-1"
                            onClick={() => void onCommand({ action: "reconcile_job", jobId: job.id })}
                          >
                            <RefreshCw className="size-3.5" aria-hidden="true" />
                            {!ageCheck.safe ? "Lewat 85h" : pollWait > 0 ? `${pollWait}d` : "Cek Status"}
                          </Button>
                        ) : null}
                        {job.state === "review" ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              className="min-h-9 gap-1 text-success hover:text-success"
                              onClick={() => openConfirm(job, "mark_succeeded")}
                            >
                              <CheckCircle2 className="size-3.5" aria-hidden="true" />
                              Tandai Sukses
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              className="min-h-9 gap-1 text-destructive hover:text-destructive"
                              onClick={() => openConfirm(job, "refund_to_balance")}
                            >
                              <Undo2 className="size-3.5" aria-hidden="true" />
                              Refund Saldo
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </ResponsiveTableWrap>

      <AlertDialog open={Boolean(confirmAction)} onOpenChange={(open) => !open && setConfirmAction(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction?.action === "refund_to_balance"
                ? "Kembalikan dana pesanan ke Saldo Ebrystore?"
                : "Tandai transaksi sukses secara manual?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction?.action === "refund_to_balance"
                ? `Pastikan transaksi ${confirmAction.job.ref_id} benar-benar berstatus Gagal di dashboard member.digiflazz.com sebelum mengembalikan dana ke saldo pembeli.`
                : `Masukkan Serial Number (SN) resmi dari panel Digiflazz untuk ${confirmAction?.job.ref_id} agar struk pembeli terisi valid.`}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-3 py-2">
            {confirmAction?.action === "mark_succeeded" ? (
              <div className="space-y-1.5">
                <Label htmlFor="df-manual-sn">Serial Number (SN) Resmi</Label>
                <Input
                  id="df-manual-sn"
                  value={manualSn}
                  onChange={(e) => setManualSn(e.target.value)}
                  placeholder="Contoh: 1234-5678-9012-3456-7890"
                  className="min-h-11 font-mono"
                />
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="df-action-note">Catatan Audit Admin (minimal 5 karakter)</Label>
              <Input
                id="df-action-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Alasan verifikasi manual berdasarkan mutasi Digiflazz"
                className="min-h-11"
              />
            </div>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel autoFocus>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={
                busy ||
                note.trim().length < 5 ||
                (confirmAction?.action === "mark_succeeded" && manualSn.trim().length < 3)
              }
              className={
                confirmAction?.action === "refund_to_balance"
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined
              }
              onClick={(e) => {
                e.preventDefault();
                void executeJobAction();
              }}
            >
              {confirmAction?.action === "refund_to_balance"
                ? "Proses Refund ke Saldo"
                : "Konfirmasi Sukses"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
