import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Ban, BellRing, Check, History, ShieldAlert, Store, X } from "@/components/icons/lucide-compat";

import { AdminError, AdminLoading, EmptyRow, useCan } from "@/components/admin/admin-ui";
import { DetailCard, Field, formatDateTime } from "@/components/admin/tx-ui";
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
import { Textarea } from "@/components/ui/textarea";
import { ROLE_LABELS } from "@/lib/admin-nav";
import {
  decideSellerApplication,
  getStoreResellerStatus,
  sendSellerNoticeFromAdmin,
  setSellerSuspended,
  setStoreReseller,
  type StoreAuditEntryDTO,
} from "@/lib/admin-seller.functions";
import { toSafeUiErrorMessage } from "@/lib/utils";
import { formatAuditAction } from "./shared";

export function ApplicationDecisionPanel({
  storeId,
  storeName,
  onDone,
}: {
  storeId: string;
  storeName: string;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [confirmReject, setConfirmReject] = useState(false);
  const decide = useServerFn(decideSellerApplication);
  const canApprove = useCan("sellers.approve");

  const mutation = useMutation({
    mutationFn: (decision: "approve" | "reject") =>
      decide({ data: { storeId, decision, reason: reason.trim() } }),
    onSuccess: (res: any, decision: "approve" | "reject") => {
      if (!res?.ok) {
        toast.error(res?.error ?? "Keputusan gagal disimpan.");
        return;
      }
      toast.success(
        decision === "approve" ? "Toko disetujui dan diaktifkan." : "Pengajuan toko ditolak.",
      );
      setReason("");
      setConfirmReject(false);
      onDone();
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Keputusan gagal disimpan.")),
  });

  if (!canApprove) {
    return (
      <p className="text-xs text-muted-foreground">
        Anda tidak punya izin menyetujui seller (butuh sellers.approve).
      </p>
    );
  }

  const tooShort = reason.trim().length < 5;

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="decision-reason">Catatan keputusan (wajib, minimal 5 karakter)</Label>
        <Textarea
          id="decision-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="Contoh: data toko lengkap dan kontak aktif."
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          className="min-h-11"
          disabled={tooShort || mutation.isPending}
          onClick={() => mutation.mutate("approve")}
        >
          <Check className="size-4" aria-hidden="true" />
          Setujui toko
        </Button>
        <Button
          type="button"
          variant="destructive"
          className="min-h-11"
          disabled={tooShort || mutation.isPending}
          onClick={() => setConfirmReject(true)}
        >
          <X className="size-4" aria-hidden="true" />
          Tolak pengajuan
        </Button>
      </div>

      <AlertDialog open={confirmReject} onOpenChange={setConfirmReject}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Tolak pengajuan toko {storeName}?</AlertDialogTitle>
            <AlertDialogDescription>
              Pengajuan akan berstatus ditolak dan catatan verifikasi akan dikirim ke pemohon.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus disabled={mutation.isPending}>
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate("reject")}
            >
              Ya, tolak pengajuan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function SuspendControlCard({
  storeId,
  storeName,
  currentStatus,
  onDone,
}: {
  storeId: string;
  storeName: string;
  currentStatus: string;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const canManage = useCan("sellers.manage");
  const suspend = useServerFn(setSellerSuspended);

  const nextSuspend = currentStatus === "active";

  const mutation = useMutation({
    mutationFn: (flag: boolean) =>
      suspend({ data: { storeId, suspend: flag, reason: reason.trim() } }),
    onSuccess: (res: any, flag: boolean) => {
      if (!res?.ok) {
        toast.error(res?.error ?? "Perubahan status gagal.");
        return;
      }
      toast.success(flag ? "Toko ditangguhkan." : "Toko diaktifkan kembali.");
      setReason("");
      setConfirmOpen(false);
      onDone();
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Perubahan status gagal.")),
  });

  if (!canManage) {
    return (
      <p className="text-xs text-muted-foreground">
        Anda tidak punya izin mengubah status seller (butuh sellers.manage).
      </p>
    );
  }

  const tooShort = reason.trim().length < 5;

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="suspend-reason">Alasan perubahan status (wajib, minimal 5 karakter)</Label>
        <Textarea
          id="suspend-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder={
            nextSuspend
              ? "Contoh: produk melanggar ketentuan platform."
              : "Contoh: pelanggaran telah diperbaiki seller."
          }
        />
      </div>
      <Button
        type="button"
        variant={nextSuspend ? "destructive" : "default"}
        className="min-h-11"
        disabled={tooShort || mutation.isPending}
        onClick={() => setConfirmOpen(true)}
      >
        {nextSuspend ? (
          <>
            <Ban className="size-4" aria-hidden="true" />
            Tangguhkan toko
          </>
        ) : (
          <>
            <Check className="size-4" aria-hidden="true" />
            Aktifkan kembali
          </>
        )}
      </Button>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {nextSuspend ? `Tangguhkan toko ${storeName}?` : `Aktifkan kembali ${storeName}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {nextSuspend
                ? "Toko dan katalognya akan berhenti tampil di marketplace sampai diaktifkan kembali. Pesanan berjalan tetap tersimpan."
                : "Toko akan kembali aktif di marketplace sesuai status moderasi produk dan jasanya."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus disabled={mutation.isPending}>
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              className={
                nextSuspend
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined
              }
              disabled={mutation.isPending}
              onClick={() => mutation.mutate(nextSuspend)}
            >
              {nextSuspend ? "Ya, tangguhkan" : "Ya, aktifkan kembali"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ResellerControlCard({
  storeId,
  storeName,
  storeStatus,
  onDone,
}: {
  storeId: string;
  storeName: string;
  storeStatus: string;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const canManage = useCan("sellers.manage");
  const fetchStatus = useServerFn(getStoreResellerStatus);
  const setReseller = useServerFn(setStoreReseller);
  const [reason, setReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  const statusQ = useQuery({
    queryKey: ["admin-store-reseller", storeId],
    queryFn: () => fetchStatus({ data: { storeId } }),
  });
  const status: any = statusQ.data;

  const mutation = useMutation({
    mutationFn: (enabled: boolean) =>
      setReseller({ data: { storeId, enabled, reason: reason.trim() } }),
    onSuccess: async (res: any, enabled: boolean) => {
      if (res?.forbidden) return toast.error(`Butuh izin ${res.permission}.`);
      if (!res?.ok) return toast.error(res?.error ?? "Izin reseller gagal diubah.");
      toast.success(enabled ? "Toko diizinkan menjual produk reseller." : "Izin reseller dicabut.");
      setReason("");
      setConfirmOpen(false);
      await qc.invalidateQueries({ queryKey: ["admin-store-reseller", storeId] });
      onDone();
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Izin reseller gagal diubah.")),
  });

  if (statusQ.isPending) return <AdminLoading label="Memuat status reseller..." />;
  if (status?.forbidden) return null;
  if (statusQ.error || status?.error) {
    return (
      <AdminError
        message={
          status?.error ?? toSafeUiErrorMessage(statusQ.error, "Status reseller tidak dapat dimuat.")
        }
      />
    );
  }
  if (!status?.supported) {
    return (
      <p className="text-xs text-muted-foreground">
        Fitur reseller otomatis belum aktif di database. Hubungi admin teknis untuk mengaktifkan
        skema reseller.
      </p>
    );
  }

  const enabled = Boolean(status.enabled);
  const nextEnabled = !enabled;
  const tooShort = reason.trim().length < 5;

  return (
    <div className="space-y-3">
      <dl className="grid gap-3 sm:grid-cols-3">
        <Field label="Status">{enabled ? "Diizinkan" : "Belum diizinkan"}</Field>
        <Field label="Sejak">{enabled ? formatDateTime(status.enabledAt) : "-"}</Field>
        <Field label="Produk reseller aktif">{status.products ?? 0}</Field>
      </dl>
      {canManage ? (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="reseller-reason">Alasan (wajib, minimal 5 karakter)</Label>
            <Textarea
              id="reseller-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder={
                enabled
                  ? "Contoh: reseller melanggar ketentuan harga."
                  : "Contoh: seller terpilih untuk program reseller."
              }
            />
          </div>
          <Button
            type="button"
            className="min-h-11"
            variant={enabled ? "outline" : "default"}
            disabled={tooShort || mutation.isPending || (!enabled && storeStatus !== "active")}
            onClick={() => setConfirmOpen(true)}
          >
            {enabled ? "Cabut izin reseller" : "Izinkan jadi reseller"}
          </Button>
          {!enabled && storeStatus !== "active" ? (
            <p className="text-xs text-muted-foreground">Toko harus aktif terlebih dahulu.</p>
          ) : null}

          <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {nextEnabled
                    ? `Aktifkan izin reseller untuk ${storeName}?`
                    : `Cabut izin reseller dari ${storeName}?`}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {nextEnabled
                    ? "Toko dapat menambahkan produk dari katalog reseller otomatis dan menerima selisih margin."
                    : "Toko tidak dapat lagi menambahkan atau mengaktifkan produk reseller baru."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel autoFocus disabled={mutation.isPending}>
                  Batal
                </AlertDialogCancel>
                <AlertDialogAction
                  className={
                    !nextEnabled
                      ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      : undefined
                  }
                  disabled={mutation.isPending}
                  onClick={() => mutation.mutate(nextEnabled)}
                >
                  {nextEnabled ? "Ya, aktifkan reseller" : "Ya, cabut izin"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      ) : (
        <p className="text-xs text-muted-foreground">
          Anda tidak punya izin mengubah akses reseller (butuh sellers.manage).
        </p>
      )}
    </div>
  );
}

const NOTICE_CATEGORIES = [
  { value: "warning", label: "Peringatan" },
  { value: "compliance", label: "Kepatuhan" },
  { value: "info", label: "Informasi" },
] as const;

function SellerNoticePanel({
  storeId,
  storeName,
  onDone,
}: {
  storeId: string;
  storeName: string;
  onDone: () => void;
}) {
  const canManage = useCan("sellers.manage");
  const sendNotice = useServerFn(sendSellerNoticeFromAdmin);
  const [category, setCategory] = useState<"warning" | "compliance" | "info">("warning");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  const mutation = useMutation({
    mutationFn: () =>
      sendNotice({
        data: {
          storeId,
          category,
          title: title.trim(),
          message: message.trim(),
        },
      }),
    onSuccess: (res: any) => {
      if (res?.forbidden) return toast.error(`Butuh izin ${res.permission}.`);
      if (!res?.ok) return toast.error(res?.error ?? "Notifikasi gagal dikirim.");
      toast.success("Notifikasi berhasil dikirim ke pemilik toko dan dicatat di audit.");
      setTitle("");
      setMessage("");
      setConfirmOpen(false);
      onDone();
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Notifikasi gagal dikirim.")),
  });

  if (!canManage) {
    return (
      <p className="text-xs text-muted-foreground">
        Anda tidak punya izin mengirim notifikasi peringatan seller (butuh sellers.manage).
      </p>
    );
  }

  const invalid = title.trim().length < 4 || message.trim().length < 10;

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <span className="text-xs font-medium text-foreground">Kategori pesan</span>
        <div role="radiogroup" aria-label="Kategori notifikasi seller" className="flex flex-wrap gap-2">
          {NOTICE_CATEGORIES.map((c) => {
            const active = category === c.value;
            return (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setCategory(c.value)}
                className={`min-h-10 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="seller-notice-title">Judul (minimal 4 karakter)</Label>
        <Input
          id="seller-notice-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={120}
          placeholder="Contoh: Lengkapi rekening bank & logo toko"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="seller-notice-message">Pesan ke seller (minimal 10 karakter)</Label>
        <Textarea
          id="seller-notice-message"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={3}
          maxLength={1000}
          placeholder="Jelaskan instruksi perbaikan atau peringatan secara jelas."
        />
      </div>

      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        disabled={invalid || mutation.isPending}
        onClick={() => setConfirmOpen(true)}
      >
        <BellRing className="size-4" aria-hidden="true" />
        Kirim notifikasi ke seller
      </Button>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Kirim notifikasi ke pemilik {storeName}?</AlertDialogTitle>
            <AlertDialogDescription>
              Pesan akan langsung masuk ke kotak notifikasi dashboard seller dan tercatat permanen
              pada jejak audit toko.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus disabled={mutation.isPending}>
              Batal
            </AlertDialogCancel>
            <AlertDialogAction disabled={mutation.isPending} onClick={() => mutation.mutate()}>
              Ya, kirim sekarang
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function SellerGovernanceTab({
  store,
  auditsPending,
  auditsError,
  canViewAudits,
  audits,
  onMutated,
}: {
  store: any;
  auditsPending: boolean;
  auditsError: string | null;
  canViewAudits: boolean;
  audits: StoreAuditEntryDTO[];
  onMutated: () => void;
}) {
  const isPending = store.status === "pending";

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Left 7 cols: Controls */}
      <div className="min-w-0 space-y-4 lg:col-span-7">
        {!store.is_platform && (store.status === "active" || store.status === "suspended") ? (
          <DetailCard
            title="Kontrol status toko"
            description="Menangguhkan toko menghentikan tampilnya toko di marketplace tanpa menghapus data atau pesanan yang sudah ada."
          >
            <SuspendControlCard
              storeId={store.id}
              storeName={store.name}
              currentStatus={store.status}
              onDone={onMutated}
            />
          </DetailCard>
        ) : store.is_platform ? (
          <DetailCard title="Status toko platform">
            <div className="flex items-start gap-2.5 text-sm text-muted-foreground">
              <Store className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <p>
                Toko resmi platform dilindungi dari penangguhan dan tidak memakai skema izin
                reseller pihak ketiga.
              </p>
            </div>
          </DetailCard>
        ) : null}

        {!store.is_platform && !isPending ? (
          <DetailCard
            title="Program reseller otomatis"
            description="Toko yang diizinkan bisa menjual produk dari katalog reseller. Kode dikirim otomatis, modal ditahan platform, dan seller menerima selisihnya."
          >
            <ResellerControlCard
              storeId={store.id}
              storeName={store.name}
              storeStatus={store.status}
              onDone={onMutated}
            />
          </DetailCard>
        ) : null}

        <DetailCard
          title="Kirim peringatan / notifikasi ke seller"
          description="Kirim arahan operasional, teguran kepatuhan, atau pengingat kelengkapan toko langsung ke dashboard pemilik toko."
        >
          <SellerNoticePanel storeId={store.id} storeName={store.name} onDone={onMutated} />
        </DetailCard>
      </div>

      {/* Right 5 cols: Full Audit Timeline */}
      <div className="min-w-0 space-y-4 lg:col-span-5">
        <DetailCard
          title="Jejak audit toko"
          description="Riwayat resmi seluruh tindakan admin terhadap toko ini (hingga 50 entri terbaru)."
        >
          {!canViewAudits ? (
            <div className="flex items-start gap-2 text-sm text-muted-foreground">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p>
                Memerlukan izin <span className="font-mono text-xs">audit_logs.view</span> atau{" "}
                <span className="font-mono text-xs">sellers.manage</span>.
              </p>
            </div>
          ) : auditsPending ? (
            <AdminLoading label="Memuat jejak audit..." />
          ) : auditsError ? (
            <AdminError message={auditsError} />
          ) : audits.length === 0 ? (
            <EmptyRow message="Belum ada catatan audit untuk toko ini." />
          ) : (
            <ol className="space-y-3">
              {audits.map((entry) => (
                <li
                  key={entry.id}
                  className="rounded-lg border border-border/70 bg-muted/20 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                      <History className="size-3.5 text-muted-foreground" aria-hidden="true" />
                      {formatAuditAction(entry.action)}
                    </span>
                    <time className="text-[11px] text-muted-foreground tabular-nums">
                      {formatDateTime(entry.createdAt)}
                    </time>
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    Oleh <strong className="font-medium text-foreground">{entry.actorName ?? "Sistem"}</strong>
                    {entry.actorRole
                      ? ` (${ROLE_LABELS[entry.actorRole] ?? entry.actorRole})`
                      : ""}
                  </p>
                  {entry.reason ? (
                    <p className="mt-1.5 rounded-md border border-border/60 bg-card px-2.5 py-1.5 text-foreground">
                      {entry.reason}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </DetailCard>
      </div>
    </div>
  );
}
