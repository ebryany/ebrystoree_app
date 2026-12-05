import { useCallback, useEffect, useId, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, ExternalLink, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import QRCode from "qrcode";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatRupiah } from "@/lib/format";
import { safeExternalHref } from "@/lib/utils";
import { checkCreditTopup, createCreditTopup } from "@/lib/credit-topup.functions";
import {
  createManualTopup,
  getPendingManualTopup,
  listTopupMethods,
} from "@/lib/topup-manual.functions";
import { ManualTopupInstructions, type ManualTopup } from "@/components/ebry/topup-manual";
import type { TopUpReceiptData } from "@/components/ebry/order-receipt-ticket";
import type { CustomPaymentMethod } from "@/lib/payment-methods";

/**
 * Panel isi saldo Ebrystore via QRIS.
 *
 * Keputusan desain dan alasannya:
 * - Nominal dipilih dari preset atau diisi manual; server memvalidasi ulang
 *   batas 10rb-1jt (create_credit_topup), jadi klien bukan sumber kebenaran.
 * - QR dibuat sekali per permintaan (createCreditTopup langsung mengembalikan
 *   payload QRIS); "Buat ulang" membuat permintaan baru, bukan memutar ulang
 *   kode lama yang mungkin sudah kedaluwarsa.
 * - Status dicek otomatis tiap 8 detik selagi menunggu; tombol manual tetap
 *   ada supaya pengguna tidak menunggu buta.
 * - Bila QRIS belum dikonfigurasi di server, pesannya jujur dan panel tidak
 *   menampilkan QR kosong.
 */

const PRESETS = [10_000, 25_000, 50_000, 100_000] as const;
const MIN_AMOUNT = 10_000;
const MAX_AMOUNT = 1_000_000;

type Qris = {
  payUrl: string;
  amount: number;
  fee: number;
  total: number;
  expiredAt: string;
  qrString?: string;
  qrImageUrl?: string;
  uniqueCode?: number;
  isSandbox?: boolean;
  provider?: "sumopod" | "sennpayy";
};

function useCountdown(target: string | null) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!target) return;
    const tick = () =>
      setLeft(Math.max(0, Math.floor((new Date(target).getTime() - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [target]);
  return left;
}

export function TopupPanel({
  onPaid,
}: {
  onPaid: (receipt?: TopUpReceiptData) => void | Promise<void>;
}) {
  const create = useServerFn(createCreditTopup);
  const check = useServerFn(checkCreditTopup);
  const amountInputId = useId();

  const [selected, setSelected] = useState<number>(25_000);
  const [custom, setCustom] = useState("");
  const [creating, setCreating] = useState(false);
  const [checking, setChecking] = useState(false);
  const [topupId, setTopupId] = useState<string | null>(null);
  const [topupNumber, setTopupNumber] = useState<string | null>(null);
  const [qris, setQris] = useState<Qris | null>(null);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [qrImageFailed, setQrImageFailed] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  // Multi metode: "qris" atau id metode custom dari Pengaturan Website.
  const fetchMethods = useServerFn(listTopupMethods);
  const fetchPending = useServerFn(getPendingManualTopup);
  const createManual = useServerFn(createManualTopup);
  const [methodStatus, setMethodStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [qrisAvailable, setQrisAvailable] = useState(false);
  const [sennpayyAvailable, setSennpayyAvailable] = useState(false);
  const [customMethods, setCustomMethods] = useState<CustomPaymentMethod[]>([]);
  const [methodId, setMethodId] = useState<string>("qris");
  const [manual, setManual] = useState<ManualTopup | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([fetchMethods(), fetchPending()])
      .then(([methods, pending]) => {
        if (!active) return;
        const hasSennpayy = Boolean((methods as { sennpayy?: boolean }).sennpayy);
        setQrisAvailable(methods.qris);
        setSennpayyAvailable(hasSennpayy);
        setCustomMethods(methods.methods);
        setMethodId(
          hasSennpayy ? "sennpayy" : methods.qris ? "qris" : (methods.methods[0]?.id ?? "qris"),
        );
        if (pending.topup) setManual(pending.topup);
        setMethodStatus("ready");
      })
      .catch(() => {
        if (active) setMethodStatus("error");
      });
    return () => {
      active = false;
    };
  }, [fetchMethods, fetchPending, loadAttempt]);

  const secondsLeft = useCountdown(qris?.expiredAt ?? null);

  useEffect(() => {
    let active = true;
    setQrImage(null);
    setQrImageFailed(false);
    if (!qris?.qrString) return;
    void QRCode.toDataURL(qris.qrString, { width: 640, margin: 1, errorCorrectionLevel: "M" })
      .then((url) => {
        if (active) setQrImage(url);
      })
      .catch(() => {
        if (active) setQrImageFailed(true);
      });
    return () => {
      active = false;
    };
  }, [qris?.qrString]);

  const verify = useCallback(
    async (manual: boolean) => {
      if (!topupId) return;
      setChecking(true);
      const result = await check({ data: { topupId } }).catch(() => null);
      setChecking(false);
      if (!result) {
        if (manual) toast.error("Status pembayaran gagal dicek. Coba lagi.");
        return;
      }
      if (!result.ok) {
        if (manual) toast.error(result.error);
        return;
      }
      if (result.status === "paid") {
        const receiptSnapshot: TopUpReceiptData | undefined =
          topupNumber && qris
            ? {
                topupNumber,
                amount: Number(qris.amount ?? 0),
                provider: qris.provider ?? "sumopod",
                paidAt: new Date().toISOString(),
              }
            : undefined;
        toast.success("Isi saldo berhasil. Saldo kamu sudah bertambah.");
        setQris(null);
        setTopupId(null);
        setTopupNumber(null);
        await onPaid(receiptSnapshot);
      } else if (manual) {
        toast.info("Pembayaran belum terdeteksi. Coba lagi beberapa saat setelah membayar.");
      }
    },
    [check, onPaid, qris, topupId, topupNumber],
  );

  useEffect(() => {
    if (!qris || !topupId) return;
    const intervalMs = qris.provider === "sennpayy" ? 12_000 : 8_000;
    const id = setInterval(() => void verify(false), intervalMs);
    return () => clearInterval(id);
  }, [qris, topupId, verify]);

  async function start(amount: number) {
    if (creating || methodStatus !== "ready") return;
    setCreating(true);
    setFailed(null);
    try {
      if (methodId !== "qris" && methodId !== "sennpayy") {
        const result = await createManual({ data: { amount, methodId } });
        if (!result.ok) setFailed(result.error);
        else setManual(result.topup);
        return;
      }
      const result = await create({
        data: { amount, provider: methodId === "sennpayy" ? "sennpayy" : "sumopod" },
      });
      if (!result.ok) {
        setFailed(result.error);
        return;
      }
      setTopupId(result.topupId);
      setTopupNumber(result.topupNumber);
      setQris(result.qris);
      if (!result.qris) setFailed(result.error);
    } catch {
      setFailed("Gagal menyiapkan isi saldo. Periksa koneksi lalu coba lagi.");
    } finally {
      setCreating(false);
    }
  }

  const expired = qris ? Date.parse(qris.expiredAt) <= Date.now() : false;
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");
  const customValue = Number(custom.replace(/[^\d]/g, ""));
  const customValid = customValue >= MIN_AMOUNT && customValue <= MAX_AMOUNT;

  if (manual) {
    return (
      <ManualTopupInstructions
        topup={manual}
        onSubmitted={() =>
          setManual({ ...manual, proofSubmitted: true, proofSubmittedAt: new Date().toISOString() })
        }
        onNew={() => setManual(null)}
        onPaid={onPaid}
      />
    );
  }

  const noMethod = !qrisAvailable && !sennpayyAvailable && customMethods.length === 0;

  // Belum ada permintaan aktif: tampilkan pilihan nominal.
  if (!qris) {
    return (
      <div className="@container/topup min-w-0 space-y-4">
        <fieldset disabled={creating}>
          <legend className="text-sm font-semibold text-foreground">Metode pembayaran</legend>
          {methodStatus === "loading" ? (
            <p role="status" className="mt-2 text-xs text-muted-foreground">
              Memuat metode pembayaran…
            </p>
          ) : methodStatus === "error" ? (
            <div className="mt-2 space-y-2">
              <p role="alert" className="text-xs text-destructive">
                Metode pembayaran gagal dimuat.
              </p>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => {
                  setMethodStatus("loading");
                  setLoadAttempt((attempt) => attempt + 1);
                }}
              >
                Muat ulang metode pembayaran
              </Button>
            </div>
          ) : noMethod ? (
            <p className="mt-2 text-xs text-muted-foreground">
              Belum ada metode pembayaran yang tersedia.
            </p>
          ) : (
            <div className="mt-2 grid gap-2 @min-[14rem]/topup:grid-cols-2">
              {[
                ...(sennpayyAvailable
                  ? [
                      {
                        id: "sennpayy",
                        name: "QRIS SennPayy",
                        sub: "Otomatis, semua e-wallet & m-banking",
                      },
                    ]
                  : []),
                ...(qrisAvailable
                  ? [{ id: "qris", name: "QRIS", sub: "Otomatis, semua e-wallet & m-banking" }]
                  : []),
                ...customMethods.map((m) => ({
                  id: m.id,
                  name: m.name,
                  sub:
                    m.type === "bank"
                      ? "Transfer bank · verifikasi manual"
                      : "Transfer · verifikasi manual",
                })),
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={methodId === opt.id}
                  onClick={() => setMethodId(opt.id)}
                  className={`min-w-0 min-h-11 rounded-lg border px-3 py-2 text-left wrap-anywhere transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    methodId === opt.id
                      ? "border-primary bg-primary/5"
                      : "border-border bg-card hover:border-accent/50"
                  }`}
                >
                  <span className="block text-sm font-semibold">{opt.name}</span>
                  <span className="block text-xs text-muted-foreground">{opt.sub}</span>
                </button>
              ))}
            </div>
          )}
        </fieldset>

        <fieldset disabled={creating}>
          <legend className="text-sm font-semibold text-foreground">Pilih nominal</legend>
          <div className="mt-2 grid grid-cols-2 gap-2 @min-[28rem]/topup:grid-cols-4">
            {PRESETS.map((amount) => (
              <button
                key={amount}
                type="button"
                aria-pressed={selected === amount && !custom}
                onClick={() => {
                  setSelected(amount);
                  setCustom("");
                }}
                className={`min-h-11 min-w-0 rounded-lg border px-2 py-1.5 text-sm font-semibold tabular-nums wrap-anywhere transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                  selected === amount && !custom
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:border-accent/50 hover:bg-surface-selected"
                }`}
              >
                {formatRupiah(amount)}
              </button>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor={amountInputId} className="text-sm font-semibold text-foreground">
            Nominal lain
          </label>
          <div className="mt-1.5 flex items-center gap-2">
            <Input
              id={amountInputId}
              aria-describedby={`${amountInputId}-limits`}
              inputMode="numeric"
              placeholder="Contoh: 150000"
              value={custom}
              disabled={creating}
              onChange={(event) => setCustom(event.target.value)}
              className="min-h-11 tabular-nums"
            />
          </div>
          <p id={`${amountInputId}-limits`} className="mt-1 text-xs text-muted-foreground">
            Minimal {formatRupiah(MIN_AMOUNT)}, maksimal {formatRupiah(MAX_AMOUNT)}.
          </p>
        </div>

        {failed ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
          >
            {failed}
          </p>
        ) : null}

        <Button
          type="button"
          className="h-auto min-h-11 w-full whitespace-normal @min-[28rem]/topup:w-auto"
          disabled={
            methodStatus !== "ready" || noMethod || creating || (custom ? !customValid : false)
          }
          onClick={() => void start(custom ? customValue : selected)}
        >
          <Wallet className="mr-1.5 h-4 w-4" aria-hidden="true" />
          {creating
            ? "Menyiapkan…"
            : `Isi saldo ${formatRupiah(custom ? customValue || 0 : selected)}`}
        </Button>
      </div>
    );
  }

  // Ada permintaan aktif: tampilkan QRIS.
  const displayTopupQr = qrImage ?? (!qrImageFailed && qris.qrImageUrl ? qris.qrImageUrl : null);

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-col items-center gap-4 p-5">
          {!expired && displayTopupQr ? (
            <div className="w-full max-w-[18rem] rounded-xl border border-border bg-white p-3">
              <img
                src={displayTopupQr}
                alt="Kode QRIS isi saldo"
                className="h-auto w-full object-contain"
                width={288}
                height={288}
                onError={() => {
                  if (!qrImage) setQrImageFailed(true);
                }}
              />
            </div>
          ) : !expired && ((!qris.qrString && !qris.qrImageUrl) || qrImageFailed) ? (
            <div className="flex w-full max-w-60 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              <span>
                {qris.payUrl
                  ? "Selesaikan pembayaran melalui halaman checkout."
                  : "Gambar QRIS belum tersedia."}
              </span>
              {safeExternalHref(qris.payUrl) ? (
                <Button size="sm" asChild>
                  <a
                    href={safeExternalHref(qris.payUrl)!}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Buka halaman bayar
                  </a>
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={creating}
                  onClick={() => void start(qris.amount)}
                >
                  Buat ulang kode
                </Button>
              )}
            </div>
          ) : expired ? (
            <div className="flex w-full max-w-60 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              <span>Kode QRIS kedaluwarsa</span>
              <Button
                size="sm"
                variant="outline"
                disabled={creating}
                onClick={() => void start(Number(qris.amount || 25_000))}
              >
                Buat ulang QRIS
              </Button>
            </div>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              Menyiapkan gambar QRIS...
            </p>
          )}

          <div className="text-center">
            {qris.isSandbox ? (
              <span className="mb-1 inline-block rounded bg-warning/20 px-2 py-0.5 text-[11px] font-semibold text-warning-foreground dark:text-warning">
                Mode Sandbox
              </span>
            ) : null}
            <p className="text-2xl font-bold tabular-nums">
              {formatRupiah(Number(qris.total ?? 0))}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              Nominal {formatRupiah(Number(qris.amount ?? 0))}
              {qris.fee ? ` + biaya layanan ${formatRupiah(Number(qris.fee))}` : ""}
              {qris.uniqueCode ? ` + kode unik ${formatRupiah(Number(qris.uniqueCode))}` : ""}
            </p>
            {topupNumber ? (
              <p className="mt-1 text-xs text-muted-foreground">Nomor isi saldo {topupNumber}</p>
            ) : null}
            <p className={`mt-1 text-xs ${expired ? "text-destructive" : "text-muted-foreground"}`}>
              {expired ? "Buat ulang kode untuk melanjutkan" : `Berlaku ${mm}:${ss}`}
            </p>
          </div>

          {failed ? (
            <p role="alert" className="text-sm text-destructive">
              {failed}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" onClick={() => void verify(true)} disabled={checking || expired}>
              <ShieldCheck className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {checking ? "Mengecek…" : "Saya sudah bayar"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={creating}
              onClick={() => void start(Number(qris.amount || 25_000))}
            >
              <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Buat ulang QRIS
            </Button>
            {qris.qrString && !expired ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(qris.qrString!)
                    .then(() => toast.success("Kode QRIS disalin."))
                    .catch(() => toast.error("Gagal menyalin kode."));
                }}
              >
                <Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Salin kode QRIS
              </Button>
            ) : null}
            {!expired && safeExternalHref(qris.payUrl) ? (
              <Button size="sm" variant="ghost" asChild>
                <a
                  href={safeExternalHref(qris.payUrl)!}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Halaman pembayaran
                </a>
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <ol className="space-y-1 text-xs text-muted-foreground">
        <li>1. Simpan atau pindai kode QRIS di atas lewat e-wallet atau m-banking.</li>
        <li>2. Pastikan nominal sesuai, lalu selesaikan pembayaran.</li>
        <li>3. Saldo bertambah otomatis beberapa detik setelah pembayaran berhasil.</li>
      </ol>
    </div>
  );
}
