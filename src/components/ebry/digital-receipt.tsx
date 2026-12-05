import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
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
  ready: "Produk siap dibuka. Periksa hasilnya sebelum mengonfirmasi penerimaan.",
};

export function DigitalReceiptPanel({
  orderId,
  onConfirmed,
  entitlementId,
  productId,
  productName,
}: {
  orderId: string;
  onConfirmed: () => Promise<void>;
  entitlementId?: string;
  productId?: string;
  productName?: string;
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
          Memuat status penerimaan…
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
            {!message ? <Button asChild variant="outline" className="min-h-11">
              <Link to="/dashboard/produk-saya">Periksa produk saya</Link>
            </Button> : null}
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
              {busy ? "Menyimpan…" : "Ya, produk diterima"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
