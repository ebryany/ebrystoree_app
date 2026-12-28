import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Download,
  Eye,
  EyeOff,
  Gift,
  History,
  Loader2,
  LogOut,
  MessageCircle,
  Pause,
  Phone,
  Play,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  ShieldCheck,
  User,
  Wallet,
  X,
} from "@/components/icons/lucide-compat";
import {
  checkNataMemberTopupStatusFn,
  createNataMemberTopupFn,
  getNataMemberWalletFn,
  listNataMemberRewardsFn,
  loginNataMemberFn,
  logoutNataMemberFn,
  redeemNataMemberRewardFn,
  registerNataMemberFn,
} from "@/lib/natagamestore/storefront.functions";
import {
  formatIdr,
  formatNataFulfillmentStatusLabel,
  formatNataPaymentStatusLabel,
  NATA_TOPUP_PRESET_AMOUNTS,
  normalizeWhatsappNumber,
  resolveNataHref,
  type NataGuestOrderView,
  type NataLang,
  type NataMemberSessionUser,
  type NataMemberTopupItem,
  type NataWalletLedgerItem,
} from "@/lib/natagamestore/types";

import {MemberLibrary,NataMissions,Reorder} from "./nata-library";
export type NataMemberTabKey = "orders" | "wallet" | "rewards";

function formatTopupCountdown(expiresAtIso: string, nowMs: number): string {
  const diff = Math.max(0, Date.parse(expiresAtIso) - nowMs);
  const sec = Math.floor(diff / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function buildResetPasswordWaHref(rawPhone: string | undefined, brandName: string): string | null {
  const norm = normalizeWhatsappNumber(rawPhone ?? "");
  if (!/^08[0-9]{8,12}$/.test(norm)) return null;
  const msg = `Halo CS ${brandName}, saya lupa kata sandi akun member dan ingin meminta bantuan reset.`;
  return `https://wa.me/62${norm.slice(1)}?text=${encodeURIComponent(msg)}`;
}

interface BenefitSlide {
  id: string;
  titleId: string;
  titleEn: string;
  subId: string;
  subEn: string;
  art: "ring" | "shield" | "bolt" | "crown" | "guest";
}

const BENEFIT_SLIDES: BenefitSlide[] = [
  {
    id: "poin",
    titleId: "Transaksi lebih hemat dengan cashback Nata Poin",
    titleEn: "Save on every checkout with Nata Points cashback",
    subId: "Member baru langsung menerima bonus 100 Nata Poin setelah daftar.",
    subEn: "New members receive 100 welcome Nata Points right away.",
    art: "ring",
  },
  {
    id: "history",
    titleId: "Riwayat pesanan dan struk SN tersimpan otomatis",
    titleEn: "Order history and SN receipts saved automatically",
    subId: "Akses ulang token PLN, voucher game, dan diamond dari perangkat mana saja.",
    subEn: "Revisit PLN tokens, vouchers, and diamond receipts from any device.",
    art: "shield",
  },
  {
    id: "flash",
    titleId: "Akses cepat promo Nata Gaming Fest",
    titleEn: "Direct access to Nata Gaming Fest deals",
    subId: "Pantau potongan harga terbatas dengan kuota real-time.",
    subEn: "Track limited discounts with real-time remaining quotas.",
    art: "bolt",
  },
  {
    id: "tournament",
    titleId: "Ikuti turnamen komunitas bersama skuad Anda",
    titleEn: "Compete in community tournaments with your squad",
    subId: "Daftar MLBB, Free Fire, dan PUBG dengan verifikasi slot atomik.",
    subEn: "Register for MLBB, Free Fire, and PUBG cups cleanly.",
    art: "crown",
  },
  {
    id: "guest",
    titleId: "Guest Checkout tetap terbuka kapan saja",
    titleEn: "Guest Checkout remains open anytime",
    subId: "Bayar lewat QRIS 0% biaya admin tanpa wajib login.",
    subEn: "Pay via zero-fee QRIS without creating an account.",
    art: "guest",
  },
];

function BenefitEmblemArt({ kind, compact = false }: { kind: BenefitSlide["art"]; compact?: boolean }) {
  const cls = compact ? "h-16 w-16 shrink-0" : "h-24 w-24 shrink-0";
  switch (kind) {
    case "ring":
      return (
        <svg viewBox="0 0 120 120" className={cls} aria-hidden="true">
          <defs>
            <linearGradient id="nataGoldRing" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FDE68A" />
              <stop offset="50%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
          </defs>
          <ellipse
            cx="60"
            cy="60"
            rx="34"
            ry="44"
            transform="rotate(24 60 60)"
            fill="none"
            stroke="url(#nataGoldRing)"
            strokeWidth="12"
          />
          <ellipse
            cx="60"
            cy="60"
            rx="28"
            ry="38"
            transform="rotate(24 60 60)"
            fill="none"
            stroke="#FEF3C7"
            strokeOpacity="0.55"
            strokeWidth="2"
          />
        </svg>
      );
    case "shield":
      return (
        <svg viewBox="0 0 120 120" className={cls} aria-hidden="true">
          <path
            d="M60 14L96 28V58C96 81 80 97 60 106C40 97 24 81 24 58V28L60 14Z"
            fill="#141518"
            stroke="#F59E0B"
            strokeWidth="4.5"
          />
          <path d="M44 60L55 71L78 46" fill="none" stroke="#FBBF24" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "bolt":
      return (
        <svg viewBox="0 0 120 120" className={cls} aria-hidden="true">
          <circle cx="60" cy="60" r="42" fill="#141518" stroke="#E11D48" strokeWidth="3.5" />
          <polygon points="66,24 38,64 58,64 52,96 82,54 62,54" fill="#FBBF24" />
        </svg>
      );
    case "crown":
      return (
        <svg viewBox="0 0 120 120" className={cls} aria-hidden="true">
          <path
            d="M24 82L32 40L50 56L60 34L70 56L88 40L96 82H24Z"
            fill="#F59E0B"
            stroke="#FEF3C7"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <rect x="26" y="88" width="68" height="8" rx="4" fill="#E11D48" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 120 120" className={cls} aria-hidden="true">
          <rect x="24" y="24" width="72" height="72" rx="16" fill="#141518" stroke="#F59E0B" strokeWidth="3.5" />
          <rect x="36" y="36" width="16" height="16" rx="3" fill="#FBBF24" />
          <rect x="68" y="36" width="16" height="16" rx="3" fill="#FBBF24" />
          <rect x="36" y="68" width="16" height="16" rx="3" fill="#FBBF24" />
          <rect x="64" y="64" width="20" height="20" rx="4" fill="#E11D48" />
        </svg>
      );
  }
}

export interface NataMemberPanelProps {
  variant: "modal" | "page";
  active?: boolean;
  initialTab?: NataMemberTabKey;
  onClose?: () => void;
  brandName: string;
  whatsappCs?: string;
  lang: NataLang;
  member: NataMemberSessionUser | null;
  recentOrders: NataGuestOrderView[];
  onAuthChanged: () => void;
}

/**
 * Konten Auth, Dompet Saldo & Reward Member NataGamestore (adaptif Light & Dark Precision SaaS).
 * - `variant="modal"`: dipakai pada pop-up Desktop (>=1024px)
 * - `variant="page"`: dipakai pada halaman penuh Mobile & `/masuk` tanpa pop-up
 */
export function NataMemberAuthPanel({
  variant,
  active = true,
  initialTab = "orders",
  onClose,
  brandName,
  whatsappCs,
  lang,
  member,
  recentOrders,
  onAuthChanged,
}: NataMemberPanelProps) {
  const [slideIdx, setSlideIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [mode, setMode] = useState<"login" | "register">("login");

  const [identifier, setIdentifier] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // State Dompet Saldo & Top-Up QRIS Member
  const qc = useQueryClient();
  const [memberTab, setMemberTab] = useState<NataMemberTabKey>(initialTab);
  const [showTopupForm, setShowTopupForm] = useState(false);
  const [topupAmountInput, setTopupAmountInput] = useState("25000");
  const [topupLoading, setTopupLoading] = useState(false);
  const [topupError, setTopupError] = useState<string | null>(null);
  const [activeTopup, setActiveTopup] = useState<NataMemberTopupItem | null>(null);
  const [dismissedTopupId, setDismissedTopupId] = useState<string | null>(null);
  const [topupQrUrl, setTopupQrUrl] = useState<string | null>(null);
  const [checkingTopup, setCheckingTopup] = useState(false);
  const [copiedTopupAmt, setCopiedTopupAmt] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // State Penukaran Reward Nata Poin
  const [redeemTargetId, setRedeemTargetId] = useState<string | null>(null);
  const [redeemNote, setRedeemNote] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [rewardFeedback, setRewardFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    if (active && initialTab) {
      setMemberTab(initialTab);
    }
  }, [active, initialTab]);

  const walletQ = useQuery({
    queryKey: ["nata-member-wallet", member?.id],
    queryFn: () => getNataMemberWalletFn(),
    enabled: Boolean(member && active),
    staleTime: 20_000,
  });

  const rewardsQ = useQuery({
    queryKey: ["nata-member-rewards", member?.id],
    queryFn: () => listNataMemberRewardsFn(),
    enabled: Boolean(member && active && memberTab === "rewards"),
    staleTime: 30_000,
  });

  const liveBalanceIdr =
    walletQ.data?.authenticated ? walletQ.data.balanceIdr : member?.balanceIdr ?? 0;
  const walletLedger: NataWalletLedgerItem[] =
    walletQ.data?.authenticated ? walletQ.data.ledger : [];
  const qrisTopupReady = walletQ.data?.authenticated ? walletQ.data.qrisReady : true;
  const livePoints =
    rewardsQ.data?.authenticated ? rewardsQ.data.points : member?.points ?? 0;

  // Sinkronkan tagihan top-up pending terbaru kecuali yang baru saja ditutup lewat "Ubah Nominal"
  useEffect(() => {
    if (!walletQ.data?.authenticated || activeTopup) return;
    const pending = walletQ.data.topups.find(
      (t) =>
        t.status === "pending" &&
        t.id !== dismissedTopupId &&
        Date.parse(t.expires_at) > Date.now() &&
        t.qr_payload,
    );
    if (pending) {
      setActiveTopup(pending);
    }
  }, [walletQ.data, activeTopup, dismissedTopupId]);

  // Countdown 1 detik untuk QRIS isi saldo aktif
  useEffect(() => {
    if (!active || !activeTopup || activeTopup.status !== "pending") return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active, activeTopup]);

  // Render QRIS dinamis client-side untuk tagihan top-up saldo aktif
  useEffect(() => {
    if (!activeTopup?.qr_payload || activeTopup.status !== "pending") {
      setTopupQrUrl(null);
      return;
    }
    let alive = true;
    void QRCode.toDataURL(activeTopup.qr_payload, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#0B0E14", light: "#FFFFFF" },
    })
      .then((url) => {
        if (alive) setTopupQrUrl(url);
      })
      .catch(() => {
        if (alive) setTopupQrUrl(null);
      });
    return () => {
      alive = false;
    };
  }, [activeTopup?.qr_payload, activeTopup?.status]);

  // Auto-poll status pembayaran top-up QRIS tiap 8 detik HANYA saat modal/halaman aktif
  useEffect(() => {
    if (!active || !activeTopup || activeTopup.status !== "pending") return;
    const timer = window.setInterval(() => {
      void handleCheckTopupStatus(activeTopup.id, true);
    }, 8_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, activeTopup?.id, activeTopup?.status]);

  const handleDownloadTopupQr = () => {
    if (!topupQrUrl || !activeTopup) return;
    const link = document.createElement("a");
    link.href = topupQrUrl;
    link.download = `QRIS-Saldo-${activeTopup.topup_number}.png`;
    link.click();
  };

  const handleRedeemReward = async (itemId: string) => {
    if (redeemNote.trim().length < 3) {
      setRewardFeedback({
        ok: false,
        msg: "Isi ID Game / nomor tujuan minimal 3 karakter sebelum menukar poin.",
      });
      return;
    }
    setRedeeming(true);
    setRewardFeedback(null);
    try {
      const res = await redeemNataMemberRewardFn({
        data: { itemId, targetNote: redeemNote.trim() },
      });
      if (!res.ok) {
        setRewardFeedback({ ok: false, msg: res.error });
        return;
      }
      setRewardFeedback({
        ok: true,
        msg: `Klaim berhasil! Sisa Nata Poin Anda: ${res.remainingPoints.toLocaleString("id-ID")} Poin.`,
      });
      setRedeemTargetId(null);
      setRedeemNote("");
      await qc.invalidateQueries({ queryKey: ["nata-member-rewards"] });
      onAuthChanged();
    } catch {
      setRewardFeedback({ ok: false, msg: "Gagal memproses klaim reward. Coba lagi." });
    } finally {
      setRedeeming(false);
    }
  };

  const handleCreateTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number.parseInt(topupAmountInput.replace(/[^0-9]/g, ""), 10) || 0;
    const minTopup = walletQ.data?.authenticated ? walletQ.data.qrisMinTopup : 5000;
    const maxTopup = walletQ.data?.authenticated ? walletQ.data.qrisMaxTopup : 500_000;
    if (numeric < minTopup || numeric > maxTopup) {
      setTopupError(
        `Nominal isi saldo harus antara ${formatIdr(minTopup)} sampai ${formatIdr(maxTopup)}.`,
      );
      return;
    }
    setTopupLoading(true);
    setTopupError(null);
    try {
      const idemKey =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? `ntup_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`
          : `ntup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      const res = await createNataMemberTopupFn({
        data: { amountIdr: numeric, idempotencyKey: idemKey },
      });
      if (!res.ok) {
        setTopupError(res.error);
        return;
      }
      setDismissedTopupId(null);
      setActiveTopup(res.topup);
      setShowTopupForm(true);
      await qc.invalidateQueries({ queryKey: ["nata-member-wallet"] });
    } catch {
      setTopupError("Gagal membuat QRIS isi saldo. Coba lagi.");
    } finally {
      setTopupLoading(false);
    }
  };

  const handleCheckTopupStatus = async (topupId: string, silent = false) => {
    if (!silent) setCheckingTopup(true);
    try {
      const res = await checkNataMemberTopupStatusFn({ data: { topupId } });
      if (!res.ok) {
        if (!silent) setTopupError(res.error);
        return;
      }
      if (res.paid) {
        setActiveTopup(null);
        setShowTopupForm(false);
        setSuccessMsg(
          `Saldo berhasil masuk! Saldo Anda sekarang ${formatIdr(res.balanceIdr)}.`,
        );
        await qc.invalidateQueries({ queryKey: ["nata-member-wallet"] });
        onAuthChanged();
      } else if (res.status === "expired") {
        setActiveTopup(null);
        setTopupError("QRIS isi saldo sudah kedaluwarsa. Buat tagihan baru.");
        await qc.invalidateQueries({ queryKey: ["nata-member-wallet"] });
      }
    } finally {
      if (!silent) setCheckingTopup(false);
    }
  };

  useEffect(() => {
    if (!active || paused) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % BENEFIT_SLIDES.length);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [active, paused]);

  const activeSlide = BENEFIT_SLIDES[slideIdx] ?? BENEFIT_SLIDES[0];

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await loginNataMemberFn({
        data: { identifier: identifier.trim(), password },
      });
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      setPassword("");
      setSuccessMsg(lang === "en" ? "Signed in successfully." : "Berhasil masuk ke akun member.");
      onAuthChanged();
    } catch {
      setErrorMsg(lang === "en" ? "Connection error. Please try again." : "Gagal terhubung ke server.");
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await registerNataMemberFn({
        data: {
          displayName: displayName.trim(),
          whatsapp: whatsapp.trim(),
          email: email.trim(),
          password,
        },
      });
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      setPassword("");
      setSuccessMsg(
        lang === "en"
          ? "Account created! 100 Nata Points credited."
          : "Akun berhasil dibuat! Bonus 100 Nata Poin telah ditambahkan.",
      );
      onAuthChanged();
    } catch {
      setErrorMsg(lang === "en" ? "Registration failed. Please retry." : "Gagal mendaftar saat ini.");
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await logoutNataMemberFn();
      setActiveTopup(null);
      setDismissedTopupId(null);
      setShowTopupForm(false);
      setTopupError(null);
      qc.removeQueries({ queryKey: ["nata-member-wallet"] });
      qc.removeQueries({ queryKey: ["nata-member-rewards"] });
      qc.removeQueries({ queryKey: ["nata-library"] });
      onAuthChanged();
    } finally {
      setLoading(false);
    }
  };

  const resetWaHref = buildResetPasswordWaHref(whatsappCs, brandName);
  const HeadingTag = variant === "page" ? "h1" : "h2";

  return (
    <div
      data-account={member ? "member" : "guest"}
      className={
        variant === "page"
          ? "grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start"
          : "grid grid-cols-1 md:grid-cols-12"
      }
    >
      {/* Panel Benefit Member (Adaptif Light & Dark Precision SaaS) */}
      <div
        className={
          variant === "page"
            ? "nata-card flex flex-col justify-between p-5 sm:p-7 lg:col-span-5"
            : "flex flex-col justify-between border-b border-[var(--nata-border)] bg-[var(--nata-rail)] p-6 md:col-span-5 md:border-b-0 md:border-r"
        }
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--nata-muted)]">
              {lang === "en" ? `Member Benefits · ${brandName}` : `Benefit Member · ${brandName}`}
            </p>
            <button
              type="button"
              onClick={() => setPaused((v) => !v)}
              aria-label={paused ? "Putar otomatis benefit" : "Jeda otomatis benefit"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
            >
              {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
            </button>
          </div>

          <div className="mt-2.5 flex items-center gap-1.5" role="group" aria-label="Slide benefit member">
            {BENEFIT_SLIDES.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                aria-label={`Benefit ${idx + 1}: ${lang === "en" ? s.titleEn : s.titleId}`}
                aria-current={idx === slideIdx ? "true" : undefined}
                onClick={() => setSlideIdx(idx)}
                className="nata-white-bar"
              />
            ))}
          </div>
        </div>

        <div className={variant === "page" ? "mt-5 flex items-center gap-4 py-2" : "mt-8 flex items-center gap-4 py-5"}>
          <BenefitEmblemArt kind={activeSlide.art} compact={variant === "page"} />
          <div className="min-w-0">
            <p className="nata-display text-base font-bold leading-snug text-[var(--nata-text)] sm:text-lg">
              {lang === "en" ? activeSlide.titleEn : activeSlide.titleId}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--nata-muted)]">
              {lang === "en" ? activeSlide.subEn : activeSlide.subId}
            </p>
          </div>
        </div>

        <p className="sr-only" role="status" aria-live="polite">
          {`Slide ${slideIdx + 1} dari ${BENEFIT_SLIDES.length}: ${activeSlide.titleId}`}
        </p>

        <div className="mt-4 flex items-center gap-2 border-t border-[var(--nata-border)] pt-3.5 text-[11px] text-[var(--nata-muted)]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--nata-gold-text)]" />
          <span>
            {lang === "en"
              ? "Account, wallet balance & SN history protected 24/7"
              : "Akun, saldo dompet & riwayat struk SN terproteksi penuh"}
          </span>
        </div>
      </div>

      {/* Panel Form Masuk / Daftar atau Profil Member */}
      <div
        className={
          variant === "page"
            ? "nata-card p-5 sm:p-7 lg:col-span-7"
            : "bg-[var(--nata-surface)] p-6 md:col-span-7"
        }
      >
        {variant === "modal" ? (
          <div className="mb-2 flex justify-end">
            <form method="dialog">
              <button
                type="submit"
                value="close"
                autoFocus
                aria-label="Tutup jendela member"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </form>
          </div>
        ) : null}

        {member ? (
          <div className="nata-account space-y-5">
            <div className="nata-identity flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--nata-accent)] text-sm font-extrabold text-white">
                {member.displayName.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <HeadingTag
                  id="nata-member-modal-heading"
                  className="truncate text-lg font-bold text-[var(--nata-text)]"
                >
                  {member.displayName}
                </HeadingTag>
                <p className="nata-mono text-xs text-[var(--nata-muted)]">{member.whatsappMasked}</p>
              </div>
            </div>

            {/* Kartu Dompet Saldo + Nata Poin */}
            <div className="nata-balances grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="flex flex-col justify-between rounded-xl border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] px-4 py-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--nata-muted)]">
                      {lang === "en" ? "Wallet balance" : "Saldo dompet"}
                    </p>
                    <p className="nata-num mt-0.5 text-xl font-extrabold text-[var(--nata-text)]">
                      {formatIdr(liveBalanceIdr)}
                    </p>
                  </div>
                  <Wallet className="h-5 w-5 shrink-0 text-[var(--nata-gold-text)]" />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowTopupForm((v) => !v);
                    setTopupError(null);
                  }}
                  className="mt-3 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--nata-accent)] px-3 text-xs font-bold text-[var(--nata-accent-ink)] transition-opacity hover:opacity-90"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {showTopupForm ? "Tutup Isi Saldo" : "Isi Saldo QRIS"}
                </button>
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] px-4 py-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--nata-muted)]">
                      {lang === "en" ? "Nata points" : "Nata Poin"}
                    </p>
                    <p className="nata-num mt-0.5 text-xl font-extrabold text-[var(--nata-gold-text)]">
                      {livePoints.toLocaleString("id-ID")} Poin
                    </p>
                  </div>
                  <Crown className="h-5 w-5 shrink-0 text-[var(--nata-gold-text)]" />
                </div>
                <button
                  type="button"
                  onClick={() => setMemberTab("rewards")}
                  className="mt-3 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] px-3 text-xs font-bold text-[var(--nata-text)] transition-colors hover:border-[var(--nata-accent)]"
                >
                  <Gift className="h-3.5 w-3.5 text-[var(--nata-gold-text)]" />
                  {lang === "en" ? "Redeem points" : "Tukar poin"}
                </button>
              </div>
            </div>

            {successMsg ? (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--nata-good-ink)]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            ) : null}

            {/* Panel Isi Saldo Member via QRIS Otomatis */}
            {showTopupForm || activeTopup ? (
              <div className="rounded-xl border border-[var(--nata-border-strong)] bg-[var(--nata-bg)] p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <QrCode className="h-4 w-4 text-[var(--nata-accent)]" />
                    <h3 className="text-xs font-bold text-[var(--nata-text)]">
                      Isi Saldo Member via QRIS Otomatis
                    </h3>
                  </div>
                  {activeTopup ? (
                    <div className="flex items-center gap-2">
                      <span className="nata-mono text-[11px] font-bold text-[var(--nata-gold-text)]">
                        {activeTopup.topup_number}
                      </span>
                      <span className="nata-mono inline-flex items-center gap-1 rounded-md border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-1.5 py-0.5 text-[10.5px] font-bold text-[var(--nata-warn-ink)]">
                        <Clock className="h-3 w-3" />
                        {formatTopupCountdown(activeTopup.expires_at, nowMs)}
                      </span>
                    </div>
                  ) : null}
                </div>

                {activeTopup && activeTopup.status === "pending" ? (
                  <div className="space-y-3">
                    <div className="nata-qr-paper flex flex-col items-center">
                      {topupQrUrl ? (
                        <img
                          src={topupQrUrl}
                          alt={`QRIS Isi Saldo ${activeTopup.topup_number}`}
                          className="h-44 w-44 object-contain"
                        />
                      ) : (
                        <div className="flex h-44 w-44 items-center justify-center text-xs text-slate-500">
                          Menyiapkan QRIS...
                        </div>
                      )}
                      <span className="mt-1.5 text-[10px] font-bold text-slate-700">
                        Scan QRIS dari DANA / GoPay / OVO / ShopeePay / M-Banking
                      </span>
                    </div>

                    <div className="rounded-lg border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] p-3">
                      <p className="text-[11px] text-[var(--nata-muted)]">
                        Transfer Nominal Tepat (Saldo masuk {formatIdr(activeTopup.base_amount_idr)} + kode unik +{activeTopup.unique_code})
                      </p>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <span className="nata-mono text-lg font-extrabold text-[var(--nata-accent)]">
                          {formatIdr(activeTopup.payable_amount_idr)}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(String(activeTopup.payable_amount_idr));
                              setCopiedTopupAmt(true);
                              window.setTimeout(() => setCopiedTopupAmt(false), 1800);
                            } catch {
                              // Abaikan
                            }
                          }}
                          className="nata-btn-secondary !min-h-[34px] !py-1 !px-2.5 !text-[11px]"
                        >
                          {copiedTopupAmt ? <Check className="h-3 w-3 text-[var(--nata-good-ink)]" /> : <Copy className="h-3 w-3" />}
                          {copiedTopupAmt ? "Disalin" : "Salin"}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={checkingTopup}
                        onClick={() => void handleCheckTopupStatus(activeTopup.id)}
                        className="nata-btn-primary flex-1 !py-2 !text-xs"
                      >
                        {checkingTopup ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        Cek Status
                      </button>
                      <button
                        type="button"
                        disabled={!topupQrUrl}
                        onClick={handleDownloadTopupQr}
                        className="nata-btn-secondary !py-2 !text-xs"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Simpan QR
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDismissedTopupId(activeTopup.id);
                          setActiveTopup(null);
                          setShowTopupForm(true);
                        }}
                        className="nata-btn-secondary !py-2 !text-xs"
                      >
                        Ubah Nominal
                      </button>
                    </div>
                  </div>
                ) : !qrisTopupReady ? (
                  <p className="rounded-lg border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-3 py-2.5 text-xs font-medium text-[var(--nata-warn-ink)]">
                    Pembayaran QRIS isi saldo sedang tidak aktif sementara. Silakan hubungi CS WhatsApp.
                  </p>
                ) : (
                  <form onSubmit={handleCreateTopup} className="space-y-3">
                    <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                      {NATA_TOPUP_PRESET_AMOUNTS.map((amt) => {
                        const selected = topupAmountInput === String(amt);
                        return (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => {
                              setTopupAmountInput(String(amt));
                              setTopupError(null);
                            }}
                            className={`nata-num min-h-9 rounded-lg border py-1.5 text-[11px] font-bold transition-colors ${
                              selected
                                ? "border-[var(--nata-accent)] bg-[var(--nata-accent-soft)] text-[var(--nata-accent-soft-ink)]"
                                : "border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-text)] hover:border-[var(--nata-border-strong)]"
                            }`}
                          >
                            {amt / 1000}rb
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={topupAmountInput}
                        onChange={(e) => {
                          setTopupAmountInput(e.target.value.replace(/[^0-9]/g, ""));
                          setTopupError(null);
                        }}
                        placeholder="Nominal minimal 5000"
                        aria-label="Nominal isi saldo rupiah"
                        className="nata-input nata-mono !py-2 !text-xs"
                      />
                      <button
                        type="submit"
                        disabled={topupLoading}
                        className="nata-btn-primary shrink-0 !py-2 !px-4 !text-xs"
                      >
                        {topupLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Buat QRIS"}
                      </button>
                    </div>

                    {topupError ? (
                      <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-[var(--nata-bad-ink)]">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{topupError}</span>
                      </p>
                    ) : (
                      <p className="flex items-center gap-1.5 text-[11px] text-[var(--nata-muted)]">
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>Saldo masuk otomatis dalam 8-15 detik setelah QRIS dibayar.</span>
                      </p>
                    )}
                  </form>
                )}
              </div>
            ) : null}

            {active && <MemberLibrary key={member.id} owner={member.id} orders={recentOrders}/>}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="nata-account-tabs" role="group" aria-label={lang === "en" ? "Account activity" : "Aktivitas akun"}>
                  <button
                    type="button"
                    aria-pressed={memberTab === "orders"}
                    onClick={() => setMemberTab("orders")}
                    className={`min-h-8 rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                      memberTab === "orders"
                        ? "bg-[var(--nata-surface-2)] text-[var(--nata-text)]"
                        : "text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                    }`}
                  >
                    {lang === "en" ? "Orders" : "Transaksi"} ({recentOrders.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={memberTab === "wallet"}
                    onClick={() => setMemberTab("wallet")}
                    className={`inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                      memberTab === "wallet"
                        ? "bg-[var(--nata-surface-2)] text-[var(--nata-text)]"
                        : "text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                    }`}
                  >
                    <History className="h-3 w-3" />
                    {lang === "en" ? "Ledger" : "Mutasi"} ({walletLedger.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={memberTab === "rewards"}
                    onClick={() => setMemberTab("rewards")}
                    className={`inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                      memberTab === "rewards"
                        ? "bg-[var(--nata-surface-2)] text-[var(--nata-text)]"
                        : "text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                    }`}
                  >
                    <Gift className="h-3 w-3" />
                    Reward
                  </button>
                </div>
                <a
                  href={resolveNataHref("/lacak")}
                  className="text-xs font-semibold text-[var(--nata-text)] hover:underline"
                >
                  {lang === "en" ? "Track Invoice" : "Lacak Invoice"}
                </a>
              </div>

              {memberTab === "orders" ? (
                recentOrders.length === 0 ? (
                  <p className="mt-2.5 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)] p-4 text-xs text-[var(--nata-muted)]">
                    {lang === "en"
                      ? "No orders recorded on this member account yet."
                      : "Belum ada transaksi yang tercatat di akun member ini."}
                  </p>
                ) : (
                  <ul className="nata-thin-scroll mt-2.5 max-h-52 divide-y divide-[var(--nata-border)] overflow-y-auto rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)]">
                    {recentOrders.map((ord) => (
                      <li key={ord.invoice_number} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                        <div className="min-w-0">
                          <a
                            href={resolveNataHref(`/invoice/${ord.invoice_number}`)}
                            className="block truncate font-semibold text-[var(--nata-text)] hover:underline"
                          >
                            {ord.product_name}
                          </a>
                          <Reorder order={ord} owner={member.id}/>
                          <p className="nata-mono text-[11px] text-[var(--nata-subtle)]">
                            {ord.invoice_number}
                            {ord.payment_provider === "nata_member_balance" ? " · Saldo" : " · QRIS"}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="nata-num font-bold text-[var(--nata-gold-text)]">
                            {formatIdr(ord.payable_amount_idr)}
                          </p>
                          <p className="text-[10.5px] font-semibold text-[var(--nata-muted)]">
                            {ord.payment_status === "paid"
                              ? formatNataFulfillmentStatusLabel(ord.fulfillment_status)
                              : formatNataPaymentStatusLabel(ord.payment_status)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )
              ) : memberTab === "wallet" ? (
                walletLedger.length === 0 ? (
                  <p className="mt-2.5 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)] p-4 text-xs text-[var(--nata-muted)]">
                    Belum ada mutasi saldo. Klik tombol Isi Saldo QRIS di atas untuk mulai bertransaksi instan tanpa kode unik.
                  </p>
                ) : (
                  <ul className="nata-thin-scroll mt-2.5 max-h-52 divide-y divide-[var(--nata-border)] overflow-y-auto rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)]">
                    {walletLedger.map((entry) => {
                      const isCredit = entry.amount_idr > 0;
                      return (
                        <li key={entry.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[var(--nata-text)]">
                              {entry.note || entry.entry_type}
                            </p>
                            <p className="text-[10.5px] text-[var(--nata-muted)]">
                              {new Date(entry.created_at).toLocaleString("id-ID", {
                                dateStyle: "short",
                                timeStyle: "short",
                              })}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p
                              className={`nata-num font-bold ${
                                isCredit ? "text-[var(--nata-good-ink)]" : "text-[var(--nata-bad-ink)]"
                              }`}
                            >
                              {isCredit ? "+" : "-"}
                              {formatIdr(Math.abs(entry.amount_idr))}
                            </p>
                            <p className="nata-num text-[10px] text-[var(--nata-muted)]">
                              Sisa {formatIdr(entry.balance_after_idr)}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )
              ) : (
                <div className="mt-2.5 space-y-2.5">
                  {active && <NataMissions owner={member.id}/>}
                  {rewardFeedback ? (
                    <div
                      role={rewardFeedback.ok ? "status" : "alert"}
                      className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                        rewardFeedback.ok
                          ? "border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] text-[var(--nata-good-ink)]"
                          : "border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] text-[var(--nata-bad-ink)]"
                      }`}
                    >
                      {rewardFeedback.msg}
                    </div>
                  ) : null}

                  {rewardsQ.isLoading ? (
                    <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)] p-4 text-xs text-[var(--nata-muted)]">
                      Memuat katalog hadiah Nata Poin...
                    </div>
                  ) : (rewardsQ.data?.items.length ?? 0) === 0 ? (
                    <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)] p-4 text-xs text-[var(--nata-muted)]">
                      Katalog penukaran hadiah sedang disiapkan oleh admin. Terus kumpulkan Nata Poin dari setiap transaksi sukses!
                    </div>
                  ) : (
                    <ul className="nata-thin-scroll max-h-56 divide-y divide-[var(--nata-border)] overflow-y-auto rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)]">
                      {(rewardsQ.data?.items ?? []).map((item) => {
                        const enough = livePoints >= item.pointsCost;
                        const outOfStock = item.stockRemaining !== null && item.stockRemaining <= 0;
                        const openForm = redeemTargetId === item.id;
                        return (
                          <li key={item.id} className="p-3 text-xs space-y-2">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="font-bold text-[var(--nata-text)]">{item.title}</p>
                                {item.description ? (
                                  <p className="mt-0.5 text-[11px] text-[var(--nata-muted)]">
                                    {item.description}
                                  </p>
                                ) : null}
                                <p className="nata-num mt-1 font-bold text-[var(--nata-gold-text)]">
                                  {item.pointsCost.toLocaleString("id-ID")} Poin
                                  {item.stockRemaining !== null ? ` · Sisa ${item.stockRemaining}` : ""}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={!enough || outOfStock}
                                onClick={() => {
                                  setRedeemTargetId(openForm ? null : item.id);
                                  setRewardFeedback(null);
                                }}
                                className="nata-btn-secondary !min-h-[34px] shrink-0 !px-3 !text-[11px]"
                              >
                                {outOfStock ? "Habis" : enough ? (openForm ? "Batal" : "Tukar") : "Poin Kurang"}
                              </button>
                            </div>
                            {openForm ? (
                              <div className="flex gap-2 pt-1">
                                <input
                                  type="text"
                                  value={redeemNote}
                                  onChange={(e) => setRedeemNote(e.target.value)}
                                  placeholder="Tulis User ID Game / Nomor tujuan..."
                                  className="nata-input !py-1.5 !text-xs"
                                />
                                <button
                                  type="button"
                                  disabled={redeeming}
                                  onClick={() => void handleRedeemReward(item.id)}
                                  className="nata-btn-primary !min-h-[36px] shrink-0 !px-3 !text-xs"
                                >
                                  {redeeming ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Konfirmasi"}
                                </button>
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {(rewardsQ.data?.redemptions.length ?? 0) > 0 ? (
                    <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)] p-3">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--nata-muted)]">
                        Riwayat Klaim Reward
                      </p>
                      <ul className="mt-2 space-y-1.5 text-xs">
                        {(rewardsQ.data?.redemptions ?? []).slice(0, 5).map((r) => (
                          <li key={r.id} className="flex items-center justify-between gap-2">
                            <span className="truncate text-[var(--nata-text)]">{r.rewardTitle}</span>
                            <span className="shrink-0 font-semibold text-[var(--nata-muted)]">
                              -{r.pointsSpent} Poin · {r.status}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <a href={resolveNataHref("/lacak")} className="nata-btn-white flex-1">
                <Receipt className="h-4 w-4" />
                {lang === "en" ? "All Orders" : "Lacak Semua"}
              </a>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loading}
                className="nata-btn-secondary !text-[var(--nata-bad-ink)]"
              >
                <LogOut className="h-4 w-4" />
                {lang === "en" ? "Sign Out" : "Keluar"}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div>
              <HeadingTag
                id="nata-member-modal-heading"
                className="text-xl font-bold tracking-tight text-[var(--nata-text)]"
              >
                {lang === "en" ? `Sign In to ${brandName}` : `Masuk atau Daftar ${brandName}`}
              </HeadingTag>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--nata-muted)]">
                {lang === "en"
                  ? "Collect Nata Points, top up your member balance, and access SN receipts across devices."
                  : "Kumpulkan Nata Poin, isi saldo dompet, dan simpan seluruh struk SN Anda di satu akun."}
              </p>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-1 rounded-full border border-[var(--nata-border)] bg-[var(--nata-bg)] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setErrorMsg(null);
                }}
                className={`min-h-9 rounded-full py-2 text-xs font-bold transition-colors ${
                  mode === "login"
                    ? "bg-[var(--nata-contrast-bg)] text-[var(--nata-contrast-ink)]"
                    : "text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                }`}
              >
                {lang === "en" ? "Sign In" : "Masuk"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setErrorMsg(null);
                }}
                className={`min-h-9 rounded-full py-2 text-xs font-bold transition-colors ${
                  mode === "register"
                    ? "bg-[var(--nata-contrast-bg)] text-[var(--nata-contrast-ink)]"
                    : "text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                }`}
              >
                {lang === "en" ? "Register" : "Daftar Baru"}
              </button>
            </div>

            {errorMsg ? (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-xl border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--nata-bad-ink)]"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            ) : null}

            {successMsg ? (
              <div
                role="status"
                className="mt-4 flex items-start gap-2 rounded-xl border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--nata-good-ink)]"
              >
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{successMsg}</span>
              </div>
            ) : null}

            {mode === "login" ? (
              <form onSubmit={handleLogin} className="mt-4 space-y-3.5">
                <div>
                  <label htmlFor={`nata-mem-id-${variant}`} className="block text-xs font-semibold text-[var(--nata-text)]">
                    {lang === "en" ? "WhatsApp Number or Email" : "Nomor WhatsApp atau Email"}
                  </label>
                  <input
                    id={`nata-mem-id-${variant}`}
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="081234567890 atau nama@email.com"
                    className="nata-input nata-mono mt-1.5"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={`nata-mem-pw-${variant}`} className="block text-xs font-semibold text-[var(--nata-text)]">
                      {lang === "en" ? "Password" : "Kata Sandi"}
                    </label>
                    {resetWaHref ? (
                      <a
                        href={resetWaHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--nata-accent)] hover:underline"
                      >
                        <MessageCircle className="h-3 w-3" />
                        {lang === "en" ? "Forgot password?" : "Lupa kata sandi?"}
                      </a>
                    ) : null}
                  </div>
                  <div className="relative mt-1.5">
                    <input
                      id={`nata-mem-pw-${variant}`}
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimal 8 karakter"
                      className="nata-input !pr-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Sembunyikan kata sandi" : "Lihat kata sandi"}
                      className="absolute right-0.5 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-lg text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={loading} className="nata-btn-primary w-full">
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Phone className="h-4 w-4" />}
                  {lang === "en" ? "Sign In to Account" : "Masuk ke Akun"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegister} className="mt-4 space-y-3">
                <div>
                  <label htmlFor={`nata-reg-name-${variant}`} className="block text-xs font-semibold text-[var(--nata-text)]">
                    {lang === "en" ? "Nickname / Full Name" : "Nama Panggilan"}
                  </label>
                  <input
                    id={`nata-reg-name-${variant}`}
                    type="text"
                    required
                    minLength={2}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Contoh: NataPlayer"
                    className="nata-input mt-1.5"
                  />
                </div>
                <div>
                  <label htmlFor={`nata-reg-wa-${variant}`} className="block text-xs font-semibold text-[var(--nata-text)]">
                    {lang === "en" ? "Active WhatsApp" : "Nomor WhatsApp Aktif"}
                  </label>
                  <input
                    id={`nata-reg-wa-${variant}`}
                    type="tel"
                    inputMode="tel"
                    required
                    pattern="(08|628)[0-9]{8,12}"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="081234567890"
                    className="nata-input nata-mono mt-1.5"
                  />
                </div>
                <div>
                  <label htmlFor={`nata-reg-email-${variant}`} className="block text-xs font-semibold text-[var(--nata-text)]">
                    {lang === "en" ? "Email (Optional)" : "Email (Opsional)"}
                  </label>
                  <input
                    id={`nata-reg-email-${variant}`}
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@email.com"
                    className="nata-input mt-1.5"
                  />
                </div>
                <div>
                  <label htmlFor={`nata-reg-pw-${variant}`} className="block text-xs font-semibold text-[var(--nata-text)]">
                    {lang === "en" ? "Password (min. 8 chars)" : "Kata Sandi (min. 8 karakter)"}
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id={`nata-reg-pw-${variant}`}
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Buat kata sandi aman"
                      className="nata-input !pr-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Sembunyikan kata sandi" : "Lihat kata sandi"}
                      className="absolute right-0.5 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-lg text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={loading} className="nata-btn-primary w-full">
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <User className="h-4 w-4" />}
                  {lang === "en" ? "Register & Claim 100 Points" : "Daftar & Klaim 100 Nata Poin"}
                </button>
              </form>
            )}

            <div className="mt-5 border-t border-[var(--nata-border)] pt-4">
              {variant === "modal" && onClose ? (
                <button type="button" onClick={onClose} className="nata-btn-secondary w-full">
                  {lang === "en" ? "Continue Without Account (Guest)" : "Lanjut Top-Up Tanpa Login (Guest)"}
                </button>
              ) : (
                <a href={resolveNataHref("/")} className="nata-btn-secondary w-full">
                  {lang === "en" ? "Continue Without Account (Guest)" : "Lanjut Top-Up Tanpa Login (Guest)"}
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface NataMemberModalProps {
  open: boolean;
  initialTab?: NataMemberTabKey;
  onClose: () => void;
  brandName: string;
  whatsappCs?: string;
  lang: NataLang;
  member: NataMemberSessionUser | null;
  recentOrders: NataGuestOrderView[];
  onAuthChanged: () => void;
}

/** Pop-Up Login & Benefit Member khusus mode Desktop (>=1024px). */
export function NataMemberModal({
  open,
  initialTab = "orders",
  onClose,
  brandName,
  whatsappCs,
  lang,
  member,
  recentOrders,
  onAuthChanged,
}: NataMemberModalProps) {
  const ref = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };
    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, [onClose]);

  return (
    <dialog
      ref={ref}
      className="nata-dialog nata-dialog-wide nata-thin-scroll"
      aria-labelledby="nata-member-modal-heading"
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <NataMemberAuthPanel
        variant="modal"
        active={open}
        initialTab={initialTab}
        onClose={onClose}
        brandName={brandName}
        whatsappCs={whatsappCs}
        lang={lang}
        member={member}
        recentOrders={recentOrders}
        onAuthChanged={onAuthChanged}
      />
    </dialog>
  );
}
