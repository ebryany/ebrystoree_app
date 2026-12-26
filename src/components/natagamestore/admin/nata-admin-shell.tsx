import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  ChevronRight,
  ExternalLink,
  Gamepad2,
  HelpCircle,
  LayoutDashboard,
  LayoutGrid,
  Loader2,
  LogOut,
  Menu,
  Moon,
  QrCode,
  Receipt,
  Search,
  Server,
  Settings,
  Star,
  Sun,
  Tag,
  Users,
  X,
} from "@/components/icons/lucide-compat";
import {
  NATA_ADMIN_DOMAINS,
  NATA_ADMIN_MODULES,
  NATA_MODULE_BY_KEY,
  searchNataAdminModules,
  type NataAdminModuleDef,
} from "@/lib/natagamestore/admin-modules";
import { getNataAdminAuthState, logoutNataAdmin } from "@/lib/natagamestore/admin.functions";
import { resolveNataHref } from "@/lib/natagamestore/types";
import { NataNativeDialog } from "../nata-shell";

export type NataAdminNavKey = string;

const THEME_STORAGE_KEY = "nata.admin.theme";
const MODE_STORAGE_KEY = "nata.admin.sidebar.mode";
const PINS_STORAGE_KEY = "nata.admin.pins";
const DEFAULT_PINS = ["overview", "orders", "members", "settings", "notifications"];

const FREQ_BADGE: Record<NataAdminModuleDef["frequency"], { label: string; cls: string }> = {
  harian: { label: "Harian", cls: "bg-emerald-500/12 text-emerald-300 border-emerald-500/25" },
  mingguan: { label: "Mingguan", cls: "bg-amber-500/12 text-amber-300 border-amber-500/25" },
  setup: {
    label: "Atur Sekali",
    cls: "bg-[var(--nata-surface-2)] text-[var(--nata-muted)] border-[var(--nata-border)]",
  },
  darurat: { label: "Saat Masalah", cls: "bg-rose-500/12 text-rose-300 border-rose-500/25" },
};

function iconForDomain(domain: NataAdminModuleDef["domain"]) {
  switch (domain) {
    case "operations":
      return Receipt;
    case "catalog":
      return Gamepad2;
    case "finance":
      return QrCode;
    case "supplier":
      return Server;
    case "marketing":
      return Tag;
    case "community":
      return Users;
    case "system":
      return Settings;
    default:
      return LayoutDashboard;
  }
}

export function NataAdminShell({
  activeNav,
  title,
  subtitle,
  actions,
  children,
}: {
  activeNav: NataAdminNavKey;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [sidebarMode, setSidebarMode] = useState<"daily" | "full">("daily");
  const [pins, setPins] = useState<string[]>(DEFAULT_PINS);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [launcherFilter, setLauncherFilter] = useState("");
  const qc = useQueryClient();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === "dark" || savedTheme === "light") setTheme(savedTheme);
    const savedMode = window.localStorage.getItem(MODE_STORAGE_KEY);
    if (savedMode === "full" || savedMode === "daily") setSidebarMode(savedMode);
    try {
      const rawPins = window.localStorage.getItem(PINS_STORAGE_KEY);
      if (rawPins) {
        const parsed = JSON.parse(rawPins);
        if (Array.isArray(parsed)) setPins(parsed.slice(0, 8));
      }
    } catch {
      // Abaikan
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    if (typeof window !== "undefined") window.localStorage.setItem(THEME_STORAGE_KEY, next);
  };

  const toggleSidebarMode = (next: "daily" | "full") => {
    setSidebarMode(next);
    if (typeof window !== "undefined") window.localStorage.setItem(MODE_STORAGE_KEY, next);
  };

  const togglePin = (key: string) => {
    setPins((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [key, ...prev].slice(0, 8);
      if (typeof window !== "undefined")
        window.localStorage.setItem(PINS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };

  const { data: auth, isLoading } = useQuery({
    queryKey: ["nata-admin-auth"],
    queryFn: () => getNataAdminAuthState(),
    staleTime: 30_000,
  });

  const activeModule = NATA_MODULE_BY_KEY[activeNav] ?? NATA_MODULE_BY_KEY.overview;
  const activeDomain = NATA_ADMIN_DOMAINS.find((d) => d.key === activeModule?.domain);

  const visibleModules = useMemo(() => {
    const role = auth?.admin?.role ?? "operator";
    const perms = (auth?.admin as { permissions?: Record<string, boolean> } | undefined)
      ?.permissions ?? { all: true };
    return NATA_ADMIN_MODULES.filter((m) => {
      if (role === "owner") return true;
      if (m.ownerOnly) return false;
      if (perms.all === true) return true;
      return perms[m.permissionDomain] === true;
    });
  }, [auth]);

  const cmdMatches = useMemo(() => {
    const allowed = new Set(visibleModules.map((m) => m.key));
    return searchNataAdminModules(cmdQuery)
      .filter((m) => allowed.has(m.key))
      .slice(0, 12);
  }, [cmdQuery, visibleModules]);

  const launcherMatches = useMemo(() => {
    const allowed = new Set(visibleModules.map((m) => m.key));
    return searchNataAdminModules(launcherFilter).filter((m) => allowed.has(m.key));
  }, [launcherFilter, visibleModules]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logoutNataAdmin();
      qc.clear();
      window.location.assign(resolveNataHref("/admin/masuk"));
    } finally {
      setLoggingOut(false);
    }
  };

  if (isLoading) {
    return (
      <div
        className="nata-root nata-admin-precision flex min-h-dvh items-center justify-center"
        data-nata-admin-theme={theme}
      >
        <div className="flex items-center gap-2.5 text-sm text-[var(--nata-muted)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--nata-accent)]" />
          Memuat Dashboard Admin...
        </div>
      </div>
    );
  }

  if (!auth?.authenticated || !auth.admin) {
    return (
      <div
        className="nata-root nata-admin-precision flex min-h-dvh items-center justify-center px-4"
        data-nata-admin-theme={theme}
      >
        <div className="nata-card max-w-md p-6 text-center">
          <h1 className="text-lg font-bold text-[var(--nata-text)]">
            Sesi Admin {auth?.brandName || "NataGamestore"} Diperlukan
          </h1>
          <p className="mt-2 text-sm text-[var(--nata-muted)]">
            Silakan masuk melalui gerbang khusus admin untuk mengelola toko, pesanan, QRIS,
            Digiflazz, dan 40 modul operasional.
          </p>
          <a href={resolveNataHref("/admin/masuk")} className="nata-btn-primary mt-5 w-full">
            Masuk ke Dashboard Admin
          </a>
        </div>
      </div>
    );
  }

  const rootStyle = {
    "--nata-accent":
      auth.accentColor && !auth.accentColor.toLowerCase().startsWith("#38b")
        ? auth.accentColor
        : "#E11D48",
  } as React.CSSProperties;

  const dailyModules = visibleModules.filter(
    (m) =>
      !pins.includes(m.key) &&
      (m.isDailyCore || ["members", "settings", "notifications"].includes(m.key)),
  );
  const pinnedModules = pins
    .map((k) => visibleModules.find((m) => m.key === k))
    .filter((m): m is NataAdminModuleDef => Boolean(m));

  const renderLink = (mod: NataAdminModuleDef, onNavigate?: () => void) => {
    const Icon = mod.key === "overview" ? LayoutDashboard : iconForDomain(mod.domain);
    const isActive = mod.key === activeNav;
    return (
      <a
        key={mod.key}
        href={resolveNataHref(mod.href)}
        onClick={onNavigate}
        aria-current={isActive ? "page" : undefined}
        className={`group flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
          isActive
            ? "border border-transparent bg-[var(--nata-accent)]/10 text-[var(--nata-rose)]"
            : "border border-transparent text-[var(--nata-muted)] hover:bg-[var(--nata-surface-2)] hover:text-[var(--nata-text)]"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Icon className="size-4 shrink-0" />
          <span className="break-words">{mod.label}</span>
        </span>
        {isActive && <ChevronRight aria-hidden className="size-4 shrink-0" />}
      </a>
    );
  };

  const renderSidebarContent = (onNavigate?: () => void) => (
    <div className="space-y-4">
      {/* Saklar Mode Harian (Ringkas) vs Mode Lengkap (40 Modul) */}
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-1">
        <button
          type="button"
          onClick={() => toggleSidebarMode("daily")}
          aria-pressed={sidebarMode === "daily"}
          className={`min-h-11 rounded-md px-2 py-1.5 text-xs font-bold transition-colors ${
            sidebarMode === "daily"
              ? "bg-[var(--nata-surface)] text-[var(--nata-text)] shadow-xs"
              : "text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
          }`}
        >
          Mode Harian
        </button>
        <button
          type="button"
          onClick={() => toggleSidebarMode("full")}
          aria-pressed={sidebarMode === "full"}
          className={`min-h-11 rounded-md px-2 py-1.5 text-xs font-bold transition-colors ${
            sidebarMode === "full"
              ? "bg-[var(--nata-surface)] text-[var(--nata-text)] shadow-xs"
              : "text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
          }`}
        >
          Semua menu
        </button>
      </div>

      {sidebarMode === "daily" ? (
        <>
          {pinnedModules.length > 0 ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--nata-subtle)]">
                <span>Favorit</span>
                <Star className="h-3 w-3 text-amber-400" />
              </div>
              {pinnedModules.map((m) => renderLink(m, onNavigate))}
            </div>
          ) : null}

          {dailyModules.length > 0 && (
            <div className="space-y-1 border-t border-[var(--nata-border)] pt-3">
              <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--nata-subtle)]">
                Operasional Inti
              </div>
              {dailyModules.map((m) => renderLink(m, onNavigate))}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              setLauncherOpen(true);
            }}
            className="nata-btn-secondary w-full justify-between !px-3 !py-2 !text-xs"
          >
            <span className="flex items-center gap-2">
              <LayoutGrid className="h-3.5 w-3.5 text-[var(--nata-accent)]" />
              Jelajahi modul
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-[var(--nata-muted)]" />
          </button>
        </>
      ) : (
        <nav aria-label="40 Modul Admin NataGamestore" className="space-y-2">
          {NATA_ADMIN_DOMAINS.map((dom) => {
            const mods = visibleModules.filter((m) => m.domain === dom.key);
            if (mods.length === 0) return null;
            const containsActive = mods.some((m) => m.key === activeNav);
            return (
              <details
                key={dom.key}
                open={containsActive || dom.key === "operations"}
                className="nata-adm-details rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] px-2 py-1.5"
              >
                <summary className="py-1 text-[11px] font-bold text-[var(--nata-text)]">
                  <span className="truncate">{dom.label}</span>
                  <span className="nata-mono ml-auto text-[10px] text-[var(--nata-subtle)]">
                    {mods.length}
                  </span>
                </summary>
                <div className="mt-1 space-y-0.5 border-t border-[var(--nata-border)] pt-1">
                  {mods.map((m) => renderLink(m, onNavigate))}
                </div>
              </details>
            );
          })}
        </nav>
      )}
    </div>
  );

  return (
    <div
      className="nata-root nata-admin-precision flex min-h-dvh"
      data-nata-admin-theme={theme}
      style={rootStyle}
    >
      {/* Sidebar Desktop Precision SaaS */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-[var(--nata-border)] bg-[var(--nata-rail)] lg:flex">
        <div className="flex h-14 items-center gap-2.5 border-b border-[var(--nata-border)] px-4">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold"
            style={{ backgroundColor: "var(--nata-accent)", color: "var(--nata-accent-ink)" }}
          >
            {auth.brandName.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0">
            <div className="nata-display truncate text-sm font-bold text-[var(--nata-text)]">
              {auth.brandName}
            </div>
            <div className="text-xs text-[var(--nata-muted)]">Panel admin</div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3">{renderSidebarContent()}</div>

        <div className="space-y-2 border-t border-[var(--nata-border)] p-3">
          <div className="rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2">
            <div className="truncate text-xs font-bold text-[var(--nata-text)]">
              {auth.admin.fullName}
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--nata-muted)]">
              <span className="truncate">{auth.admin.email}</span>
              <span className="rounded bg-[var(--nata-surface)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--nata-accent)]">
                {auth.admin.role}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <a
              href={resolveNataHref("/")}
              target="_blank"
              rel="noopener noreferrer"
              className="nata-btn-secondary !px-2.5 !py-2 !text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Lihat Toko
            </a>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="nata-btn-secondary !px-2.5 !py-2 !text-xs text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </aside>

      {/* Kolom Utama */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Topbar Ringkas (<12% viewport, ala Admin Ebrystore) */}
        <header className="sticky top-0 z-30 flex min-h-14 items-center justify-between gap-1 border-b border-[var(--nata-border)] bg-[var(--nata-surface)] px-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label={sidebarOpen ? "Tutup navigasi admin" : "Buka navigasi admin"}
              aria-expanded={sidebarOpen}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-[var(--nata-surface-2)] text-[var(--nata-text)] lg:hidden"
            >
              {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div className="flex min-w-0 items-center gap-1.5 text-xs">
              <span className="hidden text-[var(--nata-muted)] sm:inline">
                {activeDomain?.shortLabel ?? "Admin"}
              </span>
              <ChevronRight className="hidden h-3.5 w-3.5 text-[var(--nata-subtle)] sm:inline" />
              <span className="truncate font-bold text-[var(--nata-text)]">
                {activeModule?.label ?? title}
              </span>
              {activeModule ? (
                <span className="nata-mono hidden rounded border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-1.5 py-0.5 text-[10px] text-[var(--nata-muted)] md:inline">
                  Modul #{activeModule.number}/40
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 [&>*]:min-h-11 [&>*]:min-w-11">
            {/* Tombol Pencarian Niat Ctrl+K */}
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="Cari menu atau tindakan"
              className="flex items-center gap-2 rounded-lg border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] px-3 py-1.5 text-xs text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Cari menu atau tindakan</span>
              <kbd className="nata-mono hidden rounded border border-[var(--nata-border)] bg-[var(--nata-surface)] px-1.5 py-0.5 text-[10px] sm:inline">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setLauncherOpen(true)}
              title="Jelajahi modul"
              aria-label="Jelajahi modul"
              className="nata-btn-secondary !px-2.5 !py-1.5 !text-xs"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-[var(--nata-accent)]" />
              <span className="hidden sm:inline">Modul</span>
            </button>

            <a
              href={resolveNataHref("/admin/m/notifications")}
              title="Notifikasi, SMTP & WhatsApp"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
            >
              <Bell className="h-4 w-4" />
            </a>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === "light" ? "Ubah ke mode gelap Obsidian" : "Ubah ke mode terang Porcelain"
              }
              title={theme === "light" ? "Mode Gelap Obsidian" : "Mode Terang Porcelain"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
            >
              {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Drawer Mobile */}
        {sidebarOpen ? (
          <div className="border-b border-[var(--nata-border)] bg-[var(--nata-rail)] p-4 lg:hidden">
            {renderSidebarContent(() => setSidebarOpen(false))}
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[var(--nata-border)] pt-3">
              <a
                href={resolveNataHref("/")}
                target="_blank"
                rel="noopener noreferrer"
                className="nata-btn-secondary !py-2 !text-xs"
              >
                Lihat Toko
              </a>
              <button
                type="button"
                onClick={handleLogout}
                className="nata-btn-secondary !py-2 !text-xs text-rose-300"
              >
                Keluar
              </button>
            </div>
          </div>
        ) : null}

        <main className="min-w-0 flex-1 p-4 sm:p-6 xl:p-8">
          <div
            className={`mx-auto space-y-5 ${activeNav === "overview" ? "max-w-[90rem]" : "max-w-6xl"}`}
          >
            {/* Header 4-Zona Seragam + Panduan 1-Klik <details> */}
            <div
              className={
                activeNav === "overview"
                  ? ""
                  : "space-y-3 border-b border-[var(--nata-border)] pb-5"
              }
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-extrabold text-[var(--nata-text)] sm:text-2xl">
                      {title}
                    </h1>
                    {activeModule ? (
                      <button
                        type="button"
                        onClick={() => togglePin(activeModule.key)}
                        title={
                          pins.includes(activeModule.key)
                            ? "Lepas dari Menu Favorit"
                            : "Sematkan ke Menu Favorit"
                        }
                        aria-pressed={pins.includes(activeModule.key)}
                        aria-label="Sematkan ke favorit"
                        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold text-[var(--nata-muted)] hover:bg-[var(--nata-surface-2)]"
                      >
                        <Star
                          className={`h-3 w-3 ${
                            pins.includes(activeModule.key) ? "text-amber-400 fill-amber-400" : ""
                          }`}
                        />
                        <span className="hidden sm:inline">
                          {pins.includes(activeModule.key) ? "Favorit" : "Sematkan"}
                        </span>
                      </button>
                    ) : null}
                  </div>
                  {subtitle ? (
                    <p className="mt-1 text-sm text-[var(--nata-muted)]">{subtitle}</p>
                  ) : null}
                </div>
                {actions ? (
                  <div className="flex flex-wrap items-center gap-2">{actions}</div>
                ) : null}
              </div>

              {activeModule?.helpGuide && activeNav !== "overview" ? (
                <details className="nata-adm-details rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3.5 py-2 text-xs">
                  <summary className="font-semibold text-[var(--nata-muted)]">
                    <HelpCircle className="h-3.5 w-3.5 text-[var(--nata-accent)]" />
                    <span>Apa fungsi halaman ini?</span>
                    <span className="ml-auto hidden text-[11px] font-normal text-[var(--nata-subtle)] sm:inline">
                      {activeModule.technicalAlias}
                    </span>
                  </summary>
                  <p className="mt-2 border-t border-[var(--nata-border)] pt-2 leading-relaxed text-[var(--nata-text)]">
                    {activeModule.helpGuide}
                  </p>
                </details>
              ) : null}
            </div>

            {children}
          </div>
        </main>
      </div>

      {/* Command Palette Ctrl+K (Pencarian Berbasis Niat & Masalah Owner) */}
      <NataNativeDialog
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        title="Pencarian Cepat 40 Modul (Ctrl+K)"
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]" />
            <input
              type="search"
              autoFocus
              value={cmdQuery}
              onChange={(e) => setCmdQuery(e.target.value)}
              placeholder="Ketik tujuan Anda: 'pembeli komplain', 'naik harga', 'smtp', 'token shopee', 'tutup toko'..."
              className="nata-input !pl-9 !text-sm"
            />
          </div>

          <div className="max-h-80 space-y-1 overflow-y-auto">
            {cmdMatches.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--nata-muted)]">
                Tidak ada modul cocok. Coba kata kunci seperti "pesanan", "harga", "qris", "wa",
                atau "seo".
              </p>
            ) : (
              cmdMatches.map((m) => (
                <a
                  key={m.key}
                  href={resolveNataHref(m.href)}
                  onClick={() => setCmdOpen(false)}
                  className="flex items-start justify-between gap-3 rounded-lg border border-transparent px-3 py-2.5 hover:border-[var(--nata-border)] hover:bg-[var(--nata-surface-2)]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-bold text-[var(--nata-text)]">
                      <span className="nata-mono text-[10px] text-[var(--nata-accent)]">
                        #{m.number}
                      </span>
                      <span>{m.label}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--nata-muted)]">{m.shortDesc}</div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${FREQ_BADGE[m.frequency].cls}`}
                  >
                    {FREQ_BADGE[m.frequency].label}
                  </span>
                </a>
              ))
            )}
          </div>
        </div>
      </NataNativeDialog>

      {/* Peta Lengkap 40 Modul (App Launcher Ramah Owner) */}
      <NataNativeDialog
        open={launcherOpen}
        onClose={() => setLauncherOpen(false)}
        title={`Peta Lengkap 40 Modul Admin (${visibleModules.length} aktif)`}
      >
        <div className="space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]" />
            <input
              type="search"
              value={launcherFilter}
              onChange={(e) => setLauncherFilter(e.target.value)}
              placeholder="Saring 40 modul berdasarkan nama atau fungsi..."
              className="nata-input !pl-9 !text-xs"
            />
          </div>

          <div className="max-h-[65vh] space-y-5 overflow-y-auto pr-1">
            {NATA_ADMIN_DOMAINS.map((dom) => {
              const mods = launcherMatches.filter((m) => m.domain === dom.key);
              if (mods.length === 0) return null;
              return (
                <section key={dom.key} className="space-y-2">
                  <div>
                    <h3 className="text-xs font-extrabold text-[var(--nata-text)]">{dom.label}</h3>
                    <p className="text-[11px] text-[var(--nata-muted)]">{dom.description}</p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {mods.map((m) => {
                      const pinned = pins.includes(m.key);
                      return (
                        <div
                          key={m.key}
                          className="flex items-start justify-between gap-2 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3"
                        >
                          <a
                            href={resolveNataHref(m.href)}
                            onClick={() => setLauncherOpen(false)}
                            className="min-w-0 flex-1"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="nata-mono text-[10px] font-bold text-[var(--nata-accent)]">
                                #{m.number}
                              </span>
                              <span className="text-xs font-bold text-[var(--nata-text)] hover:underline">
                                {m.label}
                              </span>
                              <span
                                className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${FREQ_BADGE[m.frequency].cls}`}
                              >
                                {FREQ_BADGE[m.frequency].label}
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] leading-snug text-[var(--nata-muted)]">
                              {m.shortDesc}
                            </p>
                          </a>
                          <button
                            type="button"
                            onClick={() => togglePin(m.key)}
                            aria-label={pinned ? `Lepas pin ${m.label}` : `Sematkan ${m.label}`}
                            className="shrink-0 rounded-md p-1 text-[var(--nata-muted)] hover:bg-[var(--nata-surface)]"
                          >
                            <Star
                              className={`h-3.5 w-3.5 ${pinned ? "text-amber-400 fill-amber-400" : ""}`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      </NataNativeDialog>
    </div>
  );
}
