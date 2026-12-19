import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import QRCode from "qrcode";
import { toast } from "sonner";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Download,
  Loader2,
  RefreshCw,
  SendHorizontal,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from "@/components/icons/lucide-compat";

import { supabase } from "@/integrations/supabase/client";
import {
  checkCreditTopup,
  createCreditTopup,
  type CreditTopupQris,
} from "@/lib/credit-topup.functions";
import { formatRupiah } from "@/lib/format";
import type { CustomPaymentMethod } from "@/lib/payment-methods";
import {
  createManualTopup,
  getManualTopupStatus,
  getPendingManualTopup,
  listTopupMethods,
  prepareTopupProofUpload,
  submitTopupProof,
} from "@/lib/topup-manual.functions";
import { cn, safeExternalHref } from "@/lib/utils";
import {
  QrisFrameStatusOverlay,
  useQrisAutoDetect,
  useQrisPaidSequence,
} from "@/components/ebry/qris-payment-transition";
import { EbryAppBadge, OperatorBadge, QrisBrandBadge } from "./ppob-icons";
import { PpobCopyButton, PpobSlidingRupiah } from "./ppob-motion";

const MIN_AMOUNT = 10_000;
const MAX_AMOUNT = 1_000_000;
const ACCEPT_MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;

const PRESETS = [
  { amount: 10_000, label: "10.000", tag: "Mulai cepat" },
  { amount: 25_000, label: "25.000", tag: "Populer" },
  { amount: 50_000, label: "50.000", tag: "Pulsa & Data" },
  { amount: 100_000, label: "100.000", tag: "Token PLN" },
  { amount: 250_000, label: "250.000", tag: "Hemat waktu" },
  { amount: 500_000, label: "500.000", tag: "Reseller" },
] as const;

type ManualTopup = {
  id: string;
  topupNumber: string;
  amount: number;
  expiresAt: string;
  method: CustomPaymentMethod;
  proofSubmitted: boolean;
  proofSubmittedAt?: string | null;
};

type TopupReceipt = {
  topupNumber: string;
  amount: number;
  providerLabel: string;
  paidAt: string;
};

function formatNumericInput(raw: string): string {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return "";
  return Number(digits).toLocaleString("id-ID");
}

function useCountdown(expiresAt: string | null): number {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!expiresAt) {
      setLeft(0);
      return;
    }
    const tick = () => setLeft(Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [expiresAt]);
  return left;
}

function formatDeadline(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function providerDisplayName(provider?: string): string {
  if (provider === "shopeepay_qris") return "ShopeePay QRIS (0% Fee)";
  if (provider === "digitalpedia") return "QRIS DigitalPedia";
  if (provider === "sennpayy") return "QRIS SennPayy";
  if (provider === "manual") return "Transfer Manual";
  return "QRIS Otomatis";
}

interface PpobTopupSheetProps {
  open: boolean;
  balance: number;
  onOpenChange: (open: boolean) => void;
  onPaid: () => void | Promise<void>;
}

/**
 * Sheet Isi Saldo eksklusif TerasPPOB (100% dark fintech, identik DNA GoPay).
 * Menggunakan native `<dialog>` dengan light-dismiss fallback, reuse penuh server functions
 * top-up Ebrystore, dan langsung menampilkan QRIS / Transfer Manual / Struk Lunas di dalam sheet.
 */
export function PpobTopupSheet({ open, balance, onOpenChange, onPaid }: PpobTopupSheetProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const amountInputId = useId();

  const fetchMethods = useServerFn(listTopupMethods);
  const fetchPending = useServerFn(getPendingManualTopup);
  const createQris = useServerFn(createCreditTopup);
  const checkQris = useServerFn(checkCreditTopup);
  const createManual = useServerFn(createManualTopup);
  const checkManual = useServerFn(getManualTopupStatus);
  const prepareProof = useServerFn(prepareTopupProofUpload);
  const submitProof = useServerFn(submitTopupProof);

  const [amountInput, setAmountInput] = useState("25.000");
  const [methodStatus, setMethodStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [qrisAvailable, setQrisAvailable] = useState(false);
  const [sennpayyAvailable, setSennpayyAvailable] = useState(false);
  const [digitalpediaAvailable, setDigitalpediaAvailable] = useState(false);
  const [shopeepayQrisAvailable, setShopeepayQrisAvailable] = useState(false);
  const [shopeepayQrisMaxAmount, setShopeepayQrisMaxAmount] = useState(500_000);
  const [customMethods, setCustomMethods] = useState<CustomPaymentMethod[]>([]);
  const [methodId, setMethodId] = useState<string>("qris");

  const [creating, setCreating] = useState(false);
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const [topupId, setTopupId] = useState<string | null>(null);
  const [topupNumber, setTopupNumber] = useState<string | null>(null);
  const [qris, setQris] = useState<CreditTopupQris | null>(null);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [remoteQrFailed, setRemoteQrFailed] = useState(false);

  const [manual, setManual] = useState<ManualTopup | null>(null);
  const [manualPhase, setManualPhase] = useState<"review" | "paid" | "rejected" | "expired">("review");
  const [manualNote, setManualNote] = useState<string | null>(null);
  const [senderName, setSenderName] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [uploadingProof, setUploadingProof] = useState(false);

  const [receipt, setReceipt] = useState<TopupReceipt | null>(null);

  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Light-dismiss fallback untuk browser tanpa dukungan `closedby="any"`.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && !creating && !uploadingProof) dialog.close();
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, [creating, uploadingProof]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setMethodStatus("loading");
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
        setMethodId((prev) => {
          if (
            (prev === "shopeepay_qris" && hasShopeepayQris) ||
            (prev === "digitalpedia" && hasDigitalpedia) ||
            (prev === "sennpayy" && hasSennpayy) ||
            (prev === "qris" && methods.qris) ||
            methods.methods.some((m) => m.id === prev)
          ) {
            return prev;
          }
          return hasShopeepayQris
            ? "shopeepay_qris"
            : hasDigitalpedia
              ? "digitalpedia"
              : hasSennpayy
                ? "sennpayy"
                : methods.qris
                  ? "qris"
                  : (methods.methods[0]?.id ?? "qris");
        });
        if (pending.topup && !qris && !receipt) {
          setManual(pending.topup as ManualTopup);
        }
        setMethodStatus("ready");
      })
      .catch(() => {
        if (active) setMethodStatus("error");
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loadAttempt]);

  const secondsLeft = useCountdown(qris?.expiredAt ?? null);
  const expired = qris ? Date.parse(qris.expiredAt) <= Date.now() : false;
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");

  useEffect(() => {
    let active = true;
    setQrImage(null);
    setRemoteQrFailed(false);
    if (!qris?.qrString) return;
    void QRCode.toDataURL(qris.qrString, { width: 640, margin: 2, errorCorrectionLevel: "M" })
      .then((url) => {
        if (active) setQrImage(url);
      })
      .catch(() => {
        if (active) setQrImage(null);
      });
    return () => {
      active = false;
    };
  }, [qris?.qrString]);

  const pendingReceiptRef = useRef<TopupReceipt | null>(null);

  const {
    phase: paidPhase,
    trigger: triggerPaidSequence,
    reset: resetPaidSequence,
  } = useQrisPaidSequence({
    onComplete: async () => {
      const paidSnapshot = pendingReceiptRef.current;
      pendingReceiptRef.current = null;
      if (paidSnapshot) setReceipt(paidSnapshot);
      setQris(null);
      setTopupId(null);
      setTopupNumber(null);
      resetPaidSequence();
      toast.success("Isi saldo berhasil. Saldo kamu sudah bertambah.");
      await onPaidRef.current();
    },
  });

  const handleTriggerQrisTopupPaid = useCallback(() => {
    if (!pendingReceiptRef.current) {
      pendingReceiptRef.current = {
        topupNumber: topupNumber ?? "TOPUP",
        amount: Number(qris?.amount ?? 0),
        providerLabel: providerDisplayName(qris?.provider),
        paidAt: new Date().toISOString(),
      };
    }
    triggerPaidSequence();
  }, [qris, topupNumber, triggerPaidSequence]);

  const verifyQris = useCallback(
    async (manualCheck: boolean) => {
      if (!topupId || paidPhase !== "idle") return;
      setChecking(true);
      const res = await checkQris({ data: { topupId } }).catch(() => null);
      setChecking(false);
      if (!res) {
        if (manualCheck) toast.error("Status pembayaran gagal dicek. Coba lagi.");
        return;
      }
      if (!res.ok) {
        if (manualCheck) toast.error(res.error);
        return;
      }
      if (res.status === "paid") {
        handleTriggerQrisTopupPaid();
      } else if (manualCheck) {
        const cd = (res as { cooldownSecondsLeft?: number }).cooldownSecondsLeft;
        toast.info(
          cd
            ? `Pengecekan status DigitalPedia tersedia tiap 30 detik. Tunggu ${cd} detik lagi.`
            : "Pembayaran belum terdeteksi. Coba lagi beberapa saat setelah membayar.",
        );
      }
    },
    [checkQris, handleTriggerQrisTopupPaid, paidPhase, topupId],
  );

  useQrisAutoDetect({
    table: "credit_topups",
    recordId: topupId,
    enabled: Boolean(open && qris && topupId && paidPhase === "idle"),
    onCheckNow: () => void verifyQris(false),
    onDetectedPaid: handleTriggerQrisTopupPaid,
  });

  useEffect(() => {
    if (!open || !qris || !topupId || paidPhase !== "idle") return;
    const intervalMs =
      qris.provider === "digitalpedia"
        ? 31_000
        : qris.provider === "sennpayy"
          ? 12_000
          : qris.provider === "shopeepay_qris"
            ? 10_000
            : 8_000;
    const id = window.setInterval(() => void verifyQris(false), intervalMs);
    return () => window.clearInterval(id);
  }, [open, paidPhase, qris, topupId, verifyQris]);

  const pollManualStatus = useCallback(async () => {
    if (!manual?.proofSubmitted) return;
    setChecking(true);
    const res: any = await checkManual({ data: { topupId: manual.id } }).catch(() => null);
    setChecking(false);
    if (!res?.ok) return;
    if (res.status === "paid") {
      setManualPhase("paid");
      setReceipt({
        topupNumber: manual.topupNumber,
        amount: manual.amount,
        providerLabel: manual.method.name,
        paidAt: new Date().toISOString(),
      });
      setManual(null);
      await onPaidRef.current();
    } else if (res.status === "cancelled" || res.status === "failed") {
      setManualPhase("rejected");
      setManualNote(typeof res.reviewNote === "string" ? res.reviewNote : null);
    } else if (res.status === "expired") {
      setManualPhase("expired");
    }
  }, [checkManual, manual]);

  useEffect(() => {
    if (!open || !manual?.proofSubmitted || manualPhase !== "review") return;
    void pollManualStatus();
    const id = window.setInterval(() => void pollManualStatus(), 15_000);
    return () => window.clearInterval(id);
  }, [open, manual?.proofSubmitted, manualPhase, pollManualStatus]);

  const activeAmount = Number(amountInput.replace(/[^\d]/g, "")) || 0;
  const amountValid = activeAmount >= MIN_AMOUNT && activeAmount <= MAX_AMOUNT;
  const amountTooLow = activeAmount > 0 && activeAmount < MIN_AMOUNT;
  const amountTooHigh = activeAmount > MAX_AMOUNT;

  const methodOptions = [
    ...(shopeepayQrisAvailable
      ? [
          {
            id: "shopeepay_qris",
            name: "QRIS 0% Fee (ShopeePay)",
            sub: `Bebas biaya s.d. ${formatRupiah(shopeepayQrisMaxAmount)}`,
            badge: "Instan",
            kind: "qris" as const,
          },
        ]
      : []),
    ...(digitalpediaAvailable
      ? [
          {
            id: "digitalpedia",
            name: sennpayyAvailable || shopeepayQrisAvailable ? "QRIS DigitalPedia" : "QRIS Otomatis",
            sub: "Semua e-wallet & m-banking",
            badge: "Instan",
            kind: "qris" as const,
          },
        ]
      : []),
    ...(sennpayyAvailable
      ? [
          {
            id: "sennpayy",
            name: digitalpediaAvailable || shopeepayQrisAvailable ? "QRIS SennPayy" : "QRIS Otomatis",
            sub: "Semua e-wallet & m-banking",
            badge: "Instan",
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
            badge: "Instan",
            kind: "qris" as const,
          },
        ]
      : []),
    ...customMethods.map((m) => ({
      id: m.id,
      name: m.name,
      sub: m.type === "bank" ? "Transfer bank · verifikasi admin" : "Transfer e-wallet · verifikasi admin",
      badge: "Manual",
      kind: "manual" as const,
    })),
  ];

  async function startTopup() {
    if (!amountValid || creating || methodStatus !== "ready") return;
    setCreating(true);
    setFailed(null);
    try {
      if (
        methodId !== "qris" &&
        methodId !== "sennpayy" &&
        methodId !== "digitalpedia" &&
        methodId !== "shopeepay_qris"
      ) {
        const res = await createManual({ data: { amount: activeAmount, methodId } });
        if (!res.ok) setFailed(res.error);
        else {
          setManualPhase("review");
          setManualNote(null);
          setManual(res.topup as ManualTopup);
        }
        return;
      }
      const res = await createQris({
        data: {
          amount: activeAmount,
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
      if (!res.ok) {
        setFailed(res.error);
        return;
      }
      setTopupId(res.topupId);
      setTopupNumber(res.topupNumber);
      pendingReceiptRef.current = null;
      resetPaidSequence();
      setQris(res.qris);
      if (!res.qris) setFailed(res.error ?? "Kode QRIS gagal dibuat. Coba lagi.");
    } catch {
      setFailed("Gagal menyiapkan isi saldo. Periksa koneksi lalu coba lagi.");
    } finally {
      setCreating(false);
    }
  }

  async function handleUploadManualProof() {
    if (!manual) return;
    if (!proofFile) {
      toast.error("Pilih berkas bukti transfer terlebih dahulu.");
      return;
    }
    if (!ACCEPT_MIME.includes(proofFile.type as (typeof ACCEPT_MIME)[number])) {
      toast.error("Format bukti harus JPG, PNG, WEBP, atau PDF.");
      return;
    }
    if (proofFile.size > 5 * 1024 * 1024) {
      toast.error("Ukuran berkas bukti maksimal 5 MB.");
      return;
    }
    if (senderName.trim().length < 2) {
      toast.error("Isi nama pengirim sesuai rekening.");
      return;
    }
    setUploadingProof(true);
    try {
      const prep: any = await prepareProof({
        data: { topupId: manual.id, mimeType: proofFile.type as any, sizeBytes: proofFile.size },
      });
      if (!prep.ok) throw new Error(prep.error);
      const uploaded = await supabase.storage
        .from("payment-proofs")
        .uploadToSignedUrl(prep.path, prep.token, proofFile, { contentType: proofFile.type });
      if (uploaded.error) throw new Error("Unggah bukti gagal. Coba lagi.");
      const res: any = await submitProof({
        data: { topupId: manual.id, filePath: prep.path, senderName: senderName.trim() },
      });
      if (!res.ok) throw new Error(res.error);
      toast.success("Bukti terkirim. Saldo masuk setelah diverifikasi admin.");
      setManual({ ...manual, proofSubmitted: true, proofSubmittedAt: new Date().toISOString() });
      setManualPhase("review");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Bukti gagal dikirim.");
    } finally {
      setUploadingProof(false);
    }
  }

  const qrDisplaySrc = qrImage ?? (!remoteQrFailed ? safeExternalHref(qris?.qrImageUrl) : null);

  function handleDownloadQr() {
    if (!qrDisplaySrc) return;
    const link = document.createElement("a");
    link.href = qrDisplaySrc;
    link.download = `QRIS-Topup-${topupNumber ?? "TerasPPOB"}.png`;
    link.click();
  }

  function resetToForm() {
    setQris(null);
    setTopupId(null);
    setTopupNumber(null);
    setManual(null);
    setReceipt(null);
    setFailed(null);
  }

  const headerTitle = receipt
    ? "Isi Saldo Berhasil"
    : qris
      ? "Bayar QRIS"
      : manual
        ? "Transfer Manual"
        : "Isi Saldo";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onCancel={(e) => {
        if (creating || uploadingProof) e.preventDefault();
      }}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        if (receipt) setReceipt(null);
        onOpenChange(false);
      }}
      className="teras-sheet-dialog fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-[var(--ppob-bg)] p-0 text-[var(--ppob-text)] sm:m-auto sm:h-fit sm:max-h-[92dvh] sm:w-[min(100dvw-2rem,29.5rem)] sm:rounded-[28px] sm:border sm:border-[var(--ppob-line)] sm:shadow-[var(--ppob-shadow-shell)]"
    >
      <div className="relative flex h-full flex-col sm:h-auto sm:max-h-[92dvh]">
        {/* Header Bar Premium ber-Logo Aplikasi */}
        <header className="shrink-0 border-b border-[var(--ppob-line)] bg-[var(--ppob-panel)] px-4 pb-3 pt-[max(0.65rem,env(safe-area-inset-top))] sm:rounded-t-[28px] sm:pt-3.5">
          <div
            aria-hidden="true"
            className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-[var(--ppob-line-strong)] sm:hidden"
          />
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              {qris || manual ? (
                <button
                  type="button"
                  onClick={resetToForm}
                  disabled={creating || uploadingProof}
                  aria-label="Kembali pilih nominal"
                  className="grid size-9 shrink-0 place-items-center rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-field)] text-[var(--ppob-text)] transition-colors hover:bg-[var(--ppob-hover-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
                >
                  <ChevronLeft className="size-4.5" aria-hidden="true" />
                </button>
              ) : (
                <EbryAppBadge size={34} />
              )}
              <div className="min-w-0">
                <h1
                  id={titleId}
                  className="truncate font-display text-[17px] font-bold leading-tight tracking-tight text-[var(--ppob-text)]"
                >
                  {headerTitle}
                </h1>
                <p className="truncate text-[11.5px] font-medium text-[var(--ppob-muted)]">
                  {receipt
                    ? "Saldo langsung tersedia"
                    : qris
                      ? "Scan QRIS otomatis 24 jam"
                      : manual
                        ? "Transfer & unggah bukti"
                        : "Bebas biaya admin Ebrystore"}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              disabled={creating || uploadingProof}
              aria-label="Tutup Isi Saldo"
              className="grid size-9 shrink-0 place-items-center rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-field)] text-[var(--ppob-text)] transition-colors hover:bg-[var(--ppob-hover-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Scrollable Content */}
        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-4 py-4">
          {receipt ? (
            /* FASE 3: Struk Top Up Berhasil */
            <div className="space-y-4">
              <div className="ppob-surface-panel rounded-[22px] p-5 text-center">
                <span className="mx-auto grid size-14 place-items-center rounded-full bg-[#C6F432] text-[#08090A] ring-4 ring-[#C6F432]/20">
                  <CheckCircle2 className="size-7" aria-hidden="true" />
                </span>
                <p className="mt-3 text-xs font-bold uppercase tracking-wider text-[var(--ppob-go-text)]">
                  Saldo Berhasil Bertambah
                </p>
                <p className="mt-1 font-display text-3xl font-bold tabular-nums text-[var(--ppob-text)]">
                  +Rp <PpobSlidingRupiah value={receipt.amount} />
                </p>
                <p className="mt-1.5 text-xs text-[var(--ppob-muted)]">
                  Saldo Ebrystore kamu kini {formatRupiah(balance)}
                </p>

                <dl className="mt-5 space-y-2 border-t border-dashed border-[var(--ppob-line-strong)] pt-4 text-left text-[13px]">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--ppob-muted)]">Nomor isi saldo</dt>
                    <dd className="font-mono text-xs font-semibold">{receipt.topupNumber}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--ppob-muted)]">Metode</dt>
                    <dd className="font-semibold">{receipt.providerLabel}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--ppob-muted)]">Waktu</dt>
                    <dd className="font-medium">{formatDeadline(receipt.paidAt)}</dd>
                  </div>
                </dl>
              </div>
            </div>
          ) : qris ? (
            /* FASE 2A: QRIS Aktif */
            <div className="space-y-3.5">
              <div className="ppob-surface-panel rounded-[22px] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs text-[var(--ppob-muted)]">Total bayar</p>
                    <p className="font-display text-2xl font-bold tabular-nums text-[var(--ppob-text)]">
                      {formatRupiah(qris.total || qris.amount)}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-bold tabular-nums",
                      expired
                        ? "border-[var(--ppob-danger)]/40 bg-[var(--ppob-danger-soft)] text-[var(--ppob-danger)]"
                        : "border-[var(--ppob-select)]/40 bg-[var(--ppob-green-tint)] text-[var(--ppob-go-text)]",
                    )}
                  >
                    <Clock className="size-3.5" aria-hidden="true" />
                    {expired ? "Kedaluwarsa" : `${mm}:${ss}`}
                  </span>
                </div>

                {/* Bingkai QR putih kontras penuh dengan logo QRIS resmi */}
                <div className="mt-4 flex flex-col items-center rounded-2xl border border-[var(--ppob-line)] bg-white p-4 text-[#111827]">
                  <div className="mb-2 flex items-center gap-2">
                    <QrisBrandBadge size={24} />
                    <span className="font-display text-xs font-extrabold tracking-wide text-[#111418]">
                      QRIS NASIONAL
                    </span>
                  </div>
                  <div className="relative flex size-[220px] items-center justify-center overflow-hidden rounded-xl bg-white sm:size-[240px]">
                    {qrDisplaySrc ? (
                      <img
                        src={qrDisplaySrc}
                        alt={`Kode QRIS isi saldo ${formatRupiah(qris.total || qris.amount)}`}
                        onError={() => setRemoteQrFailed(true)}
                        className={cn(
                          "size-[220px] object-contain transition-[opacity,transform] duration-200 sm:size-[240px]",
                          paidPhase !== "idle" && "ebry-qris-img-exit",
                        )}
                      />
                    ) : paidPhase === "idle" ? (
                      <div className="grid size-[220px] place-items-center text-center text-xs text-[#4B5563]">
                        <Loader2 className="size-6 animate-spin" aria-hidden="true" />
                        <span className="mt-2">Menyiapkan kode QRIS...</span>
                      </div>
                    ) : null}
                    <QrisFrameStatusOverlay
                      phase={paidPhase}
                      confirmedTitle="Top-up Diterima"
                      confirmedSubtitle="Saldo masuk ke akun kamu..."
                    />
                  </div>
                  <p className="mt-2 text-[11px] font-semibold text-[#374151]">
                    {paidPhase === "idle"
                      ? "Pindai dengan GoPay, DANA, OVO, ShopeePay, atau m-Banking"
                      : "Pembayaran terdeteksi otomatis"}
                  </p>
                </div>

                <dl className="mt-4 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--ppob-muted)]">Saldo diterima</dt>
                    <dd className="font-semibold tabular-nums text-[var(--ppob-go-text)]">
                      {formatRupiah(qris.amount)}
                    </dd>
                  </div>
                  {qris.fee > 0 ? (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[var(--ppob-muted)]">Biaya layanan gateway</dt>
                      <dd className="font-medium tabular-nums">{formatRupiah(qris.fee)}</dd>
                    </div>
                  ) : null}
                  {qris.uniqueCode ? (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[var(--ppob-muted)]">Kode unik</dt>
                      <dd className="font-mono font-semibold">+{qris.uniqueCode}</dd>
                    </div>
                  ) : null}
                  {topupNumber ? (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[var(--ppob-muted)]">Referensi</dt>
                      <dd className="font-mono text-[11px]">{topupNumber}</dd>
                    </div>
                  ) : null}
                </dl>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={checking}
                    onClick={() => void verifyQris(true)}
                    className="ppob-cta-btn inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-bold text-[var(--ppob-go-ink)] transition-transform active:scale-[0.98] disabled:opacity-55"
                  >
                    <RefreshCw className={cn("size-3.5", checking && "animate-spin")} aria-hidden="true" />
                    {checking ? "Mengecek..." : "Cek status"}
                  </button>
                  {qrDisplaySrc ? (
                    <button
                      type="button"
                      onClick={handleDownloadQr}
                      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-[var(--ppob-line-strong)] bg-[var(--ppob-panel)] px-3 text-xs font-semibold text-[var(--ppob-text)] transition-colors hover:bg-[var(--ppob-hover)]"
                    >
                      <Download className="size-3.5" aria-hidden="true" />
                      Simpan QR
                    </button>
                  ) : null}
                </div>
              </div>
              <p className="text-center text-xs text-[var(--ppob-muted)]">
                Status diperiksa otomatis. Jangan tutup jendela ini hingga saldo terkonfirmasi.
              </p>
            </div>
          ) : manual ? (
            /* FASE 2B: Transfer Manual */
            <div className="space-y-3.5">
              {manual.proofSubmitted ? (
                <div className="ppob-surface-panel rounded-[22px] p-4 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-[var(--ppob-muted)]">Nominal isi saldo</p>
                      <p className="mt-0.5 font-display text-2xl font-bold tabular-nums">
                        {formatRupiah(manual.amount)}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold",
                        manualPhase === "rejected" || manualPhase === "expired"
                          ? "border-[var(--ppob-danger)]/50 text-[var(--ppob-danger)]"
                          : "border-[var(--ppob-deal)]/50 text-[var(--ppob-deal)]",
                      )}
                    >
                      {manualPhase === "rejected" || manualPhase === "expired" ? (
                        <XCircle className="size-3.5" aria-hidden="true" />
                      ) : (
                        <Clock className="size-3.5" aria-hidden="true" />
                      )}
                      {manualPhase === "rejected"
                        ? "Ditolak"
                        : manualPhase === "expired"
                          ? "Kedaluwarsa"
                          : "Diverifikasi"}
                    </span>
                  </div>

                  <div role="status" className="rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] p-3.5">
                    <p className="text-sm font-bold">
                      {manualPhase === "rejected"
                        ? "Isi saldo ditolak"
                        : manualPhase === "expired"
                          ? "Isi saldo kedaluwarsa"
                          : "Menunggu verifikasi admin"}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--ppob-muted)]">
                      {manualPhase === "rejected"
                        ? manualNote
                          ? `Alasan: ${manualNote}`
                          : "Bukti transfer tidak dapat diverifikasi."
                        : manualPhase === "expired"
                          ? "Batas waktu verifikasi terlewati. Buat permintaan isi saldo baru."
                          : "Admin sedang memeriksa bukti transfer kamu. Status diperbarui otomatis."}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {manualPhase === "review" ? (
                      <button
                        type="button"
                        disabled={checking}
                        onClick={() => void pollManualStatus()}
                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[var(--ppob-line-strong)] bg-[var(--ppob-card)] px-3 text-xs font-semibold"
                      >
                        <RefreshCw className={cn("size-3.5", checking && "animate-spin")} aria-hidden="true" />
                        Cek status
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={resetToForm}
                      className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3 text-xs font-semibold text-[var(--ppob-muted)] hover:text-[var(--ppob-text)]"
                    >
                      Isi saldo baru
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div className="ppob-surface-panel rounded-[22px] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs text-[var(--ppob-muted)]">Transfer tepat sebesar</p>
                        <p className="font-display text-2xl font-bold tabular-nums text-[var(--ppob-go-text)]">
                          {formatRupiah(manual.amount)}
                        </p>
                      </div>
                      <PpobCopyButton value={String(manual.amount)} label="Salin" />
                    </div>

                    <div className="rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] p-3.5">
                      <p className="text-xs font-semibold text-[var(--ppob-muted)]">{manual.method.name}</p>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <p className="font-mono text-lg font-bold tracking-wide tabular-nums">
                          {manual.method.account_number}
                        </p>
                        <PpobCopyButton
                          value={manual.method.account_number.replace(/\s+/g, "")}
                          label="Salin"
                        />
                      </div>
                      <p className="mt-1 text-xs text-[var(--ppob-muted)]">
                        a.n. <span className="font-semibold text-[var(--ppob-text)]">{manual.method.account_holder}</span>
                      </p>
                    </div>

                    <p className="text-xs text-[var(--ppob-muted)]">
                      Bayar sebelum <strong className="text-[var(--ppob-text)]">{formatDeadline(manual.expiresAt)}</strong> · Ref{" "}
                      <span className="font-mono">{manual.topupNumber}</span>
                    </p>
                  </div>

                  <div className="ppob-surface-panel rounded-[22px] p-4 space-y-3">
                    <p className="text-sm font-bold">Unggah bukti transfer</p>
                    <div>
                      <label htmlFor="ppob-manual-sender" className="block text-xs text-[var(--ppob-muted)]">
                        Nama pengirim
                      </label>
                      <input
                        id="ppob-manual-sender"
                        type="text"
                        maxLength={100}
                        value={senderName}
                        onChange={(e) => setSenderName(e.target.value)}
                        placeholder="Sesuai nama di mutasi rekening"
                        className="mt-1 h-11 w-full rounded-xl border border-[var(--ppob-line-strong)] bg-[var(--ppob-field)] px-3.5 text-sm text-[var(--ppob-text)] outline-none placeholder:text-[var(--ppob-muted)]/60 focus:border-[var(--ppob-select)]"
                      />
                    </div>
                    <div>
                      <label htmlFor="ppob-manual-proof" className="block text-xs text-[var(--ppob-muted)]">
                        Bukti transfer (JPG, PNG, WEBP, PDF maks 5 MB)
                      </label>
                      <input
                        id="ppob-manual-proof"
                        type="file"
                        accept={ACCEPT_MIME.join(",")}
                        onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                        className="mt-1 block w-full rounded-xl border border-[var(--ppob-line-strong)] bg-[var(--ppob-field)] px-3 py-2 text-xs text-[var(--ppob-text)] file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--ppob-card)] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[var(--ppob-text)]"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={uploadingProof}
                      onClick={() => void handleUploadManualProof()}
                      className="ppob-cta-btn flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-bold text-[var(--ppob-go-ink)] disabled:opacity-55"
                    >
                      {uploadingProof ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Upload className="size-4" aria-hidden="true" />
                      )}
                      {uploadingProof ? "Mengirim bukti..." : "Kirim bukti transfer"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* FASE 1: Pilih Nominal & Metode Pembayaran */
            <>
              {/* Strip Saldo Aktif dengan Logo Aplikasi Ebrystore */}
              <div className="ppob-surface-panel flex items-center justify-between gap-3 rounded-[20px] px-4 py-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <EbryAppBadge size={40} />
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-[var(--ppob-muted)]">Saldo Ebrystore aktif</p>
                    <p className="truncate font-display text-lg font-extrabold tabular-nums text-[var(--ppob-text)]">
                      Rp <PpobSlidingRupiah value={balance} />
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-[var(--ppob-ribbon-green)] px-2.5 py-1 text-[10.5px] font-bold text-[var(--ppob-ribbon-ink)]">
                  Admin Rp0
                </span>
              </div>

              {/* Blok Input Nominal */}
              <section className="ppob-surface-panel rounded-[22px] p-4">
                <label
                  htmlFor={amountInputId}
                  className="block text-xs font-semibold text-[var(--ppob-muted)]"
                >
                  Nominal isi saldo
                </label>
                <div
                  className={cn(
                    "mt-2 flex items-center gap-2 rounded-2xl border bg-[var(--ppob-field)] px-4 py-3 transition-colors focus-within:border-[var(--ppob-select)]",
                    amountTooLow || amountTooHigh
                      ? "border-[var(--ppob-danger)]"
                      : "border-[var(--ppob-line-strong)]",
                  )}
                >
                  <span className="font-display text-lg font-bold text-[var(--ppob-muted)] select-none">
                    Rp
                  </span>
                  <input
                    id={amountInputId}
                    autoFocus
                    inputMode="numeric"
                    autoComplete="off"
                    value={amountInput}
                    disabled={creating}
                    onChange={(e) => setAmountInput(formatNumericInput(e.target.value))}
                    placeholder="25.000"
                    className="min-w-0 flex-1 bg-transparent font-display text-2xl font-bold tracking-tight tabular-nums text-[var(--ppob-text)] outline-none placeholder:text-[var(--ppob-muted)]/45"
                  />
                  {amountInput ? (
                    <button
                      type="button"
                      onClick={() => setAmountInput("")}
                      aria-label="Hapus nominal"
                      className="grid size-8 place-items-center rounded-full text-[var(--ppob-muted)] hover:bg-[var(--ppob-hover)] hover:text-[var(--ppob-text)]"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
                <p
                  className={cn(
                    "mt-2 text-xs tabular-nums",
                    amountTooLow || amountTooHigh
                      ? "font-medium text-[var(--ppob-danger)]"
                      : "text-[var(--ppob-muted)]",
                  )}
                >
                  {amountTooLow
                    ? `Minimal isi saldo ${formatRupiah(MIN_AMOUNT)}`
                    : amountTooHigh
                      ? `Maksimal isi saldo ${formatRupiah(MAX_AMOUNT)}`
                      : `Min ${formatRupiah(MIN_AMOUNT)} · Maks ${formatRupiah(MAX_AMOUNT)}`}
                </p>

                {/* Grid 2 Kolom Preset Nominal Monokrom */}
                <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {PRESETS.map((preset) => {
                    const selected = activeAmount === preset.amount;
                    return (
                      <button
                        key={preset.amount}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setAmountInput(preset.label)}
                        className={cn(
                          "ppob-surface-card relative flex flex-col items-start rounded-2xl px-3.5 py-2.5 text-left active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]",
                          selected &&
                            "!border-[var(--ppob-select)] bg-[var(--ppob-green-tint)] ring-1 ring-[var(--ppob-select)]",
                        )}
                      >
                        {selected ? (
                          <span
                            aria-hidden="true"
                            className="absolute right-2.5 top-2.5 grid size-4 place-items-center rounded-full bg-[var(--ppob-select)] text-[var(--ppob-select-ink)]"
                          >
                            <Check className="size-2.5" strokeWidth={3} />
                          </span>
                        ) : null}
                        <span className="text-[10.5px] font-medium text-[var(--ppob-muted)]">
                          {preset.tag}
                        </span>
                        <span className="mt-0.5 font-display text-[15px] font-bold tabular-nums text-[var(--ppob-text)]">
                          Rp{preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Blok Pilih Metode */}
              <section className="ppob-surface-panel min-w-0 overflow-hidden rounded-[22px] p-4">
                <h2 className="font-display text-sm font-bold text-[var(--ppob-text)]">
                  Metode pembayaran
                </h2>

                {methodStatus === "loading" ? (
                  <div className="mt-3 space-y-2">
                    {[1, 2].map((n) => (
                      <div
                        key={n}
                        className="h-14 animate-pulse rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)]"
                      />
                    ))}
                  </div>
                ) : methodStatus === "error" ? (
                  <div className="mt-3 rounded-2xl border border-[var(--ppob-danger)]/40 bg-[var(--ppob-field)] p-3 text-xs text-[var(--ppob-muted)]">
                    <p>Gagal memuat metode isi saldo.</p>
                    <button
                      type="button"
                      onClick={() => setLoadAttempt((n) => n + 1)}
                      className="mt-2 font-semibold text-[var(--ppob-go-text)] hover:underline"
                    >
                      Coba muat ulang
                    </button>
                  </div>
                ) : methodOptions.length === 0 ? (
                  <p className="mt-3 rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] p-3 text-xs text-[var(--ppob-muted)]">
                    Belum ada metode isi saldo yang aktif saat ini.
                  </p>
                ) : (
                  <fieldset
                    style={{ minWidth: 0 }}
                    className="mt-3 block w-full min-w-0 max-w-full space-y-2 border-0 p-0"
                  >
                    <legend className="sr-only">Pilih metode isi saldo</legend>
                    {methodOptions.map((opt) => {
                      const checked = methodId === opt.id;
                      return (
                        <label
                          key={opt.id}
                          className={cn(
                            "flex min-h-14 w-full min-w-0 max-w-full cursor-pointer items-center gap-2.5 overflow-hidden rounded-2xl border px-3 py-2.5 transition-colors",
                            checked
                              ? "border-[var(--ppob-select)] bg-[var(--ppob-green-tint)]"
                              : "border-[var(--ppob-line)] bg-[var(--ppob-field)] hover:border-[var(--ppob-line-strong)]",
                          )}
                        >
                          <input
                            type="radio"
                            name="ppob_topup_method"
                            value={opt.id}
                            checked={checked}
                            onChange={() => setMethodId(opt.id)}
                            className="size-4 shrink-0 accent-[var(--ppob-select)]"
                          />
                          {opt.kind === "qris" ? (
                            <QrisBrandBadge size={38} />
                          ) : (
                            <OperatorBadge brand={opt.name} size={38} shape="square" />
                          )}
                          <span className="min-w-0 flex-1 overflow-hidden">
                            <span className="block truncate text-sm font-bold text-[var(--ppob-text)]">
                              {opt.name}
                            </span>
                            <span className="block truncate text-[11.5px] text-[var(--ppob-muted)]">
                              {opt.sub}
                            </span>
                          </span>
                          <span
                            className={cn(
                              "shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold",
                              opt.kind === "qris"
                                ? "bg-[var(--ppob-ribbon-green)] text-[var(--ppob-ribbon-ink)]"
                                : "border border-[var(--ppob-line)] bg-[var(--ppob-panel)] text-[var(--ppob-muted)]",
                            )}
                          >
                            {opt.badge}
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                )}

                {failed ? (
                  <p
                    role="alert"
                    className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--ppob-danger)]/35 bg-[var(--ppob-danger-soft)] px-3 py-2 text-xs text-[var(--ppob-danger)]"
                  >
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {failed}
                  </p>
                ) : null}
              </section>
            </>
          )}
        </div>

        {/* Footer Dock bergaya GoPay (Banner lengkung + Pill Hijau) */}
        {receipt ? (
          <footer className="shrink-0 border-t border-[var(--ppob-line)] bg-[var(--ppob-panel)] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3.5 sm:rounded-b-[28px]">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="ppob-cta-btn flex min-h-[52px] w-full items-center justify-center rounded-full px-6 text-[15px] font-bold text-[var(--ppob-go-ink)] transition-transform active:scale-[0.98]"
            >
              Selesai &amp; lanjut transaksi
            </button>
          </footer>
        ) : !qris && !manual ? (
          <div className="shrink-0">
            <div
              className="-mb-4 flex items-center gap-2.5 rounded-t-[24px] border-t border-[var(--ppob-line)] px-4 pb-6 pt-3 text-[var(--ppob-text)]"
              style={{ background: "var(--ppob-banner-grad)" }}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--ppob-select)] text-[var(--ppob-select-ink)]">
                <ShieldCheck className="size-4" aria-hidden="true" />
              </span>
              <p className="min-w-0 truncate text-xs font-semibold text-[var(--ppob-text)]">
                Saldo langsung aktif untuk TerasPPOB &amp; seluruh Ebrystore
              </p>
            </div>
            <footer className="relative z-10 rounded-t-[24px] border-t border-[var(--ppob-line)] bg-[var(--ppob-panel)] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3.5 sm:rounded-b-[28px]">
              <button
                type="button"
                disabled={!amountValid || creating || methodStatus !== "ready" || methodOptions.length === 0}
                onClick={() => void startTopup()}
                className="ppob-cta-btn flex min-h-[54px] w-full items-center justify-between gap-3 rounded-full px-6 text-[var(--ppob-go-ink)] transition-transform duration-150 active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="text-[15.5px] font-bold">
                  {creating ? "Menyiapkan..." : "Isi Saldo"}
                </span>
                <span className="flex items-center gap-2 font-display text-[15.5px] font-bold tabular-nums">
                  <span>{amountValid ? formatRupiah(activeAmount) : "Pilih nominal"}</span>
                  {creating ? (
                    <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                  ) : (
                    <SendHorizontal className="size-5 fill-current" aria-hidden="true" />
                  )}
                </span>
              </button>
            </footer>
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
