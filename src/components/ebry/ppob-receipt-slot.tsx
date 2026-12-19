import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Clock, Copy, RotateCcw, Smartphone } from "@/components/icons/lucide-compat";

import type { BuyerPpobJob } from "@/lib/terasppob";
import { cn } from "@/lib/utils";

let lastPpobSnCopyAnnouncement = "";

/**
 * Panel status pengisian TerasPPOB dan Serial Number / Token (SN)
 * yang disematkan langsung di dalam `OrderReceiptTicket` pada `/dashboard/pesanan/$id`.
 */
export function PpobReceiptSlot({ job }: { job: BuyerPpobJob }) {
  const snId = useId();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const snValue = job.provider_sn?.trim() ?? "";

  async function handleCopySn() {
    if (!snValue) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(snValue);
      ok = true;
    } catch {
      ok = false;
    }

    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setCopyState(ok ? "copied" : "failed");

    let msg = ok ? "SN disalin" : "Gagal menyalin";
    if (msg === lastPpobSnCopyAnnouncement) msg += "\u00A0";
    lastPpobSnCopyAnnouncement = msg;
    setAnnouncement("");
    window.requestAnimationFrame(() => setAnnouncement(msg));

    timerRef.current = window.setTimeout(() => {
      setCopyState("idle");
      setAnnouncement("");
    }, 2200);
  }

  const isSuccess = job.state === "succeeded";
  const isRefunded = job.state === "failed_refunded";
  const isReview = job.state === "review";
  const isProcessing = !isSuccess && !isRefunded && !isReview;

  const statusMeta = isSuccess
    ? {
        icon: CheckCircle2,
        label: "Pengisian Berhasil",
        tone: "text-success",
        box: "border-success/30 bg-success/5",
        desc: "Produk PPOB telah terkirim ke nomor tujuan Anda. Simpan SN/Token di bawah sebagai bukti resmi.",
      }
    : isRefunded
      ? {
          icon: RotateCcw,
          label: "Gagal · Dana Dikembalikan ke Saldo",
          tone: "text-destructive",
          box: "border-destructive/30 bg-destructive/5",
          desc: "Provider mengembalikan status gagal permanen. Dana pesanan sudah otomatis masuk kembali ke Saldo Ebrystore Anda.",
        }
      : isReview
        ? {
            icon: AlertTriangle,
            label: "Sedang Diverifikasi Tim Admin",
            tone: "text-warning-foreground dark:text-warning",
            box: "border-warning/40 bg-warning/15",
            desc: "Transaksi membutuhkan pengecekan manual terhadap provider agar dana dan pengisian Anda tetap aman.",
          }
        : {
            icon: Clock,
            label: "Memproses Pengisian ke Provider",
            tone: "text-primary",
            box: "border-primary/25 bg-primary/5",
            desc: "Pembayaran sudah diterima. Sistem sedang mengirim pesanan ke operator dan akan menampilkan SN otomatis begitu selesai.",
          };

  const Icon = statusMeta.icon;

  return (
    <div className="space-y-3">
      <div className={cn("rounded-xl border p-3.5", statusMeta.box)}>
        <p className={cn("flex items-center gap-2 text-xs font-semibold", statusMeta.tone)}>
          <Icon className="size-4 shrink-0" aria-hidden="true" />
          <span>{statusMeta.label}</span>
        </p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{statusMeta.desc}</p>
      </div>

      <dl className="divide-y divide-border/60 rounded-xl border border-border/70 bg-muted/20 text-xs">
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
          <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
            <Smartphone className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Nomor Tujuan</span>
          </dt>
          <dd className="font-mono font-semibold tabular-nums text-foreground">
            {job.customer_no}
          </dd>
        </div>

        {job.customer_label ? (
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <dt className="text-muted-foreground">Nama Pelanggan</dt>
            <dd className="truncate font-semibold text-foreground">{job.customer_label}</dd>
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
          <dt className="text-muted-foreground">Produk</dt>
          <dd className="truncate text-right font-medium text-foreground">
            {job.display_name || job.buyer_sku_code}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
          <dt className="text-muted-foreground">Ref Provider</dt>
          <dd className="truncate font-mono text-[11px] text-muted-foreground">{job.ref_id}</dd>
        </div>
      </dl>

      {snValue ? (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-primary">
              Serial Number / Token (SN)
            </p>
            <span className="inline-flex items-center gap-1.5">
              <button
                type="button"
                aria-describedby={snId}
                onClick={() => void handleCopySn()}
                data-copied={copyState === "copied" ? "" : undefined}
                data-failed={copyState === "failed" ? "" : undefined}
                className="inline-flex min-h-8 min-w-[76px] items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {copyState === "copied" ? (
                  <>
                    <Check className="size-3.5 text-success" aria-hidden="true" />
                    <span>Disalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    <span>Salin SN</span>
                  </>
                )}
              </button>
              <span
                role="status"
                className={cn(
                  "text-[11px] font-medium transition-opacity duration-150",
                  announcement ? "text-primary opacity-100" : "pointer-events-none opacity-0",
                )}
              >
                {announcement}
              </span>
            </span>
          </div>
          <code
            id={snId}
            className="mt-2 block break-all rounded-lg bg-card px-3 py-2.5 font-mono text-sm font-bold tracking-wide text-foreground ring-1 ring-border/70"
          >
            {snValue}
          </code>
        </div>
      ) : isProcessing ? (
        <p className="text-[11.5px] text-muted-foreground">
          Status halaman ini akan diperbarui otomatis setiap beberapa detik begitu SN diterbitkan
          oleh operator.
        </p>
      ) : null}
    </div>
  );
}
