import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronDown,
  Gift,
  Globe,
  MessageCircle,
  Receipt,
  Search,
  ShieldCheck,
  ShoppingBag,
  Ticket,
  User,
  X,
} from "@/components/icons/lucide-compat";
import { safeExternalHref } from "@/lib/utils";
import { getNataMemberState } from "@/lib/natagamestore/storefront.functions";
import {
  DEFAULT_NATA_BRAND_SETTINGS,
  normalizeWhatsappNumber,
  resolveNataHref,
  type NataBrandSettings,
  type NataLang,
  type NataMemberSessionUser,
} from "@/lib/natagamestore/types";
import { NataBrandEmblem } from "./nata-game-artwork";
import { NataMemberModal } from "./nata-member-modal";

const NATA_LANG_STORAGE_KEY = "natagamestore.lang.v1";

interface NataShellContextValue {
  lang: NataLang;
  setLang: (lang: NataLang) => void;
  member: NataMemberSessionUser | null;
  openMemberModal: () => void;
}

const NataShellContext = createContext<NataShellContextValue>({
  lang: "id",
  setLang: () => {},
  member: null,
  openMemberModal: () => {},
});

export function useNataShell() {
  return useContext(NataShellContext);
}

interface NataShellProps {
  brand?: NataBrandSettings | null;
  children: ReactNode;
  embeddedInEbrystore?: boolean;
  onQuickSearch?: (query: string) => void;
  searchValue?: string;
  activeNav?: "topup" | "promo" | "explore" | "reward" | "profile";
}

function buildWhatsappUrl(rawPhone: string, brandName: string): string | null {
  const norm = normalizeWhatsappNumber(rawPhone);
  if (!/^08[0-9]{8,12}$/.test(norm)) return null;
  const intl = `62${norm.slice(1)}`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(`Halo CS ${brandName}, saya butuh bantuan transaksi.`)}`;
}

/** Native <dialog> dengan fallback light-dismiss berbasis koordinat pointer (Safari compatible). */
export function NataNativeDialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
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
      className="nata-dialog"
      aria-labelledby="nata-dialog-heading"
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--nata-border)] px-5 py-4">
        <h2 id="nata-dialog-heading" className="text-base font-bold text-[var(--nata-text)]">
          {title}
        </h2>
        <form method="dialog">
          <button
            type="submit"
            value="close"
            autoFocus
            aria-label="Tutup dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </form>
      </div>
      <div className="max-h-[72vh] overflow-y-auto px-5 py-4 text-sm leading-relaxed text-[var(--nata-muted)]">
        {children}
      </div>
    </dialog>
  );
}

export function NataShell({
  brand: rawBrand,
  children,
  embeddedInEbrystore = false,
  onQuickSearch,
  searchValue = "",
  activeNav = "topup",
}: NataShellProps) {
  const brand = rawBrand ?? DEFAULT_NATA_BRAND_SETTINGS;
  const queryClient = useQueryClient();

  const [lang, setLangState] = useState<NataLang>("id");
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [csDialogOpen, setCsDialogOpen] = useState(false);
  const [legalDialog, setLegalDialog] = useState<"terms" | "privacy" | null>(null);
  const [localSearch, setLocalSearch] = useState(searchValue);

  useEffect(() => {
    setLocalSearch(searchValue);
  }, [searchValue]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(NATA_LANG_STORAGE_KEY);
      if (saved === "en" || saved === "id") setLangState(saved);
    } catch {
      // Abaikan bila storage dibatasi
    }
  }, []);

  const setLang = (next: NataLang) => {
    setLangState(next);
    setLangMenuOpen(false);
    try {
      window.localStorage.setItem(NATA_LANG_STORAGE_KEY, next);
    } catch {
      // Abaikan
    }
  };

  const { data: memberData } = useQuery({
    queryKey: ["nata-member-state"],
    queryFn: () => getNataMemberState(),
    staleTime: 60_000,
  });

  const member = memberData?.authenticated ? memberData.member : null;
  const recentOrders = memberData?.recentOrders ?? [];

  const waHref = buildWhatsappUrl(brand.whatsapp_cs, brand.brand_name);
  const igHref = safeExternalHref(brand.instagram_url);
  const ttHref = safeExternalHref(brand.tiktok_url);
  const dcHref = safeExternalHref(brand.discord_url);

  // Jangan pernah izinkan warna biru/ungu AI slop dari cache lama menimpa Crimson default
  const safeAccent =
    brand.accent_color && !brand.accent_color.toLowerCase().startsWith("#38b")
      ? brand.accent_color
      : "#E11D48";

  const rootStyle = {
    "--nata-accent": safeAccent,
    "--nata-gold": brand.secondary_accent || "#F59E0B",
  } as React.CSSProperties;

  const homeHref = resolveNataHref("/");
  const trackHref = resolveNataHref("/lacak");
  const priceHref = resolveNataHref("/daftar-harga");

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onQuickSearch) {
      onQuickSearch(localSearch);
      return;
    }
    const q = localSearch.trim();
    window.location.assign(q ? `${homeHref}?q=${encodeURIComponent(q)}#topup` : homeHref);
  };

  return (
    <NataShellContext.Provider
      value={{
        lang,
        setLang,
        member,
        openMemberModal: () => setMemberModalOpen(true),
      }}
    >
      <div className="nata-root nata-mobile-safe-pad flex min-h-dvh flex-col" style={rootStyle}>
        {/* Sidebar Rail Kiri Desktop (Top Up, Promo, Explore, Reward, Profile) */}
        <aside aria-label="Navigasi samping" className="nata-left-rail nata-no-print">
          <a
            href={homeHref}
            data-active={activeNav === "topup" ? "true" : undefined}
            className="nata-rail-item"
          >
            <ShoppingBag className="h-5 w-5" />
            <span>Top Up</span>
          </a>
          <a
            href={`${homeHref}#promo`}
            data-active={activeNav === "promo" ? "true" : undefined}
            className="nata-rail-item"
          >
            <Ticket className="h-5 w-5" />
            <span>Promo</span>
          </a>
          <a
            href={`${homeHref}#explore`}
            data-active={activeNav === "explore" ? "true" : undefined}
            className="nata-rail-item"
          >
            <Globe className="h-5 w-5" />
            <span>Explore</span>
          </a>
          <button
            type="button"
            onClick={() => setMemberModalOpen(true)}
            data-active={activeNav === "reward" ? "true" : undefined}
            className="nata-rail-item"
          >
            <Gift className="h-5 w-5" />
            <span>Reward</span>
          </button>
          <button
            type="button"
            onClick={() => setMemberModalOpen(true)}
            data-active={activeNav === "profile" ? "true" : undefined}
            className="nata-rail-item"
          >
            <User className="h-5 w-5" />
            <span>{member ? member.displayName.slice(0, 8) : "Profile"}</span>
          </button>
        </aside>

        {/* Wrapper Sejajar dengan Left Rail */}
        <div className="nata-with-rail flex min-h-dvh flex-1 flex-col">
          {/* Header Navbar Atas (Sejajar dengan Konten & Footer) */}
          <header className="nata-no-print sticky top-0 z-40 border-b border-[var(--nata-border)] bg-[#14151D]/95 backdrop-blur-md">
            <div className="mx-auto flex h-16 max-w-[1260px] items-center justify-between gap-3 px-4 sm:px-6">
              {/* Logo Brand Store */}
              <div className="flex items-center gap-2.5 shrink-0">
                {embeddedInEbrystore ? (
                  <Link
                    to="/"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] px-2 text-xs font-semibold text-[var(--nata-muted)] hover:text-white"
                    title="Kembali ke Ebrystore"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </Link>
                ) : null}

                <a href={homeHref} className="flex items-center gap-2.5">
                  {brand.logo_dark_url || brand.logo_url ? (
                    <img
                      src={brand.logo_dark_url || brand.logo_url}
                      alt={brand.brand_name}
                      className="h-9 w-9 rounded-xl border border-[var(--nata-border-strong)] object-cover"
                    />
                  ) : (
                    <NataBrandEmblem size={36} />
                  )}
                  <div className="hidden sm:block leading-tight">
                    <span className="nata-display block text-sm font-extrabold tracking-tight text-white">
                      {brand.brand_name}
                    </span>
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--nata-gold-text)]">
                      Gaming & PPOB
                    </span>
                  </div>
                </a>
              </div>

              {/* Search Bar Lebar (seperti DuniaGames) */}
              <form onSubmit={handleSearchSubmit} className="flex-1 max-w-2xl">
                <div className="relative w-full">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-muted)]" />
                  <input
                    type="search"
                    value={localSearch}
                    onChange={(e) => {
                      setLocalSearch(e.target.value);
                      if (onQuickSearch) onQuickSearch(e.target.value);
                    }}
                    placeholder={
                      lang === "en"
                        ? `Search all on ${brand.brand_name}...`
                        : `Cari semua di ${brand.brand_name}...`
                    }
                    aria-label={lang === "en" ? "Search games and products" : "Cari game dan produk"}
                    className="nata-input !rounded-lg !bg-[#1A1C27] !py-2 !pl-10 !pr-3 !text-sm"
                  />
                </div>
              </form>

              {/* Aksi Kanan: Lacak, Bahasa (ID/EN), Benefit Member */}
              <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                <a
                  href={trackHref}
                  className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--nata-muted)] hover:border-[var(--nata-border-strong)] hover:text-white"
                >
                  <Receipt className="h-3.5 w-3.5 text-[var(--nata-gold-text)]" />
                  <span>{lang === "en" ? "Track" : "Lacak"}</span>
                </a>

                {/* Pemilih Bahasa (ID) / (EN) */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setLangMenuOpen((v) => !v)}
                    aria-expanded={langMenuOpen}
                    aria-label="Pilih bahasa"
                    className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold text-white hover:bg-[var(--nata-surface)]"
                  >
                    <span>({lang.toUpperCase()})</span>
                    <ChevronDown className="h-3.5 w-3.5 text-[var(--nata-muted)]" />
                  </button>
                  {langMenuOpen ? (
                    <div className="absolute right-0 mt-1.5 w-36 rounded-xl border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] p-1 shadow-xl">
                      <button
                        type="button"
                        onClick={() => setLang("id")}
                        className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold ${
                          lang === "id"
                            ? "bg-[var(--nata-accent)] text-white"
                            : "text-[var(--nata-muted)] hover:bg-[var(--nata-surface-2)] hover:text-white"
                        }`}
                      >
                        <span>Indonesia</span>
                        <span>ID</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setLang("en")}
                        className={`mt-0.5 flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold ${
                          lang === "en"
                            ? "bg-[var(--nata-accent)] text-white"
                            : "text-[var(--nata-muted)] hover:bg-[var(--nata-surface-2)] hover:text-white"
                        }`}
                      >
                        <span>English</span>
                        <span>EN</span>
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Tombol Benefit Member / Akun */}
                <button
                  type="button"
                  onClick={() => setMemberModalOpen(true)}
                  className="inline-flex flex-col items-center justify-center rounded-lg px-2 py-1 text-[11px] font-semibold leading-tight text-white hover:bg-[var(--nata-surface)]"
                >
                  <span className="relative inline-flex items-center justify-center">
                    <User className="h-4 w-4 text-white" />
                    {member ? (
                      <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-[var(--nata-gold-text)]" />
                    ) : null}
                  </span>
                  <span className="mt-0.5 hidden sm:inline">
                    {member ? `${member.points} Poin` : lang === "en" ? "Member" : "Benefit member"}
                  </span>
                </button>
              </div>
            </div>
          </header>

          {/* Konten Utama atau Layar Maintenance */}
          <main className="flex-1">
            {brand.maintenance_mode ? (
              <div className="mx-auto max-w-xl px-4 py-20 text-center">
                <div className="nata-card p-8">
                  <ShieldCheck className="mx-auto h-10 w-10 text-[var(--nata-gold-text)]" />
                  <h1 className="mt-4 text-xl font-bold text-white">
                    {brand.brand_name} Sedang Pemeliharaan
                  </h1>
                  <p className="mt-2 text-sm text-[var(--nata-muted)]">{brand.maintenance_message}</p>
                  {waHref ? (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nata-btn-primary mt-6"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Hubungi CS WhatsApp
                    </a>
                  ) : null}
                </div>
              </div>
            ) : (
              children
            )}
          </main>

          {/* Footer Sejajar dengan Navbar & Konten + Ikon Branding Store */}
          <footer className="nata-no-print mt-14 border-t border-[var(--nata-border)] bg-[#111219]">
            <div className="mx-auto grid max-w-[1260px] gap-8 px-4 py-10 sm:px-6 md:grid-cols-4">
              <div className="md:col-span-1">
                <div className="flex items-center gap-2.5">
                  {brand.logo_dark_url || brand.logo_url ? (
                    <img
                      src={brand.logo_dark_url || brand.logo_url}
                      alt={brand.brand_name}
                      className="h-9 w-9 rounded-xl border border-[var(--nata-border)] object-cover"
                    />
                  ) : (
                    <NataBrandEmblem size={36} />
                  )}
                  <div>
                    <span className="nata-display block text-base font-extrabold text-white">
                      {brand.brand_name}
                    </span>
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--nata-gold-text)]">
                      {brand.domain}
                    </span>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-[var(--nata-muted)]">
                  {brand.tagline}
                </p>
                <p className="mt-2 text-[11px] text-[var(--nata-subtle)]">{brand.operational_hours}</p>
              </div>

              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                  {lang === "en" ? "Quick Links" : "Navigasi Cepat"}
                </h2>
                <ul className="mt-3 space-y-2 text-xs text-[var(--nata-muted)]">
                  <li>
                    <a href={homeHref} className="hover:text-white">
                      {lang === "en" ? "Game Top-Up Catalog" : "Katalog Top-Up Game"}
                    </a>
                  </li>
                  <li>
                    <a href={`${homeHref}#promo`} className="hover:text-white">
                      Nata Gaming Fest
                    </a>
                  </li>
                  <li>
                    <a href={trackHref} className="hover:text-white">
                      {lang === "en" ? "Track Guest Order" : "Lacak Pesanan Tanpa Login"}
                    </a>
                  </li>
                  <li>
                    <a href={priceHref} className="hover:text-white">
                      {lang === "en" ? "Live Price List" : "Daftar Harga Real-Time"}
                    </a>
                  </li>
                </ul>
              </div>

              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                  {lang === "en" ? "Explore & PPOB" : "Explore & PPOB"}
                </h2>
                <ul className="mt-3 space-y-2 text-xs text-[var(--nata-muted)]">
                  <li>
                    <a href={`${homeHref}#explore`} className="hover:text-white">
                      {lang === "en" ? "Articles & Tournaments" : "Artikel, Turnamen & Livescore"}
                    </a>
                  </li>
                  <li>
                    <a href={resolveNataHref("/topup/pulsa")} className="hover:text-white">
                      Pulsa & Paket Data
                    </a>
                  </li>
                  <li>
                    <a href={resolveNataHref("/topup/token-pln")} className="hover:text-white">
                      Token Listrik PLN
                    </a>
                  </li>
                  <li>
                    <a href={resolveNataHref("/topup/ewallet")} className="hover:text-white">
                      Saldo E-Wallet 24 Jam
                    </a>
                  </li>
                </ul>
              </div>

              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                  {lang === "en" ? "Support & Legal" : "Bantuan & Legal"}
                </h2>
                <ul className="mt-3 space-y-2 text-xs text-[var(--nata-muted)]">
                  <li>
                    <button
                      type="button"
                      onClick={() => setLegalDialog("terms")}
                      className="hover:text-white"
                    >
                      {lang === "en" ? "Terms & Conditions" : "Syarat & Ketentuan"}
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => setLegalDialog("privacy")}
                      className="hover:text-white"
                    >
                      {lang === "en" ? "Privacy Policy" : "Kebijakan Privasi"}
                    </button>
                  </li>
                  {waHref ? (
                    <li>
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-white"
                      >
                        WhatsApp CS Resmi
                      </a>
                    </li>
                  ) : null}
                  {brand.support_email ? (
                    <li>
                      <a href={`mailto:${brand.support_email}`} className="hover:text-white">
                        {brand.support_email}
                      </a>
                    </li>
                  ) : null}
                  {igHref || ttHref || dcHref ? (
                    <li className="flex flex-wrap gap-3 pt-1">
                      {igHref ? (
                        <a
                          href={igHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[var(--nata-gold-text)] hover:underline"
                        >
                          Instagram
                        </a>
                      ) : null}
                      {ttHref ? (
                        <a
                          href={ttHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[var(--nata-gold-text)] hover:underline"
                        >
                          TikTok
                        </a>
                      ) : null}
                      {dcHref ? (
                        <a
                          href={dcHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[var(--nata-gold-text)] hover:underline"
                        >
                          Discord
                        </a>
                      ) : null}
                    </li>
                  ) : null}
                </ul>
              </div>
            </div>

            <div className="border-t border-[var(--nata-border)] px-4 py-4 sm:px-6">
              <div className="mx-auto flex max-w-[1260px] flex-wrap items-center justify-between gap-2 text-xs text-[var(--nata-subtle)]">
                <span>
                  © {new Date().getFullYear()} {brand.brand_name} ({brand.domain}). Seluruh hak cipta dilindungi.
                </span>
                <span>QRIS Otomatis 0% Admin · Struk SN Resmi</span>
              </div>
            </div>
          </footer>
        </div>

        {/* Mobile Bottom Navigation (5 slot konsisten dengan Left Rail Desktop) */}
        <nav
          aria-label="Navigasi bawah mobile"
          className="nata-mobile-bottom-nav nata-no-print grid grid-cols-5 lg:hidden"
        >
          <a
            href={homeHref}
            className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
              activeNav === "topup" ? "text-[var(--nata-accent)]" : "text-[var(--nata-muted)]"
            }`}
          >
            <ShoppingBag className="h-4 w-4" />
            <span>Top Up</span>
          </a>
          <a
            href={`${homeHref}#promo`}
            className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
              activeNav === "promo" ? "text-[var(--nata-accent)]" : "text-[var(--nata-muted)]"
            }`}
          >
            <Ticket className="h-4 w-4" />
            <span>Promo</span>
          </a>
          <a
            href={`${homeHref}#explore`}
            className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
              activeNav === "explore" ? "text-[var(--nata-accent)]" : "text-[var(--nata-muted)]"
            }`}
          >
            <Globe className="h-4 w-4" />
            <span>Explore</span>
          </a>
          <button
            type="button"
            onClick={() => setMemberModalOpen(true)}
            className="flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-[var(--nata-muted)]"
          >
            <Gift className="h-4 w-4" />
            <span>Reward</span>
          </button>
          <button
            type="button"
            onClick={() => setMemberModalOpen(true)}
            className="flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-[var(--nata-muted)]"
          >
            <User className="h-4 w-4" />
            <span>Profile</span>
          </button>
        </nav>

        {/* Tombol Admin Chat Melayang Kanan Bawah (Crimson, Bebas Gradien Biru) */}
        {waHref ? (
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="nata-no-print fixed bottom-[70px] right-4 z-40 inline-flex items-center gap-2 rounded-xl bg-[var(--nata-accent)] px-4 py-2.5 text-xs font-bold text-white shadow-lg transition-colors hover:bg-[var(--nata-accent-hover)] lg:bottom-5 lg:right-5"
          >
            <span>Admin Chat</span>
            <MessageCircle className="h-4 w-4" />
          </a>
        ) : (
          <button
            type="button"
            onClick={() => setCsDialogOpen(true)}
            className="nata-no-print fixed bottom-[70px] right-4 z-40 inline-flex items-center gap-2 rounded-xl bg-[var(--nata-accent)] px-4 py-2.5 text-xs font-bold text-white shadow-lg transition-colors hover:bg-[var(--nata-accent-hover)] lg:bottom-5 lg:right-5"
          >
            <span>Admin Chat</span>
            <MessageCircle className="h-4 w-4" />
          </button>
        )}

        {/* Modal Pop-Up Login & Benefit Member (5 Garis Putih Auto-Advance) */}
        <NataMemberModal
          open={memberModalOpen}
          onClose={() => setMemberModalOpen(false)}
          brandName={brand.brand_name}
          lang={lang}
          member={member}
          recentOrders={recentOrders}
          onAuthChanged={() => {
            void queryClient.invalidateQueries({ queryKey: ["nata-member-state"] });
          }}
        />

        {/* Modal Bantuan CS bila nomor WA belum dikonfigurasi */}
        <NataNativeDialog
          open={csDialogOpen}
          onClose={() => setCsDialogOpen(false)}
          title={`Pusat Bantuan ${brand.brand_name}`}
        >
          <div className="space-y-3">
            <p>
              Transaksi QRIS diproses otomatis 24 jam. Bila pesanan Anda masih menunggu atau memerlukan
              bantuan, gunakan halaman Lacak Pesanan atau hubungi kontak resmi berikut:
            </p>
            <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)] p-3 text-xs space-y-1.5">
              <p>
                <strong className="text-white">Jam Operasional:</strong> {brand.operational_hours}
              </p>
              {brand.support_email ? (
                <p>
                  <strong className="text-white">Email Support:</strong>{" "}
                  <a href={`mailto:${brand.support_email}`} className="text-[var(--nata-gold-text)] underline">
                    {brand.support_email}
                  </a>
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <a href={trackHref} className="nata-btn-primary">
                <Receipt className="h-4 w-4" />
                Lacak Pesanan Sekarang
              </a>
              <button type="button" onClick={() => setCsDialogOpen(false)} className="nata-btn-secondary">
                Tutup
              </button>
            </div>
          </div>
        </NataNativeDialog>

        <NataNativeDialog
          open={legalDialog === "terms"}
          onClose={() => setLegalDialog(null)}
          title={`Syarat & Ketentuan ${brand.brand_name}`}
        >
          <div className="whitespace-pre-line">{brand.terms_markdown}</div>
        </NataNativeDialog>

        <NataNativeDialog
          open={legalDialog === "privacy"}
          onClose={() => setLegalDialog(null)}
          title={`Kebijakan Privasi ${brand.brand_name}`}
        >
          <div className="whitespace-pre-line">{brand.privacy_markdown}</div>
        </NataNativeDialog>
      </div>
    </NataShellContext.Provider>
  );
}
