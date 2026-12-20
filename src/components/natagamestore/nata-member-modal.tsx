import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Crown,
  Loader2,
  LogOut,
  Pause,
  Phone,
  Play,
  Receipt,
  ShieldCheck,
  User,
  X,
} from "@/components/icons/lucide-compat";
import {
  loginNataMemberFn,
  logoutNataMemberFn,
  registerNataMemberFn,
} from "@/lib/natagamestore/storefront.functions";
import {
  formatIdr,
  resolveNataHref,
  type NataGuestOrderView,
  type NataLang,
  type NataMemberSessionUser,
} from "@/lib/natagamestore/types";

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
  onClose?: () => void;
  brandName: string;
  lang: NataLang;
  member: NataMemberSessionUser | null;
  recentOrders: NataGuestOrderView[];
  onAuthChanged: () => void;
}

/**
 * Konten Auth & Benefit Member NataGamestore bergaya Dark Precision SaaS.
 * - `variant="modal"`: dipakai pada pop-up Desktop (>=1024px)
 * - `variant="page"`: dipakai pada halaman penuh Mobile & `/masuk` tanpa pop-up
 */
export function NataMemberAuthPanel({
  variant,
  active = true,
  onClose,
  brandName,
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
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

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
    try {
      await logoutNataMemberFn();
      onAuthChanged();
    } finally {
      setLoading(false);
    }
  };

  const HeadingTag = variant === "page" ? "h1" : "h2";

  return (
    <div
      className={
        variant === "page"
          ? "grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start"
          : "grid grid-cols-1 md:grid-cols-12"
      }
    >
      {/* Panel Benefit Member (Obsidian matte + 1px hairline + 5 bar putih auto-advance) */}
      <div
        className={
          variant === "page"
            ? "nata-card flex flex-col justify-between p-5 sm:p-7 lg:col-span-5"
            : "flex flex-col justify-between border-b border-[var(--nata-border)] bg-[#0b0c0e] p-6 md:col-span-6 md:border-b-0 md:border-r"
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
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-muted)] hover:text-white"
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
            <p className="nata-display text-base font-bold leading-snug text-white sm:text-lg">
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
              ? "Protected with scrypt hashing & HttpOnly sessions"
              : "Terlindungi enkripsi scrypt & sesi HttpOnly"}
          </span>
        </div>
      </div>

      {/* Panel Form Masuk / Daftar atau Profil Member */}
      <div
        className={
          variant === "page"
            ? "nata-card p-5 sm:p-7 lg:col-span-7"
            : "bg-[var(--nata-surface)] p-6 md:col-span-6"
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
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-muted)] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </form>
          </div>
        ) : null}

        {member ? (
          <div className="space-y-5">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--nata-accent)] text-sm font-extrabold text-white">
                {member.displayName.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <HeadingTag
                  id="nata-member-modal-heading"
                  className="truncate text-lg font-bold text-white"
                >
                  {member.displayName}
                </HeadingTag>
                <p className="nata-mono text-xs text-[var(--nata-muted)]">{member.whatsappMasked}</p>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] px-4 py-3.5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--nata-muted)]">
                  Saldo Nata Poin
                </p>
                <p className="nata-num mt-0.5 text-xl font-extrabold text-[var(--nata-gold-text)]">
                  {member.points.toLocaleString("id-ID")} Poin
                </p>
              </div>
              <Crown className="h-6 w-6 text-[var(--nata-gold-text)]" />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--nata-muted)]">
                  {lang === "en" ? "Recent Transactions" : "Riwayat Transaksi Terbaru"}
                </h3>
                <a
                  href={resolveNataHref("/lacak")}
                  className="text-xs font-semibold text-white hover:underline"
                >
                  {lang === "en" ? "Track Invoice" : "Lacak Invoice"}
                </a>
              </div>
              {recentOrders.length === 0 ? (
                <p className="mt-2.5 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)] p-4 text-xs text-[var(--nata-muted)]">
                  {lang === "en"
                    ? "No orders tied to your WhatsApp number yet."
                    : "Belum ada transaksi menggunakan nomor WhatsApp ini."}
                </p>
              ) : (
                <ul className="mt-2.5 divide-y divide-[var(--nata-border)] rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)]">
                  {recentOrders.map((ord) => (
                    <li key={ord.invoice_number} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-white">{ord.product_name}</p>
                        <p className="nata-mono text-[11px] text-[var(--nata-subtle)]">{ord.invoice_number}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="nata-num font-bold text-[var(--nata-gold-text)]">
                          {formatIdr(ord.payable_amount_idr)}
                        </p>
                        <p className="text-[10px] uppercase text-[var(--nata-muted)]">
                          {ord.fulfillment_status === "succeeded" ? "Sukses" : ord.payment_status}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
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
                className="nata-btn-secondary text-rose-300"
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
                className="text-xl font-bold tracking-tight text-white"
              >
                {lang === "en" ? `Sign In to ${brandName}` : `Masuk atau Daftar ${brandName}`}
              </HeadingTag>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--nata-muted)]">
                {lang === "en"
                  ? "Collect Nata Points and access your SN receipts across devices."
                  : "Kumpulkan Nata Poin dan simpan seluruh struk SN Anda di satu akun."}
              </p>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-1 rounded-full border border-[var(--nata-border)] bg-[var(--nata-bg)] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setErrorMsg(null);
                }}
                className={`rounded-full py-2 text-xs font-bold transition-colors ${
                  mode === "login"
                    ? "bg-[#ededef] text-[#08090a]"
                    : "text-[var(--nata-muted)] hover:text-white"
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
                className={`rounded-full py-2 text-xs font-bold transition-colors ${
                  mode === "register"
                    ? "bg-[#ededef] text-[#08090a]"
                    : "text-[var(--nata-muted)] hover:text-white"
                }`}
              >
                {lang === "en" ? "Register" : "Daftar Baru"}
              </button>
            </div>

            {errorMsg ? (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            ) : null}

            {successMsg ? (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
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
                    placeholder="081234567890"
                    className="nata-input nata-mono mt-1.5"
                  />
                </div>
                <div>
                  <label htmlFor={`nata-mem-pw-${variant}`} className="block text-xs font-semibold text-[var(--nata-text)]">
                    {lang === "en" ? "Password" : "Kata Sandi"}
                  </label>
                  <input
                    id={`nata-mem-pw-${variant}`}
                    type="password"
                    required
                    minLength={6}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="nata-input mt-1.5"
                  />
                </div>
                <button type="submit" disabled={loading} className="nata-btn-primary w-full">
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Phone className="h-4 w-4" />}
                  {lang === "en" ? "Sign In with WhatsApp / Email" : "Masuk dengan Nomor Telepon"}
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
                  <input
                    id={`nata-reg-pw-${variant}`}
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Buat kata sandi aman"
                    className="nata-input mt-1.5"
                  />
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
  onClose: () => void;
  brandName: string;
  lang: NataLang;
  member: NataMemberSessionUser | null;
  recentOrders: NataGuestOrderView[];
  onAuthChanged: () => void;
}

/** Pop-Up Login & Benefit Member khusus mode Desktop (>=1024px). */
export function NataMemberModal({
  open,
  onClose,
  brandName,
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
      className="nata-dialog nata-dialog-wide overflow-hidden"
      aria-labelledby="nata-member-modal-heading"
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <NataMemberAuthPanel
        variant="modal"
        active={open}
        onClose={onClose}
        brandName={brandName}
        lang={lang}
        member={member}
        recentOrders={recentOrders}
        onAuthChanged={onAuthChanged}
      />
    </dialog>
  );
}
