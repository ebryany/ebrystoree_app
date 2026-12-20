import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ExternalLink,
  Gamepad2,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  QrCode,
  Receipt,
  Server,
  Settings,
  Tag,
  Users,
  X,
} from "@/components/icons/lucide-compat";
import { getNataAdminAuthState, logoutNataAdmin } from "@/lib/natagamestore/admin.functions";
import { resolveNataHref } from "@/lib/natagamestore/types";

export type NataAdminNavKey =
  | "overview"
  | "orders"
  | "catalog"
  | "promo"
  | "payment"
  | "digiflazz"
  | "settings"
  | "team";

const ADMIN_NAV: Array<{
  key: NataAdminNavKey;
  label: string;
  path: string;
  icon: typeof LayoutDashboard;
}> = [
  { key: "overview", label: "Ringkasan", path: "/admin", icon: LayoutDashboard },
  { key: "orders", label: "Pesanan", path: "/admin/pesanan", icon: Receipt },
  { key: "catalog", label: "Katalog Game & Harga", path: "/admin/katalog", icon: Gamepad2 },
  { key: "promo", label: "Banner, Voucher & Flash Sale", path: "/admin/promo", icon: Tag },
  { key: "payment", label: "QRIS Khusus", path: "/admin/pembayaran", icon: QrCode },
  { key: "digiflazz", label: "Digiflazz & Anti-Boncos", path: "/admin/digiflazz", icon: Server },
  { key: "settings", label: "Pengaturan Brand", path: "/admin/pengaturan", icon: Settings },
  { key: "team", label: "Tim Admin & Audit", path: "/admin/tim", icon: Users },
];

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
  const qc = useQueryClient();

  const { data: auth, isLoading } = useQuery({
    queryKey: ["nata-admin-auth"],
    queryFn: () => getNataAdminAuthState(),
    staleTime: 30_000,
  });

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
      <div className="nata-root flex min-h-dvh items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-[var(--nata-muted)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--nata-accent)]" />
          Memuat sesi Admin...
        </div>
      </div>
    );
  }

  if (!auth?.authenticated || !auth.admin) {
    return (
      <div className="nata-root flex min-h-dvh items-center justify-center px-4">
        <div className="nata-card max-w-md p-6 text-center">
          <h1 className="text-lg font-bold text-[var(--nata-text)]">
            Sesi Admin {auth?.brandName || "NataGamestore"} Diperlukan
          </h1>
          <p className="mt-2 text-sm text-[var(--nata-muted)]">
            Silakan masuk melalui gerbang khusus admin untuk mengelola katalog, pesanan, QRIS, dan pengaturan brand.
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

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav aria-label="Menu Admin NataGamestore" className="space-y-1">
      {ADMIN_NAV.map((item) => {
        const Icon = item.icon;
        const active = item.key === activeNav;
        return (
          <a
            key={item.key}
            href={resolveNataHref(item.path)}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors ${
              active
                ? "bg-[var(--nata-accent)]/15 text-[var(--nata-accent)] border border-[var(--nata-accent)]/35"
                : "text-[var(--nata-muted)] hover:bg-[var(--nata-surface-2)] hover:text-[var(--nata-text)] border border-transparent"
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{item.label}</span>
          </a>
        );
      })}
    </nav>
  );

  return (
    <div className="nata-root flex min-h-dvh" style={rootStyle}>
      {/* Sidebar Desktop */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[var(--nata-border)] bg-[#090d14] lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-[var(--nata-border)] px-4">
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
            <div className="text-[11px] text-[var(--nata-muted)]">Admin Console</div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3">{renderNavLinks()}</div>

        <div className="border-t border-[var(--nata-border)] p-3 space-y-2">
          <div className="rounded-lg bg-[var(--nata-surface)] px-3 py-2">
            <div className="truncate text-xs font-bold text-[var(--nata-text)]">
              {auth.admin.fullName}
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--nata-muted)]">
              <span className="truncate">{auth.admin.email}</span>
              <span className="rounded bg-[var(--nata-surface-2)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--nata-accent)]">
                {auth.admin.role}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <a
              href={resolveNataHref("/")}
              target="_blank"
              rel="noopener noreferrer"
              className="nata-btn-secondary !py-2 !px-2.5 !text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Toko
            </a>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="nata-btn-secondary !py-2 !px-2.5 !text-xs text-rose-300 hover:text-rose-200"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </aside>

      {/* Kolom Konten Utama */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar Mobile */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--nata-border)] bg-[#0b0e14]/95 px-4 backdrop-blur-md lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="Toggle navigasi admin"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-text)]"
            >
              {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <span className="nata-display text-sm font-bold text-[var(--nata-text)]">
              {auth.brandName} Admin
            </span>
          </div>
          <a
            href={resolveNataHref("/")}
            target="_blank"
            rel="noopener noreferrer"
            className="nata-btn-secondary !py-1.5 !px-2.5 !text-xs"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Lihat Toko
          </a>
        </header>

        {sidebarOpen ? (
          <div className="border-b border-[var(--nata-border)] bg-[#090d14] p-3 lg:hidden">
            {renderNavLinks(() => setSidebarOpen(false))}
            <button
              type="button"
              onClick={handleLogout}
              className="nata-btn-secondary mt-3 w-full text-rose-300"
            >
              <LogOut className="h-4 w-4" />
              Keluar ({auth.admin.email})
            </button>
          </div>
        ) : null}

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-6xl space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--nata-border)] pb-5">
              <div>
                <h1 className="text-xl font-extrabold text-[var(--nata-text)] sm:text-2xl">
                  {title}
                </h1>
                {subtitle ? (
                  <p className="mt-1 text-sm text-[var(--nata-muted)]">{subtitle}</p>
                ) : null}
              </div>
              {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
            </div>

            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
