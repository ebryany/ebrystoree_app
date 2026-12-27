import {
  createContext,
  useContext,
  useEffect,
  useId,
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
  Moon,
  Receipt,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Ticket,
  User,
  Wallet,
  X,
} from "@/components/icons/lucide-compat";
import { safeExternalHref } from "@/lib/utils";
import { getNataMemberState } from "@/lib/natagamestore/storefront.functions";
import {
  DEFAULT_NATA_BRAND_SETTINGS,
  formatIdr,
  normalizeWhatsappNumber,
  resolveNataHref,
  type NataBrandSettings,
  type NataGuestOrderView,
  type NataLang,
  type NataMemberSessionUser,
} from "@/lib/natagamestore/types";
import { NataBrandEmblem } from "./nata-game-artwork";
import { NataMemberModal, type NataMemberTabKey } from "./nata-member-modal";

const NATA_LANG_STORAGE_KEY = "natagamestore.lang.v1";
const NATA_THEME_STORAGE_KEY = "natagamestore.theme.v1";

type NataTheme = "light" | "dark";

interface NataShellContextValue {
  lang: NataLang;
  setLang: (lang: NataLang) => void;
  theme: NataTheme;
  toggleTheme: () => void;
  member: NataMemberSessionUser | null;
  recentOrders: NataGuestOrderView[];
  /** Desktop (>=1024px): buka pop-up; Mobile (<1024px): buka halaman penuh /masuk. */
  openMemberModal: (tab?: NataMemberTabKey) => void;
}

const NataShellContext = createContext<NataShellContextValue>({
  lang: "id",
  setLang: () => {},
  theme: "light",
  toggleTheme: () => {},
  member: null,
  recentOrders: [],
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
  hideMobileBottomNav?: boolean;
  hideFloatingCs?: boolean;
}

function buildWhatsappUrl(rawPhone: string, brandName: string): string | null {
  const norm = normalizeWhatsappNumber(rawPhone);
  if (!/^08[0-9]{8,12}$/.test(norm)) return null;
  const intl = `62${norm.slice(1)}`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(`Halo CS ${brandName}, saya butuh bantuan transaksi.`)}`;
}

function isValidSupportEmail(email: string | null | undefined): email is string {
  return Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()));
}

function renderLegalMarkdown(raw: string) {
  const blocks = raw
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  return (
    <div className="space-y-3">
      {blocks.map((block, idx) => {
        if (block.startsWith("## ")) {
          return (
            <h3 key={idx} className="pt-1 text-sm font-bold text-[var(--nata-text)]">
              {block.replace(/^##\s+/, "")}
            </h3>
          );
        }
        if (block.startsWith("# ")) {
          return (
            <h3 key={idx} className="pt-1 text-base font-extrabold text-[var(--nata-text)]">
              {block.replace(/^#\s+/, "")}
            </h3>
          );
        }
        return (
          <p key={idx} className="whitespace-pre-line text-sm leading-relaxed text-[var(--nata-muted)]">
            {block.replace(/^##\s+/gm, "")}
          </p>
        );
      })}
    </div>
  );
}

/** Native <dialog> dengan fallback light-dismiss berbasis koordinat pointer (Safari compatible). */
export function NataNativeDialog({
  open,
  onClose,
  title,
  wide = false,
  autoFocusClose = true,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  wide?: boolean;
  autoFocusClose?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const headingId = useId();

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
      className={wide ? "nata-dialog nata-dialog-wide" : "nata-dialog"}
      aria-labelledby={headingId}
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--nata-border)] px-5 py-4">
        <h2 id={headingId} className="text-base font-bold text-[var(--nata-text)]">
          {title}
        </h2>
        <form method="dialog">
          <button
            type="submit"
            value="close"
            autoFocus={autoFocusClose}
            aria-label="Tutup dialog"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </form>
      </div>
      <div className="max-h-[75dvh] overflow-y-auto px-5 py-4 text-sm leading-relaxed text-[var(--nata-text)]">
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
  hideMobileBottomNav = false,
  hideFloatingCs = false,
}: NataShellProps) {
  const brand = rawBrand ?? DEFAULT_NATA_BRAND_SETTINGS;
  const queryClient = useQueryClient();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const langMenuRef = useRef<HTMLDivElement | null>(null);

  const [lang, setLangState] = useState<NataLang>("id");
  const [theme, setTheme] = useState<NataTheme>(embeddedInEbrystore ? "light" : "dark");
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [memberModalTab, setMemberModalTab] = useState<NataMemberTabKey>("orders");
  const [csDialogOpen, setCsDialogOpen] = useState(false);
  const [legalDialog, setLegalDialog] = useState<"terms" | "privacy" | null>(null);
  const [localSearch, setLocalSearch] = useState(searchValue);

  useEffect(() => {
    setLocalSearch(searchValue);
  }, [searchValue]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncFromStorage = () => {
      try {
        const savedLang = window.localStorage.getItem(NATA_LANG_STORAGE_KEY);
        if (savedLang === "en" || savedLang === "id") setLangState(savedLang);
        const savedTheme = window.localStorage.getItem(NATA_THEME_STORAGE_KEY);
        if (savedTheme === "light" || savedTheme === "dark") {
          setTheme(savedTheme);
        } else if (embeddedInEbrystore) {
          const siteTheme = window.localStorage.getItem("ebrystore.theme");
          setTheme(siteTheme === "dark" ? "dark" : "light");
        }
      } catch {
        // Abaikan bila storage dibatasi
      }
    };
    syncFromStorage();
    const onStorage = (e: StorageEvent) => {
      if (e.key === NATA_THEME_STORAGE_KEY || e.key === NATA_LANG_STORAGE_KEY) {
        syncFromStorage();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [embeddedInEbrystore]);

  // Tutup dropdown bahasa saat klik di luar atau tekan Escape
  useEffect(() => {
    if (!langMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLangMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [langMenuOpen]);

  // Shortcut `/` untuk fokus cepat ke pencarian produk/game
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      e.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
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

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: NataTheme = prev === "light" ? "dark" : "light";
      try {
        window.localStorage.setItem(NATA_THEME_STORAGE_KEY, next);
      } catch {
        // Abaikan
      }
      return next;
    });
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

  const safeAccent =
    brand.accent_color && !brand.accent_color.toLowerCase().startsWith("#38b")
      ? brand.accent_color
      : "#E11D48";

  const rootStyle = {
    "--nata-accent": safeAccent,
    "--nata-gold": brand.secondary_accent || "#F59E0B",
  } as React.CSSProperties;

  const homeHref = embeddedInEbrystore ? "/terasppob" : resolveNataHref("/");
  const trackHref = resolveNataHref("/lacak");
  const priceHref = resolveNataHref("/daftar-harga");
  const loginHref = resolveNataHref("/masuk");
  const rewardsHref = `${loginHref}?tab=rewards`;
  const articlesHref = resolveNataHref("/artikel");
  const safeSupportEmail = isValidSupportEmail(brand.support_email) ? brand.support_email.trim() : null;

  /** Pisahkan UX Desktop (Pop-Up 2 panel) vs Mobile (Halaman Penuh `/masuk`). */
  const openMemberAuth = (tab: NataMemberTabKey = "orders") => {
    if (typeof window !== "undefined" && !window.matchMedia("(min-width: 1024px)").matches) {
      window.location.assign(tab === "orders" ? loginHref : `${loginHref}?tab=${tab}`);
      return;
    }
    setMemberModalTab(tab);
    setMemberModalOpen(true);
  };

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
        theme,
        toggleTheme,
        member,
        recentOrders,
        openMemberModal: openMemberAuth,
      }}
    >
      <div
        data-nata-theme={theme}
        className={`nata-root flex min-h-dvh flex-col ${
          hideMobileBottomNav ? "nata-mobile-safe-pad-checkout" : "nata-mobile-safe-pad"
        }`}
        style={rootStyle}
      >
        {/* Sidebar Rail Kiri Desktop (Top Up, Promo, Explore, Reward, Profile) */}
        <aside aria-label="Navigasi samping" className="nata-left-rail nata-no-print">
          <a
            href={homeHref}
            data-active={activeNav === "topup" ? "true" : undefined}
            className="nata-rail-item"
          >
            <ShoppingBag className="h-[18px] w-[18px]" aria-hidden="true" />
            <span>Top Up</span>
          </a>
          <a
            href={`${homeHref}#promo`}
            data-active={activeNav === "promo" ? "true" : undefined}
            className="nata-rail-item"
          >
            <Ticket className="h-[18px] w-[18px]" aria-hidden="true" />
            <span>Promo</span>
          </a>
          <a
            href={articlesHref}
            data-active={activeNav === "explore" ? "true" : undefined}
            className="nata-rail-item"
          >
            <Globe className="h-[18px] w-[18px]" aria-hidden="true" />
            <span>Explore</span>
          </a>
          <button
            type="button"
            onClick={() => openMemberAuth("rewards")}
            data-active={activeNav === "reward" ? "true" : undefined}
            className="nata-rail-item"
          >
            <Gift className="h-[18px] w-[18px]" aria-hidden="true" />
            <span>Reward</span>
          </button>
          <button
            type="button"
            onClick={() => openMemberAuth("orders")}
            data-active={activeNav === "profile" ? "true" : undefined}
            className="nata-rail-item"
          >
            <User className="h-[18px] w-[18px]" aria-hidden="true" />
            <span>{member ? member.displayName.slice(0, 8) : "Profile"}</span>
          </button>
        </aside>

        {/* Wrapper Sejajar dengan Left Rail */}
        <div className="nata-with-rail flex min-h-dvh flex-1 flex-col">
          {/* Header Navbar Atas Precision SaaS Adaptif Terang/Gelap */}
          <header
            className="nata-no-print sticky top-0 z-40 border-b border-[var(--nata-border)] backdrop-blur-md"
            style={{ backgroundColor: "var(--nata-topbar)" }}
          >
            <div className="mx-auto flex h-16 max-w-[1260px] items-center justify-between gap-2.5 px-4 sm:gap-3 sm:px-6">
              {/* Logo Brand Store */}
              <div className="flex shrink-0 items-center gap-2">
                {embeddedInEbrystore ? (
                  <Link
                    to="/"
                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] px-2.5 text-xs font-semibold text-[var(--nata-muted)] transition-colors hover:border-[var(--nata-border-strong)] hover:text-[var(--nata-text)]"
                    title="Kembali ke Ebrystore"
                    aria-label="Kembali ke beranda Ebrystore"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden xl:inline">Ebrystore</span>
                  </Link>
                ) : null}

                <a href={homeHref} className="flex items-center gap-2.5">
                  {brand.logo_dark_url || brand.logo_url ? (
                    <img
                      src={
                        theme === "light"
                          ? brand.logo_url || brand.logo_dark_url
                          : brand.logo_dark_url || brand.logo_url
                      }
                      alt={brand.brand_name}
                      className="h-9 w-9 rounded-xl border border-[var(--nata-border-strong)] object-cover"
                    />
                  ) : (
                    <NataBrandEmblem size={34} />
                  )}
                  <div className="hidden leading-tight sm:block">
                    <span className="nata-display block text-[15px] font-bold tracking-tight text-[var(--nata-text)]">
                      {embeddedInEbrystore ? "TerasPPOB" : brand.brand_name}
                    </span>
                    <span className="block text-[10.5px] font-medium text-[var(--nata-muted)]">
                      {embeddedInEbrystore ? `Powered by ${brand.brand_name}` : "Top-Up Instan 24 Jam"}
                    </span>
                  </div>
                </a>
              </div>

              {/* Search Bar Lebar Precision dengan shortcut `/` */}
              <form onSubmit={handleSearchSubmit} className="max-w-xl flex-1">
                <div className="relative w-full">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]"
                    aria-hidden="true"
                  />
                  <input
                    ref={searchRef}
                    type="search"
                    value={localSearch}
                    onChange={(e) => {
                      setLocalSearch(e.target.value);
                      if (onQuickSearch) onQuickSearch(e.target.value);
                    }}
                    placeholder={
                      lang === "en"
                        ? "Search games, credit, PLN..."
                        : "Cari MLBB, FF, Pulsa, PLN..."
                    }
                    aria-label={lang === "en" ? "Search games and products" : "Cari game dan produk"}
                    className="nata-input !min-h-[42px] !rounded-xl !py-2 !pl-10 !pr-10 !text-xs sm:!text-sm"
                  />
                  {localSearch ? (
                    <button
                      type="button"
                      onClick={() => {
                        setLocalSearch("");
                        if (onQuickSearch) onQuickSearch("");
                        searchRef.current?.focus();
                      }}
                      aria-label="Hapus pencarian"
                      className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : (
                    <kbd
                      aria-hidden="true"
                      className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded-md border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--nata-muted)] sm:inline-block"
                    >
                      /
                    </kbd>
                  )}
                </div>
              </form>

              {/* Aksi Kanan: Lacak, Tema Terang/Gelap, Bahasa (ID/EN), Benefit Member */}
              <div className="flex shrink-0 items-center gap-1.5">
                <a
                  href={trackHref}
                  className="hidden h-10 items-center gap-1.5 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] px-3 text-xs font-semibold text-[var(--nata-muted)] transition-colors hover:border-[var(--nata-border-strong)] hover:text-[var(--nata-text)] md:inline-flex"
                >
                  <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{lang === "en" ? "Track" : "Lacak"}</span>
                </a>

                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={theme === "light" ? "Aktifkan mode gelap" : "Aktifkan mode terang"}
                  title={theme === "light" ? "Mode gelap" : "Mode terang"}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] transition-colors hover:border-[var(--nata-border-strong)] hover:text-[var(--nata-text)]"
                >
                  {theme === "light" ? (
                    <Moon className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Sun className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>

                {/* Pemilih Bahasa (ID) / (EN) */}
                <div ref={langMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setLangMenuOpen((v) => !v)}
                    aria-expanded={langMenuOpen}
                    aria-haspopup="menu"
                    aria-label="Pilih bahasa"
                    className="inline-flex h-10 min-w-10 items-center justify-center gap-1 rounded-xl border border-transparent px-2.5 text-xs font-semibold text-[var(--nata-text)] hover:border-[var(--nata-border)] hover:bg-[var(--nata-surface-2)]"
                  >
                    <span>{lang.toUpperCase()}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-[var(--nata-muted)]" aria-hidden="true" />
                  </button>
                  {langMenuOpen ? (
                    <div
                      role="menu"
                      aria-label="Pilihan bahasa"
                      className="absolute right-0 mt-1.5 w-36 rounded-xl border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] p-1 shadow-[0_12px_32px_rgba(10,10,11,0.14)]"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => setLang("id")}
                        className={`flex min-h-9 w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold ${
                          lang === "id"
                            ? "bg-[var(--nata-accent-soft)] text-[var(--nata-accent-soft-ink)]"
                            : "text-[var(--nata-muted)] hover:bg-[var(--nata-surface-2)] hover:text-[var(--nata-text)]"
                        }`}
                      >
                        <span>Indonesia</span>
                        <span>ID</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => setLang("en")}
                        className={`mt-0.5 flex min-h-9 w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold ${
                          lang === "en"
                            ? "bg-[var(--nata-accent-soft)] text-[var(--nata-accent-soft-ink)]"
                            : "text-[var(--nata-muted)] hover:bg-[var(--nata-surface-2)] hover:text-[var(--nata-text)]"
                        }`}
                      >
                        <span>English</span>
                        <span>EN</span>
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Desktop (>=1024px): buka pop-up Benefit Member & Dompet Saldo */}
                <button
                  type="button"
                  onClick={() => {
                    setMemberModalTab("orders");
                    setMemberModalOpen(true);
                  }}
                  className="hidden h-10 items-center gap-2 rounded-xl border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] px-3.5 text-xs font-semibold text-[var(--nata-text)] transition-colors hover:bg-[var(--nata-surface-2)] lg:inline-flex"
                >
                  {member ? (
                    <Wallet className="h-3.5 w-3.5 text-[var(--nata-gold-text)]" aria-hidden="true" />
                  ) : (
                    <User className="h-3.5 w-3.5 text-[var(--nata-accent)]" aria-hidden="true" />
                  )}
                  <span className="nata-num">
                    {member
                      ? `${member.displayName.slice(0, 10)} · ${formatIdr(member.balanceIdr)}`
                      : lang === "en"
                        ? "Member"
                        : "Benefit member"}
                  </span>
                </button>

                {/* Mobile (<1024px): navigasi langsung ke halaman penuh /masuk (TANPA pop-up) */}
                <a
                  href={loginHref}
                  aria-label={member ? `Profil Member · Saldo ${formatIdr(member.balanceIdr)}` : "Masuk Member"}
                  className="inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] px-2.5 text-xs font-semibold text-[var(--nata-text)] lg:hidden"
                >
                  {member ? (
                    <>
                      <Wallet className="h-3.5 w-3.5 text-[var(--nata-gold-text)]" aria-hidden="true" />
                      <span className="nata-num max-w-[78px] truncate text-[11px] font-bold">
                        {formatIdr(member.balanceIdr)}
                      </span>
                    </>
                  ) : (
                    <User className="h-4 w-4" aria-hidden="true" />
                  )}
                </a>
              </div>
            </div>
          </header>

          {/* Konten Utama atau Layar Maintenance */}
          <main className="flex-1">
            {brand.maintenance_mode ? (
              <div className="mx-auto max-w-xl px-4 py-20 text-center">
                <div className="nata-card p-8">
                  <ShieldCheck
                    className="mx-auto h-10 w-10 text-[var(--nata-gold-text)]"
                    aria-hidden="true"
                  />
                  <h1 className="mt-4 text-xl font-bold text-[var(--nata-text)]">
                    {brand.brand_name} Sedang Pemeliharaan
                  </h1>
                  <p className="mt-2 text-sm text-[var(--nata-muted)]">
                    {brand.maintenance_message}
                  </p>
                  {waHref ? (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nata-btn-primary mt-6"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden="true" />
                      Hubungi CS WhatsApp
                    </a>
                  ) : null}
                </div>
              </div>
            ) : (
              children
            )}
          </main>

          {/* Footer Precision SaaS Adaptif Sejajar dengan Navbar & Konten */}
          <footer className="nata-no-print mt-16 border-t border-[var(--nata-border)] bg-[var(--nata-rail)]">
            <div className="mx-auto grid max-w-[1260px] gap-8 px-4 py-12 sm:px-6 md:grid-cols-4">
              <div className="md:col-span-1">
                <div className="flex items-center gap-2.5">
                  {brand.logo_dark_url || brand.logo_url ? (
                    <img
                      src={
                        theme === "light"
                          ? brand.logo_url || brand.logo_dark_url
                          : brand.logo_dark_url || brand.logo_url
                      }
                      alt={brand.brand_name}
                      className="h-9 w-9 rounded-xl border border-[var(--nata-border)] object-cover"
                    />
                  ) : (
                    <NataBrandEmblem size={34} />
                  )}
                  <div>
                    <span className="nata-display block text-[15px] font-bold text-[var(--nata-text)]">
                      {embeddedInEbrystore ? "TerasPPOB x NataGamestore" : brand.brand_name}
                    </span>
                    <span className="nata-mono block text-[10px] text-[var(--nata-muted)]">
                      {brand.domain}
                    </span>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-[var(--nata-muted)]">
                  {brand.tagline}
                </p>
                <p className="mt-2 text-[11px] text-[var(--nata-subtle)]">
                  {brand.operational_hours}
                </p>
              </div>

              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--nata-text)]">
                  {lang === "en" ? "Quick Links" : "Navigasi Cepat"}
                </h2>
                <ul className="mt-3.5 space-y-2.5 text-xs text-[var(--nata-muted)]">
                  <li>
                    <a href={homeHref} className="hover:text-[var(--nata-text)]">
                      {lang === "en" ? "Game Top-Up Catalog" : "Katalog Top-Up Game"}
                    </a>
                  </li>
                  <li>
                    <a href={`${homeHref}#promo`} className="hover:text-[var(--nata-text)]">
                      Nata Gaming Fest
                    </a>
                  </li>
                  <li>
                    <a href={trackHref} className="hover:text-[var(--nata-text)]">
                      {lang === "en" ? "Track Guest Order" : "Lacak Pesanan Tanpa Login"}
                    </a>
                  </li>
                  <li>
                    <a href={priceHref} className="hover:text-[var(--nata-text)]">
                      {lang === "en" ? "Live Price List" : "Daftar Harga Real-Time"}
                    </a>
                  </li>
                </ul>
              </div>

              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--nata-text)]">
                  Explore &amp; PPOB
                </h2>
                <ul className="mt-3.5 space-y-2.5 text-xs text-[var(--nata-muted)]">
                  <li>
                    <a href={articlesHref} className="hover:text-[var(--nata-text)]">
                      {lang === "en" ? "Articles & Guides" : "Artikel & Panduan"}
                    </a>
                  </li>
                  <li>
                    <a href={`${homeHref}#explore`} className="hover:text-[var(--nata-text)]">
                      Turnamen &amp; Livescore
                    </a>
                  </li>
                  <li>
                    <a
                      href={resolveNataHref("/topup/pulsa")}
                      className="hover:text-[var(--nata-text)]"
                    >
                      Pulsa &amp; Paket Data
                    </a>
                  </li>
                  <li>
                    <a
                      href={resolveNataHref("/topup/token-pln")}
                      className="hover:text-[var(--nata-text)]"
                    >
                      Token Listrik PLN &amp; E-Wallet
                    </a>
                  </li>
                </ul>
              </div>

              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--nata-text)]">
                  {lang === "en" ? "Support & Legal" : "Bantuan & Legal"}
                </h2>
                <ul className="mt-3.5 space-y-2.5 text-xs text-[var(--nata-muted)]">
                  <li>
                    <button
                      type="button"
                      onClick={() => setLegalDialog("terms")}
                      className="hover:text-[var(--nata-text)]"
                    >
                      {lang === "en" ? "Terms & Conditions" : "Syarat & Ketentuan"}
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => setLegalDialog("privacy")}
                      className="hover:text-[var(--nata-text)]"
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
                        className="hover:text-[var(--nata-text)]"
                      >
                        WhatsApp CS Resmi
                      </a>
                    </li>
                  ) : null}
                  {safeSupportEmail ? (
                    <li>
                      <a
                        href={`mailto:${safeSupportEmail}`}
                        className="hover:text-[var(--nata-text)]"
                      >
                        {safeSupportEmail}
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
                          className="font-semibold text-[var(--nata-text)] hover:underline"
                        >
                          Instagram
                        </a>
                      ) : null}
                      {ttHref ? (
                        <a
                          href={ttHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[var(--nata-text)] hover:underline"
                        >
                          TikTok
                        </a>
                      ) : null}
                      {dcHref ? (
                        <a
                          href={dcHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[var(--nata-text)] hover:underline"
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
                  © {new Date().getFullYear()} {brand.brand_name} ({brand.domain}). Seluruh hak
                  cipta dilindungi.
                </span>
                <span>QRIS Otomatis 0% Admin · Struk SN Resmi</span>
              </div>
            </div>
          </footer>
        </div>

        {/* Mobile Bottom Navigation (disembunyikan pada halaman Checkout agar tidak menutupi bar Bayar) */}
        {!hideMobileBottomNav ? (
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
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span>Top Up</span>
            </a>
            <a
              href={`${homeHref}#promo`}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                activeNav === "promo" ? "text-[var(--nata-accent)]" : "text-[var(--nata-muted)]"
              }`}
            >
              <Ticket className="h-4 w-4" aria-hidden="true" />
              <span>Promo</span>
            </a>
            <a
              href={articlesHref}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                activeNav === "explore" ? "text-[var(--nata-accent)]" : "text-[var(--nata-muted)]"
              }`}
            >
              <Globe className="h-4 w-4" aria-hidden="true" />
              <span>Explore</span>
            </a>
            <a
              href={rewardsHref}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                activeNav === "reward" ? "text-[var(--nata-accent)]" : "text-[var(--nata-muted)]"
              }`}
            >
              <Gift className="h-4 w-4" aria-hidden="true" />
              <span>Reward</span>
            </a>
            <a
              href={loginHref}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                activeNav === "profile" ? "text-[var(--nata-accent)]" : "text-[var(--nata-muted)]"
              }`}
            >
              <User className="h-4 w-4" aria-hidden="true" />
              <span>Profile</span>
            </a>
          </nav>
        ) : null}

        {/* Tombol Bantuan CS Melayang Kanan Bawah (disembunyikan pada checkout/profile agar tak menutupi tombol aksi) */}
        {!hideFloatingCs ? (
          waHref ? (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Hubungi CS WhatsApp"
              className={`nata-no-print fixed bottom-[68px] right-3 z-30 items-center gap-2 rounded-full border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] p-2.5 text-xs font-bold text-[var(--nata-text)] shadow-[0_8px_24px_rgba(10,10,11,0.14)] transition-colors hover:border-[var(--nata-accent)] sm:px-4 sm:py-2.5 lg:bottom-5 lg:right-5 ${
                activeNav === "profile" ? "hidden lg:inline-flex" : "inline-flex"
              }`}
            >
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--nata-accent)] text-white sm:h-6 sm:w-6">
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span className="hidden sm:inline">CS Support</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setCsDialogOpen(true)}
              aria-label="Buka Bantuan CS"
              className={`nata-no-print fixed bottom-[68px] right-3 z-30 items-center gap-2 rounded-full border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] p-2.5 text-xs font-bold text-[var(--nata-text)] shadow-[0_8px_24px_rgba(10,10,11,0.14)] transition-colors hover:border-[var(--nata-accent)] sm:px-4 sm:py-2.5 lg:bottom-5 lg:right-5 ${
                activeNav === "profile" ? "hidden lg:inline-flex" : "inline-flex"
              }`}
            >
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--nata-accent)] text-white sm:h-6 sm:w-6">
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span className="hidden sm:inline">CS Support</span>
            </button>
          )
        ) : null}

        {/* Pop-Up Benefit Member & Login khusus Desktop (>=1024px) */}
        <NataMemberModal
          open={memberModalOpen}
          initialTab={memberModalTab}
          onClose={() => setMemberModalOpen(false)}
          brandName={brand.brand_name}
          whatsappCs={brand.whatsapp_cs}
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
          title={
            lang === "en"
              ? `${brand.brand_name} Help Center`
              : `Pusat Bantuan ${brand.brand_name}`
          }
        >
          <div className="space-y-3">
            <p>
              {lang === "en"
                ? "QRIS payments are processed automatically 24/7. If your order is still pending or needs assistance, use the Track Order page or reach our official support:"
                : "Transaksi QRIS diproses otomatis 24 jam. Bila pesanan Anda masih menunggu atau memerlukan bantuan, gunakan halaman Lacak Pesanan atau hubungi kontak resmi berikut:"}
            </p>
            <div className="space-y-1.5 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)] p-3.5 text-xs">
              <p>
                <strong className="text-[var(--nata-text)]">
                  {lang === "en" ? "Operating Hours:" : "Jam Operasional:"}
                </strong>{" "}
                {brand.operational_hours}
              </p>
              {safeSupportEmail ? (
                <p>
                  <strong className="text-[var(--nata-text)]">Email Support:</strong>{" "}
                  <a
                    href={`mailto:${safeSupportEmail}`}
                    className="text-[var(--nata-accent)] underline"
                  >
                    {safeSupportEmail}
                  </a>
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <a href={trackHref} className="nata-btn-primary">
                <Receipt className="h-4 w-4" aria-hidden="true" />
                {lang === "en" ? "Track Order Now" : "Lacak Pesanan Sekarang"}
              </a>
              <button
                type="button"
                onClick={() => setCsDialogOpen(false)}
                className="nata-btn-secondary"
              >
                {lang === "en" ? "Close" : "Tutup"}
              </button>
            </div>
          </div>
        </NataNativeDialog>

        <NataNativeDialog
          open={legalDialog === "terms"}
          onClose={() => setLegalDialog(null)}
          title={
            lang === "en"
              ? `Terms & Conditions ${brand.brand_name}`
              : `Syarat & Ketentuan ${brand.brand_name}`
          }
        >
          {renderLegalMarkdown(brand.terms_markdown)}
        </NataNativeDialog>

        <NataNativeDialog
          open={legalDialog === "privacy"}
          onClose={() => setLegalDialog(null)}
          title={
            lang === "en"
              ? `Privacy Policy ${brand.brand_name}`
              : `Kebijakan Privasi ${brand.brand_name}`
          }
        >
          {renderLegalMarkdown(brand.privacy_markdown)}
        </NataNativeDialog>
      </div>
    </NataShellContext.Provider>
  );
}
