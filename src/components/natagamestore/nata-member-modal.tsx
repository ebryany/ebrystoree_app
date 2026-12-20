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

interface NataMemberModalProps {
  open: boolean;
  onClose: () => void;
  brandName: string;
  lang: NataLang;
  member: NataMemberSessionUser | null;
  recentOrders: NataGuestOrderView[];
  onAuthChanged: () => void;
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
    titleId: "Transaksi makin cepat dan hemat dengan Nata Poin",
    titleEn: "Faster checkout and instant cashback with Nata Points",
    subId: "Member baru langsung dapat bonus 100 Nata Poin sejak daftar.",
    subEn: "New members receive 100 welcome Nata Points right away.",
    art: "ring",
  },
  {
    id: "history",
    titleId: "Riwayat pesanan dan struk SN tersimpan otomatis",
    titleEn: "Order history and SN receipts saved automatically",
    subId: "Cek ulang token PLN, voucher, dan diamond tanpa cari nomor invoice.",
    subEn: "Revisit PLN tokens, vouchers, and diamond receipts in one tap.",
    art: "shield",
  },
  {
    id: "flash",
    titleId: "Akses lebih awal untuk promo Nata Gaming Fest",
    titleEn: "Early access to Nata Gaming Fest promo deals",
    subId: "Pantau diskon eksklusif game populer dengan kuota real-time.",
    subEn: "Track exclusive discounts across popular titles in real time.",
    art: "bolt",
  },
  {
    id: "tournament",
    titleId: "Daftar turnamen komunitas lebih ringkas",
    titleEn: "Join community tournaments with ease",
    subId: "Ikuti turnamen MLBB, Free Fire, dan PUBG bersama skuad Anda.",
    subEn: "Compete in MLBB, Free Fire, and PUBG cups with your squad.",
    art: "crown",
  },
  {
    id: "guest",
    titleId: "Tetap bebas top-up tanpa akun kapan saja",
    titleEn: "Guest checkout remains open anytime",
    subId: "Bayar pakai QRIS 0% biaya admin, masuk otomatis hitungan detik.",
    subEn: "Pay with zero-fee QRIS and receive items within seconds.",
    art: "guest",
  },
];

function BenefitEmblemArt({ kind }: { kind: BenefitSlide["art"] }) {
  switch (kind) {
    case "ring":
      return (
        <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0" aria-hidden="true">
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
            strokeWidth="14"
          />
          <ellipse
            cx="60"
            cy="60"
            rx="27"
            ry="37"
            transform="rotate(24 60 60)"
            fill="none"
            stroke="#FEF3C7"
            strokeOpacity="0.65"
            strokeWidth="2.5"
          />
        </svg>
      );
    case "shield":
      return (
        <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0" aria-hidden="true">
          <path
            d="M60 14L98 28V58C98 81 81 98 60 107C39 98 22 81 22 58V28L60 14Z"
            fill="#2B1A1F"
            stroke="#F59E0B"
            strokeWidth="5"
          />
          <path d="M44 60L55 71L78 46" fill="none" stroke="#FBBF24" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "bolt":
      return (
        <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0" aria-hidden="true">
          <circle cx="60" cy="60" r="44" fill="#2A161C" stroke="#E11D48" strokeWidth="4" />
          <polygon points="66,22 36,64 58,64 52,98 84,54 62,54" fill="#FBBF24" />
        </svg>
      );
    case "crown":
      return (
        <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0" aria-hidden="true">
          <path
            d="M22 84L30 38L49 56L60 32L71 56L90 38L98 84H22Z"
            fill="#F59E0B"
            stroke="#FEF3C7"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <rect x="24" y="88" width="72" height="10" rx="4" fill="#E11D48" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0" aria-hidden="true">
          <rect x="22" y="22" width="76" height="76" rx="18" fill="#2A1A1D" stroke="#F59E0B" strokeWidth="4" />
          <rect x="34" y="34" width="18" height="18" rx="3" fill="#FBBF24" />
          <rect x="68" y="34" width="18" height="18" rx="3" fill="#FBBF24" />
          <rect x="34" y="68" width="18" height="18" rx="3" fill="#FBBF24" />
          <rect x="64" y="64" width="22" height="22" rx="4" fill="#E11D48" />
        </svg>
      );
  }
}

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
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari-compatible light-dismiss berbasis koordinat pointer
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

  // Auto-advance 5 garis putih-putih setiap 4 detik (menghormati prefers-reduced-motion)
  useEffect(() => {
    if (!open || paused) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % BENEFIT_SLIDES.length);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [open, paused]);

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
          ? "Account created! You received 100 Nata Points."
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

  return (
    <dialog
      ref={ref}
      className="nata-dialog nata-dialog-wide overflow-hidden"
      aria-labelledby="nata-member-modal-heading"
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <div className="grid grid-cols-1 md:grid-cols-12">
        {/* Panel Kiri: Benefit Member dengan 5 Garis Putih Auto-Advance */}
        <div
          className="relative flex flex-col justify-between p-6 md:col-span-6"
          style={{
            background:
              "radial-gradient(circle at 22% 78%, rgba(245, 158, 11, 0.22) 0%, rgba(225, 29, 72, 0.08) 42%, #191614 82%)",
          }}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-white">
                {lang === "en" ? `Member Benefits ${brandName}` : `Benefit Member ${brandName}`}
              </p>
              <button
                type="button"
                onClick={() => setPaused((v) => !v)}
                aria-label={paused ? "Putar otomatis benefit" : "Jeda otomatis benefit"}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/15 bg-black/25 text-white/80 hover:text-white"
              >
                {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              </button>
            </div>

            {/* 5 Bar Indikator Putih Otomatis Berpindah */}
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

          <div className="mt-8 flex items-center gap-4 py-4">
            <BenefitEmblemArt kind={activeSlide.art} />
            <div className="min-w-0">
              <p className="nata-display text-lg font-extrabold leading-snug text-white">
                {lang === "en" ? activeSlide.titleEn : activeSlide.titleId}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-[#D6D3D1]">
                {lang === "en" ? activeSlide.subEn : activeSlide.subId}
              </p>
            </div>
          </div>

          <p className="sr-only" role="status" aria-live="polite">
            {`Slide ${slideIdx + 1} dari ${BENEFIT_SLIDES.length}: ${activeSlide.titleId}`}
          </p>

          <div className="mt-4 flex items-center gap-2 text-[11px] font-medium text-[#D6D3D1]">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--nata-gold-text)]" />
            <span>
              {lang === "en"
                ? "Protected with scrypt hashing & HttpOnly sessions"
                : "Akun terlindungi enkripsi scrypt & sesi HttpOnly"}
            </span>
          </div>
        </div>

        {/* Panel Kanan: Form Masuk / Daftar atau Profil Member Aktif */}
        <div className="relative bg-[var(--nata-surface)] p-6 md:col-span-6">
          <div className="flex justify-end">
            <form method="dialog">
              <button
                type="submit"
                value="close"
                autoFocus
                aria-label="Tutup jendela member"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-muted)] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </form>
          </div>

          {member ? (
            <div className="mt-1 space-y-4">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--nata-accent)] text-base font-extrabold text-white">
                  {member.displayName.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h2 id="nata-member-modal-heading" className="truncate text-base font-bold text-white">
                    {member.displayName}
                  </h2>
                  <p className="nata-mono text-xs text-[var(--nata-muted)]">{member.whatsappMasked}</p>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-200">
                    Nata Poin
                  </p>
                  <p className="nata-num text-xl font-extrabold text-[var(--nata-gold-text)]">
                    {member.points.toLocaleString("id-ID")} Poin
                  </p>
                </div>
                <Crown className="h-6 w-6 text-[var(--nata-gold-text)]" />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--nata-muted)]">
                    {lang === "en" ? "Recent Transactions" : "Transaksi Terbaru"}
                  </h2>
                  <a
                    href={resolveNataHref("/lacak")}
                    className="text-xs font-semibold text-[var(--nata-gold-text)] hover:underline"
                  >
                    {lang === "en" ? "Track Invoice" : "Lacak Invoice"}
                  </a>
                </div>
                {recentOrders.length === 0 ? (
                  <p className="mt-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-bg)] p-3 text-xs text-[var(--nata-muted)]">
                    {lang === "en"
                      ? "No orders tied to your WhatsApp number yet."
                      : "Belum ada transaksi menggunakan nomor WhatsApp ini."}
                  </p>
                ) : (
                  <ul className="mt-2 max-h-44 space-y-2 overflow-y-auto pr-1">
                    {recentOrders.map((ord) => (
                      <li
                        key={ord.invoice_number}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-bg)] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-white">{ord.product_name}</p>
                          <p className="nata-mono text-[11px] text-[var(--nata-subtle)]">
                            {ord.invoice_number}
                          </p>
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

              <div className="flex items-center gap-2 pt-2">
                <a href={resolveNataHref("/lacak")} className="nata-btn-secondary flex-1">
                  <Receipt className="h-4 w-4" />
                  {lang === "en" ? "All Orders" : "Riwayat"}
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
            <div className="mt-1">
              <div className="text-center">
                <h2 id="nata-member-modal-heading" className="text-lg font-extrabold text-white">
                  {lang === "en" ? `Sign In or Join ${brandName}` : `Daftar atau Masuk ${brandName}`}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--nata-muted)]">
                  {lang === "en"
                    ? "Unlock Nata Points cashback and automatic SN receipt history."
                    : "Dapatkan cashback Nata Poin dan simpan riwayat struk top-up secara otomatis."}
                </p>
              </div>

              {/* Switch Mode Masuk / Daftar */}
              <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-bg)] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setErrorMsg(null);
                  }}
                  className={`rounded-md py-1.5 text-xs font-bold transition-colors ${
                    mode === "login"
                      ? "bg-[var(--nata-accent)] text-white"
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
                  className={`rounded-md py-1.5 text-xs font-bold transition-colors ${
                    mode === "register"
                      ? "bg-[var(--nata-accent)] text-white"
                      : "text-[var(--nata-muted)] hover:text-white"
                  }`}
                >
                  {lang === "en" ? "Create Account" : "Daftar Baru"}
                </button>
              </div>

              {errorMsg ? (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              ) : null}

              {successMsg ? (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              ) : null}

              {mode === "login" ? (
                <form onSubmit={handleLogin} className="mt-4 space-y-3">
                  <div>
                    <label htmlFor="nata-mem-id" className="block text-xs font-bold text-white">
                      {lang === "en" ? "WhatsApp Number or Email" : "Nomor WhatsApp atau Email"}
                    </label>
                    <input
                      id="nata-mem-id"
                      type="text"
                      required
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="081234567890"
                      className="nata-input mt-1 nata-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="nata-mem-pw" className="block text-xs font-bold text-white">
                      {lang === "en" ? "Password" : "Kata Sandi"}
                    </label>
                    <input
                      id="nata-mem-pw"
                      type="password"
                      required
                      minLength={6}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimal 8 karakter"
                      className="nata-input mt-1"
                    />
                  </div>
                  <button type="submit" disabled={loading} className="nata-btn-primary w-full !rounded-full">
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Phone className="h-4 w-4" />}
                    {lang === "en" ? "Sign In with WhatsApp / Email" : "Masuk Menggunakan Nomor Telepon"}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleRegister} className="mt-4 space-y-2.5">
                  <div>
                    <label htmlFor="nata-reg-name" className="block text-xs font-bold text-white">
                      {lang === "en" ? "Nickname / Full Name" : "Nama Panggilan"}
                    </label>
                    <input
                      id="nata-reg-name"
                      type="text"
                      required
                      minLength={2}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Contoh: NataPlayer"
                      className="nata-input mt-1"
                    />
                  </div>
                  <div>
                    <label htmlFor="nata-reg-wa" className="block text-xs font-bold text-white">
                      {lang === "en" ? "Active WhatsApp" : "Nomor WhatsApp Aktif"}
                    </label>
                    <input
                      id="nata-reg-wa"
                      type="tel"
                      inputMode="tel"
                      required
                      pattern="(08|628)[0-9]{8,12}"
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      placeholder="081234567890"
                      className="nata-input mt-1 nata-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="nata-reg-email" className="block text-xs font-bold text-white">
                      {lang === "en" ? "Email (Optional)" : "Email (Opsional)"}
                    </label>
                    <input
                      id="nata-reg-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nama@email.com"
                      className="nata-input mt-1"
                    />
                  </div>
                  <div>
                    <label htmlFor="nata-reg-pw" className="block text-xs font-bold text-white">
                      {lang === "en" ? "Password (min. 8 chars)" : "Kata Sandi (min. 8 karakter)"}
                    </label>
                    <input
                      id="nata-reg-pw"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Buat kata sandi aman"
                      className="nata-input mt-1"
                    />
                  </div>
                  <button type="submit" disabled={loading} className="nata-btn-primary w-full !rounded-full">
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <User className="h-4 w-4" />}
                    {lang === "en" ? "Register & Claim 100 Points" : "Daftar & Klaim 100 Nata Poin"}
                  </button>
                </form>
              )}

              <div className="mt-4 border-t border-[var(--nata-border)] pt-3 text-center">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full rounded-full border border-[var(--nata-border-strong)] bg-white px-4 py-2 text-xs font-bold text-[#14151D] hover:bg-slate-100"
                >
                  {lang === "en" ? "Continue Without Account (Guest Checkout)" : "Lanjut Top-Up Tanpa Login (Guest)"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
