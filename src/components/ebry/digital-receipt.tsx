import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Clock, Download, RefreshCw, ShieldAlert } from "@/components/icons/lucide-compat";

import { Button } from "@/components/ui/button";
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
import { confirmDigitalReceipt, getMyDigitalReceipt } from "@/lib/orders.functions";
import { StockCodeAccess } from "./stock-code-access";

const supplierMessage: Record<string, string> = {
  awaiting_approval:
    "Pembayaran sudah lunas. Sistem sedang memproses pengiriman otomatis produk Anda.",
  approved: "Pembayaran terverifikasi. Pesanan sedang diproses ke supplier secara otomatis.",
  processing:
    "Produk sedang diambil dari supplier. Status diperbarui otomatis setiap beberapa detik.",
  review: "Pesanan memerlukan pemeriksaan tim. Hasil produk belum bisa dibuka.",
  ready: "Data produk siap digunakan. Periksa aksesnya lalu konfirmasikan penerimaan.",
};

export type ReceiptEntitlementSummary = {
  id: string;
  product_id?: string | null;
  revoked_at?: string | null;
  digital_products?: {
    delivery_mode?: string | null;
    code_kind?: string | null;
    name?: string | null;
  } | null;
};

export function DigitalReceiptPanel({
  orderId,
  onConfirmed,
  entitlementId,
  entitlements,
  productId,
  productName,
  embedded = false,
  locked = false,
}: {
  orderId: string;
  onConfirmed: () => Promise<void>;
  entitlementId?: string;
  entitlements?: ReceiptEntitlementSummary[];
  productId?: string;
  productName?: string;
  embedded?: boolean;
  locked?: boolean;
}) {
  const fetchReceipt = useServerFn(getMyDigitalReceipt);
  const confirmReceipt = useServerFn(confirmDigitalReceipt);
  const queryClient = useQueryClient();
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["digital-receipt", orderId],
    queryFn: () => fetchReceipt({ data: { orderId } }),
    refetchInterval: (query) => {
      const p = query.state.data?.supplierProgress;
      return p === "awaiting_approval" || p === "approved" || p === "processing" ? 4_000 : false;
    },
  });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setFailure(null);
    try {
      const result = await confirmReceipt({ data: { orderId } });
      if (!result.ok) {
        setFailure(result.error);
        await refetch();
        return;
      }
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["digital-receipt", orderId] });
      await onConfirmed();
    } catch {
      setFailure("Konfirmasi belum terpastikan. Muat ulang status sebelum mencoba kembali.");
    } finally {
      setBusy(false);
    }
  }

  if (!isPending && !error && !data?.error && !data?.receipt) return null;
  const receipt = data?.receipt;
  const progress = data?.supplierProgress;
  const message = progress ? supplierMessage[progress] : null;
  const isWaitingSupplier =
    progress === "awaiting_approval" || progress === "approved" || progress === "processing";

  const activeEntitlements = (entitlements ?? []).filter((e) => !e.revoked_at);
  const codeEntitlements = activeEntitlements.filter(
    (e) => e.digital_products?.delivery_mode === "code" || progress === "ready",
  );
  const fileEntitlements = activeEntitlements.filter(
    (e) =>
      e.digital_products?.delivery_mode !== "code" &&
      progress !== "ready",
  );
  const fallbackSingleCodeId =
    codeEntitlements.length === 0 &&
    fileEntitlements.length === 0 &&
    progress === "ready" &&
    entitlementId
      ? entitlementId
      : null;

  const confirmDialog = (
    <AlertDialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) setOpen(value);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Konfirmasikan penerimaan produk?</AlertDialogTitle>
          <AlertDialogDescription>
            Konfirmasi menyatakan seluruh produk sudah diterima dan sesuai. Pesanan akan ditandai
            selesai, dana seller dilepas ke saldo tersedia, dan pengajuan refund tidak lagi
            tersedia setelah konfirmasi. Jika ada kendala, gunakan formulir Ajukan refund (dana
            dikembalikan ke Saldo Ebrystore) sebelum mengonfirmasi penerimaan.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {failure ? (
          <p className="text-sm text-destructive" role="alert">
            {failure}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              void confirm();
            }}
          >
            {busy ? "Menyimpan..." : "Ya, produk diterima"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  // Mode Terintegrasi di dalam Struk Tiket Resmi (tanpa kartu ganda & tanpa tombol tumpang tindih)
  if (embedded) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Data Produk Anda
          </p>
          {!isPending && (isWaitingSupplier || (receipt && !receipt.can_confirm && receipt.status !== "accepted")) ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void refetch()}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RefreshCw className="size-3" aria-hidden="true" />
              <span>Muat ulang status</span>
            </button>
          ) : null}
        </div>

        {isPending ? (
          <p className="text-xs text-muted-foreground" role="status">
            Memuat data produk...
          </p>
        ) : error || data?.error ? (
          <div className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
            <p className="text-xs text-destructive" role="alert">
              {data?.error ?? "Data produk gagal dimuat."}
            </p>
            <Button variant="outline" size="sm" className="min-h-9" onClick={() => void refetch()}>
              Muat ulang status
            </Button>
          </div>
        ) : progress === "review" ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200" role="status">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{message}</span>
          </div>
        ) : isWaitingSupplier ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-border/80 bg-muted/40 p-3 text-xs text-muted-foreground" role="status">
            <Clock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{message}</span>
          </div>
        ) : (
          <div className="space-y-3">
            {codeEntitlements.map((ent) => (
              <StockCodeAccess
                key={ent.id}
                entitlementId={ent.id}
                locked={locked}
                autoReveal
                embedded
                itemTitle={codeEntitlements.length > 1 ? ent.digital_products?.name : null}
              />
            ))}

            {fallbackSingleCodeId ? (
              <StockCodeAccess
                key={fallbackSingleCodeId}
                entitlementId={fallbackSingleCodeId}
                locked={locked}
                autoReveal
                embedded
              />
            ) : null}

            {fileEntitlements.length > 0 ? (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-600/25 bg-emerald-500/[0.04] px-3.5 py-3 dark:border-emerald-500/25 dark:bg-emerald-500/[0.06]">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">Berkas digital siap diunduh</p>
                  <p className="text-[11px] text-muted-foreground">
                    Akses unduhan tersimpan aman di pustaka akun Anda.
                  </p>
                </div>
                <Button asChild size="sm" variant="outline" className="min-h-9 shrink-0 rounded-full">
                  <Link to="/dashboard/produk-saya">
                    <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                    Unduh
                  </Link>
                </Button>
              </div>
            ) : null}

            {receipt?.status === "accepted" ? (
              <div className="space-y-2.5 rounded-2xl bg-muted/45 px-3.5 py-2.5">
                <p className="flex items-center gap-1.5 text-xs font-medium text-foreground" role="status">
                  <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>
                    Produk dikonfirmasi diterima
                    {receipt.accepted_at
                      ? ` · ${new Date(receipt.accepted_at).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}`
                      : ""}
                  </span>
                </p>
                {productId ? (
                  <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
                    <span className="text-[11px] text-muted-foreground">
                      Puas dengan {productName || "produk ini"}?
                    </span>
                    <Link
                      to="/dashboard"
                      search={{ reviewProductId: productId }}
                      className="text-[11.5px] font-semibold text-primary hover:underline"
                    >
                      Bagikan ke Teras
                    </Link>
                  </div>
                ) : null}
              </div>
            ) : receipt ? (
              <div className="space-y-2">
                {!receipt.can_confirm ? (
                  <p className="text-[11.5px] text-muted-foreground">
                    Konfirmasi tersedia setelah seluruh produk siap dan tidak ada refund aktif.
                  </p>
                ) : null}
                <button
                  type="button"
                  disabled={busy || !receipt.can_confirm}
                  onClick={() => {
                    setFailure(null);
                    setOpen(true);
                  }}
                  className="ios-press inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full border border-emerald-600/35 bg-emerald-600/10 px-4 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-600/15 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-emerald-500/35 dark:bg-emerald-500/12 dark:text-emerald-300"
                >
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  <span>Konfirmasi produk diterima</span>
                </button>
              </div>
            ) : null}
          </div>
        )}

        {failure ? (
          <p className="text-xs text-destructive" role="alert">
            {failure}
          </p>
        ) : null}
        {confirmDialog}
      </div>
    );
  }

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <h2 className="font-semibold">Penerimaan produk</h2>
      {message && !error && !data?.error ? (
        <div className="mt-3 space-y-2">
          <p
            className="text-sm text-muted-foreground"
            role={progress === "ready" || progress === "review" ? "status" : undefined}
          >
            {message}
          </p>
          {progress === "ready" && entitlementId ? (
            <StockCodeAccess key={entitlementId} entitlementId={entitlementId} locked={false} />
          ) : null}
        </div>
      ) : null}
      {isPending ? (
        <p className="mt-2 text-sm text-muted-foreground" role="status">
          Memuat status penerimaan...
        </p>
      ) : error || data?.error ? (
        <div className="mt-2 space-y-3">
          <p className="text-sm text-destructive" role="alert">
            {data?.error ?? "Status penerimaan gagal dimuat."}
          </p>
          <Button variant="outline" className="min-h-11" onClick={() => void refetch()}>
            Muat ulang status
          </Button>
        </div>
      ) : receipt?.status === "accepted" ? (
        <div className="mt-2 space-y-3">
          <p className="text-sm" role="status">
            Anda sudah mengonfirmasi produk diterima dan sesuai
            {receipt.accepted_at
              ? ` pada ${new Date(receipt.accepted_at).toLocaleString("id-ID")}`
              : ""}
            .
          </p>
          {productId ? (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">
                  Puas dengan {productName ? productName : "produk ini"}?
                </p>
                <p className="text-[11.5px] text-muted-foreground">
                  Bagikan pengalaman singkat ke Teras dengan lencana Pembeli Terverifikasi.
                </p>
              </div>
              <Button asChild size="sm" variant="outline" className="min-h-10 shrink-0">
                <Link to="/dashboard" search={{ reviewProductId: productId }}>
                  Bagikan ke Teras
                </Link>
              </Button>
            </div>
          ) : null}
        </div>
      ) : receipt ? (
        <div className="mt-3 space-y-3">
          {!message ? (
            <p className="text-sm text-muted-foreground">
              Periksa seluruh produk di pustaka sebelum mengonfirmasi. Mengunduh produk tidak otomatis
              menyelesaikan pesanan. Dana seller ditahan sampai Anda mengonfirmasi penerimaan.
            </p>
          ) : null}
          <ul className="space-y-2 text-sm">
            {receipt.items.map((item) => (
              <li key={item.item_id} className="flex flex-wrap justify-between gap-2">
                <span className="min-w-0 break-words">{item.name}</span>
                <span className="text-muted-foreground">
                  {item.ready ? "Tersedia" : "Belum tersedia"}
                </span>
              </li>
            ))}
          </ul>
          {!receipt.can_confirm ? (
            <p className="text-sm text-muted-foreground">
              Konfirmasi tersedia setelah seluruh produk siap dan pesanan lunas tanpa pengajuan
              refund aktif.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {!message ? (
              <Button asChild variant="outline" className="min-h-11">
                <Link to="/dashboard/produk-saya">Periksa produk saya</Link>
              </Button>
            ) : null}
            <Button
              className="min-h-11"
              disabled={busy || !receipt.can_confirm}
              onClick={() => {
                setFailure(null);
                setOpen(true);
              }}
            >
              Produk diterima dan sesuai
            </Button>
            <Button
              variant="outline"
              className="min-h-11"
              disabled={busy}
              onClick={() => void refetch()}
            >
              Muat ulang status
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            Produk bermasalah? Gunakan formulir Ajukan refund pada halaman ini jika masih memenuhi
            ketentuan refund.
          </p>
        </div>
      ) : null}
      {failure ? (
        <p className="mt-3 text-sm text-destructive" role="alert">
          {failure}
        </p>
      ) : null}
      {confirmDialog}
    </section>
  );
}
