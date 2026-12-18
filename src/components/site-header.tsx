import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaArrowRightIcon,
  MetaArrowUpRightIcon,
  MetaBellIcon,
  MetaBookOpenIcon,
  MetaBriefcaseIcon,
  MetaCaretDownIcon,
  MetaChatIcon,
  MetaChatsCircleIcon,
  MetaChevronRightIcon,
  MetaClipboardIcon,
  MetaCloseIcon,
  MetaDownloadIcon,
  MetaHelpIcon,
  MetaLayoutIcon,
  MetaMenuIcon,
  MetaMobileIcon,
  MetaMoonIcon,
  MetaPackageIcon,
  MetaReceiptIcon,
  MetaSearchIcon,
  MetaSettingsIcon,
  MetaShopIcon,
  MetaSignOutIcon,
  MetaSunIcon,
  MetaUserIcon,
  type MetaIconComponent,
} from "@/components/icons/meta-icons";
import { motion, useReducedMotion } from "motion/react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";
import { CartButton } from "@/components/ebry/cart-button";
import { LanguageSwitcher } from "@/components/ebry/language-switcher";
import { NotificationBell } from "@/components/ebry/notification-bell";
import { MobileNavDrawer } from "@/components/mobile-nav-drawer";
import { SocialMenuIcon, TerasMark, TerasWordmark } from "@/components/threads/teras-brand";
import { TerasSocialDrawerContent } from "@/components/threads/teras-social-drawer";
import { TerasUtilityStrip } from "@/components/threads/teras-utility-strip";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useSession } from "@/hooks/use-session";
import { useSiteNav, useWebsiteSettings } from "@/hooks/use-website-settings";
import { supabase } from "@/integrations/supabase/client";
import { adminPortalSignOut } from "@/lib/admin-auth.functions";
import { getMyRoles } from "@/lib/admin.functions";
import { listInquiryUnreadCounts } from "@/lib/inquiries.functions";
import { cn, optimizedMediaUrl } from "@/lib/utils";

// Match Tailwind's lg breakpoint, where mobile drawer controls are hidden.
const DESKTOP_NAV_QUERY = "(min-width: 64rem)";

const NAV_META: Record<string, { description: string; icon: MetaIconComponent }> = {
  "/produk": { description: "Produk digital siap unduh otomatis", icon: MetaPackageIcon },
  "/layanan": { description: "Jasa seller & tim dengan perlindungan escrow", icon: MetaBriefcaseIcon },
  "/terasppob": { description: "Pulsa, paket data, token PLN, dan e-wallet otomatis", icon: MetaMobileIcon },
  "/bantuan": { description: "Panduan pemesanan, QRIS, escrow, dan refund", icon: MetaHelpIcon },
  "/artikel": { description: "Catatan produk dan panduan dari Ebrystore", icon: MetaBookOpenIcon },
};

export type SiteHeaderProps = {
  /** Ganti isi drawer hamburger mobile sesuai konteks halaman (mis. Dashboard Seller). */
  mobileDrawer?: (helpers: { close: () => void; signOut: () => void }) => ReactNode;
  /** Judul header drawer hamburger mobile (default: nama brand). */
  mobileDrawerTitle?: string;
  /** Angka badge pada tombol hamburger mobile (mis. antrean tugas seller). */
  mobileMenuBadge?: number;
  /** Tujuan ikon chat di navbar (default: /dashboard/chat). */
  chatTo?: string;
  /** Mode terpadu untuk shell `/dashboard/*`: hindari duplikasi ikon Chat & Notifikasi dengan rail/dock. */
  dashboardShell?: boolean;
  /** Callback pembuka Omni-Search terpadu (Ctrl+K). */
  onOpenOmniSearch?: () => void;
  /** Paksa tampilkan chrome publik lengkap (termasuk tombol pencarian), mis. di halaman 404. */
  forcePublicChrome?: boolean;
};

export function SiteHeader({
  mobileDrawer,
  mobileDrawerTitle,
  mobileMenuBadge,
  chatTo = "/dashboard/chat",
  dashboardShell = false,
  onOpenOmniSearch,
  forcePublicChrome = false,
}: SiteHeaderProps = {}) {
  const { user } = useSession();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const showSearch =
    forcePublicChrome || !/^\/(admin|seller|operator|checkout|auth)(\/|$)/.test(pathname);
  const threadsActive = /^\/dashboard\/?$|^\/dashboard\/(thread\/|profil(?:\/|$))|^\/(u|t)\//.test(
    pathname,
  );
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [instantClose, setInstantClose] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [hoveredNav, setHoveredNav] = useState<string | null>(null);
  const [term, setTerm] = useState("");
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains("dark"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  const toggleTheme = useCallback(() => {
    if (typeof document === "undefined") return;
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    setIsDark(next);
    try {
      window.localStorage.setItem("ebrystore.theme", next ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, []);
  const drawerId = useId();
  const drawerTitleId = useId();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const desktopSearchTriggerRef = useRef<HTMLButtonElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const socialMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const homeLinkRef = useRef<HTMLAnchorElement>(null);
  const settings = useWebsiteSettings();
  const navItems = useSiteNav("header", Boolean(user));
  const hasTerasPpob = navItems.some(({ url }) => url === "/terasppob");
  const primary = [
    ...navItems.filter(
      ({ url }) => url === "/produk" || url === "/layanan" || url === "/terasppob",
    ),
    ...(hasTerasPpob
      ? []
      : [{ url: "/terasppob", label: "TerasPPOB", open_in_new_tab: false }]),
  ];
  const secondary = navItems.filter(
    ({ url }) => !["/dashboard", "/produk", "/layanan", "/terasppob"].includes(url),
  );
  const brandName = String(settings.store_name ?? "Ebrystore");
  const logoUrl = String(settings.site_logo_url ?? "");
  const fetchRoles = useServerFn(getMyRoles);
  const signOutPortal = useServerFn(adminPortalSignOut);
  const { data: access } = useQuery({
    queryKey: ["my-roles"],
    queryFn: () => fetchRoles({}),
    enabled: Boolean(user),
    staleTime: 5 * 60_000,
  });
  // Query key sama dengan halaman chat supaya cache & realtime dipakai bersama.
  const fetchChatUnread = useServerFn(listInquiryUnreadCounts);
  const { data: chatUnreadData } = useQuery({
    queryKey: ["inquiry-unread"],
    queryFn: () => fetchChatUnread({}),
    enabled: Boolean(user),
  });
  const chatUnread = (chatUnreadData?.items ?? []).reduce((sum, r) => sum + Number(r.unread), 0);
  const isOperator = Boolean(access?.roles?.includes("operator"));
  const displayName =
    (user?.user_metadata?.full_name as string | undefined) ??
    user?.email?.split("@")[0] ??
    "Akun saya";
  const firstName = displayName.trim().split(/\s+/)[0] || displayName;
  const avatarUrl = user?.user_metadata?.avatar_url as string | undefined;

  async function handleSignOut() {
    setOpen(false);
    await queryClient.cancelQueries();
    queryClient.clear();
    await signOutPortal({}).catch(() => {});
    await supabase.auth.signOut();
    void navigate({ to: "/auth", replace: true });
  }

  function searchProducts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void navigate({ to: "/produk", search: { q: term.trim() } });
    setSearchOpen(false);
  }

  const handleDrawerOpenChange = useCallback((nextOpen: boolean) => {
    if (nextOpen) setInstantClose(false);
    setOpen(nextOpen);
  }, []);

  const restoreDrawerFocus = useCallback(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia(DESKTOP_NAV_QUERY).matches) {
      homeLinkRef.current?.focus({ preventScroll: true });
      return;
    }
    if (socialMenuTriggerRef.current?.getClientRects().length) {
      socialMenuTriggerRef.current.focus({ preventScroll: true });
      return;
    }
    menuTriggerRef.current?.focus({ preventScroll: true });
  }, []);

  // Pantau posisi scroll untuk transisi header SaaS mengambang di desktop (non-dashboardShell)
  useEffect(() => {
    if (typeof window === "undefined" || dashboardShell) {
      setScrolled(false);
      return;
    }
    const onScroll = () => {
      setScrolled(window.scrollY > 20);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [dashboardShell]);

  // Pintasan keyboard global Ctrl+K / Cmd+K untuk pencarian cepat (bila tidak memakai OmniSearch dashboard)
  useEffect(() => {
    if (typeof window === "undefined" || !showSearch || onOpenOmniSearch) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onOpenOmniSearch, showSearch]);

  useEffect(() => {
    const desktop = window.matchMedia(DESKTOP_NAV_QUERY);
    function closeMobileOverlays() {
      if (!desktop.matches) {
        setMoreOpen(false);
        return;
      }
      setInstantClose(true);
      setOpen(false);
    }

    desktop.addEventListener("change", closeMobileOverlays);
    closeMobileOverlays();
    return () => desktop.removeEventListener("change", closeMobileOverlays);
  }, []);

  function restoreSearchOverlayFocus(event: Event) {
    event.preventDefault();
    if (desktopSearchTriggerRef.current?.getClientRects().length) {
      desktopSearchTriggerRef.current.focus();
    } else if (searchTriggerRef.current?.getClientRects().length) {
      searchTriggerRef.current.focus();
    } else {
      restoreDrawerFocus();
    }
  }

  useEffect(() => {
    if (!searchOpen) return;
    const id = window.setTimeout(() => searchInputRef.current?.focus(), 50);
    return () => window.clearTimeout(id);
  }, [searchOpen]);

  const floatingDesktop = scrolled && !dashboardShell;
  const socialMobileHeader = dashboardShell && threadsActive;
  const hoverSpring = reduced
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 420, damping: 32 };

  const navItemClass =
    "relative inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-medium whitespace-nowrap text-[#5B5E66] transition-colors hover:text-[#0A0A0B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-[#8A8F98] dark:hover:text-[#EDEDEF] aria-[current=page]:font-semibold aria-[current=page]:text-[#0A0A0B] dark:aria-[current=page]:text-[#EDEDEF] aria-[current=page]:after:pointer-events-none aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-3 aria-[current=page]:after:-bottom-1 aria-[current=page]:after:border-b-2 aria-[current=page]:after:border-[#0A0A0B] dark:aria-[current=page]:after:border-[#C6F432]";

  return (
    <header
      data-scrolled={floatingDesktop ? "true" : "false"}
      data-social-mobile={socialMobileHeader ? "true" : undefined}
      className={cn(
        "pt-safe sticky top-0 z-40 transition-[padding] duration-300 ease-out motion-reduce:transition-none",
        dashboardShell && !open && !searchOpen && "teras-site-header",
        floatingDesktop ? "lg:px-4 lg:pt-2.5" : "lg:px-0 lg:pt-0",
      )}
    >
      <div
        className={cn(
          "relative mx-auto w-full text-[#0A0A0B] backdrop-blur-md transition-[max-width,border-radius,background-color,border-color,box-shadow] duration-300 ease-out motion-reduce:transition-none dark:text-[#EDEDEF]",
          floatingDesktop
            ? "border-b border-black/[0.08] bg-[#FBFBFA]/92 dark:border-white/[0.08] dark:bg-[#08090A]/92 lg:max-w-6xl lg:rounded-2xl lg:border lg:border-black/[0.1] lg:bg-[#FFFFFF]/92 lg:shadow-[0_14px_38px_-18px_rgba(10,10,11,0.16)] lg:backdrop-blur-xl dark:lg:border-white/[0.1] dark:lg:bg-[#0E0F11]/92 dark:lg:shadow-[0_18px_44px_-18px_rgba(0,0,0,0.65)]"
            : socialMobileHeader
              ? "border-b border-black/[0.08] bg-[#FBFBFA]/96 dark:border-white/[0.08] dark:bg-[#08090A]/96 md:bg-[#FBFBFA]/92 dark:md:bg-[#08090A]/92"
              : "border-b border-black/[0.08] bg-[#FBFBFA]/92 dark:border-white/[0.08] dark:bg-[#08090A]/92",
        )}
      >
        {/* Top bar mobile modern baru khusus Teras (< md): ramah jempol, ringkas, akses cepat Cari + Notifikasi */}
        {socialMobileHeader ? (
          <div className="flex h-13 w-full items-center justify-between gap-2 px-2.5 md:hidden">
            <div className="flex min-w-0 items-center gap-1">
              <Button
                ref={socialMenuTriggerRef}
                variant="ghost"
                size="icon"
                className="relative min-h-11 min-w-11 shrink-0 rounded-full text-foreground/90 hover:bg-surface hover:text-foreground"
                aria-label={
                  mobileMenuBadge
                    ? `Buka menu Teras, ${mobileMenuBadge} perlu tindakan`
                    : "Buka menu Teras"
                }
                aria-expanded={open}
                aria-controls={drawerId}
                onClick={() => handleDrawerOpenChange(!open)}
              >
                <SocialMenuIcon />
                {mobileMenuBadge ? (
                  <span
                    aria-hidden="true"
                    className="absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[9.5px] font-bold leading-none text-destructive-foreground ring-2 ring-card"
                  >
                    {mobileMenuBadge > 9 ? "9+" : mobileMenuBadge}
                  </span>
                ) : null}
              </Button>

              <Link
                to="/dashboard"
                onClick={() => {
                  if (pathname === "/dashboard" || pathname === "/dashboard/") {
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }
                }}
                aria-label="Teras, gulir ke atas"
                className="inline-flex min-h-11 items-center gap-2 rounded-full px-1.5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <TerasWordmark />
              </Link>
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => {
                  if (onOpenOmniSearch) {
                    onOpenOmniSearch();
                  } else {
                    setSearchOpen(true);
                  }
                }}
                aria-label="Cari di Teras dan katalog"
                className="ios-press grid size-11 place-items-center rounded-full text-[#0A0A0B]/85 transition-colors hover:bg-black/[0.04] hover:text-[#0A0A0B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-[#EDEDEF]/85 dark:hover:bg-white/[0.06] dark:hover:text-[#EDEDEF]"
              >
                <MetaSearchIcon className="size-[20px]" weight="bold" aria-hidden="true" />
              </button>
              {user ? (
                <NotificationBell className="text-foreground/90 hover:bg-surface hover:text-foreground" />
              ) : null}
            </div>
          </div>
        ) : null}

        <div
          className={cn(
            "mx-auto w-full items-center justify-between gap-2 px-3 transition-[min-height,padding] duration-300 sm:gap-3 sm:px-6 lg:gap-4 motion-reduce:transition-none",
            socialMobileHeader ? "hidden md:flex" : "flex",
            floatingDesktop
              ? "min-h-14 max-w-6xl lg:px-5"
              : "min-h-14 max-w-7xl lg:min-h-16 lg:px-8 2xl:max-w-[88rem]",
          )}
        >
          {/* Kiri: Identitas brand bersih */}
          <Link
            ref={homeLinkRef}
            to="/"
            aria-label={`${brandName}, beranda`}
            className="flex min-h-11 min-w-0 max-w-44 shrink-0 items-center gap-2.5 rounded-control font-display text-base font-bold tracking-tight text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-[17px] lg:max-w-52"
          >
            {logoUrl ? (
              <img
                src={optimizedMediaUrl(logoUrl, 96)}
                alt=""
                width={32}
                height={32}
                decoding="async"
                className="size-8 shrink-0 object-contain"
              />
            ) : (
              <span className="grid size-8 shrink-0 place-items-center rounded-control bg-[#0A0A0B] text-[#FBFBFA] dark:bg-[#C6F432] dark:text-[#08090A]">
                <MetaShopIcon className="size-4" active aria-hidden="true" />
              </span>
            )}
            <span className="truncate">{brandName}</span>
          </Link>

          {/* Tengah (Desktop): Navigasi SaaS bersih dengan hover-glide spring */}
          <nav
            aria-label="Navigasi utama"
            onMouseLeave={() => setHoveredNav(null)}
            className="hidden items-center gap-0.5 lg:flex"
          >
            <Link
              to="/dashboard"
              aria-current={threadsActive ? "page" : undefined}
              activeOptions={{ exact: true }}
              onMouseEnter={() => setHoveredNav("teras")}
              onFocus={() => setHoveredNav("teras")}
              className={navItemClass}
            >
              {hoveredNav === "teras" ? (
                <motion.span
                  layoutId="ebry-header-hover"
                  transition={hoverSpring}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-lg bg-surface"
                />
              ) : null}
              <TerasMark className="relative z-10 size-4 text-[#0A0A0B] dark:text-[#C6F432]" />
              <span className="relative z-10">Teras</span>
            </Link>

            {primary.map((item) => {
              const key = `${item.url}-${item.label}`;
              return (
                <Link
                  key={key}
                  to={item.url as string}
                  target={item.open_in_new_tab ? "_blank" : undefined}
                  rel={item.open_in_new_tab ? "noopener noreferrer" : undefined}
                  onMouseEnter={() => setHoveredNav(key)}
                  onFocus={() => setHoveredNav(key)}
                  className={navItemClass}
                >
                  {hoveredNav === key ? (
                    <motion.span
                      layoutId="ebry-header-hover"
                      transition={hoverSpring}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-lg bg-surface"
                    />
                  ) : null}
                  <span className="relative z-10 max-w-28 truncate">{item.label}</span>
                </Link>
              );
            })}

            {secondary.length ? (
              <Popover open={moreOpen} onOpenChange={setMoreOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    onMouseEnter={() => setHoveredNav("more")}
                    onFocus={() => setHoveredNav("more")}
                    className={navItemClass}
                  >
                    {hoveredNav === "more" ? (
                      <motion.span
                        layoutId="ebry-header-hover"
                        transition={hoverSpring}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-lg bg-surface"
                      />
                    ) : null}
                    <span className="relative z-10">Lainnya</span>
                    <MetaCaretDownIcon
                      className={cn(
                        "relative z-10 size-3.5 transition-transform duration-200 motion-reduce:transition-none",
                        moreOpen && "rotate-180",
                      )}
                      aria-hidden="true"
                    />
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  align="center"
                  sideOffset={12}
                  aria-label="Tautan lainnya"
                  className="w-72 max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-xl border border-black/[0.1] bg-[#FFFFFF]/98 p-1.5 text-[#0A0A0B] shadow-[0_16px_40px_-16px_rgba(10,10,11,0.18)] backdrop-blur-xl motion-reduce:animate-none dark:border-white/[0.1] dark:bg-[#0E0F11]/98 dark:text-[#EDEDEF] dark:shadow-[0_18px_48px_-16px_rgba(0,0,0,0.7)]"
                >
                  {secondary.map((item) => {
                    const meta = NAV_META[item.url];
                    const Icon = meta?.icon ?? MetaChevronRightIcon;
                    const activeItem = pathname === item.url || pathname.startsWith(`${item.url}/`);
                    return (
                      <Link
                        key={`${item.url}-${item.label}`}
                        to={item.url}
                        target={item.open_in_new_tab ? "_blank" : undefined}
                        rel={item.open_in_new_tab ? "noopener noreferrer" : undefined}
                        onClick={() => setMoreOpen(false)}
                        className="group flex min-h-12 items-start gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-black/[0.05] dark:hover:bg-white/[0.05] dark:aria-[current=page]:bg-white/[0.07]"
                      >
                        <Icon
                          active={activeItem}
                          className={cn(
                            "mt-0.5 size-4 shrink-0 transition-colors",
                            activeItem
                              ? "text-[#3B6300] dark:text-[#C6F432]"
                              : "text-[#5B5E66] group-hover:text-[#0A0A0B] dark:text-[#8A8F98] dark:group-hover:text-[#C6F432]",
                          )}
                          aria-hidden="true"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-[#0A0A0B] dark:text-[#EDEDEF]">
                            {item.label}
                          </span>
                          {meta ? (
                            <span className="mt-0.5 block text-xs leading-snug text-[#5B5E66] dark:text-[#8A8F98]">
                              {meta.description}
                            </span>
                          ) : null}
                        </span>
                      </Link>
                    );
                  })}
                </PopoverContent>
              </Popover>
            ) : null}
          </nav>

          {/* Kanan (Desktop): Command-K search trigger, utilitas, dan aksi akun bersih */}
          <div className="hidden shrink-0 items-center gap-1.5 lg:flex">
            {showSearch ? (
              <button
                ref={desktopSearchTriggerRef}
                type="button"
                onClick={() => (onOpenOmniSearch ? onOpenOmniSearch() : setSearchOpen(true))}
                aria-label={
                  onOpenOmniSearch
                    ? "Cari produk, Teras, kreator, atau chat (Ctrl+K)"
                    : "Cari produk di marketplace (Ctrl+K)"
                }
                className="inline-flex h-10 items-center gap-2.5 rounded-full border border-black/[0.1] bg-[#FFFFFF] pl-3 pr-2 text-xs font-medium text-[#5B5E66] transition-colors hover:border-black/25 hover:text-[#0A0A0B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-white/[0.1] dark:bg-[#111214] dark:text-[#8A8F98] dark:hover:border-white/25 dark:hover:text-[#EDEDEF]"
              >
                <MetaSearchIcon className="size-3.5 shrink-0" weight="bold" aria-hidden="true" />
                <span className="hidden xl:inline">Cari...</span>
                <kbd className="rounded-full border border-black/[0.09] bg-[#F4F4F2] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#5B5E66] dark:border-white/[0.1] dark:bg-[#18191C] dark:text-[#8A8F98]">
                  Ctrl K
                </kbd>
              </button>
            ) : null}

            <LanguageSwitcher variant="header" />

            <CartButton />

            {user ? (
              <>
                {!dashboardShell ? (
                  <>
                    <Button
                      asChild
                      variant="ghost"
                      size="icon"
                      className="relative min-h-10 min-w-10 rounded-full text-[#0A0A0B]/80 hover:bg-black/[0.04] hover:text-[#0A0A0B] dark:text-[#EDEDEF]/80 dark:hover:bg-white/[0.06] dark:hover:text-[#EDEDEF]"
                      aria-label={chatUnread ? `Pesan, ${chatUnread} belum dibaca` : "Pesan"}
                    >
                      <Link to="/dashboard/chat">
                        <MetaChatsCircleIcon
                          active={pathname.startsWith("/dashboard/chat") || chatUnread > 0}
                          className="size-[20px]"
                          aria-hidden="true"
                        />
                        {chatUnread > 0 ? (
                          <span
                            aria-hidden="true"
                            className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-[#0A0A0B] px-1 text-[10px] font-bold leading-4 text-[#FBFBFA] dark:bg-[#C6F432] dark:text-[#08090A]"
                          >
                            {chatUnread > 9 ? "9+" : chatUnread}
                          </span>
                        ) : null}
                      </Link>
                    </Button>
                    <NotificationBell />
                  </>
                ) : null}

                {isOperator ? (
                  <Button asChild variant="ghost" className="min-h-10 rounded-full px-3 text-sm">
                    <Link to="/operator">Tugas saya</Link>
                  </Button>
                ) : null}

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Akun saya"
                      className="ml-0.5 inline-flex min-h-10 items-center gap-2 rounded-full border border-black/[0.1] bg-[#FFFFFF] py-1 pl-1 pr-2.5 text-sm font-medium text-[#0A0A0B] transition-colors hover:border-black/25 hover:bg-[#F4F4F2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-white/[0.1] dark:bg-[#111214] dark:text-[#EDEDEF] dark:hover:border-white/25 dark:hover:bg-[#18191C]"
                    >
                      {avatarUrl ? (
                        <img
                          src={avatarUrl}
                          alt=""
                          width={28}
                          height={28}
                          referrerPolicy="no-referrer"
                          className="size-7 rounded-full object-cover"
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="grid size-7 place-items-center rounded-full bg-[#0A0A0B] text-xs font-bold text-[#FBFBFA] dark:bg-[#C6F432] dark:text-[#08090A]"
                        >
                          {displayName.charAt(0).toUpperCase()}
                        </span>
                      )}
                      <span className="hidden max-w-24 truncate text-xs font-semibold xl:inline">
                        {firstName}
                      </span>
                      <MetaCaretDownIcon className="size-3.5 text-[#5B5E66] dark:text-[#8A8F98]" aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    sideOffset={10}
                    className="w-60 rounded-xl border border-black/[0.1] bg-[#FFFFFF] p-1.5 text-[#0A0A0B] shadow-[0_16px_40px_-16px_rgba(10,10,11,0.18)] dark:border-white/[0.1] dark:bg-[#0E0F11] dark:text-[#EDEDEF] dark:shadow-[0_18px_48px_-16px_rgba(0,0,0,0.72)]"
                  >
                    <DropdownMenuLabel className="px-2.5 py-2">
                      <span className="block truncate text-sm font-semibold text-[#0A0A0B] dark:text-[#EDEDEF]">
                        {displayName}
                      </span>
                      {user.email ? (
                        <span className="block truncate text-xs font-normal text-[#5B5E66] dark:text-[#8A8F98]">
                          {user.email}
                        </span>
                      ) : null}
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-lg">
                      <Link to="/dashboard/profil">
                        <MetaUserIcon className="size-4" aria-hidden="true" /> Profil saya
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-lg">
                      <Link to="/dashboard/pesanan" search={{ filter: "all" }}>
                        <MetaReceiptIcon className="size-4" aria-hidden="true" /> Pesanan saya
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-lg">
                      <Link to="/dashboard/produk-saya">
                        <MetaDownloadIcon className="size-4" aria-hidden="true" /> Produk dibeli
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => void handleSignOut()}
                      className="min-h-10 gap-2.5 rounded-lg text-destructive focus:text-destructive"
                    >
                      <MetaSignOutIcon className="size-4" aria-hidden="true" /> Keluar
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : (
              <div className="ml-1 flex items-center gap-1.5">
                <Link
                  to="/auth"
                  className="inline-flex min-h-10 items-center rounded-full px-3.5 text-sm font-semibold text-[#5B5E66] transition-colors hover:bg-black/[0.04] hover:text-[#0A0A0B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-[#8A8F98] dark:hover:bg-white/[0.06] dark:hover:text-[#EDEDEF]"
                >
                  Masuk
                </Link>
                <Link
                  to="/auth"
                  search={{ mode: "daftar" }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#C6F432] px-4 text-sm font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Daftar</span>
                  <MetaArrowRightIcon className="size-3.5" weight="bold" aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>

          {/* Kanan (Mobile/Tablet < lg): Ringkas 44px touch targets tanpa overflow */}
          <div className="flex shrink-0 items-center gap-0.5 lg:hidden">
            {showSearch ? (
              <button
                ref={searchTriggerRef}
                type="button"
                onClick={() => (onOpenOmniSearch ? onOpenOmniSearch() : setSearchOpen(true))}
                aria-label={
                  onOpenOmniSearch ? "Buka pencarian cepat" : "Cari produk di marketplace"
                }
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-[#0A0A0B] transition-colors hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-[#EDEDEF] dark:hover:bg-white/[0.06]"
              >
                <MetaSearchIcon className="size-5 shrink-0" weight="bold" aria-hidden="true" />
              </button>
            ) : null}

            <CartButton />

            {user ? (
              dashboardShell ? (
                <NotificationBell />
              ) : (
                <>
                  <Link
                    to={chatTo}
                    aria-label={chatUnread ? `Chat, ${chatUnread} belum dibaca` : "Chat"}
                    className="relative grid min-h-11 min-w-11 place-items-center rounded-full text-[#0A0A0B] hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-[#EDEDEF] dark:hover:bg-white/[0.06]"
                  >
                    <MetaChatsCircleIcon
                      active={pathname.startsWith("/dashboard/chat") || chatUnread > 0}
                      className="size-5"
                      aria-hidden="true"
                    />
                    {chatUnread ? (
                      <span
                        aria-hidden="true"
                        className="absolute right-1.5 top-1.5 grid min-w-4 place-items-center rounded-full bg-[#0A0A0B] px-1 text-[10px] font-bold leading-4 text-[#FBFBFA] dark:bg-[#C6F432] dark:text-[#08090A]"
                      >
                        {chatUnread > 9 ? "9+" : chatUnread}
                      </span>
                    ) : null}
                  </Link>
                  <Link
                    to="/dashboard"
                    aria-label="Akun saya"
                    className="hidden min-h-11 min-w-11 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid"
                  >
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt=""
                        width={32}
                        height={32}
                        className="size-8 rounded-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span className="grid size-8 place-items-center rounded-full bg-[#0A0A0B] text-sm font-semibold text-[#FBFBFA] dark:bg-[#C6F432] dark:text-[#08090A]">
                        {displayName.charAt(0).toUpperCase()}
                      </span>
                    )}
                  </Link>
                </>
              )
            ) : null}

            <Button
              ref={menuTriggerRef}
              variant="ghost"
              size="icon"
              className="relative min-h-11 min-w-11 rounded-full hover:bg-surface"
              aria-label={
                mobileMenuBadge ? `Buka menu, ${mobileMenuBadge} perlu tindakan` : "Buka menu"
              }
              aria-expanded={open}
              aria-controls={drawerId}
              onClick={() => handleDrawerOpenChange(!open)}
            >
              <MetaMenuIcon className="size-5" weight="bold" aria-hidden="true" />
              {mobileMenuBadge ? (
                <span
                  aria-hidden="true"
                  className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-4 text-destructive-foreground shadow-sm"
                >
                  {mobileMenuBadge > 9 ? "9+" : mobileMenuBadge}
                </span>
              ) : null}
            </Button>
          </div>
        </div>
      </div>

      {/* Native top-layer Mobile Navigation Drawer (Dark Precision SaaS) */}
      <MobileNavDrawer
        id={drawerId}
        open={open}
        instantClose={instantClose}
        side={socialMobileHeader && !mobileDrawer ? "left" : "right"}
        labelledBy={drawerTitleId}
        onOpenChange={handleDrawerOpenChange}
        onRestoreFocus={restoreDrawerFocus}
      >
        {socialMobileHeader && user && !mobileDrawer ? (
          <TerasSocialDrawerContent
            titleId={drawerTitleId}
            displayName={displayName}
            email={user.email ?? ""}
            avatarUrl={avatarUrl ?? null}
            isOperator={isOperator}
            close={() => handleDrawerOpenChange(false)}
            signOut={() => void handleSignOut()}
          />
        ) : (
          <div className="flex h-full min-h-0 flex-col bg-[#FBFBFA] text-[#0A0A0B] dark:bg-[#08090A] dark:text-[#EDEDEF]">
            {/* Header laci arsitektural */}
            <div className="flex items-center justify-between gap-3 border-b border-black/[0.08] px-4 py-3.5 dark:border-white/[0.08]">
              <div className="flex min-w-0 items-center gap-2.5">
                {logoUrl ? (
                  <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg border border-black/[0.08] bg-white dark:border-white/[0.1] dark:bg-[#111214]">
                    <img
                      src={optimizedMediaUrl(logoUrl, 96)}
                      alt=""
                      width={20}
                      height={20}
                      className="size-5 object-contain"
                    />
                  </span>
                ) : (
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#0A0A0B] font-display text-xs font-bold text-[#FBFBFA] dark:bg-[#EDEDEF] dark:text-[#08090A]">
                    e
                  </span>
                )}
                <div className="min-w-0">
                  <h2
                    id={drawerTitleId}
                    className="truncate font-display text-[15px] font-bold tracking-[-0.025em] text-[#0A0A0B] dark:text-[#EDEDEF]"
                  >
                    {mobileDrawerTitle ?? brandName}
                  </h2>
                  {!mobileDrawer ? (
                    <p className="truncate text-[11px] text-[#5B5E66] dark:text-[#8A8F98]">
                      Teras, Marketplace &amp; PPOB
                    </p>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                className="grid size-11 shrink-0 place-items-center rounded-full border border-black/[0.12] text-[#5B5E66] transition-colors hover:bg-black/[0.04] hover:text-[#0A0A0B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-white/[0.12] dark:text-[#8A8F98] dark:hover:bg-white/[0.06] dark:hover:text-[#EDEDEF]"
                aria-label="Tutup menu"
                autoFocus
                onClick={() => handleDrawerOpenChange(false)}
              >
                <MetaCloseIcon className="size-4" weight="bold" aria-hidden="true" />
              </button>
            </div>

            {mobileDrawer ? (
              mobileDrawer({
                close: () => handleDrawerOpenChange(false),
                signOut: () => void handleSignOut(),
              })
            ) : (
              <>
                <div className="flex-1 overflow-y-auto overscroll-contain">
                  {/* Command Search Pill + Chat */}
                  <div className="flex items-center gap-2 border-b border-black/[0.08] px-4 py-3.5 dark:border-white/[0.08]">
                    {showSearch ? (
                      <button
                        type="button"
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-full border border-black/[0.14] bg-white px-3.5 text-left text-sm text-[#5B5E66] transition-colors hover:border-black/25 hover:text-[#0A0A0B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-white/[0.14] dark:bg-[#111214] dark:text-[#8A8F98] dark:hover:border-white/25 dark:hover:text-[#EDEDEF]"
                        onClick={() => {
                          setInstantClose(true);
                          setOpen(false);
                          if (onOpenOmniSearch) onOpenOmniSearch();
                          else setSearchOpen(true);
                        }}
                      >
                        <MetaSearchIcon className="size-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">Cari produk</span>
                      </button>
                    ) : null}
                    {user ? (
                      <Link
                        to="/dashboard/chat"
                        onClick={() => handleDrawerOpenChange(false)}
                        aria-label="Chat produk"
                        className="grid size-11 shrink-0 place-items-center rounded-full border border-black/[0.14] bg-white text-[#0A0A0B] transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-white/[0.14] dark:bg-[#111214] dark:text-[#EDEDEF] dark:hover:bg-white/[0.08]"
                      >
                        <MetaChatIcon className="size-5" aria-hidden="true" />
                      </Link>
                    ) : null}
                  </div>

                  {/* Strip Identitas / Sambutan tanpa kartu tebal */}
                  {user ? (
                    <Link
                      to="/dashboard"
                      onClick={() => handleDrawerOpenChange(false)}
                      className="flex min-h-16 items-center gap-3 border-b border-black/[0.08] px-4 py-3 transition-colors hover:bg-black/[0.03] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-white/[0.08] dark:hover:bg-white/[0.04]"
                    >
                      {avatarUrl ? (
                        <img
                          src={avatarUrl}
                          alt=""
                          width={38}
                          height={38}
                          className="size-9 shrink-0 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/15"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#0A0A0B] font-display text-xs font-bold text-[#FBFBFA] dark:bg-[#C6F432] dark:text-[#08090A]">
                          {displayName.charAt(0).toUpperCase()}
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-[#0A0A0B] dark:text-[#EDEDEF]">
                          {displayName}
                        </span>
                        <span className="block truncate text-xs text-[#5B5E66] dark:text-[#8A8F98]">
                          {user.email}
                        </span>
                      </span>
                      <MetaArrowUpRightIcon
                        className="size-4 shrink-0 text-[#5B5E66] dark:text-[#8A8F98]"
                        aria-hidden="true"
                      />
                    </Link>
                  ) : (
                    <p className="border-b border-black/[0.08] px-4 py-3.5 text-xs leading-relaxed text-[#5B5E66] dark:border-white/[0.08] dark:text-[#8A8F98]">
                      Masuk untuk mengakses feed Teras, produk digital siap unduh, jasa ber-escrow,
                      dan chat toko.
                    </p>
                  )}

                  {user && dashboardShell ? (
                    <div className="border-b border-black/[0.08] py-1.5 dark:border-white/[0.08]">
                      <TerasUtilityStrip />
                    </div>
                  ) : null}

                  {/* Grid Pintasan Akun 2x2 berbatas hairline */}
                  {user ? (
                    <nav
                      aria-label="Menu akun"
                      className="grid grid-cols-2 divide-x divide-y divide-black/[0.08] border-b border-black/[0.08] dark:divide-white/[0.08] dark:border-white/[0.08]"
                    >
                      <Link
                        to="/dashboard/pesanan"
                        search={{ filter: "all" }}
                        onClick={() => handleDrawerOpenChange(false)}
                        className="flex min-h-12 items-center gap-2.5 px-4 py-2.5 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-black/[0.03] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring dark:text-[#EDEDEF] dark:hover:bg-white/[0.05]"
                      >
                        <MetaReceiptIcon
                          className="size-4 shrink-0 text-[#5B5E66] dark:text-[#8A8F98]"
                          active={pathname.startsWith("/dashboard/pesanan")}
                          aria-hidden="true"
                        />
                        <span>Pesanan</span>
                      </Link>
                      <Link
                        to="/dashboard/produk-saya"
                        onClick={() => handleDrawerOpenChange(false)}
                        className="flex min-h-12 items-center gap-2.5 px-4 py-2.5 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-black/[0.03] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring dark:text-[#EDEDEF] dark:hover:bg-white/[0.05]"
                      >
                        <MetaDownloadIcon
                          className="size-4 shrink-0 text-[#5B5E66] dark:text-[#8A8F98]"
                          active={pathname.startsWith("/dashboard/produk-saya")}
                          aria-hidden="true"
                        />
                        <span>Produk dibeli</span>
                      </Link>
                      <Link
                        to="/dashboard/notifikasi"
                        onClick={() => handleDrawerOpenChange(false)}
                        className="flex min-h-12 items-center gap-2.5 px-4 py-2.5 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-black/[0.03] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring dark:text-[#EDEDEF] dark:hover:bg-white/[0.05]"
                      >
                        <MetaBellIcon
                          className="size-4 shrink-0 text-[#5B5E66] dark:text-[#8A8F98]"
                          active={pathname.startsWith("/dashboard/notifikasi")}
                          aria-hidden="true"
                        />
                        <span>Notifikasi</span>
                      </Link>
                      <Link
                        to="/dashboard/pengaturan"
                        onClick={() => handleDrawerOpenChange(false)}
                        className="flex min-h-12 items-center gap-2.5 px-4 py-2.5 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-black/[0.03] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring dark:text-[#EDEDEF] dark:hover:bg-white/[0.05]"
                      >
                        <MetaSettingsIcon
                          className="size-4 shrink-0 text-[#5B5E66] dark:text-[#8A8F98]"
                          active={pathname.startsWith("/dashboard/pengaturan")}
                          aria-hidden="true"
                        />
                        <span>Pengaturan</span>
                      </Link>
                    </nav>
                  ) : null}

                  {/* Daftar Navigasi Utama (Meta-style Dual-State Icons) */}
                  <nav aria-label="Teras dan marketplace" className="divide-y divide-black/[0.06] px-2 py-2 dark:divide-white/[0.06]">
                    <Link
                      to="/dashboard"
                      aria-current={threadsActive ? "page" : undefined}
                      activeOptions={{ exact: true }}
                      onClick={() => handleDrawerOpenChange(false)}
                      className={cn(
                        "flex min-h-13 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        threadsActive
                          ? "bg-black/[0.05] text-[#0A0A0B] dark:bg-white/[0.07] dark:text-[#C6F432]"
                          : "text-[#0A0A0B] hover:bg-black/[0.03] dark:text-[#EDEDEF] dark:hover:bg-white/[0.04]",
                      )}
                    >
                      <TerasMark
                        className={cn(
                          "size-5 shrink-0",
                          threadsActive
                            ? "text-[#3B6300] dark:text-[#C6F432]"
                            : "text-[#0A0A0B] dark:text-[#EDEDEF]",
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block">Teras</span>
                        <span className="block text-[11.5px] font-normal text-[#5B5E66] dark:text-[#8A8F98]">
                          Feed sosial, Reels, &amp; etalase kreator
                        </span>
                      </span>
                      {threadsActive ? (
                        <span
                          aria-hidden="true"
                          className="size-1.5 shrink-0 rounded-full bg-[#3B6300] dark:bg-[#C6F432]"
                        />
                      ) : null}
                    </Link>

                    {[...primary, ...secondary]
                      .filter(({ url }) => url !== "/dashboard")
                      .map((item) => {
                        const meta = NAV_META[item.url];
                        const isItemActive =
                          item.url === "/"
                            ? pathname === "/"
                            : pathname === item.url || pathname.startsWith(`${item.url}/`);
                        const renderMetaIcon = () => {
                          const cls = cn(
                            "size-5 shrink-0",
                            isItemActive
                              ? "text-[#3B6300] dark:text-[#C6F432]"
                              : "text-[#5B5E66] dark:text-[#8A8F98]",
                          );
                          if (item.url === "/produk") {
                            return <MetaPackageIcon active={isItemActive} className={cls} aria-hidden="true" />;
                          }
                          if (item.url === "/layanan") {
                            return <MetaBriefcaseIcon active={isItemActive} className={cls} aria-hidden="true" />;
                          }
                          if (item.url === "/terasppob") {
                            return <MetaMobileIcon active={isItemActive} className={cls} aria-hidden="true" />;
                          }
                          if (item.url === "/bantuan") {
                            return <MetaHelpIcon active={isItemActive} className={cls} aria-hidden="true" />;
                          }
                          return <MetaLayoutIcon active={isItemActive} className={cls} aria-hidden="true" />;
                        };
                        return (
                          <Link
                            key={`${item.url}-${item.label}`}
                            to={item.url as string}
                            target={item.open_in_new_tab ? "_blank" : undefined}
                            rel={item.open_in_new_tab ? "noopener noreferrer" : undefined}
                            aria-current={isItemActive ? "page" : undefined}
                            onClick={() => handleDrawerOpenChange(false)}
                            className={cn(
                              "flex min-h-13 items-center gap-3 rounded-xl px-3 py-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                              isItemActive
                                ? "bg-black/[0.05] text-[#0A0A0B] dark:bg-white/[0.07] dark:text-[#EDEDEF]"
                                : "hover:bg-black/[0.03] dark:hover:bg-white/[0.04]",
                            )}
                          >
                            {renderMetaIcon()}
                            <span className="min-w-0 flex-1">
                              <span
                                className={cn(
                                  "block text-sm font-semibold",
                                  isItemActive
                                    ? "text-[#0A0A0B] dark:text-[#C6F432]"
                                    : "text-[#0A0A0B] dark:text-[#EDEDEF]",
                                )}
                              >
                                {item.label}
                              </span>
                              {meta ? (
                                <span className="block text-[11.5px] text-[#5B5E66] dark:text-[#8A8F98]">
                                  {meta.description}
                                </span>
                              ) : null}
                            </span>
                            {isItemActive ? (
                              <span
                                aria-hidden="true"
                                className="size-1.5 shrink-0 rounded-full bg-[#3B6300] dark:bg-[#C6F432]"
                              />
                            ) : null}
                          </Link>
                        );
                      })}
                  </nav>
                </div>

                {/* Footer laci: Pengalih Bahasa, Tema Light/Dark + Aksi Utama Electric Lime */}
                <div className="mt-auto border-t border-black/[0.08] bg-[#F4F4F2]/75 px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] pt-3 dark:border-white/[0.08] dark:bg-[#0D0E10]">
                  <LanguageSwitcher
                    variant="drawer"
                    onSelected={() => handleDrawerOpenChange(false)}
                    className="mb-2.5"
                  />
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#5B5E66] dark:text-[#8A8F98]">
                      Tampilan
                    </span>
                    <button
                      type="button"
                      onClick={toggleTheme}
                      aria-pressed={isDark}
                      className="inline-flex min-h-10 items-center gap-2 rounded-full border border-black/[0.12] bg-white px-3.5 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-white/[0.14] dark:bg-[#16171A] dark:text-[#EDEDEF] dark:hover:bg-[#1E2024]"
                    >
                      {isDark ? (
                        <>
                          <MetaSunIcon className="size-4 text-[#C6F432]" active aria-hidden="true" />
                          <span>Mode terang</span>
                        </>
                      ) : (
                        <>
                          <MetaMoonIcon className="size-4 text-[#0A0A0B]" active aria-hidden="true" />
                          <span>Mode gelap</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex flex-col gap-2">
                    {user ? (
                      <>
                        {isOperator ? (
                          <Link
                            to="/operator"
                            onClick={() => handleDrawerOpenChange(false)}
                            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-black/[0.14] bg-white px-4 text-sm font-semibold text-[#0A0A0B] transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-white/[0.14] dark:bg-[#16171A] dark:text-[#EDEDEF] dark:hover:bg-[#1E2024]"
                          >
                            <MetaClipboardIcon className="size-4" aria-hidden="true" />
                            <span>Tugas saya</span>
                          </Link>
                        ) : null}
                        <div className="grid grid-cols-2 gap-2">
                          <Link
                            to="/dashboard"
                            onClick={() => handleDrawerOpenChange(false)}
                            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-[#C6F432] px-4 text-sm font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          >
                            <MetaLayoutIcon className="size-4" active aria-hidden="true" />
                            <span>Akun saya</span>
                          </Link>
                          <button
                            type="button"
                            onClick={handleSignOut}
                            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-black/[0.14] bg-white px-4 text-sm font-semibold text-[#0A0A0B] transition-colors hover:border-destructive/40 hover:text-destructive focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-white/[0.14] dark:bg-[#16171A] dark:text-[#EDEDEF]"
                          >
                            <MetaSignOutIcon className="size-4" aria-hidden="true" />
                            <span>Keluar</span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <Link
                          to="/auth"
                          search={{ mode: "daftar" }}
                          onClick={() => handleDrawerOpenChange(false)}
                          className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#C6F432] px-4 text-sm font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          Daftar akun
                        </Link>
                        <Link
                          to="/auth"
                          onClick={() => handleDrawerOpenChange(false)}
                          className="inline-flex min-h-11 items-center justify-center rounded-full border border-black/[0.14] bg-white px-4 text-sm font-semibold text-[#0A0A0B] transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-white/[0.14] dark:bg-[#16171A] dark:text-[#EDEDEF] dark:hover:bg-[#1E2024]"
                        >
                          Masuk
                        </Link>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </MobileNavDrawer>

      {/* Dialog Pencarian Cepat (Desktop Ctrl+K & Mobile tap search) */}
      <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
        <DialogContent
          className="top-0 left-0 flex h-[100dvh] max-h-none w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-[#FFFFFF] p-0 text-[#0A0A0B] [&>button]:hidden dark:bg-[#0E0F11] dark:text-[#EDEDEF] sm:left-1/2 sm:top-[16%] sm:h-auto sm:max-h-[75dvh] sm:max-w-lg sm:-translate-x-1/2 sm:rounded-xl sm:border sm:border-black/[0.1] sm:shadow-[0_24px_60px_-20px_rgba(10,10,11,0.28)] dark:sm:border-white/[0.1] dark:sm:shadow-[0_28px_68px_-20px_rgba(0,0,0,0.8)]"
          aria-describedby={undefined}
          onCloseAutoFocus={restoreSearchOverlayFocus}
        >
          <div className="flex items-center gap-2 border-b border-black/[0.08] px-3.5 py-3 dark:border-white/[0.08]">
            <DialogTitle className="sr-only">Cari produk atau halaman</DialogTitle>
            <form
              onSubmit={searchProducts}
              role="search"
              aria-label="Cari produk di marketplace"
              className="flex min-w-0 flex-1 items-center gap-2"
            >
              <MetaSearchIcon className="size-4 shrink-0 text-[#5B5E66] dark:text-[#8A8F98]" weight="bold" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                name="q"
                maxLength={80}
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                placeholder="Cari produk digital atau ketik kata kunci..."
                aria-label="Cari produk digital"
                enterKeyHint="search"
                className="min-h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-[#5B5E66] dark:placeholder:text-[#8A8F98] sm:text-sm"
              />
              <Button type="submit" size="sm" className="min-h-10 shrink-0 rounded-full bg-[#C6F432] px-4 font-semibold text-[#08090A] hover:bg-[#B8E622]">
                Cari
              </Button>
            </form>
            <Button
              variant="ghost"
              size="icon"
              className="min-h-11 min-w-11 shrink-0 rounded-full"
              aria-label="Tutup pencarian"
              onClick={() => setSearchOpen(false)}
            >
              <MetaCloseIcon className="size-5" weight="bold" aria-hidden="true" />
            </Button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 sm:p-4">
            <p className="px-1 text-xs font-semibold text-[#5B5E66] dark:text-[#8A8F98]">Pintasan cepat</p>
            <div className="mt-2.5 grid grid-cols-1 gap-1 sm:grid-cols-2">
              <Link
                to="/dashboard"
                onClick={() => setSearchOpen(false)}
                className="flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-[#0A0A0B] transition-colors hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-[#EDEDEF] dark:hover:bg-white/[0.05]"
              >
                <TerasMark className="size-4 shrink-0 text-[#0A0A0B] dark:text-[#C6F432]" />
                <span className="truncate">Teras &amp; Reels</span>
              </Link>
              {navItems
                .filter(({ url }) => url !== "/dashboard")
                .map((item) => {
                  const meta = NAV_META[item.url];
                  const Icon = meta?.icon ?? MetaChevronRightIcon;
                  return (
                    <Link
                      key={`search-${item.url}-${item.label}`}
                      to={item.url as string}
                      onClick={() => setSearchOpen(false)}
                      className="flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-[#0A0A0B] transition-colors hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-[#EDEDEF] dark:hover:bg-white/[0.05]"
                    >
                      <Icon className="size-4 shrink-0 text-[#5B5E66] dark:text-[#8A8F98]" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </header>
  );
}
