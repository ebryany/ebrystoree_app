import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
} from "@/components/icons/lucide-compat";
import {
  LandmarkIcon,
  QrCodeIcon,
  ShieldCheckIcon,
  WalletIcon,
} from "@/components/icons/ebry/src";
import QRCode from "qrcode";

import { Button } from "@/components/ui/button";
import { formatRupiah } from "@/lib/format";
import { cn, safeExternalHref } from "@/lib/utils";
import { checkCreditTopup, createCreditTopup } from "@/lib/credit-topup.functions";
import {
  createManualTopup,
  getPendingManualTopup,
  listTopupMethods,
} from "@/lib/topup-manual.functions";
import { ManualTopupInstructions, type ManualTopup } from "@/components/ebry/topup-manual";
import {
  QrisFrameStatusOverlay,
  useQrisAutoDetect,
  useQrisPaidSequence,
} from "@/components/ebry/qris-payment-transition";
import type { TopUpReceiptData } from "@/components/ebry/order-receipt-ticket";
import type { CustomPaymentMethod } from "@/lib/payment-methods";

const PRESETS = [
  { amount: 10_000, short: "10rb" },
  { amount: 25_000, short: "25rb" },
  { amount: 50_000, short: "50rb" },
  { amount: 100_000, short: "100rb" },
  { amount: 250_000, short: "250rb" },
  { amount: 500_000, short: "500rb" },
] as const;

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
  provider?: "shopeepay_qris" | "sumopod" | "sennpayy" | "digitalpedia";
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

function formatNumericInput(rawDigits: string): string {
  const digits = rawDigits.replace(/[^\d]/g, "").slice(0, 7);
  if (!digits) return "";
  return Number(digits).toLocaleString("id-ID");
}

export function TopupPanel({
  onPaid,
  onCancel,
  onAmountChange,
  cancelLabel = "Nanti saja",
}: {
  onPaid: (receipt?: TopUpReceiptData) => void | Promise<void>;
  /** Tombol sekunder pill penuh (dipakai saat tampil di Bottom Sheet agar senada dengan ritme dual-pill). */
  onCancel?: () => void;
  /** Sinkronisasi live nominal terpilih ke header saldo (opsional). */
  onAmountChange?: (amount: number) => void;
  cancelLabel?: string;
}) {
  const create = useServerFn(createCreditTopup);
  const check = useServerFn(checkCreditTopup);
  const amountInputId = useId();

  const [amountInput, setAmountInput] = useState<string>("25.000");
  const [creating, setCreating] = useState(false);
  const [checking, setChecking] = useState(false);
  const [topupId, setTopupId] = useState<string | null>(null);
  const [topupNumber, setTopupNumber] = useState<string | null>(null);
  const [qris, setQris] = useState<Qris | null>(null);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [qrImageFailed, setQrImageFailed] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const pendingReceiptRef = useRef<TopUpReceiptData | undefined>(undefined);

  const {
    phase: paidPhase,
    trigger: triggerPaidSequence,
    reset: resetPaidSequence,
  } = useQrisPaidSequence({
    onComplete: async () => {
      const receiptSnapshot = pendingReceiptRef.current;
      pendingReceiptRef.current = undefined;
      toast.success("Isi saldo berhasil. Saldo kamu sudah bertambah.");
      setQris(null);
      setTopupId(null);
      setTopupNumber(null);
      resetPaidSequence();
      await onPaid(receiptSnapshot);
    },
  });

  const handleTriggerTopupPaid = useCallback(() => {
    if (!pendingReceiptRef.current && topupNumber && qris) {
      pendingReceiptRef.current = {
        topupNumber,
        amount: Number(qris.amount ?? 0),
        provider: qris.provider ?? "sumopod",
        paidAt: new Date().toISOString(),
      };
    }
    triggerPaidSequence();
  }, [qris, topupNumber, triggerPaidSequence]);

  const fetchMethods = useServerFn(listTopupMethods);
  const fetchPending = useServerFn(getPendingManualTopup);
  const createManual = useServerFn(createManualTopup);
  const [methodStatus, setMethodStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [qrisAvailable, setQrisAvailable] = useState(false);
  const [sennpayyAvailable, setSennpayyAvailable] = useState(false);
  const [digitalpediaAvailable, setDigitalpediaAvailable] = useState(false);
  const [shopeepayQrisAvailable, setShopeepayQrisAvailable] = useState(false);
  const [shopeepayQrisMaxAmount, setShopeepayQrisMaxAmount] = useState(500_000);
  const [customMethods, setCustomMethods] = useState<CustomPaymentMethod[]>([]);
  const [methodId, setMethodId] = useState<string>("qris");
  const [manual, setManual] = useState<ManualTopup | null>(null);

  const activeAmount = Number(amountInput.replace(/[^\d]/g, "")) || 0;
  const amountValid = activeAmount >= MIN_AMOUNT && activeAmount <= MAX_AMOUNT;
  const amountTooLow = activeAmount > 0 && activeAmount < MIN_AMOUNT;
  const amountTooHigh = activeAmount > MAX_AMOUNT;

  useEffect(() => {
    onAmountChange?.(activeAmount);
  }, [activeAmount, onAmountChange]);

  useEffect(() => {
    let active = true;
    void Promise.all([fetchMethods(), fetchPending()])
      .then(([methods, pending]) => {
        if (!active) return;
        const hasSennpayy = Boolean((methods as { sennpayy?: boolean }).sennpayy);
        const hasDigitalpedia = Boolean((methods as { digitalpedia?: boolean }).digitalpedia);
        const hasShopeepayQris = Boolean(
          (methods as { shopeepayQris?: boolean }).shopeepayQris,
        );
        const maxSpq = Number(
          (methods as { shopeepayQrisMaxAmount?: number }).shopeepayQrisMaxAmount ?? 500_000,
        );
        setQrisAvailable(methods.qris);
        setSennpayyAvailable(hasSennpayy);
        setDigitalpediaAvailable(hasDigitalpedia);
        setShopeepayQrisAvailable(hasShopeepayQris);
        setShopeepayQrisMaxAmount(maxSpq);
        setCustomMethods(methods.methods);
        setMethodId(
          hasShopeepayQris
            ? "shopeepay_qris"
            : hasDigitalpedia
              ? "digitalpedia"
              : hasSennpayy
                ? "sennpayy"
                : methods.qris
                  ? "qris"
                  : (methods.methods[0]?.id ?? "qris"),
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
    async (manualCheck: boolean) => {
      if (!topupId || paidPhase !== "idle") return;
      setChecking(true);
      const result = await check({ data: { topupId } }).catch(() => null);
      setChecking(false);
      if (!result) {
        if (manualCheck) toast.error("Status pembayaran gagal dicek. Coba lagi.");
        return;
      }
      if (!result.ok) {
        if (manualCheck) toast.error(result.error);
        return;
      }
      if (result.status === "paid") {
        handleTriggerTopupPaid();
      } else if (manualCheck) {
        const cd = (result as { cooldownSecondsLeft?: number }).cooldownSecondsLeft;
        toast.info(
          cd
            ? `Pengecekan status DigitalPedia tersedia tiap 30 detik. Tunggu ${cd} detik lagi.`
            : "Pembayaran belum terdeteksi. Coba lagi beberapa saat setelah membayar.",
        );
      }
    },
    [check, handleTriggerTopupPaid, paidPhase, topupId],
  );

  useQrisAutoDetect({
    table: "credit_topups",
    recordId: topupId,
    enabled: Boolean(qris && topupId) && paidPhase === "idle",
    onCheckNow: () => void verify(false),
    onDetectedPaid: handleTriggerTopupPaid,
  });

  useEffect(() => {
    if (!qris || !topupId || paidPhase !== "idle") return;
    const intervalMs =
      qris.provider === "digitalpedia"
        ? 31_000
        : qris.provider === "sennpayy"
          ? 12_000
          : qris.provider === "shopeepay_qris"
            ? 10_000
            : 8_000;
    const id = setInterval(() => void verify(false), intervalMs);
    return () => clearInterval(id);
  }, [paidPhase, qris, topupId, verify]);

  async function start(amount: number) {
    if (creating || methodStatus !== "ready") return;
    setCreating(true);
    setFailed(null);
    try {
      if (
        methodId !== "qris" &&
        methodId !== "sennpayy" &&
        methodId !== "digitalpedia" &&
        methodId !== "shopeepay_qris"
      ) {
        const result = await createManual({ data: { amount, methodId } });
        if (!result.ok) setFailed(result.error);
        else setManual(result.topup);
        return;
      }
      const result = await create({
        data: {
          amount,
          provider:
            methodId === "shopeepay_qris"
              ? "shopeepay_qris"
              : methodId === "digitalpedia"
                ? "digitalpedia"
                : methodId === "sennpayy"
                  ? "sennpayy"
                  : "sumopod",
        },
      });
      if (!result.ok) {
        setFailed(result.error);
        return;
      }
      setTopupId(result.topupId);
      setTopupNumber(result.topupNumber);
      pendingReceiptRef.current = undefined;
      resetPaidSequence();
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

  const noMethod =
    !qrisAvailable &&
    !sennpayyAvailable &&
    !digitalpediaAvailable &&
    !shopeepayQrisAvailable &&
    customMethods.length === 0;

  // Susun daftar metode pembayaran 1-kolom standar marketplace (tanpa grid kartu ganjil)
  const methodOptions = [
    ...(shopeepayQrisAvailable
      ? [
          {
            id: "shopeepay_qris",
            name: "QRIS 0% Fee (ShopeePay)",
            sub: `Bebas biaya s.d. ${formatRupiah(shopeepayQrisMaxAmount)}`,
            badge: "Instan" as const,
            kind: "qris" as const,
          },
        ]
      : []),
    ...(digitalpediaAvailable
      ? [
          {
            id: "digitalpedia",
            name:
              sennpayyAvailable || shopeepayQrisAvailable
                ? "QRIS DigitalPedia"
                : "QRIS Otomatis",
            sub: "Semua e-wallet & m-banking",
            badge: "Instan" as const,
            kind: "qris" as const,
          },
        ]
      : []),
    ...(sennpayyAvailable
      ? [
          {
            id: "sennpayy",
            name:
              digitalpediaAvailable || shopeepayQrisAvailable
                ? "QRIS SennPayy"
                : "QRIS Otomatis",
            sub: "Semua e-wallet & m-banking",
            badge: "Instan" as const,
            kind: "qris" as const,
          },
        ]
      : []),
    ...(qrisAvailable
      ? [
          {
            id: "qris",
            name:
              sennpayyAvailable || digitalpediaAvailable || shopeepayQrisAvailable
                ? "QRIS Cadangan"
                : "QRIS Otomatis",
            sub: "Semua e-wallet & m-banking",
            badge: "Instan" as const,
            kind: "qris" as const,
          },
        ]
      : []),
    ...customMethods.map((m) => ({
      id: m.id,
      name: m.name,
      sub: m.type === "bank" ? "Transfer bank · verifikasi admin" : "Transfer e-wallet · verifikasi admin",
      badge: "Manual" as const,
      kind: m.type === "bank" ? ("bank" as const) : ("ewallet" as const),
    })),
  ];

  // Tahap 1: Pilih Nominal & Metode Pembayaran
  if (!qris) {
    return (
      <div className="@container/topup min-w-0 space-y-5">
        {/* Blok Nominal Hero + Choice-Card Preset (constant border-2 -> zero CLS) */}
        <fieldset disabled={creating} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <legend className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Nominal isi saldo
            </legend>
            <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
              Rp10rb - Rp1jt
            </span>
          </div>

          <label
            htmlFor={amountInputId}
            className={cn(
              "flex items-center gap-2 rounded-2xl border-2 bg-surface/60 px-4 py-3 transition-colors focus-within:border-[#3B6300] focus-within:bg-background dark:focus-within:border-[#C6F432]",
              amountTooLow || amountTooHigh ? "border-destructive/75" : "border-border/80",
            )}
          >
            <span className="font-display text-lg font-bold text-muted-foreground select-none">
              Rp
            </span>
            <input
              id={amountInputId}
              aria-describedby={`${amountInputId}-limits`}
              inputMode="numeric"
              autoComplete="off"
              placeholder="25.000"
              value={amountInput}
              disabled={creating}
              onChange={(event) => setAmountInput(formatNumericInput(event.target.value))}
              className="min-w-0 flex-1 bg-transparent font-display text-[25px] font-bold tracking-[-0.025em] tabular-nums text-foreground outline-none placeholder:text-muted-foreground/45"
            />
          </label>

          <div className="grid grid-cols-3 gap-2">
            {PRESETS.map((preset) => {
              const selected = activeAmount === preset.amount;
              return (
                <button
                  key={preset.amount}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setAmountInput(preset.amount.toLocaleString("id-ID"))}
                  className={cn(
                    "ios-press relative flex min-h-11 items-center justify-center gap-1.5 rounded-xl border-2 px-2 text-[13px] font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "border-[#3B6300] bg-[#C6F432]/28 text-[#0A0A0B] dark:border-[#C6F432] dark:bg-[#C6F432]/18 dark:text-[#C6F432]"
                      : "border-border/80 bg-card text-foreground hover:border-foreground/30 hover:bg-surface",
                  )}
                >
                  <span>Rp {preset.short}</span>
                </button>
              );
            })}
          </div>

          <p
            id={`${amountInputId}-limits`}
            className={cn(
              "text-center text-[11.5px] tabular-nums",
              amountTooLow || amountTooHigh ? "font-medium text-destructive" : "text-muted-foreground",
            )}
          >
            {amountTooLow
              ? `Nominal minimal ${formatRupiah(MIN_AMOUNT)}`
              : amountTooHigh
                ? `Nominal maksimal ${formatRupiah(MAX_AMOUNT)}`
                : `Minimal ${formatRupiah(MIN_AMOUNT)} · Maksimal ${formatRupiah(MAX_AMOUNT)}`}
          </p>
        </fieldset>

        {/* Daftar Metode Pembayaran 1-Kolom Standar Marketplace */}
        <fieldset disabled={creating} className="space-y-2.5">
          <legend className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Metode pembayaran
          </legend>

          {methodStatus === "loading" ? (
            <div role="status" className="space-y-2">
              {[0, 1].map((i) => (
                <div
                  key={i}
                  className="flex items-center gap-3 rounded-2xl border border-border/70 p-3.5"
                >
                  <span className="size-9 shrink-0 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
                  <div className="flex-1 space-y-1.5">
                    <span className="block h-3.5 w-2/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                    <span className="block h-3 w-3/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                  </div>
                </div>
              ))}
            </div>
          ) : methodStatus === "error" ? (
            <div className="space-y-2.5 rounded-2xl border border-destructive/30 bg-destructive/5 p-3.5">
              <p role="alert" className="text-xs text-destructive">
                Metode pembayaran gagal dimuat.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-10 rounded-full"
                onClick={() => {
                  setMethodStatus("loading");
                  setLoadAttempt((attempt) => attempt + 1);
                }}
              >
                Muat ulang metode
              </Button>
            </div>
          ) : noMethod ? (
            <p className="rounded-2xl border border-border/80 bg-surface/50 px-4 py-3 text-xs text-muted-foreground">
              Belum ada metode pembayaran yang aktif.
            </p>
          ) : (
            <div
              role="radiogroup"
              aria-label="Pilih metode isi saldo"
              className="space-y-2"
            >
              {methodOptions.map((opt) => {
                const selected = methodId === opt.id;
                const Icon =
                  opt.kind === "qris"
                    ? QrCodeIcon
                    : opt.kind === "bank"
                      ? LandmarkIcon
                      : WalletIcon;
                const isZeroFee = opt.id === "shopeepay_qris";
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setMethodId(opt.id)}
                    className={cn(
                      "flex min-h-[60px] w-full items-center gap-3 rounded-2xl border-2 px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "border-[#3B6300] bg-[#C6F432]/14 dark:border-[#C6F432] dark:bg-[#C6F432]/[0.08]"
                        : "border-border/80 bg-card hover:border-foreground/25 hover:bg-surface/50",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-10 shrink-0 place-items-center rounded-xl transition-colors",
                        selected
                          ? "bg-[#C6F432]/35 text-[#2E4D00] dark:bg-[#C6F432] dark:text-[#08090A]"
                          : "bg-surface text-foreground/80",
                      )}
                      aria-hidden="true"
                    >
                      <Icon className="size-[19px]" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-semibold text-foreground">
                          {opt.name}
                        </span>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                            isZeroFee
                              ? "bg-[#C6F432]/30 text-[#2E4D00] dark:bg-[#C6F432]/20 dark:text-[#C6F432]"
                              : opt.badge === "Instan"
                                ? "bg-foreground/[0.07] text-foreground dark:bg-white/10"
                                : "bg-muted text-muted-foreground",
                          )}
                        >
                          {isZeroFee ? "Biaya Rp0" : opt.badge}
                        </span>
                      </div>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {opt.sub}
                      </span>
                    </div>

                    <span
                      aria-hidden="true"
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-full border-2 transition-colors",
                        selected
                          ? "border-[#3B6300] bg-[#C6F432] text-[#08090A] dark:border-[#C6F432] dark:bg-[#C6F432] dark:text-[#08090A]"
                          : "border-border bg-background",
                      )}
                    >
                      {selected ? <Check className="size-3" strokeWidth={2.75} /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>

        {failed ? (
          <p
            role="alert"
            className="rounded-2xl border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-xs text-destructive"
          >
            {failed}
          </p>
        ) : null}

        {/* Aksi Utama Electric Lime (#C6F432) + Aksi Sekunder Bersih */}
        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            disabled={methodStatus !== "ready" || noMethod || creating || !amountValid}
            onClick={() => void start(activeAmount)}
            className="ios-press inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#C6F432] px-5 text-[14px] font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {creating ? (
              <>
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                <span>Menyiapkan tagihan...</span>
              </>
            ) : (
              <>
                <WalletIcon className="size-4" aria-hidden="true" />
                <span>
                  Isi saldo {activeAmount > 0 ? formatRupiah(activeAmount) : ""}
                </span>
              </>
            )}
          </button>

          {onCancel ? (
            <button
              type="button"
              disabled={creating}
              onClick={onCancel}
              className="ios-press inline-flex min-h-11 w-full items-center justify-center rounded-full border border-border bg-transparent px-5 text-[13.5px] font-semibold text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {cancelLabel}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  // Tahap 2: QRIS Aktif
  const displayTopupQr = qrImage ?? (!qrImageFailed && qris.qrImageUrl ? qris.qrImageUrl : null);

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-[22px] border border-border/80 bg-surface/40">
        <div className="flex flex-col items-center gap-4 p-5">
          {(!expired || paidPhase !== "idle") && (displayTopupQr || paidPhase !== "idle") ? (
            <div className="relative overflow-hidden mx-auto flex w-full max-w-[248px] items-center justify-center rounded-2xl border border-border/80 bg-white p-3">
              {displayTopupQr ? (
                <img
                  src={displayTopupQr}
                  alt="Kode QRIS isi saldo"
                  className={cn(
                    "block aspect-square h-auto w-full object-contain transition-[opacity,transform] duration-200",
                    paidPhase !== "idle" && "ebry-qris-img-exit",
                  )}
                  width={248}
                  height={248}
                  onError={() => {
                    if (!qrImage) setQrImageFailed(true);
                  }}
                />
              ) : (
                <div className="block aspect-square h-auto w-full" aria-hidden="true" />
              )}
              <QrisFrameStatusOverlay
                phase={paidPhase}
                confirmedTitle="Top-up Diterima"
                confirmedSubtitle="Menambahkan saldo Ebrystore..."
              />
            </div>
          ) : !expired && ((!qris.qrString && !qris.qrImageUrl) || qrImageFailed) ? (
            <div className="flex w-full max-w-60 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              <span>
                {qris.payUrl
                  ? "Selesaikan pembayaran melalui halaman checkout."
                  : "Gambar QRIS belum tersedia."}
              </span>
              {safeExternalHref(qris.payUrl) ? (
                <Button size="sm" asChild className="rounded-full">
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
                  className="rounded-full"
                  disabled={creating}
                  onClick={() => void start(qris.amount)}
                >
                  Buat ulang kode
                </Button>
              )}
            </div>
          ) : expired ? (
            <div className="flex w-full max-w-60 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              <span>Kode QRIS kedaluwarsa</span>
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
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
              <span className="mb-1 inline-block rounded-full bg-warning/20 px-2.5 py-0.5 text-[11px] font-semibold text-warning-foreground dark:text-warning">
                Mode Sandbox
              </span>
            ) : null}
            <p className="font-display text-2xl font-bold tabular-nums text-foreground">
              {formatRupiah(Number(qris.total ?? 0))}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              Nominal {formatRupiah(Number(qris.amount ?? 0))}
              {qris.fee ? ` + biaya layanan ${formatRupiah(Number(qris.fee))}` : ""}
              {qris.uniqueCode ? ` + kode unik ${formatRupiah(Number(qris.uniqueCode))}` : ""}
            </p>
            {topupNumber ? (
              <p className="mt-1 font-mono text-[11.5px] text-muted-foreground">{topupNumber}</p>
            ) : null}
            <p
              className={cn(
                "mt-1 text-xs font-medium tabular-nums",
                expired ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {expired ? "Buat ulang kode untuk melanjutkan" : `Berlaku ${mm}:${ss}`}
            </p>
          </div>

          {failed ? (
            <p role="alert" className="text-sm text-destructive">
              {failed}
            </p>
          ) : null}

          <div className="w-full space-y-2">
            <button
              type="button"
              onClick={() => void verify(true)}
              disabled={checking || expired}
              className="ios-press inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] disabled:opacity-50"
            >
              <ShieldCheckIcon className="size-4" aria-hidden="true" />
              <span>{checking ? "Mengecek..." : "Saya sudah bayar"}</span>
            </button>

            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                disabled={creating}
                onClick={() => void start(Number(qris.amount || 25_000))}
                className="ios-press inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border/80 bg-card px-3.5 text-xs font-medium text-foreground hover:bg-surface"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                <span>Buat ulang QRIS</span>
              </button>
              {qris.qrString && !expired ? (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(qris.qrString!)
                      .then(() => toast.success("Kode QRIS disalin."))
                      .catch(() => toast.error("Gagal menyalin kode."));
                  }}
                  className="ios-press inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border/80 bg-card px-3.5 text-xs font-medium text-foreground hover:bg-surface"
                >
                  <Copy className="size-3.5" aria-hidden="true" />
                  <span>Salin QRIS</span>
                </button>
              ) : null}
              {!expired && safeExternalHref(qris.payUrl) ? (
                <a
                  href={safeExternalHref(qris.payUrl)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ios-press inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border/80 bg-card px-3.5 text-xs font-medium text-foreground hover:bg-surface"
                >
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  <span>Halaman bayar</span>
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          setQris(null);
          setTopupId(null);
          setTopupNumber(null);
        }}
        className="ios-press inline-flex min-h-10 w-full items-center justify-center rounded-full border border-foreground/15 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
      >
        Ubah nominal atau metode
      </button>
    </div>
  );
}
