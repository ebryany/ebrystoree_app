import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {useNataLive} from "./use-nata-live";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  MessageCircle,
  Printer,
  QrCode,
  RefreshCw,
  Repeat,
  ShieldCheck,
  Volume2,
  VolumeX,
} from "@/components/icons/lucide-compat";
import { getNataGuestInvoice } from "@/lib/natagamestore/storefront.functions";
import {
  formatIdr,
  formatPlnToken20,
  normalizeWhatsappNumber,
  readLocalNataOrders,
  resolveNataHref,
  type NataBrandSettings,
  type NataGameCategory,
  type NataGuestOrderView,
  type NataPaymentStatus,
} from "@/lib/natagamestore/types";
import { NataGameAppIcon, NataItemCurrencyIcon } from "./nata-game-artwork";
import { NataShell } from "./nata-shell";
import { useQueryClient } from "@tanstack/react-query";
import { NataRefundClaim } from "./nata-refund-claim";

const INV_VERIFY_PREFIX = "nata.inv.v1.";
import { nataPollMs } from "@/lib/natagamestore/payment-poll";
const FULFILLMENT_POLL_INTERVAL_MS = 3_000;
const SPLASH_VERIFY_MS = 650;
const CHECKMARK_HOLD_MS = 1_700;
const CHECKMARK_REDUCED_HOLD_MS = 1_100;

type QrOverlayStage = "none" | "checking" | "verifying_splash" | "paid_checkmark";
type StepState = "done" | "active" | "upcoming" | "error";

let sharedAudioCtx: AudioContext | null = null;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtor();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/** Membuka kunci Web Audio pada interaksi pertama pengguna agar nada lunas dapat berbunyi otomatis. */
function unlockNataAudio(): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
  } catch {
    // Abaikan jika browser menolak audio
  }
}

/** Nada harmonik singkat (C6 -> E6 -> G6 -> C7) saat pembayaran QRIS terkonfirmasi server. */
function playNataSuccessChime(muted: boolean): void {
  if (muted || typeof window === "undefined") return;
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    const now = ctx.currentTime + 0.02;
    const notes: Array<{ freq: number; offset: number; dur: number; peak: number }> = [
      { freq: 1046.5, offset: 0, dur: 0.16, peak: 0.11 },
      { freq: 1318.51, offset: 0.085, dur: 0.18, peak: 0.12 },
      { freq: 1567.98, offset: 0.17, dur: 0.22, peak: 0.13 },
      { freq: 2093.0, offset: 0.26, dur: 0.34, peak: 0.12 },
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(n.freq, now + n.offset);
      gain.gain.setValueAtTime(0.0001, now + n.offset);
      gain.gain.exponentialRampToValueAtTime(n.peak, now + n.offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.offset + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.offset);
      osc.stop(now + n.offset + n.dur + 0.02);
    }
  } catch {
    // Abaikan jika Web Audio tidak tersedia
  }
}

function triggerHapticConfirmation(): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    navigator.vibrate([25, 45, 30]);
  } catch {
    // Abaikan pada browser tanpa dukungan getar
  }
}

function legacyCopyFallback(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = Object.assign(document.createElement("textarea"), { value: text });
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0;pointer-events:none";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

function buildInvoiceHelpWaUrl(
  rawPhone: string | undefined,
  brandName: string,
  invoiceNumber: string,
): string | null {
  const norm = normalizeWhatsappNumber(rawPhone ?? "");
  if (!/^08[0-9]{8,12}$/.test(norm)) return null;
  const msg = `Halo CS ${brandName}, saya butuh bantuan untuk transaksi dengan invoice ${invoiceNumber}.`;
  return `https://wa.me/62${norm.slice(1)}?text=${encodeURIComponent(msg)}`;
}

function formatRemaining(expiredAtIso: string, nowMs: number): {
  label: string;
  remainingMs: number;
} {
  const remainingMs = Math.max(0, Date.parse(expiredAtIso) - nowMs);
  const sec = Math.floor(remainingMs / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return {
    label: `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`,
    remainingMs,
  };
}

function formatInvoiceDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "-";
  try {
    return `${new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(new Date(ts))} WIB`;
  } catch {
    return "-";
  }
}

function inferNataCategory(rawCategory: string, gameSlug: string): NataGameCategory {
  const cat = `${rawCategory} ${gameSlug}`.toLowerCase();
  if (cat.includes("pln") || cat.includes("listrik")) return "pln";
  if (
    cat.includes("e-money") ||
    cat.includes("emoney") ||
    cat.includes("wallet") ||
    cat.includes("dana") ||
    cat.includes("gopay") ||
    cat.includes("ovo") ||
    cat.includes("shopeepay") ||
    cat.includes("linkaja")
  ) {
    return "ewallet";
  }
  if (cat.includes("data") || cat.includes("internet")) return "data";
  if (cat.includes("pulsa")) return "pulsa";
  if (cat.includes("voucher") || cat.includes("google-play") || cat.includes("steam")) {
    return "voucher";
  }
  return "game";
}

function AnimatedCheckStamp({ size = "lg" }: { size?: "lg" | "sm" }) {
  const dim = size === "lg" ? 36 : 24;
  return (
    <span
      className={size === "lg" ? "nata-check-stamp" : "nata-check-stamp nata-check-stamp-sm"}
      aria-hidden="true"
    >
      <svg width={dim} height={dim} viewBox="0 0 52 52" fill="none">
        <circle
          className="nata-check-ring"
          cx="26"
          cy="26"
          r="24"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          opacity="0.35"
        />
        <path
          className="nata-check-path"
          d="M14.5 27.2L22.2 34.8L37.8 18.6"
          stroke="currentColor"
          strokeWidth="4.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export function NataInvoiceView({
  invoiceNumber,
  initialToken = "",
}: {
  invoiceNumber: string;
  initialToken?: string;
}) {
  const [token, setToken] = useState(initialToken);
  const [waLast4Input, setWaLast4Input] = useState("");
  const [verifiedLast4, setVerifiedLast4] = useState("");
  const [needsVerify, setNeedsVerify] = useState(false);
  const [brand, setBrand] = useState<NataBrandSettings | null>(null);
  const [order, setOrder] = useState<NataGuestOrderView | null>(null);
  const cache = useQueryClient();
  useEffect(() => {
    if (order?.fulfillment_status !== "refunded") return;
    void cache.invalidateQueries({ queryKey: ["nata-member-state"] });
    void cache.invalidateQueries({ queryKey: ["nata-member-wallet"] });
  }, [cache, order?.invoice_number, order?.fulfillment_status]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [polling, setPolling] = useState(false);
  const [bgSyncing, setBgSyncing] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrOverlayStage, setQrOverlayStage] = useState<QrOverlayStage>("none");
  const [manualCheckNote, setManualCheckNote] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [copyFailedField, setCopyFailedField] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [soundMuted, setSoundMuted] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const verifyHintId = useId();
  const verifyErrorId = useId();

  const inFlightRef = useRef(false);
  const prevPaymentStatusRef = useRef<NataPaymentStatus | null>(null);
  const soundMutedRef = useRef(false);
  const lastLiveMsgRef = useRef("");
  const copyTimerRef = useRef<number | null>(null);
  const celebrationTimersRef = useRef<number[]>([]);
  const lastVisibilityCheckRef = useRef(0);
  const expiredKickRef = useRef(false);

  useEffect(() => {
    soundMutedRef.current = soundMuted;
  }, [soundMuted]);

  const announceLive = useCallback((message: string) => {
    if (!message) {
      setLiveAnnouncement("");
      return;
    }
    let next = message;
    if (next === lastLiveMsgRef.current) {
      next += "\u00A0";
    }
    lastLiveMsgRef.current = next;
    setLiveAnnouncement(next);
  }, []);

  const clearCelebrationTimers = useCallback(() => {
    for (const id of celebrationTimersRef.current) {
      window.clearTimeout(id);
    }
    celebrationTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearCelebrationTimers();
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, [clearCelebrationTimers]);

  // Buka kunci Web Audio pada interaksi pointer/keyboard pertama di halaman invoice
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleFirstInteraction = () => {
      unlockNataAudio();
      window.removeEventListener("pointerdown", handleFirstInteraction);
      window.removeEventListener("keydown", handleFirstInteraction);
    };
    window.addEventListener("pointerdown", handleFirstInteraction, { passive: true });
    window.addEventListener("keydown", handleFirstInteraction, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", handleFirstInteraction);
      window.removeEventListener("keydown", handleFirstInteraction);
    };
  }, []);

  // Hapus ?t=... dari address bar setelah dibaca agar token guest tidak tersimpan di histori browser
  useEffect(() => {
    if (typeof window === "undefined" || !initialToken) return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("t")) {
        url.searchParams.delete("t");
        window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // Abaikan
    }
  }, [initialToken]);

  // Cocokkan token dari bookmark perangkat lokal atau handoff 4 digit WA dari halaman /lacak
  useEffect(() => {
    if (token) return;
    const saved = readLocalNataOrders().find(
      (x) => x.invoiceNumber.toUpperCase() === invoiceNumber.toUpperCase(),
    );
    if (saved?.guestToken) {
      setToken(saved.guestToken);
      return;
    }
    if (typeof window !== "undefined") {
      try {
        const cachedLast4 = window.sessionStorage.getItem(
          `${INV_VERIFY_PREFIX}${invoiceNumber.toUpperCase()}`,
        );
        if (cachedLast4 && /^[0-9]{4}$/.test(cachedLast4)) {
          setWaLast4Input(cachedLast4);
          setVerifiedLast4(cachedLast4);
        }
      } catch {
        // Abaikan
      }
    }
  }, [invoiceNumber, token]);

  /** Jalankan transisi splash loading -> centang lunas langsung di atas kotak QRIS setelah server mengonfirmasi `paid`. */
  const triggerQrisPaidCelebration = useCallback(
    (issuer: string | null) => {
      clearCelebrationTimers();
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (reducedMotion) {
        setQrOverlayStage("paid_checkmark");
        playNataSuccessChime(soundMutedRef.current);
        triggerHapticConfirmation();
        announceLive(
          issuer
            ? `Pembayaran QRIS lunas melalui ${issuer}. Memproses pengiriman item.`
            : "Pembayaran QRIS lunas. Memproses pengiriman item.",
        );
        const doneId = window.setTimeout(() => {
          setQrOverlayStage("none");
        }, CHECKMARK_REDUCED_HOLD_MS);
        celebrationTimersRef.current.push(doneId);
        return;
      }

      setQrOverlayStage("verifying_splash");
      announceLive("Pembayaran QRIS terdeteksi. Mengonfirmasi mutasi masuk.");

      const checkId = window.setTimeout(() => {
        setQrOverlayStage("paid_checkmark");
        playNataSuccessChime(soundMutedRef.current);
        triggerHapticConfirmation();
        announceLive(
          issuer
            ? `Pembayaran QRIS lunas melalui ${issuer}. Memproses pengiriman item.`
            : "Pembayaran QRIS lunas. Memproses pengiriman item.",
        );
      }, SPLASH_VERIFY_MS);

      const finishId = window.setTimeout(() => {
        setQrOverlayStage("none");
      }, SPLASH_VERIFY_MS + CHECKMARK_HOLD_MS);

      celebrationTimersRef.current.push(checkId, finishId);
    },
    [announceLive, clearCelebrationTimers],
  );

  const fetchInvoice = useCallback(
    async (opts?: { manual?: boolean; last4Override?: string; showQrCheckOverlay?: boolean; signalOnly?:boolean }) => {
      if (inFlightRef.current && !opts?.last4Override) return;
      inFlightRef.current = true;

      const startedAt = Date.now();
      if (opts?.manual) {
        setPolling(true);
        setManualCheckNote(null);
      } else {
        setBgSyncing(true);
      }
      if (opts?.showQrCheckOverlay) {
        setQrOverlayStage("checking");
      }

      const effectiveLast4 = opts?.last4Override ?? verifiedLast4;
      let transitionedToPaid = false;

      try {
        const res = await getNataGuestInvoice({
          data: {
            invoiceNumber,
            ...(token ? { guestToken: token } : {}),
            ...(effectiveLast4 ? { whatsappLast4: effectiveLast4 } : {}),
            triggerCheck: !opts?.signalOnly,
          },
        });

        if (!res.ok) {
          if ("needsVerification" in res && res.needsVerification) {
            setNeedsVerify(true);
            setError(opts?.last4Override ? res.error : null);
          } else {
            setError(res.error);
          }
          if (opts?.showQrCheckOverlay) setQrOverlayStage("none");
          return;
        }

        if (effectiveLast4 && typeof window !== "undefined") {
          try {
            window.sessionStorage.setItem(
              `${INV_VERIFY_PREFIX}${invoiceNumber.toUpperCase()}`,
              effectiveLast4,
            );
          } catch {
            // Abaikan
          }
        }

        const prevStatus = prevPaymentStatusRef.current;
        const nextStatus = res.order.payment_status;
        if (prevStatus === "waiting_payment" && nextStatus === "paid") {
          transitionedToPaid = true;
        }
        prevPaymentStatusRef.current = nextStatus;

        setNeedsVerify(false);
        setError(null);
        setBrand(res.brand);
        setOrder(res.order);

        if (transitionedToPaid) {
          setManualCheckNote(null);
          triggerQrisPaidCelebration(res.order.payment_issuer);
        } else if (opts?.showQrCheckOverlay) {
          const elapsed = Date.now() - startedAt;
          const waitMore = Math.max(0, 420 - elapsed);
          if (waitMore > 0) {
            await new Promise((r) => window.setTimeout(r, waitMore));
          }
          setQrOverlayStage("none");
          if (nextStatus === "waiting_payment") {
            const msg =
              "Pembayaran belum masuk di mutasi server. Jika baru saja transfer, tunggu 5 sampai 10 detik, halaman ini juga mengecek otomatis.";
            setManualCheckNote(msg);
            announceLive(msg);
          } else if (nextStatus === "expired") {
            announceLive("Batas waktu pembayaran QRIS telah berakhir.");
          }
        }
      } catch {
        setError("Gagal memuat status invoice. Periksa koneksi lalu coba lagi.");
        if (opts?.showQrCheckOverlay) setQrOverlayStage("none");
      } finally {
        inFlightRef.current = false;
        setLoading(false);
        setPolling(false);
        setBgSyncing(false);
      }
    },
    [announceLive, invoiceNumber, token, triggerQrisPaidCelebration, verifiedLast4],
  );

  const monitorInvoice = order?.invoice_number === invoiceNumber.toUpperCase() &&
    order.fulfillment_status !== "succeeded" && order.wallet_refund_state !== "credited" &&
    (order.payment_status === "paid" || order.payment_status === "waiting_payment" ||
      (order.payment_status === "expired" && Date.now() - Date.parse(order.expired_at) < 20 * 60_000));
  const online = useNataLive(monitorInvoice ? {
    type: "invoice", invoiceNumber: order.invoice_number,
    guestToken: token || undefined, whatsappLast4: verifiedLast4 || undefined,
  } : null, () => void fetchInvoice({ signalOnly: true }));
  useEffect(() => {
    if (!monitorInvoice || online || order.payment_status === "waiting_payment" ||
      ["queued","pending","dispatching"].includes(order.fulfillment_status)) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void fetchInvoice({ signalOnly: true });
    }, 30000);
    return () => clearInterval(timer);
  }, [online, monitorInvoice, order, fetchInvoice]);
  useEffect(() => {
    void fetchInvoice();
  }, [fetchInvoice]);

  useEffect(() => {
    if (!order) return;
    const isWaiting = order.payment_status === "waiting_payment";
    const isInProgress =
      order.payment_status === "paid" &&
      (order.fulfillment_status === "queued" ||
        order.fulfillment_status === "dispatching" ||
        order.fulfillment_status === "pending");

    if (!isWaiting && !isInProgress) return;
    const intervalMs = isWaiting ? nataPollMs(Date.now() - Date.parse(order.created_at)) : FULFILLMENT_POLL_INTERVAL_MS;

    const timer = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      void fetchInvoice();
    }, intervalMs);

    const handleReturnToTab = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastVisibilityCheckRef.current < 1_500) return;
      lastVisibilityCheckRef.current = now;
      void fetchInvoice();
    };

    document.addEventListener("visibilitychange", handleReturnToTab);
    window.addEventListener("focus", handleReturnToTab);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleReturnToTab);
      window.removeEventListener("focus", handleReturnToTab);
    };
  }, [order, fetchInvoice]);

  // Timer mundur pembayaran QRIS + cek instan satu kali saat hitungan mencapai 00:00
  useEffect(() => {
    if (order?.payment_status !== "waiting_payment") {
      expiredKickRef.current = false;
      return;
    }
    const expMs = Date.parse(order.expired_at);
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (Number.isFinite(expMs) && now >= expMs && !expiredKickRef.current) {
        expiredKickRef.current = true;
        void fetchInvoice();
      }
    }, 1_000);
    return () => window.clearInterval(id);
  }, [order?.payment_status, order?.expired_at, fetchInvoice]);

  // Generate QRIS image client-side dan pertahankan gambar selama overlay splash -> centang berlangsung
  useEffect(() => {
    const keepQrMounted =
      order?.payment_status === "waiting_payment" ||
      qrOverlayStage === "verifying_splash" ||
      qrOverlayStage === "paid_checkmark";

    if (!order?.qr_payload || !keepQrMounted) {
      if (!keepQrMounted) setQrDataUrl(null);
      return;
    }

    let alive = true;
    void QRCode.toDataURL(order.qr_payload, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#0B0E14", light: "#FFFFFF" },
    })
      .then((url) => {
        if (alive) setQrDataUrl(url);
      })
      .catch(() => {
        if (alive) setQrDataUrl(null);
      });
    return () => {
      alive = false;
    };
  }, [order?.qr_payload, order?.payment_status, qrOverlayStage]);

  const handleCopy = useCallback(
    async (fieldKey: string, label: string, text: string) => {
      unlockNataAudio();
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      setCopyFailedField(null);

      let ok = false;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
          ok = true;
        } else {
          ok = legacyCopyFallback(text);
        }
      } catch {
        ok = legacyCopyFallback(text);
      }

      if (ok) {
        setCopiedField(fieldKey);
        announceLive(`${label} berhasil disalin.`);
      } else {
        setCopiedField(null);
        setCopyFailedField(fieldKey);
        announceLive(`Gagal menyalin ${label}. Salin teks secara manual.`);
      }

      copyTimerRef.current = window.setTimeout(() => {
        setCopiedField(null);
        setCopyFailedField(null);
      }, 2_000);
    },
    [announceLive],
  );

  const handleDownloadQr = () => {
    unlockNataAudio();
    if (!qrDataUrl || !order) return;
    const link = document.createElement("a");
    link.href = qrDataUrl;
    link.download = `QRIS-${order.invoice_number}.png`;
    link.click();
    announceLive("Gambar QRIS mulai diunduh.");
  };

  const handleManualPaymentCheck = () => {
    unlockNataAudio();
    const onWaitingQris = order?.payment_status === "waiting_payment";
    void fetchInvoice({ manual: true, showQrCheckOverlay: onWaitingQris });
  };

  const handleSkipCelebration = () => {
    clearCelebrationTimers();
    setQrOverlayStage("none");
  };

  const handleVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    unlockNataAudio();
    const digits = waLast4Input.replace(/[^0-9]/g, "").slice(-4);
    if (digits.length !== 4) {
      setError("Masukkan tepat 4 digit terakhir nomor WhatsApp pemesan.");
      return;
    }
    setWaLast4Input(digits);
    setVerifiedLast4(digits);
    void fetchInvoice({ manual: true, last4Override: digits });
  };

  const isPaid = order?.payment_status === "paid";
  const isSuccess = isPaid && order?.fulfillment_status === "succeeded";
  const isProcessing =
    isPaid &&
    (order?.fulfillment_status === "queued" ||
      order?.fulfillment_status === "dispatching" ||
      order?.fulfillment_status === "pending");
  const isReview = isPaid && order?.fulfillment_status === "review";
  const isFailed =
    order?.payment_status === "expired" ||
    order?.payment_status === "cancelled" ||
    order?.fulfillment_status === "failed" ||
    order?.fulfillment_status === "refunded" ||
    isReview;

  const isCelebratingQris =
    qrOverlayStage === "verifying_splash" || qrOverlayStage === "paid_checkmark";
  const showQrisStage = order?.payment_status === "waiting_payment" || isCelebratingQris;

  const countdown = useMemo(() => {
    if (!order || order.payment_status !== "waiting_payment") {
      return { label: "00:00", remainingMs: 0, ratio: 0 };
    }
    const { label, remainingMs } = formatRemaining(order.expired_at, nowMs);
    const createdMs = Date.parse(order.created_at);
    const expiredMs = Date.parse(order.expired_at);
    const totalMs = Math.max(60_000, expiredMs - createdMs);
    const ratio = Math.max(0, Math.min(1, remainingMs / totalMs));
    return { label, remainingMs, ratio };
  }, [order, nowMs]);

  const stepperItems = useMemo((): Array<{ label: string; state: StepState }> => {
    if (!order) return [];
    if (isCelebratingQris) {
      return [
        { label: "Tagihan", state: "done" },
        {
          label: "Bayar QRIS",
          state: qrOverlayStage === "paid_checkmark" ? "done" : "active",
        },
        {
          label: "Kirim Item",
          state: qrOverlayStage === "paid_checkmark" ? "active" : "upcoming",
        },
        { label: "Selesai", state: "upcoming" },
      ];
    }
    if (order.payment_status === "waiting_payment") {
      return [
        { label: "Tagihan", state: "done" },
        { label: "Bayar QRIS", state: "active" },
        { label: "Kirim Item", state: "upcoming" },
        { label: "Selesai", state: "upcoming" },
      ];
    }
    if (order.payment_status === "expired" || order.payment_status === "cancelled") {
      return [
        { label: "Tagihan", state: "done" },
        { label: "Bayar QRIS", state: "error" },
        { label: "Kirim Item", state: "upcoming" },
        { label: "Selesai", state: "upcoming" },
      ];
    }
    if (isProcessing) {
      return [
        { label: "Tagihan", state: "done" },
        { label: "Bayar QRIS", state: "done" },
        { label: "Kirim Item", state: "active" },
        { label: "Selesai", state: "upcoming" },
      ];
    }
    if (isSuccess) {
      return [
        { label: "Tagihan", state: "done" },
        { label: "Bayar QRIS", state: "done" },
        { label: "Kirim Item", state: "done" },
        { label: "Selesai", state: "done" },
      ];
    }
    return [
      { label: "Tagihan", state: "done" },
      { label: "Bayar QRIS", state: "done" },
      { label: "Kirim Item", state: "error" },
      { label: order.wallet_refund_state ? "Refund" : "Selesai",
        state: order.wallet_refund_state === "credited" ? "done" : order.wallet_refund_state === "claimable" ? "active" : "upcoming" },
    ];
  }, [isCelebratingQris, isProcessing, isSuccess, order, qrOverlayStage]);

  const formattedSn =
    order?.provider_sn && order.category.toLowerCase().includes("pln")
      ? formatPlnToken20(order.provider_sn)
      : order?.provider_sn ?? null;

  const isPlnOrder = Boolean(order?.category.toLowerCase().includes("pln"));

  const helpWaHref = order
    ? buildInvoiceHelpWaUrl(
        brand?.whatsapp_cs,
        brand?.brand_name ?? "NataGamestore",
        order.invoice_number,
      )
    : null;

  const repeatOrderHref = order
    ? resolveNataHref(
        `/topup/${order.game_slug}?sku=${encodeURIComponent(order.buyer_sku_code)}&uid=${encodeURIComponent(order.target_user_id)}${
          order.target_zone_id ? `&zone=${encodeURIComponent(order.target_zone_id)}` : ""
        }`,
      )
    : resolveNataHref("/");

  const pageHeading = useMemo(() => {
    if (!order) return "Status Transaksi";
    if (isCelebratingQris) {
      return qrOverlayStage === "paid_checkmark"
        ? "Pembayaran QRIS Terkonfirmasi"
        : "Memverifikasi Pembayaran QRIS";
    }
    if (isSuccess) return "Transaksi Berhasil";
    if (isProcessing) return "Pembayaran Diterima, Mengirim Item";
    if (order.payment_status === "waiting_payment") return "Selesaikan Pembayaran QRIS";
    if (order.payment_status === "expired") return "Batas Pembayaran Berakhir";
    if (order.wallet_refund_state === "claimable") return "Refund tersedia";
    if (order.fulfillment_status === "refunded") return order.wallet_refund_state === "credited" ||
      order.payment_provider === "nata_member_balance" ? "Dana dikembalikan ke saldo" : "Dana dikembalikan";
    return "Transaksi Memerlukan Peninjauan";
  }, [isCelebratingQris, isProcessing, isSuccess, order, qrOverlayStage]);

  const countdownFillColor =
    countdown.remainingMs <= 60_000
      ? "var(--nata-accent)"
      : countdown.remainingMs <= 180_000
        ? "var(--nata-gold)"
        : "var(--nata-emerald)";

  return (
    <NataShell brand={brand} hideFloatingCs>
      {/* Live region terpusat di luar tombol (Modern Web Guidance: copy-button & accessibility) */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {liveAnnouncement}
      </div>

      <div className="nata-invoice mx-auto max-w-5xl px-4 py-6 sm:py-8">
        {loading ? (
          <div className="space-y-5" aria-busy="true" aria-label="Memuat detail invoice">
            <div className="space-y-2.5">
              <div className="nata-skeleton h-4 w-36" />
              <div className="nata-skeleton h-8 w-72 max-w-full" />
            </div>
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="nata-card p-6 lg:col-span-7">
                <div className="nata-skeleton mx-auto h-64 w-64 rounded-2xl" />
                <div className="nata-skeleton mt-5 h-12 w-full rounded-xl" />
              </div>
              <div className="nata-card space-y-3 p-6 lg:col-span-5">
                <div className="flex items-center gap-3">
                  <div className="nata-skeleton h-12 w-12 rounded-xl" />
                  <div className="flex-1 space-y-2">
                    <div className="nata-skeleton h-4 w-36" />
                    <div className="nata-skeleton h-3 w-24" />
                  </div>
                </div>
                <div className="nata-skeleton h-28 w-full rounded-xl" />
                <div className="nata-skeleton h-24 w-full rounded-xl" />
              </div>
            </div>
          </div>
        ) : needsVerify ? (
          <div className="mx-auto max-w-md py-6">
            <div className="nata-elevated-panel p-6 sm:p-7">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] text-[var(--nata-accent)]">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <h1 className="mt-4 text-xl font-extrabold text-[var(--nata-text)]">
                Verifikasi Akses Invoice
              </h1>
              <p id={verifyHintId} className="nata-topup-copy mt-1.5 text-sm text-[var(--nata-muted)]">
                Demi melindungi kode SN dan voucher Anda, masukkan 4 digit terakhir nomor WhatsApp
                pemesan untuk invoice{" "}
                <span className="nata-mono font-semibold text-[var(--nata-text)]">
                  {invoiceNumber}
                </span>
                .
              </p>

              <form onSubmit={handleVerifySubmit} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="nata-verify-wa"
                    className="block text-xs font-bold text-[var(--nata-text)]"
                  >
                    4 Digit Terakhir WhatsApp
                  </label>
                  <input
                    id="nata-verify-wa"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={4}
                    required
                    aria-describedby={error ? `${verifyHintId} ${verifyErrorId}` : verifyHintId}
                    aria-invalid={error ? "true" : undefined}
                    value={waLast4Input}
                    onChange={(e) => {
                      setWaLast4Input(e.target.value.replace(/[^0-9]/g, "").slice(0, 4));
                      setError(null);
                    }}
                    placeholder="Contoh: 7890"
                    className="nata-input nata-mono mt-1.5 min-h-[48px] text-center text-lg font-bold tracking-[0.35em]"
                  />
                </div>
                {error ? (
                  <p
                    id={verifyErrorId}
                    role="alert"
                    className="rounded-lg border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] px-3 py-2 text-xs font-semibold text-[var(--nata-bad-ink)]"
                  >
                    {error}
                  </p>
                ) : null}
                <button type="submit" disabled={polling} className="nata-btn-primary w-full">
                  {polling ? (
                    <>
                      <progress
                        aria-label="Memverifikasi akses invoice"
                        className="nata-spinner nata-spinner-xs"
                      />
                      Memverifikasi...
                    </>
                  ) : (
                    <>
                      Buka Invoice
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </button>
                <div className="flex items-center justify-between gap-2 border-t border-[var(--nata-border)] pt-3.5 text-xs">
                  <a
                    href={resolveNataHref("/lacak")}
                    className="font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                  >
                    Lacak Pesanan Lain
                  </a>
                  <a
                    href={resolveNataHref("/")}
                    className="font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                  >
                    Kembali ke Beranda
                  </a>
                </div>
              </form>
            </div>
          </div>
        ) : error || !order ? (
          <div className="mx-auto max-w-md py-8">
            <div className="nata-card p-8 text-center">
              <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] text-[var(--nata-bad-ink)]">
                <AlertCircle className="h-6 w-6" aria-hidden="true" />
              </div>
              <h1 className="mt-4 text-lg font-extrabold text-[var(--nata-text)]">
                Invoice Tidak Tersedia
              </h1>
              <p className="nata-topup-copy mt-1.5 text-sm text-[var(--nata-muted)]">
                {error || "Data transaksi tidak ditemukan."}
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                <a href={resolveNataHref("/lacak")} className="nata-btn-primary">
                  Lacak Pesanan Lain
                </a>
                <a href={resolveNataHref("/")} className="nata-btn-secondary">
                  Beranda
                </a>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Baris Navigasi Atas + Identitas Invoice */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="nata-no-print flex items-center gap-2 text-xs font-semibold">
                <a
                  href={resolveNataHref("/")}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2 text-[var(--nata-muted)] transition-colors hover:bg-[var(--nata-surface-2)] hover:text-[var(--nata-text)]"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Beranda
                </a>
                <span aria-hidden="true" className="text-[var(--nata-border-strong)]">
                  /
                </span>
                <a
                  href={resolveNataHref("/lacak")}
                  className="inline-flex min-h-[36px] items-center rounded-lg px-2 text-[var(--nata-muted)] transition-colors hover:bg-[var(--nata-surface-2)] hover:text-[var(--nata-text)]"
                >
                  Lacak Pesanan
                </a>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] py-1 pl-3 pr-1">
                  <span className="nata-mono text-xs font-bold text-[var(--nata-text)]">
                    {order.invoice_number}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy("invoice", "Nomor invoice", order.invoice_number)
                    }
                    aria-label="Salin nomor invoice"
                    className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[var(--nata-muted)] transition-colors hover:bg-[var(--nata-surface-2)] hover:text-[var(--nata-text)]"
                  >
                    {copiedField === "invoice" ? (
                      <Check className="h-3.5 w-3.5 text-[var(--nata-good-ink)]" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>

                {showQrisStage || isProcessing ? (
                  <button
                    type="button"
                    onClick={() => {
                      unlockNataAudio();
                      setSoundMuted((prev) => !prev);
                    }}
                    aria-label={
                      soundMuted
                        ? "Aktifkan suara notifikasi lunas"
                        : "Matikan suara notifikasi lunas"
                    }
                    className="nata-no-print inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] transition-colors hover:border-[var(--nata-border-strong)] hover:text-[var(--nata-text)]"
                  >
                    {soundMuted ? (
                      <VolumeX className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Volume2 className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                ) : null}
              </div>
            </div>

            {/* Judul Halaman Tunggal + Stepper 4 Tahap */}
            <header className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="nata-topup-title text-2xl font-extrabold tracking-tight text-[var(--nata-text)] sm:text-[1.75rem]">
                    {pageHeading}
                  </h1>
                  <p className="mt-1 text-sm text-[var(--nata-muted)]">
                    {order.game_name} · {order.product_name}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {isSuccess && !isCelebratingQris ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] px-3.5 py-1.5 text-xs font-bold text-[var(--nata-good-ink)]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Selesai & Terkirim
                    </span>
                  ) : isCelebratingQris ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] px-3.5 py-1.5 text-xs font-bold text-[var(--nata-good-ink)]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Pembayaran Lunas
                    </span>
                  ) : isProcessing ? (
                    <span className="inline-flex items-center gap-2 rounded-full border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-3.5 py-1.5 text-xs font-bold text-[var(--nata-warn-ink)]">
                      <progress
                        aria-label="Sedang memproses pengiriman"
                        className="nata-spinner nata-spinner-xs"
                      />
                      Sedang Dikirim
                    </span>
                  ) : order.payment_status === "waiting_payment" ? (
                    <span className="nata-mono inline-flex items-center gap-1.5 rounded-full border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-3.5 py-1.5 text-xs font-bold text-[var(--nata-warn-ink)]">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      Sisa {countdown.label}
                    </span>
                  ) : isReview ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-3.5 py-1.5 text-xs font-bold text-[var(--nata-warn-ink)]">
                      Perlu Peninjauan
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] px-3.5 py-1.5 text-xs font-bold text-[var(--nata-bad-ink)]">
                      {order.fulfillment_status === "refunded"
                        ? "Direfund"
                        : order.payment_status === "expired"
                          ? "Kedaluwarsa"
                          : "Gagal"}
                    </span>
                  )}
                </div>
              </div>

              <nav
                aria-label="Tahapan transaksi"
                className="nata-no-print rounded-2xl border border-[var(--nata-border)] bg-[var(--nata-surface)] px-3 py-3.5 sm:px-5"
              >
                <ol className="nata-stepper">
                  {stepperItems.map((step, idx) => (
                    <li
                      key={step.label}
                      data-step-state={step.state}
                      aria-current={step.state === "active" ? "step" : undefined}
                      className="nata-step-item"
                    >
                      <span className="nata-step-dot" aria-hidden="true">
                        {step.state === "done" ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : step.state === "error" ? (
                          "!"
                        ) : (
                          idx + 1
                        )}
                      </span>
                      <span
                        className={`text-[11px] font-semibold leading-tight sm:text-xs ${
                          step.state === "active" || step.state === "done"
                            ? "text-[var(--nata-text)]"
                            : step.state === "error"
                              ? "text-[var(--nata-bad-ink)]"
                              : "text-[var(--nata-muted)]"
                        }`}
                      >
                        {step.label}
                      </span>
                    </li>
                  ))}
                </ol>
              </nav>
            </header>

            {/* Grid Asimetris Precision SaaS: Kiri 7 Kolom (Stage Aktif / QRIS / Struk), Kanan 5 Kolom (Ringkasan Sticky) */}
            <div className="nata-invoice-grid grid items-start gap-5 lg:grid-cols-12">
              {/* KOLOM UTAMA (STAGE AKTIF) */}
              <div className="space-y-4 lg:col-span-7">
                {showQrisStage ? (
                  <section className="nata-elevated-panel overflow-hidden">
                    {/* Bilah waktu mundur + status pemantauan otomatis */}
                    <div className="border-b border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-5 py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <h2 className="flex items-center gap-2 text-xs font-bold text-[var(--nata-text)]">
                          <QrCode
                            className="h-4 w-4 text-[var(--nata-accent)]"
                            aria-hidden="true"
                          />
                          <span>
                            {isCelebratingQris
                              ? "Mutasi QRIS Terverifikasi"
                              : "Pindai QRIS untuk Bayar Instan"}
                          </span>
                        </h2>
                        {!isCelebratingQris ? (
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--nata-muted)]">
                            {bgSyncing ? (
                              <progress
                                aria-label="Memantau mutasi QRIS"
                                className="nata-spinner nata-spinner-xs"
                              />
                            ) : (
                              <span
                                aria-hidden="true"
                                className="inline-block h-2 w-2 rounded-full bg-[var(--nata-emerald)]"
                              />
                            )}
                            <span>Cek otomatis tiap 4 dtk</span>
                          </div>
                        ) : null}
                      </div>

                      {!isCelebratingQris ? (
                        <div className="nata-countdown-track mt-2.5" aria-hidden="true">
                          <div
                            className="nata-countdown-fill"
                            style={{
                              transform: `scaleX(${countdown.ratio})`,
                              backgroundColor: countdownFillColor,
                            }}
                          />
                        </div>
                      ) : null}
                    </div>

                    <div className="space-y-5 p-5 sm:p-6">
                      {/* Nominal Transfer Tepat di atas QRIS agar terlihat tanpa scroll di mobile */}
                      <div className="rounded-xl border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--nata-muted)]">
                            Nominal Transfer Tepat
                          </span>
                          <span className="nata-mono rounded-md border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--nata-warn-ink)]">
                            Kode Unik +{order.unique_code}
                          </span>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                          <span className="nata-mono text-2xl font-extrabold tracking-tight text-[var(--nata-text)] sm:text-3xl">
                            {formatIdr(order.payable_amount_idr)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopy(
                                "amount",
                                "Nominal transfer",
                                String(order.payable_amount_idr),
                              )
                            }
                            className="nata-btn-secondary !min-h-[44px] !px-3.5 !text-xs"
                          >
                            {copiedField === "amount" ? (
                              <>
                                <Check
                                  className="h-3.5 w-3.5 text-[var(--nata-good-ink)]"
                                  aria-hidden="true"
                                />
                                Disalin
                              </>
                            ) : copyFailedField === "amount" ? (
                              "Gagal menyalin"
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                Salin Nominal
                              </>
                            )}
                          </button>
                        </div>

                        <p className="nata-topup-copy mt-2 text-xs text-[var(--nata-muted)]">
                          Pastikan nominal yang dibayar persis{" "}
                          <strong className="nata-mono text-[var(--nata-text)]">
                            {formatIdr(order.payable_amount_idr)}
                          </strong>{" "}
                          agar pembayaran terdeteksi otomatis dalam beberapa detik.
                        </p>
                      </div>

                      {/* Panggung QRIS + Overlay Splash Loading -> Centang Lunas */}
                      <div className="flex flex-col items-center">
                        <div className="nata-qr-frame">
                          <div className="nata-qr-paper relative flex w-full flex-col items-center shadow-sm">
                            {/* Sudut Viewfinder Scanner */}
                            <span className="nata-qr-corner nata-qr-corner-tl" aria-hidden="true" />
                            <span className="nata-qr-corner nata-qr-corner-tr" aria-hidden="true" />
                            <span className="nata-qr-corner nata-qr-corner-bl" aria-hidden="true" />
                            <span className="nata-qr-corner nata-qr-corner-br" aria-hidden="true" />

                            {qrDataUrl ? (
                              <img
                                src={qrDataUrl}
                                alt={`Kode QRIS pembayaran ${order.invoice_number} senilai ${formatIdr(order.payable_amount_idr)}`}
                                width={240}
                                height={240}
                                className="h-60 w-60 object-contain"
                              />
                            ) : (
                              <div className="flex h-60 w-60 flex-col items-center justify-center gap-2 text-xs text-slate-600">
                                <progress
                                  aria-label="Menyiapkan kode QRIS"
                                  className="nata-spinner nata-spinner-on-paper"
                                />
                                <span>Menyiapkan kode QRIS...</span>
                              </div>
                            )}

                            <div className="mt-2.5 text-center">
                              <div className="text-[11px] font-extrabold tracking-wide text-slate-900">
                                QRIS OTOMATIS · {(brand?.brand_name ?? "NATAGAMESTORE").toUpperCase()}
                              </div>
                              <div className="mt-0.5 text-[10px] font-medium text-slate-600">
                                DANA · GoPay · OVO · ShopeePay · BCA · BRI · Mandiri
                              </div>
                            </div>

                            {/* OVERLAY LANGSUNG DI ATAS QRIS: Checking / Splash Loading / Centang Lunas */}
                            {qrOverlayStage === "checking" ? (
                              <div className="nata-qr-overlay" role="status" aria-live="polite">
                                <progress
                                  aria-label="Memeriksa mutasi QRIS"
                                  className="nata-spinner nata-spinner-lg nata-spinner-on-paper"
                                />
                                <p className="mt-4 text-sm font-extrabold text-[#0A0A0B]">
                                  Memeriksa Mutasi QRIS...
                                </p>
                                <p className="mt-1 text-xs font-medium text-[#475569]">
                                  Mencocokkan nominal {formatIdr(order.payable_amount_idr)}
                                </p>
                              </div>
                            ) : null}

                            {qrOverlayStage === "verifying_splash" ? (
                              <div
                                className="nata-qr-overlay nata-qr-overlay-paid"
                                role="status"
                                aria-live="polite"
                              >
                                <progress
                                  aria-label="Mengonfirmasi pembayaran QRIS"
                                  className="nata-spinner nata-spinner-lg nata-spinner-emerald nata-spinner-on-paper"
                                />
                                <p className="mt-4 text-sm font-extrabold text-[#065F46]">
                                  Pembayaran QRIS Terdeteksi
                                </p>
                                <p className="mt-1 text-xs font-medium text-[#065F46]">
                                  Mengonfirmasi mutasi masuk...
                                </p>
                              </div>
                            ) : null}

                            {qrOverlayStage === "paid_checkmark" ? (
                              <div
                                className="nata-qr-overlay nata-qr-overlay-paid"
                                role="status"
                                aria-live="polite"
                              >
                                <AnimatedCheckStamp size="lg" />
                                <p className="mt-3.5 text-base font-extrabold text-[#065F46]">
                                  Pembayaran Lunas!
                                </p>
                                {order.payment_issuer ? (
                                  <p className="mt-0.5 text-xs font-semibold text-[#065F46]">
                                    Diterima via {order.payment_issuer}
                                  </p>
                                ) : null}
                                <p className="mt-1 text-[11px] font-medium text-[#334155]">
                                  {isSuccess
                                    ? "Membuka struk resmi Anda..."
                                    : "Meneruskan pengiriman ke server..."}
                                </p>
                                <button
                                  type="button"
                                  onClick={handleSkipCelebration}
                                  className="mt-3 inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#047857] bg-white px-3 text-xs font-bold text-[#065F46] hover:bg-[#ECFDF5]"
                                >
                                  Lanjut ke Struk
                                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      {manualCheckNote && !isCelebratingQris ? (
                        <div
                          role="status"
                          className="rounded-xl border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-4 py-3 text-xs font-medium text-[var(--nata-warn-ink)]"
                        >
                          {manualCheckNote}
                        </div>
                      ) : null}

                      {/* Tombol Aksi Utama QRIS */}
                      {!isCelebratingQris ? (
                        <div className="nata-no-print space-y-2.5">
                          <button
                            type="button"
                            onClick={handleManualPaymentCheck}
                            disabled={polling}
                            className="nata-btn-primary w-full"
                          >
                            {polling ? (
                              <>
                                <progress
                                  aria-label="Sedang memeriksa pembayaran"
                                  className="nata-spinner nata-spinner-xs"
                                />
                                Memeriksa Pembayaran...
                              </>
                            ) : (
                              <>
                                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                                Saya Sudah Bayar, Cek Status
                              </>
                            )}
                          </button>

                          <div className="grid grid-cols-2 gap-2.5">
                            <button
                              type="button"
                              onClick={handleDownloadQr}
                              disabled={!qrDataUrl}
                              className="nata-btn-secondary !min-h-[44px] w-full"
                            >
                              <Download className="h-4 w-4" aria-hidden="true" />
                              Simpan QRIS
                            </button>
                            <button
                              type="button"
                              onClick={() => window.print()}
                              className="nata-btn-secondary !min-h-[44px] w-full"
                            >
                              <Printer className="h-4 w-4" aria-hidden="true" />
                              Cetak Tagihan
                            </button>
                          </div>
                        </div>
                      ) : null}

                      {/* Progressive Disclosure: Cara Bayar QRIS (tidak memakan ruang saat dibuka) */}
                      {!isCelebratingQris ? (
                        <details className="nata-disclosure nata-no-print">
                          <summary>Cara Bayar dengan QRIS</summary>
                          <ol className="list-decimal space-y-1.5 border-t border-[var(--nata-border)] px-5 py-3.5 pl-8 text-xs leading-relaxed text-[var(--nata-muted)]">
                            <li>
                              Simpan gambar QRIS atau buka menu Scan QRIS dari aplikasi m-Banking /
                              e-Wallet (DANA, GoPay, OVO, ShopeePay, BCA, BRI, Mandiri).
                            </li>
                            <li>
                              Pastikan nominal persis{" "}
                              <strong className="nata-mono text-[var(--nata-text)]">
                                {formatIdr(order.payable_amount_idr)}
                              </strong>{" "}
                              lalu konfirmasi pembayaran.
                            </li>
                            <li>
                              Kembali ke halaman ini. Begitu pembayaran masuk, tanda centang lunas
                              dan struk SN langsung muncul otomatis.
                            </li>
                          </ol>
                        </details>
                      ) : null}
                    </div>
                  </section>
                ) : isProcessing ? (
                  <section className="nata-elevated-panel p-6 sm:p-7">
                    <div className="inline-flex items-center gap-2 rounded-full border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] px-3 py-1 text-xs font-bold text-[var(--nata-good-ink)]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Pembayaran Terkonfirmasi
                      {order.payment_issuer ? ` · ${order.payment_issuer}` : ""}
                    </div>

                    <div className="mt-6 flex flex-col items-center rounded-2xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-5 py-8 text-center">
                      <progress
                        aria-label="Mengirim item ke akun tujuan"
                        className="nata-spinner nata-spinner-lg nata-spinner-emerald"
                      />
                      <h2 className="mt-4 text-lg font-extrabold text-[var(--nata-text)]">
                        Sedang Mengirim {order.product_name}
                      </h2>
                      <p className="nata-topup-copy mt-1.5 max-w-md text-xs leading-relaxed text-[var(--nata-muted)]">
                        Server sedang memproses pesanan Anda ke{" "}
                        <span className="nata-mono font-bold text-[var(--nata-text)]">
                          {order.target_zone_id
                            ? `${order.target_user_id} (${order.target_zone_id})`
                            : order.target_user_id}
                        </span>
                        . Halaman diperbarui otomatis setiap 3 detik.
                      </p>

                      <button
                        type="button"
                        onClick={handleManualPaymentCheck}
                        disabled={polling}
                        className="nata-btn-secondary nata-no-print mt-5 !min-h-[44px]"
                      >
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        {polling ? "Memperbarui..." : "Perbarui Status"}
                      </button>
                    </div>
                  </section>
                ) : isSuccess ? (
                  <section className="nata-elevated-panel overflow-hidden">
                    <div className="flex flex-wrap items-center gap-4 border-b border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-5 py-5 sm:px-6">
                      <AnimatedCheckStamp size="sm" />
                      <div className="min-w-0 flex-1">
                        <h2 className="text-base font-extrabold text-[var(--nata-text)] sm:text-lg">
                          Top-Up Berhasil Terkirim
                        </h2>
                        <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                          Selesai pada{" "}
                          <span className="nata-mono text-[var(--nata-text)]">
                            {formatInvoiceDateTime(order.completed_at ?? order.paid_at)}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="space-y-5 p-5 sm:p-6">
                      {formattedSn ? (
                        <div className="rounded-xl border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] p-4 sm:p-5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold uppercase tracking-wider text-[var(--nata-good-ink)]">
                              {isPlnOrder
                                ? "Kode Token Listrik PLN Resmi"
                                : "Nomor SN / Bukti Pengiriman Resmi"}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopy("sn", "Nomor SN", formattedSn)}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--nata-good-border)] bg-[var(--nata-surface)] px-3.5 py-1.5 text-xs font-bold text-[var(--nata-good-ink)] transition-opacity hover:opacity-90"
                            >
                              {copiedField === "sn" ? (
                                <>
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  Disalin
                                </>
                              ) : copyFailedField === "sn" ? (
                                "Gagal menyalin"
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                  Salin {isPlnOrder ? "Token" : "SN"}
                                </>
                              )}
                            </button>
                          </div>

                          <div className="nata-mono mt-3 break-all rounded-lg bg-[var(--nata-surface)]/80 px-3.5 py-3 text-base font-extrabold tracking-wide text-[var(--nata-text)] sm:text-xl">
                            {formattedSn}
                          </div>

                          {isPlnOrder ? (
                            <p className="mt-2.5 text-xs font-medium text-[var(--nata-good-ink)]">
                              Masukkan 20 digit angka token di atas pada meteran listrik PLN lalu
                              tekan tombol Enter.
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <div className="rounded-xl border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] p-4 text-xs font-medium text-[var(--nata-good-ink)]">
                          Item telah berhasil dikirimkan langsung ke akun tujuan Anda. Simpan struk
                          ini sebagai bukti transaksi resmi.
                        </div>
                      )}

                      <div className="nata-ticket-cut nata-no-print pt-5">
                        <div className="flex flex-wrap gap-2.5">
                          <a href={repeatOrderHref} className="nata-btn-primary flex-1 sm:flex-none">
                            <Repeat className="h-4 w-4" aria-hidden="true" />
                            Beli Lagi {order.game_name}
                          </a>
                          <button
                            type="button"
                            onClick={() => window.print()}
                            className="nata-btn-secondary !min-h-[44px]"
                          >
                            <Printer className="h-4 w-4" aria-hidden="true" />
                            Cetak / PDF
                          </button>
                          {helpWaHref ? (
                            <a
                              href={helpWaHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="nata-btn-secondary !min-h-[44px]"
                            >
                              <MessageCircle className="h-4 w-4" aria-hidden="true" />
                              Bantuan CS
                            </a>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </section>
                ) : order.wallet_refund_state === "claimable" && order.fulfillment_status === "failed" ? (
                  <NataRefundClaim key={order.invoice_number} order={order} help={helpWaHref}
                    refresh={() => void fetchInvoice({ manual: true })} />
                ) : order.fulfillment_status === "refunded" &&
                  (order.payment_provider === "nata_member_balance" || order.wallet_refund_state === "credited") ? (
                  <section className="nata-elevated-panel p-6">
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] px-3 py-1 text-xs font-bold text-[var(--nata-good-ink)]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Refund selesai
                    </div>
                    <h2 className="mt-3 text-lg font-extrabold text-[var(--nata-text)]">
                      Dana {formatIdr(order.payable_amount_idr)} Kembali ke Saldo Member
                    </h2>
                    <p className="nata-topup-copy mt-1.5 text-sm text-[var(--nata-muted)]">
                      Server penyedia gagal memproses pesanan ini, sehingga dana telah dikembalikan
                      penuh ke saldo member NataGamestore penerima.
                      {order.provider_message ? ` Catatan server: ${order.provider_message}` : ""}
                    </p>
                    <div className="nata-no-print mt-5 flex flex-wrap gap-2.5">
                      <a href={resolveNataHref("/masuk?tab=wallet")} className="nata-btn-secondary">Lihat mutasi saldo</a>
                      <a href={repeatOrderHref} className="nata-btn-primary">
                        <Repeat className="h-4 w-4" aria-hidden="true" />
                        Coba Pesan Ulang
                      </a>
                      {helpWaHref ? (
                        <a
                          href={helpWaHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="nata-btn-secondary !min-h-[44px]"
                        >
                          <MessageCircle className="h-4 w-4" aria-hidden="true" />
                          Hubungi CS
                        </a>
                      ) : null}
                    </div>
                  </section>
                ) : order.fulfillment_status === "refunded" ? (
                  <section className="nata-elevated-panel space-y-3 p-6">
                    <h2 className="font-bold">Refund tercatat oleh admin</h2>
                    <p>Hubungi CS untuk rincian metode dan bukti pengembalian dana.</p>
                    {helpWaHref && <a href={helpWaHref} className="nata-btn-secondary">Hubungi CS</a>}
                  </section>
                ) : isFailed ? (
                  <section className="nata-elevated-panel p-6">
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] px-3 py-1 text-xs font-bold text-[var(--nata-bad-ink)]">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      {order.payment_status === "expired"
                        ? "Tagihan Kedaluwarsa"
                        : isReview
                          ? "Sedang Ditinjau Tim"
                          : "Pengiriman Gagal"}
                    </div>
                    <h2 className="mt-3 text-lg font-extrabold text-[var(--nata-text)]">
                      {order.payment_status === "expired"
                        ? "Batas Waktu QRIS Sudah Lewat"
                        : "Pesanan Membutuhkan Pengecekan"}
                    </h2>
                    <p className="nata-topup-copy mt-1.5 text-sm leading-relaxed text-[var(--nata-muted)]">
                      {order.provider_message
                        ? `Keterangan sistem: ${order.provider_message}`
                        : order.payment_status === "expired"
                          ? "Kode QRIS otomatis dinonaktifkan setelah 15 menit agar verifikasi kode unik tetap akurat. Anda dapat membuat pesanan baru kapan saja."
                          : "Tim kami akan membantu memeriksa transaksi Anda. Sertakan nomor invoice saat menghubungi CS WhatsApp."}
                    </p>
                    <div className="nata-no-print mt-5 flex flex-wrap gap-2.5">
                      {order.payment_status === "expired" ? (
                        <a href={repeatOrderHref} className="nata-btn-primary">
                          <Repeat className="h-4 w-4" aria-hidden="true" />
                          Buat Pesanan Baru
                        </a>
                      ) : helpWaHref ? (
                        <a
                          href={helpWaHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="nata-btn-primary"
                        >
                          <MessageCircle className="h-4 w-4" aria-hidden="true" />
                          Hubungi CS WhatsApp
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={handleManualPaymentCheck}
                        disabled={polling}
                        className="nata-btn-secondary !min-h-[44px]"
                      >
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        Cek Ulang Status
                      </button>
                    </div>
                  </section>
                ) : null}
              </div>

              {/* KOLOM KANAN: RINGKASAN PESANAN & STRUK LENGKAP */}
              <aside aria-label="Ringkasan pesanan" className="lg:sticky lg:top-20 lg:col-span-5">
                <div className="nata-card overflow-hidden">
                  {/* Identitas Produk & Ikon Resmi */}
                  <div className="flex items-center gap-3.5 border-b border-[var(--nata-border)] p-5">
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)]">
                      <NataGameAppIcon
                        slug={order.game_slug}
                        name={order.game_name}
                        category={inferNataCategory(order.category, order.game_slug)}
                        className="h-full w-full"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <NataItemCurrencyIcon
                          gameSlug={order.game_slug}
                          skuName={order.product_name}
                          brand={order.brand}
                          alt=""
                          size={18}
                        />
                        <h2 className="truncate text-sm font-extrabold text-[var(--nata-text)]">
                          {order.product_name}
                        </h2>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[var(--nata-muted)]">
                        {order.game_name} · {order.category}
                      </p>
                    </div>
                  </div>

                  {/* Tujuan Pengiriman */}
                  <div className="border-b border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-5 py-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[var(--nata-muted)]">
                          Nomor / ID Tujuan
                        </div>
                        <div className="nata-mono mt-0.5 truncate text-sm font-bold text-[var(--nata-text)]">
                          {order.target_zone_id
                            ? `${order.target_user_id} (${order.target_zone_id})`
                            : order.target_user_id}
                        </div>
                        {order.target_nickname ? (
                          /e-?money|e-?wallet/i.test(order.category) ? (
                            <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-[var(--nata-muted)]">
                              <Check
                                className="h-3.5 w-3.5 shrink-0 text-[var(--nata-good-ink)]"
                                aria-hidden="true"
                              />
                              <span className="truncate">
                                Pemilik {order.brand || "akun"}:{" "}
                                <strong className="font-bold text-[var(--nata-text)]">
                                  {order.target_nickname}
                                </strong>
                              </span>
                            </div>
                          ) : (
                            <div className="mt-0.5 truncate text-xs font-medium text-[var(--nata-muted)]">
                              Nama akun: {order.target_nickname}
                            </div>
                          )
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(
                            "target",
                            "Nomor tujuan",
                            order.target_zone_id
                              ? `${order.target_user_id} (${order.target_zone_id})`
                              : order.target_user_id,
                          )
                        }
                        aria-label="Salin nomor atau ID tujuan"
                        className="nata-no-print inline-flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] transition-colors hover:border-[var(--nata-border-strong)] hover:text-[var(--nata-text)]"
                      >
                        {copiedField === "target" ? (
                          <Check
                            className="h-3.5 w-3.5 text-[var(--nata-good-ink)]"
                            aria-hidden="true"
                          />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Rincian Biaya & Metadata */}
                  <div className="p-5">
                    <dl className="space-y-2.5 text-xs sm:text-[13px]">
                      <div className="flex justify-between gap-4">
                        <dt className="text-[var(--nata-muted)]">Waktu Pesanan</dt>
                        <dd className="nata-mono text-right font-medium text-[var(--nata-text)]">
                          {formatInvoiceDateTime(order.created_at)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-[var(--nata-muted)]">WhatsApp Pemesan</dt>
                        <dd className="nata-mono text-right font-medium text-[var(--nata-text)]">
                          {order.guest_whatsapp_masked}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-[var(--nata-muted)]">Metode Pembayaran</dt>
                        <dd className="text-right font-semibold text-[var(--nata-text)]">
                          {order.payment_provider === "nata_member_balance"
                            ? "Saldo Member"
                            : order.payment_issuer || "QRIS Otomatis"}
                        </dd>
                      </div>

                      <div className="nata-ticket-cut my-3 pt-3">
                        <div className="space-y-2">
                          <div className="flex justify-between gap-4">
                            <dt className="text-[var(--nata-muted)]">Harga Item</dt>
                            <dd className="nata-num font-medium text-[var(--nata-text)]">
                              {formatIdr(order.base_price_idr)}
                            </dd>
                          </div>
                          {order.discount_idr > 0 ? (
                            <div className="flex justify-between gap-4 font-semibold text-[var(--nata-good-ink)]">
                              <dt>Diskon ({order.voucher_code})</dt>
                              <dd className="nata-num">-{formatIdr(order.discount_idr)}</dd>
                            </div>
                          ) : null}
                          {order.admin_fee_idr > 0 ? (
                            <div className="flex justify-between gap-4">
                              <dt className="text-[var(--nata-muted)]">Biaya Admin</dt>
                              <dd className="nata-num font-medium text-[var(--nata-text)]">
                                {formatIdr(order.admin_fee_idr)}
                              </dd>
                            </div>
                          ) : null}
                          {order.payment_provider !== "nata_member_balance" ? (
                            <div className="flex justify-between gap-4">
                              <dt className="text-[var(--nata-muted)]">Kode Unik Verifikasi</dt>
                              <dd className="nata-num font-medium text-[var(--nata-text)]">
                                +{order.unique_code}
                              </dd>
                            </div>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-baseline justify-between gap-4 border-t border-[var(--nata-border)] pt-3">
                        <dt className="text-sm font-bold text-[var(--nata-text)]">Total Dibayar</dt>
                        <dd className="nata-mono text-lg font-extrabold text-[var(--nata-accent)]">
                          {formatIdr(order.payable_amount_idr)}
                        </dd>
                      </div>
                    </dl>

                    {helpWaHref ? (
                      <div className="nata-no-print mt-5 border-t border-[var(--nata-border)] pt-4">
                        <a
                          href={helpWaHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 text-xs font-semibold text-[var(--nata-text)] transition-colors hover:border-[var(--nata-border-strong)]"
                        >
                          <MessageCircle
                            className="h-4 w-4 text-[var(--nata-muted)]"
                            aria-hidden="true"
                          />
                          Butuh bantuan? Hubungi CS WhatsApp
                        </a>
                      </div>
                    ) : null}
                  </div>
                </div>
              </aside>
            </div>
          </div>
        )}
      </div>
    </NataShell>
  );
}
