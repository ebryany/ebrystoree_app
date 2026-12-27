import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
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
  SlidersHorizontal,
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
import {
  getNataAdminAlertsSummary,
  getNataAdminAuthState,
  logoutNataAdmin,
} from "@/lib/natagamestore/admin.functions";
import { formatIdr, resolveNataHref } from "@/lib/natagamestore/types";
import { NataNativeDialog } from "../nata-shell";
import { NataAdminStatusBadge, type NataTone } from "./nata-admin-ui";
import "./nata-admin-system.css";

export type NataAdminNavKey = string;

const THEME_STORAGE_KEY = "nata.admin.theme";
const MODE_STORAGE_KEY = "nata.admin.sidebar.mode";
const PINS_STORAGE_KEY = "nata.admin.pins.v2";
const DEFAULT_PINS = ["overview", "orders", "order-queue", "sku-pricing", "payment", "digiflazz"];

/** Label ringkas khusus sidebar agar tidak terpotong elipsis di rail 268px. */
const SIDEBAR_SHORT_LABEL: Record<string, string> = {
  overview: "Beranda Toko",
  orders: "Pesanan Masuk",
  "order-queue": "Antrean Bermasalah",
  refunds: "Pusat Refund",
  "sn-lookup": "Cari Struk & SN",
  "target-rules": "Blokir Spam",
  "reconcile-monitor": "Sinkron Otomatis",
  catalog: "Etalase Game & PPOB",
  "sku-pricing": "Keuntungan & Harga",
  "bulk-reprice": "Markup Massal",
  "sku-health": "Produk Gangguan",
  "asset-icons": "Ikon Game & Koin",
  "catalog-layout": "Tampilan Etalase",
  "cost-history": "Riwayat Harga Modal",
  payment: "QRIS ShopeePay",
  "qris-pool": "Mutasi QRIS",
  "pnl-report": "Laporan Laba",
  "cash-reconcile": "Cocokkan Kas",
  "fee-rules": "Biaya Admin",
  "accounting-export": "Ekspor CSV",
  digiflazz: "Digiflazz & Deposit",
  "anti-boncos": "Pengaman Anti Rugi",
  "deposit-ledger": "Buku Besar Deposit",
  "supplier-logs": "Sandbox & Log",
  promo: "Banner & Promo",
  vouchers: "Kode Voucher",
  "flash-sales": "Flash Sale",
  "quick-topup": "Top Up Kilat",
  affiliates: "Afiliasi Kreator",
  announcements: "Pengumuman Promo",
  members: "Pelanggan & Member",
  rewards: "Poin & Hadiah",
  articles: "Artikel & Panduan",
  tournaments: "Turnamen Esports",
  livescores: "Livescore Match",
  notifications: "Notifikasi & WA",
  settings: "Pengaturan Website",
  "seo-legal": "SEO & Legal",
  team: "Tim & Hak Akses",
  security: "Keamanan & Audit",
};

const FREQ_META: Record<NataAdminModuleDef["frequency"], { label: string; tone: NataTone }> = {
  harian: { label: "Harian", tone: "good" },
  mingguan: { label: "Mingguan", tone: "warning" },
  setup: { label: "Atur Sekali", tone: "neutral" },
  darurat: { label: "Saat Masalah", tone: "bad" },
};

function iconForModule(mod: NataAdminModuleDef) {
  if (mod.key === "overview") return LayoutDashboard;
  if (mod.key === "sku-pricing" || mod.key === "bulk-reprice") return SlidersHorizontal;
  switch (mod.domain) {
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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [sidebarMode, setSidebarMode] = useState<"daily" | "full">("daily");
  const [sidebarQuery, setSidebarQuery] = useState("");
  const [pins, setPins] = useState<string[]>(DEFAULT_PINS);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [launcherFilter, setLauncherFilter] = useState("");
  const drawerRef = useRef<HTMLDialogElement | null>(null);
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
        if (Array.isArray(parsed) && parsed.length > 0) setPins(parsed.slice(0, 8));
      }
    } catch {
      // Abaikan bila storage terbatas
    }
  }, []);

  useEffect(() => {
    const dialog = drawerRef.current;
    if (!dialog) return;
    if (drawerOpen && !dialog.open) {
      dialog.showModal();
    } else if (!drawerOpen && dialog.open) {
      dialog.close();
    }
  }, [drawerOpen]);

  useEffect(() => {
    const dialog = drawerRef.current;
    if (!dialog) return;
    const onClose = () => setDrawerOpen(false);
    const onBackdropClick = (e: MouseEvent) => {
      if (e.target === dialog) setDrawerOpen(false);
    };
    dialog.addEventListener("close", onClose);
    dialog.addEventListener("click", onBackdropClick);
    return () => {
      dialog.removeEventListener("close", onClose);
      dialog.removeEventListener("click", onBackdropClick);
    };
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

  const { data: alerts } = useQuery({
    queryKey: ["nata-admin-alerts-summary"],
    queryFn: () => getNataAdminAlertsSummary(),
    enabled: Boolean(auth?.authenticated),
    staleTime: 25_000,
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

  const sidebarFullMatches = useMemo(() => {
    if (!sidebarQuery.trim()) return visibleModules;
    const allowed = new Set(visibleModules.map((m) => m.key));
    return searchNataAdminModules(sidebarQuery).filter((m) => allowed.has(m.key));
  }, [sidebarQuery, visibleModules]);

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
        <div role="status" className="flex items-center gap-2.5 text-sm text-[var(--nata-muted)]">
          <Loader2 aria-hidden className="h-5 w-5 animate-spin text-[var(--nata-accent)]" />
          Memuat Dashboard Admin NataGamestore...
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
          <h1 className="text-lg font-extrabold text-[var(--nata-text)]">
            Sesi Admin {auth?.brandName || "NataGamestore"} Diperlukan
          </h1>
          <p className="mt-2 text-sm text-[var(--nata-muted)]">
            Silakan masuk melalui gerbang admin untuk mengelola pesanan, keuntungan produk, QRIS
            ShopeePay, Digiflazz, dan pengaturan toko.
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

  const pinnedModules = pins
    .map((k) => visibleModules.find((m) => m.key === k))
    .filter((m): m is NataAdminModuleDef => Boolean(m));

  const dailyModules = visibleModules.filter(
    (m) =>
      !pins.includes(m.key) &&
      (m.isDailyCore || ["sku-pricing", "members", "settings", "notifications"].includes(m.key)),
  );

  const badgeForKey = (key: string): { text: string; alert: boolean } | null => {
    if (!alerts?.authenticated) return null;
    if (key === "order-queue" && alerts.failedOrReviewCount > 0) {
      return { text: String(alerts.failedOrReviewCount), alert: true };
    }
    if (key === "refunds" && alerts.pendingRefundsCount > 0) {
      return { text: String(alerts.pendingRefundsCount), alert: true };
    }
    if (key === "sku-pricing" && (alerts.customProfitSkuCount > 0 || alerts.customBrandRuleCount > 0)) {
      return { text: `${alerts.customProfitSkuCount}`, alert: false };
    }
    if (key === "payment" && alerts.qrisTokenBad) return { text: "!", alert: true };
    if (key === "digiflazz" && alerts.depositBlocked) return { text: "!", alert: true };
    return null;
  };

  const renderRailLink = (mod: NataAdminModuleDef, onNavigate?: () => void) => {
    const Icon = iconForModule(mod);
    const isActive = mod.key === activeNav;
    const badge = badgeForKey(mod.key);
    const label = SIDEBAR_SHORT_LABEL[mod.key] ?? mod.label;

    return (
      <a
        key={mod.key}
        href={resolveNataHref(mod.href)}
        onClick={onNavigate}
        aria-current={isActive ? "page" : undefined}
        className="na-rail-link"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Icon aria-hidden className="size-4 shrink-0" />
          <span className="truncate">{label}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {badge ? (
            <span className={badge.alert ? "na-rail-badge" : "na-rail-badge-neutral"}>
              {badge.text}
            </span>
          ) : null}
        </span>
      </a>
    );
  };

  const renderSidebarContent = (onNavigate?: () => void) => (
    <div className="space-y-4">
      <div role="group" aria-label="Mode tampilan menu" className="na-rail-mode-switch">
        <button
          type="button"
          onClick={() => toggleSidebarMode("daily")}
          aria-pressed={sidebarMode === "daily"}
          className="na-rail-mode-btn"
        >
          Harian
        </button>
        <button
          type="button"
          onClick={() => toggleSidebarMode("full")}
          aria-pressed={sidebarMode === "full"}
          className="na-rail-mode-btn"
        >
          40 Modul
        </button>
      </div>

      {sidebarMode === "daily" ? (
        <>
          {pinnedModules.length > 0 ? (
            <nav aria-label="Menu utama cepat" className="space-y-0.5">
              <div className="na-rail-section-title flex items-center justify-between">
                <span>Menu Utama</span>
                <Star aria-hidden className="h-3 w-3 text-[#FBBF24]" />
              </div>
              {pinnedModules.map((m) => renderRailLink(m, onNavigate))}
            </nav>
          ) : null}

          {dailyModules.length > 0 ? (
            <nav
              aria-label="Pengelolaan toko"
              className="space-y-0.5 border-t border-[var(--na-rail-border)] pt-3"
            >
              <div className="na-rail-section-title">Pengelolaan Toko</div>
              {dailyModules.map((m) => renderRailLink(m, onNavigate))}
            </nav>
          ) : null}

          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              setLauncherOpen(true);
            }}
            className="flex min-h-10 w-full items-center justify-between rounded-lg border border-[var(--na-rail-border-strong)] bg-[var(--na-rail-surface)] px-3 py-2 text-xs font-bold text-[var(--na-rail-text)] transition-colors hover:bg-[var(--na-rail-surface-hover)]"
          >
            <span className="flex items-center gap-2">
              <LayoutGrid aria-hidden className="h-3.5 w-3.5 text-[#FB7185]" />
              Peta Lengkap 40 Modul
            </span>
            <ChevronRight aria-hidden className="h-3.5 w-3.5 text-[var(--na-rail-muted)]" />
          </button>
        </>
      ) : (
        <div className="space-y-2.5">
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--na-rail-subtle)]"
            />
            <input
              type="search"
              value={sidebarQuery}
              onChange={(e) => setSidebarQuery(e.target.value)}
              aria-label="Saring daftar modul"
              placeholder="Saring modul..."
              className="min-h-10 w-full rounded-lg border border-[var(--na-rail-border-strong)] bg-[var(--na-rail-surface)] py-1.5 pl-8 pr-3 text-xs text-[var(--na-rail-text)] placeholder:text-[var(--na-rail-subtle)]"
            />
          </div>
          <nav aria-label="40 Modul Admin NataGamestore" className="space-y-2">
            {NATA_ADMIN_DOMAINS.map((dom) => {
              const mods = sidebarFullMatches.filter((m) => m.domain === dom.key);
              if (mods.length === 0) return null;
              const containsActive = mods.some((m) => m.key === activeNav);
              return (
                <details
                  key={dom.key}
                  open={Boolean(sidebarQuery.trim()) || containsActive || dom.key === "operations"}
                  className="rounded-lg border border-[var(--na-rail-border)] bg-[var(--na-rail-surface)] px-2 py-1.5"
                >
                  <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 px-1 py-1 text-xs font-bold text-[var(--na-rail-text)]">
                    <span className="truncate">{dom.shortLabel}</span>
                    <span className="nata-mono ml-auto text-[11px] text-[var(--na-rail-muted)]">
                      {mods.length}
                    </span>
                  </summary>
                  <div className="mt-1 space-y-0.5 border-t border-[var(--na-rail-border)] pt-1">
                    {mods.map((m) => renderRailLink(m, onNavigate))}
                  </div>
                </details>
              );
            })}
          </nav>
        </div>
      )}
    </div>
  );

  const criticalAlerts: Array<{ label: string; href: string; critical?: boolean }> = [];
  if (alerts?.authenticated) {
    if (alerts.qrisTokenBad) {
      criticalAlerts.push({
        label: "Token QRIS ShopeePay kedaluwarsa, perbarui sekarang",
        href: "/admin/pembayaran",
        critical: true,
      });
    }
    if (alerts.depositBlocked) {
      criticalAlerts.push({
        label: "Saldo deposit Digiflazz di bawah batas aman",
        href: "/admin/digiflazz",
        critical: true,
      });
    }
    if (alerts.failedOrReviewCount > 0) {
      criticalAlerts.push({
        label: `${alerts.failedOrReviewCount} pesanan lunas gagal/perlu ditinjau`,
        href: "/admin/m/order-queue",
      });
    }
    if (alerts.pendingRefundsCount > 0) {
      criticalAlerts.push({
        label: `${alerts.pendingRefundsCount} pengajuan refund menunggu`,
        href: "/admin/m/refunds",
      });
    }
  }
  const hasHardCritical = criticalAlerts.some((a) => a.critical);

  return (
    <div
      className="nata-root nata-admin-precision flex min-h-dvh"
      data-nata-admin-theme={theme}
      style={rootStyle}
    >
      <a href="#nata-admin-main" className="na-skip-link">
        Lewati ke konten utama
      </a>

      {/* Sidebar Desktop Obsidian Command Rail (268px) */}
      <aside
        aria-label="Navigasi samping admin"
        className="na-sidebar sticky top-0 hidden h-dvh w-[268px] shrink-0 flex-col lg:flex"
      >
        <div className="flex h-15 items-center gap-3 border-b border-[var(--na-rail-border)] px-4">
          <span
            aria-hidden
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold tracking-tight"
            style={{ backgroundColor: "var(--nata-accent)", color: "#ffffff" }}
          >
            {auth.brandName.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0">
            <div className="nata-display truncate text-sm font-extrabold text-[var(--na-rail-text)]">
              {auth.brandName}
            </div>
            <div className="text-[11px] font-medium text-[var(--na-rail-muted)]">
              Commerce Command Console
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3">{renderSidebarContent()}</div>

        <div className="space-y-2 border-t border-[var(--na-rail-border)] p-3">
          <div className="rounded-xl border border-[var(--na-rail-border)] bg-[var(--na-rail-surface)] px-3 py-2.5">
            <div className="truncate text-xs font-bold text-[var(--na-rail-text)]">
              {auth.admin.fullName}
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[var(--na-rail-muted)]">
              <span className="truncate">{auth.admin.email}</span>
              <span className="rounded bg-[var(--na-rail-active-bg)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--na-rail-active-ink)]">
                {auth.admin.role}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <a
              href={resolveNataHref("/")}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-[var(--na-rail-border-strong)] bg-[var(--na-rail-surface)] px-2.5 py-1.5 text-xs font-bold text-[var(--na-rail-text)] hover:bg-[var(--na-rail-surface-hover)]"
            >
              <ExternalLink aria-hidden className="h-3.5 w-3.5" />
              Lihat Toko
            </a>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-[var(--na-rail-active-border)] bg-[var(--na-rail-active-bg)] px-2.5 py-1.5 text-xs font-bold text-[var(--na-rail-active-ink)] hover:bg-[var(--nata-accent)] hover:text-white disabled:opacity-50"
            >
              <LogOut aria-hidden className="h-3.5 w-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </aside>

      {/* Kolom Utama */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Topbar Command Deck */}
        <header className="sticky top-0 z-30 flex min-h-15 items-center justify-between gap-3 border-b border-[var(--nata-border)] bg-[var(--nata-surface)] px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Buka menu navigasi admin"
              aria-expanded={drawerOpen}
              className="na-icon-btn lg:hidden"
            >
              <Menu aria-hidden className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-1.5 text-xs">
              <span className="hidden font-semibold text-[var(--nata-muted)] sm:inline">
                {activeDomain?.shortLabel ?? "Admin"}
              </span>
              <ChevronRight
                aria-hidden
                className="hidden h-3.5 w-3.5 text-[var(--nata-subtle)] sm:inline"
              />
              <span className="truncate font-extrabold text-[var(--nata-text)]">
                {activeModule?.label ?? title}
              </span>
              {activeModule ? (
                <span className="nata-mono hidden rounded border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--nata-muted)] md:inline">
                  #{activeModule.number}/40
                </span>
              ) : null}
            </div>
          </div>

          {/* Live System Telemetry Strip (Desktop XL+) */}
          {alerts?.authenticated ? (
            <div className="hidden items-center gap-2 xl:flex" aria-label="Status operasional langsung">
              <a
                href={resolveNataHref("/admin/pembayaran")}
                className="na-telemetry-pill"
                data-tone={alerts.qrisTokenBad ? "bad" : alerts.qrisReady ? "good" : "warning"}
              >
                <span aria-hidden className="na-telemetry-dot" />
                QRIS {alerts.qrisTokenBad ? "Kedaluwarsa" : alerts.qrisReady ? "Aktif" : "Setup"}
              </a>
              <a
                href={resolveNataHref("/admin/digiflazz")}
                className="na-telemetry-pill nata-mono"
                data-tone={alerts.depositBlocked ? "bad" : "neutral"}
              >
                <span aria-hidden className="na-telemetry-dot" />
                {alerts.depositIdr != null ? formatIdr(alerts.depositIdr) : "Cek Saldo"}
              </a>
              {alerts.failedOrReviewCount > 0 ? (
                <a
                  href={resolveNataHref("/admin/m/order-queue")}
                  className="na-telemetry-pill"
                  data-tone="warning"
                >
                  <span aria-hidden className="na-telemetry-dot" />
                  {alerts.failedOrReviewCount} Antrean
                </a>
              ) : null}
            </div>
          ) : null}

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="Cari menu atau tindakan (Ctrl+K)"
              className="flex min-h-10 items-center gap-2 rounded-lg border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
            >
              <Search aria-hidden className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Cari menu...</span>
              <kbd className="nata-mono hidden rounded border border-[var(--nata-border)] bg-[var(--nata-surface)] px-1.5 py-0.5 text-[10px] sm:inline">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setLauncherOpen(true)}
              aria-label="Buka peta 40 modul"
              className="nata-btn-secondary !min-h-10 !px-3 !py-1.5 !text-xs"
            >
              <LayoutGrid aria-hidden className="h-3.5 w-3.5 text-[var(--nata-accent)]" />
              <span className="hidden sm:inline">Modul</span>
            </button>

            <a
              href={resolveNataHref("/admin/m/notifications")}
              aria-label="Notifikasi, SMTP dan WhatsApp"
              className="na-icon-btn"
            >
              <Bell aria-hidden className="h-4 w-4" />
            </a>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "light" ? "Ubah ke mode gelap" : "Ubah ke mode terang"}
              aria-pressed={theme === "dark"}
              className="na-icon-btn"
            >
              {theme === "light" ? (
                <Moon aria-hidden className="h-4 w-4" />
              ) : (
                <Sun aria-hidden className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        {/* Global Live Operational Alert Strip (tampil di halaman non-overview saat ada isu nyata) */}
        {criticalAlerts.length > 0 && activeNav !== "overview" ? (
          <div
            role="alert"
            className="na-health-strip"
            data-severity={hasHardCritical ? "critical" : "warning"}
          >
            <span className="inline-flex items-center gap-1.5 font-extrabold">
              <AlertTriangle aria-hidden className="h-4 w-4 shrink-0" />
              Perlu perhatian:
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {criticalAlerts.map((item) => (
                <a key={item.href} href={resolveNataHref(item.href)} className="na-health-chip">
                  <span>{item.label}</span>
                  <ChevronRight aria-hidden className="h-3.5 w-3.5" />
                </a>
              ))}
            </div>
          </div>
        ) : null}

        <main className="min-w-0 flex-1 p-4 sm:p-6 xl:p-7">
          <div
            className={`mx-auto space-y-5 ${activeNav === "overview" ? "max-w-[92rem]" : "max-w-7xl"}`}
          >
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
                    <h1
                      id="nata-admin-main"
                      tabIndex={-1}
                      className="text-xl font-extrabold text-[var(--nata-text)] outline-none sm:text-2xl"
                    >
                      {title}
                    </h1>
                    {activeModule ? (
                      <button
                        type="button"
                        onClick={() => togglePin(activeModule.key)}
                        aria-pressed={pins.includes(activeModule.key)}
                        aria-label={
                          pins.includes(activeModule.key)
                            ? `Lepas ${activeModule.label} dari menu utama`
                            : `Sematkan ${activeModule.label} ke menu utama`
                        }
                        className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] px-2.5 text-xs font-semibold text-[var(--nata-muted)] hover:border-[var(--nata-border-strong)] hover:text-[var(--nata-text)]"
                      >
                        <Star
                          aria-hidden
                          className={`h-3.5 w-3.5 ${
                            pins.includes(activeModule.key)
                              ? "fill-current text-[var(--nata-gold-text)]"
                              : ""
                          }`}
                        />
                        <span className="hidden sm:inline">
                          {pins.includes(activeModule.key) ? "Disematkan" : "Sematkan"}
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
                <details className="nata-adm-details rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] px-4 py-2.5 text-xs">
                  <summary className="min-h-8 font-semibold text-[var(--nata-muted)]">
                    <HelpCircle aria-hidden className="h-3.5 w-3.5 text-[var(--nata-accent)]" />
                    <span>Panduan singkat halaman ini</span>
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

      {/* Native <dialog> Navigation Drawer untuk Mobile */}
      <dialog ref={drawerRef} className="na-drawer" aria-label="Menu navigasi admin NataGamestore">
        <div className="na-drawer-sheet">
          <div className="flex h-14 items-center justify-between gap-2 border-b border-[var(--na-rail-border)] px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold"
                style={{ backgroundColor: "var(--nata-accent)", color: "#ffffff" }}
              >
                {auth.brandName.slice(0, 2).toUpperCase()}
              </span>
              <span className="truncate text-sm font-extrabold text-[var(--na-rail-text)]">
                {auth.brandName}
              </span>
            </div>
            <button
              type="button"
              autoFocus
              onClick={() => setDrawerOpen(false)}
              aria-label="Tutup menu navigasi"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--na-rail-border-strong)] bg-[var(--na-rail-surface)] text-[var(--na-rail-text)]"
            >
              <X aria-hidden className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3">
            {renderSidebarContent(() => setDrawerOpen(false))}
          </div>
          <div className="space-y-2 border-t border-[var(--na-rail-border)] p-3">
            <div className="rounded-lg border border-[var(--na-rail-border)] bg-[var(--na-rail-surface)] px-3 py-2 text-xs">
              <div className="truncate font-bold text-[var(--na-rail-text)]">{auth.admin.fullName}</div>
              <div className="truncate text-[11px] text-[var(--na-rail-muted)]">
                {auth.admin.email} ({auth.admin.role})
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <a
                href={resolveNataHref("/")}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--na-rail-border-strong)] bg-[var(--na-rail-surface)] text-xs font-bold text-[var(--na-rail-text)]"
              >
                Lihat Toko
              </a>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--na-rail-active-border)] bg-[var(--na-rail-active-bg)] text-xs font-bold text-[var(--na-rail-active-ink)]"
              >
                Keluar
              </button>
            </div>
          </div>
        </div>
      </dialog>

      {/* Command Palette Ctrl+K */}
      <NataNativeDialog
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        title="Pencarian Cepat 40 Modul (Ctrl+K)"
        autoFocusClose={false}
      >
        <div className="space-y-3">
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]"
            />
            <input
              type="search"
              autoFocus
              value={cmdQuery}
              onChange={(e) => setCmdQuery(e.target.value)}
              aria-label="Cari modul berdasarkan tujuan"
              placeholder="Ketik tujuan: 'keuntungan', 'naik harga', 'token shopee', 'pesanan'..."
              className="nata-input !pl-9 !text-sm"
            />
          </div>

          <div className="max-h-80 space-y-1 overflow-y-auto">
            {cmdMatches.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--nata-muted)]">
                Tidak ada modul cocok. Coba kata kunci seperti "harga", "pesanan", "qris", "wa",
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
                      <span className="nata-mono text-[11px] text-[var(--nata-rose)]">
                        #{m.number}
                      </span>
                      <span>{m.label}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--nata-muted)]">{m.shortDesc}</div>
                  </div>
                  <NataAdminStatusBadge
                    label={FREQ_META[m.frequency].label}
                    tone={FREQ_META[m.frequency].tone}
                  />
                </a>
              ))
            )}
          </div>
        </div>
      </NataNativeDialog>

      {/* Peta Lengkap 40 Modul */}
      <NataNativeDialog
        open={launcherOpen}
        onClose={() => setLauncherOpen(false)}
        title={`Peta Lengkap 40 Modul Admin (${visibleModules.length} aktif)`}
        wide
      >
        <div className="space-y-4">
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]"
            />
            <input
              type="search"
              value={launcherFilter}
              onChange={(e) => setLauncherFilter(e.target.value)}
              aria-label="Saring peta 40 modul"
              placeholder="Saring 40 modul berdasarkan nama atau fungsi..."
              className="nata-input !pl-9 !text-xs"
            />
          </div>

          <div className="max-h-[62dvh] space-y-5 overflow-y-auto pr-1">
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
                              <span className="nata-mono text-[10px] font-bold text-[var(--nata-rose)]">
                                #{m.number}
                              </span>
                              <span className="text-xs font-bold text-[var(--nata-text)] hover:underline">
                                {m.label}
                              </span>
                              <NataAdminStatusBadge
                                label={FREQ_META[m.frequency].label}
                                tone={FREQ_META[m.frequency].tone}
                              />
                            </div>
                            <p className="mt-1 text-[11px] leading-snug text-[var(--nata-muted)]">
                              {m.shortDesc}
                            </p>
                          </a>
                          <button
                            type="button"
                            onClick={() => togglePin(m.key)}
                            aria-pressed={pinned}
                            aria-label={pinned ? `Lepas pin ${m.label}` : `Sematkan ${m.label}`}
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--nata-muted)] hover:bg-[var(--nata-surface)]"
                          >
                            <Star
                              aria-hidden
                              className={`h-3.5 w-3.5 ${
                                pinned ? "fill-current text-[var(--nata-gold-text)]" : ""
                              }`}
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
