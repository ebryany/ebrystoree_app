import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Outlet, createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AppShell } from "@astryxdesign/core/AppShell";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import {
  ArrowLeft,
  Bot,
  Briefcase,
  Crosshair,
  ExternalLink,
  Eye,
  EyeOff,
  Landmark,
  LayoutDashboard,
  Lock,
  Moon,
  Plus,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  Sun,
  TrendingUp,
  Wallet,
} from "@/components/icons/lucide-compat";

import "@/components/finance-os/finance-os.css";
import {
  OwnerFinanceContext,
  formatIdrValue,
  formatUsdValue,
  type FinancePerspective,
  type OwnerFinanceLoadedData,
} from "@/components/finance-os/finance-os-context";
import { QuickAddTransactionDialog } from "@/components/finance-os/quick-add-dialog";
import { AdminLoading } from "@/components/admin/admin-ui";
import { SecurityErrorView } from "@/components/security-error-page";
import { usePortalSwitch } from "@/components/security/portal-switcher";
import { SECURITY_DETERRENT_404_DESCRIPTION } from "@/lib/error-page";
import { getMyAccess } from "@/lib/admin.functions";
import { getOwnerFinanceOverview } from "@/lib/owner-finance.functions";
import { reportUnauthorizedRouteAccess } from "@/lib/security.functions";
import { useSession } from "@/hooks/use-session";

export const Route = createFileRoute("/as/finance-os")({
  head: () => ({
    meta: [
      { title: "Owner Finance OS | as-finance-system.ebrystore.my.id" },
      {
        name: "description",
        content: "Brankas Keuangan Pribadi, Laba Bersih Bisnis EBRYSTORE, & 9Router AI Personal CFO terisolasi dengan keamanan berlapis khusus Super Administrator.",
      },
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
  }),
  component: OwnerFinanceOsLayout,
});

const IDLE_LOCK_MS = 15 * 60 * 1000; // 15 minutes idle auto-lock
const FOS_THEME_STORAGE_KEY = "ebry-owner-finance-theme";

function currentYearMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function OwnerFinanceOsLayout() {
  const { user, loading: sessionLoading } = useSession();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const queryClient = useQueryClient();
  const { switchPortal, switchingTo } = usePortalSwitch();

  const getAccessFn = useServerFn(getMyAccess);
  const getOverviewFn = useServerFn(getOwnerFinanceOverview);
  const reportUnauthFn = useServerFn(reportUnauthorizedRouteAccess);

  const [periodMonth, setPeriodMonth] = useState(currentYearMonth);
  const [privacyMasked, setPrivacyMasked] = useState(false);
  const [perspective, setPerspective] = useState<FinancePerspective>("combined");
  const [themePref, setThemePref] = useState<"light" | "dark" | "system">("light");
  const [systemDark, setSystemDark] = useState(false);
  const [vaultLocked, setVaultLocked] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddTab, setQuickAddTab] = useState<"ai" | "manual">("ai");
  const reportedRef = useRef(false);

  // Sync light/dark preference with localStorage, cross-tab storage event, and matchMedia change
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(FOS_THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark" || saved === "system") {
        setThemePref(saved);
      }
    } catch {
      // ignore storage access issues
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemDark(mq.matches);
    const onMq = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onMq);

    const onStorage = (e: StorageEvent) => {
      if (e.key !== FOS_THEME_STORAGE_KEY) return;
      if (e.newValue === "light" || e.newValue === "dark" || e.newValue === "system") {
        setThemePref(e.newValue);
      } else {
        setThemePref("light");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      mq.removeEventListener("change", onMq);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const darkMode = themePref === "system" ? systemDark : themePref === "dark";

  const setDarkMode = useCallback((next: boolean) => {
    const val: "light" | "dark" = next ? "dark" : "light";
    setThemePref(val);
    try {
      window.localStorage.setItem(FOS_THEME_STORAGE_KEY, val);
    } catch {
      // ignore storage errors
    }
  }, []);

  const { data: access, isLoading: accessLoading } = useQuery({
    queryKey: ["admin-access", user?.id],
    queryFn: () => getAccessFn(),
    enabled: Boolean(user),
    staleTime: 60_000,
  });

  const authorized = Boolean(access?.adminPortalVerified && access?.isSuperAdmin);

  const {
    data: overviewRes,
    isLoading: overviewLoading,
    refetch: refetchOverview,
  } = useQuery({
    queryKey: ["owner-finance-overview", periodMonth],
    queryFn: () => getOverviewFn({ data: { periodMonth } }),
    enabled: authorized,
    staleTime: 25_000,
  });

  // Report unauthorized access attempt once
  useEffect(() => {
    if (sessionLoading || accessLoading) return;
    if (!user || !authorized) {
      if (!reportedRef.current) {
        reportedRef.current = true;
        reportUnauthFn({
          data: {
            pathname,
            reasonCode: !user ? "UNAUTHENTICATED_FINANCE_OS" : "NON_SUPER_ADMIN_FINANCE_OS",
          },
        }).catch(() => {});
      }
    }
  }, [sessionLoading, accessLoading, user, authorized, pathname, reportUnauthFn]);

  // Global shortcuts: Ctrl+K (Quick-Add), Ctrl+Shift+H (Stealth Privacy Mode)
  useEffect(() => {
    if (!authorized) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickAddTab("ai");
        setQuickAddOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        setPrivacyMasked((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [authorized]);

  // 15-minute idle vault auto-lock
  useEffect(() => {
    if (!authorized) return;
    let timer = window.setTimeout(() => setVaultLocked(true), IDLE_LOCK_MS);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setVaultLocked(true), IDLE_LOCK_MS);
    };
    const events: Array<keyof WindowEventMap> = ["mousemove", "keydown", "pointerdown", "scroll"];
    for (const ev of events) window.addEventListener(ev, reset, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, reset);
    };
  }, [authorized]);

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["owner-finance-overview"] });
    await refetchOverview();
  }, [queryClient, refetchOverview]);

  const fmtIdr = useCallback(
    (amount: number, opts?: { compact?: boolean; signed?: boolean }) =>
      formatIdrValue(amount, privacyMasked, opts),
    [privacyMasked],
  );

  const fmtUsd = useCallback((amount: number) => formatUsdValue(amount, privacyMasked), [privacyMasked]);

  const openQuickAdd = useCallback((defaultTab: "ai" | "manual" = "ai") => {
    setQuickAddTab(defaultTab);
    setQuickAddOpen(true);
  }, []);

  const loadedData = overviewRes && overviewRes.ok ? (overviewRes as OwnerFinanceLoadedData) : null;

  const ctxValue = useMemo(
    () =>
      loadedData
        ? {
            data: loadedData,
            privacyMasked,
            setPrivacyMasked,
            perspective,
            setPerspective,
            darkMode,
            setDarkMode,
            periodMonth,
            setPeriodMonth,
            openQuickAdd,
            refresh,
            fmtIdr,
            fmtUsd,
          }
        : null,
    [loadedData, privacyMasked, perspective, darkMode, periodMonth, openQuickAdd, refresh, fmtIdr, fmtUsd],
  );

  if (sessionLoading || accessLoading) {
    return <AdminLoading label="Memverifikasi akses Brankas Owner Finance OS..." />;
  }

  // Strict 404 deterrent for non-super_admin (including staff admin/finance/operator)
  if (!user || !authorized) {
    return (
      <SecurityErrorView
        status={404}
        title="Halaman tidak ditemukan"
        description={SECURITY_DETERRENT_404_DESCRIPTION}
      />
    );
  }

  // Strict MFA AAL2 fail-closed gate
  if (overviewRes && !overviewRes.ok && overviewRes.mfaRequired) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f7fa] p-6">
        <div className="w-full max-w-md rounded-2xl border border-black/10 bg-white p-6 shadow-sm">
          <div className="mb-3 flex items-center gap-2 text-amber-700">
            <ShieldAlert className="h-5 w-5" />
            <h1 className="text-base font-semibold">Verifikasi MFA TOTP (AAL2) Diperlukan</h1>
          </div>
          <p className="text-sm text-slate-600">
            Brankas Owner Finance OS menyimpan data kekayaan pribadi dan koneksi finansial sensitif. Masuk ulang melalui
            portal admin dengan kode 6-digit TOTP Anda untuk membuka akses AAL2.
          </p>
          <div className="mt-5 flex gap-2">
            <Link
              to="/as/feb/auth/admin"
              search={{ portal: "finance" }}
              className="inline-flex items-center justify-center rounded-lg bg-[#111418] px-4 py-2 text-sm font-medium text-white"
            >
              Verifikasi Ulang MFA
            </Link>
            <button
              type="button"
              onClick={() => void switchPortal("admin", "/admin")}
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Kembali ke Admin
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (overviewLoading || !ctxValue || !loadedData) {
    return <AdminLoading label="Memuat dossier kekayaan pribadi & bisnis EBRYSTORE..." />;
  }

  const go = (to: string) => {
    void navigate({ to });
  };

  const sideNavElement = (
    <SideNav
      collapsible
      className="fos-solid-sidebar"
      header={
        <SideNavHeading
          heading="Owner Finance OS"
          subheading="Brankas Privat & Bisnis"
          icon={<Landmark className="h-4 w-4" />}
        />
      }
      topContent={
        <div className="px-2 pb-2">
          <Button
            label="Catat Cepat (Ctrl+K)"
            variant="primary"
            size="sm"
            width="100%"
            icon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => openQuickAdd("ai")}
          />
        </div>
      }
      footer={
        <div className="space-y-2 border-t border-[var(--fos-border)] px-3 py-2.5 text-xs">
          <div className="flex items-center justify-between gap-1">
            <span className="inline-flex items-center gap-1 font-medium text-[var(--fos-ink)]">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--fos-positive)]" />
              {loadedData.vault.mfaVerifiedAal2 ? "Login Berlapis AAL2" : "Owner HMAC Vault"}
            </span>
            <Badge label="Terisolasi" variant="neutral" />
          </div>
          <button
            type="button"
            disabled={switchingTo === "trences"}
            onClick={() => void switchPortal("trences", "/as/trences")}
            className="flex w-full items-center justify-between rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface-muted)] px-3 py-2 text-xs font-medium text-[var(--fos-ink)] transition-opacity hover:opacity-90"
          >
            <span className="inline-flex items-center gap-2">
              <Crosshair className="h-4 w-4 text-[var(--fos-ink-muted)]" strokeWidth={1.5} />
              Teras Web3
            </span>
            <ExternalLink className="h-3.5 w-3.5 text-[var(--fos-ink-muted)]" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            disabled={switchingTo === "admin"}
            onClick={() => void switchPortal("admin", "/admin")}
            className="inline-flex items-center gap-1 text-[var(--fos-ink-muted)] hover:text-[var(--fos-ink)]"
          >
            <ArrowLeft className="h-3 w-3" /> Kembali ke Dashboard Admin
          </button>
        </div>
      }
    >
      <SideNavSection title="Ringkasan">
        <SideNavItem
          label="Overview & Net Worth"
          href="/as/finance-os"
          isSelected={pathname === "/as/finance-os" || pathname === "/as/finance-os/"}
          onClick={(e) => {
            e.preventDefault();
            go("/as/finance-os");
          }}
        />
        <SideNavItem
          label="AI Personal CFO (9Router)"
          href="/as/finance-os/cfo"
          isSelected={pathname.startsWith("/as/finance-os/cfo")}
          endContent={<Bot className="h-3.5 w-3.5 opacity-70" />}
          onClick={(e) => {
            e.preventDefault();
            go("/as/finance-os/cfo");
          }}
        />
      </SideNavSection>

      <SideNavSection title="Bisnis EBRYSTORE">
        <SideNavItem
          label="Laba Bersih & Profit First"
          href="/as/finance-os/bisnis"
          isSelected={pathname.startsWith("/as/finance-os/bisnis")}
          endContent={<Briefcase className="h-3.5 w-3.5 opacity-70" />}
          onClick={(e) => {
            e.preventDefault();
            go("/as/finance-os/bisnis");
          }}
        />
      </SideNavSection>

      <SideNavSection title="Pribadi & Tabungan">
        <SideNavItem
          label="Dompet, Kantong & Setor"
          href="/as/finance-os/dompet"
          isSelected={pathname.startsWith("/as/finance-os/dompet")}
          endContent={
            loadedData.kpis.awaitingClearingCount > 0 ? (
              <Badge label={String(loadedData.kpis.awaitingClearingCount)} variant="warning" />
            ) : (
              <Wallet className="h-3.5 w-3.5 opacity-70" />
            )
          }
          onClick={(e) => {
            e.preventDefault();
            go("/as/finance-os/dompet");
          }}
        />
        <SideNavItem
          label="Arus Kas, Budget & Tagihan"
          href="/as/finance-os/transaksi"
          isSelected={pathname.startsWith("/as/finance-os/transaksi")}
          endContent={<Receipt className="h-3.5 w-3.5 opacity-70" />}
          onClick={(e) => {
            e.preventDefault();
            go("/as/finance-os/transaksi");
          }}
        />
      </SideNavSection>

      <SideNavSection title="Investasi & Kepatuhan">
        <SideNavItem
          label="Investasi, Utang, Pajak & Zakat"
          href="/as/finance-os/investasi"
          isSelected={pathname.startsWith("/as/finance-os/investasi")}
          endContent={<TrendingUp className="h-3.5 w-3.5 opacity-70" />}
          onClick={(e) => {
            e.preventDefault();
            go("/as/finance-os/investasi");
          }}
        />
      </SideNavSection>
    </SideNav>
  );

  const topBarElement = (
    <header className="fos-glass-topbar fos-no-print flex flex-wrap items-center justify-between gap-3 px-4 py-3 lg:px-6">
      <div className="flex items-center gap-3">
        <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--fos-ink-muted)]">
          <LayoutDashboard className="h-4 w-4" strokeWidth={1.5} />
          Periode
        </span>
        <input
          type="month"
          aria-label="Pilih periode bulan"
          value={periodMonth}
          onChange={(e) => {
            if (/^\d{4}-\d{2}$/.test(e.target.value)) setPeriodMonth(e.target.value);
          }}
          className="fos-num rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-1.5 text-xs font-medium"
        />
        <div className="hidden md:block">
          <SegmentedControl
            label="Perspektif Keuangan"
            size="sm"
            value={perspective}
            onChange={(v) => setPerspective(v as FinancePerspective)}
          >
            <SegmentedControlItem value="combined" label="Gabungan" />
            <SegmentedControlItem value="personal" label="Pribadi" />
            <SegmentedControlItem value="business" label="Bisnis" />
          </SegmentedControl>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <span className="hidden items-center gap-1.5 text-xs text-[var(--fos-ink-muted)] xl:inline-flex">
          <kbd className="fos-kbd">Ctrl K</kbd>
        </span>
        <Button
          label={privacyMasked ? "Tampilkan Nominal" : "Mode Stealth"}
          variant="secondary"
          size="sm"
          icon={privacyMasked ? <Eye className="h-4 w-4" strokeWidth={1.5} /> : <EyeOff className="h-4 w-4" strokeWidth={1.5} />}
          onClick={() => setPrivacyMasked((p) => !p)}
        />

        <Button
          label={darkMode ? "Mode Terang" : "Mode Gelap"}
          variant="secondary"
          size="sm"
          isIconOnly
          icon={darkMode ? <Sun className="h-4 w-4" strokeWidth={1.5} /> : <Moon className="h-4 w-4" strokeWidth={1.5} />}
          onClick={() => setDarkMode(!darkMode)}
        />

        <Button
          label="Kunci Layar Brankas"
          variant="secondary"
          size="sm"
          isIconOnly
          icon={<Lock className="h-4 w-4" strokeWidth={1.5} />}
          onClick={() => setVaultLocked(true)}
        />
      </div>
    </header>
  );

  return (
    <OwnerFinanceContext.Provider value={ctxValue}>
      <Theme theme={neutralTheme} mode={darkMode ? "dark" : "light"}>
        <div className="fos-root" data-fos-mode={darkMode ? "dark" : "light"}>
          <AppShell height="fill" contentPadding={0} sideNav={sideNavElement} topNav={topBarElement}>
            <div className="mx-auto w-full max-w-[1440px] space-y-5 p-4 lg:p-6">
              {loadedData.migrationPending && (
                <Banner
                  status="warning"
                  title="Skema database owner_finance_private belum diterapkan ke Supabase"
                  description="Tampilan bekerja dalam mode baca-aman. Jalankan migrasi supabase/migrations/20261216140000_owner_finance_os.sql setelah Anda menyetujui rilis database agar pencatatan transaksi, kantong, dan live sync EBRYSTORE aktif penuh."
                />
              )}

              {!loadedData.vault.mfaEnrolled && (
                <Banner
                  status="info"
                  title="Rekomendasi Keamanan: Aktifkan TOTP MFA pada akun Super Admin"
                  description="Akun Anda saat ini masuk di level AAL1. Mengaktifkan TOTP MFA akan otomatis mengunci Brankas Owner Finance OS ke standar AAL2."
                />
              )}

              <Outlet />
            </div>
          </AppShell>

          <QuickAddTransactionDialog
            open={quickAddOpen}
            defaultTab={quickAddTab}
            onClose={() => setQuickAddOpen(false)}
          />

          {vaultLocked && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Brankas Terkunci"
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-6"
            >
              <div className="fos-solid-card w-full max-w-sm space-y-4 p-6 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--fos-surface-muted)]">
                  <Lock className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold">Layar Brankas Terkunci</h2>
                  <p className="mt-1 text-xs text-[var(--fos-ink-muted)]">
                    Seluruh nominal disembunyikan untuk menjaga privasi setelah jeda aktivitas atau kunci manual.
                  </p>
                </div>
                <Button label="Buka Kembali Brankas" variant="primary" onClick={() => setVaultLocked(false)} />
              </div>
            </div>
          )}
        </div>
      </Theme>
    </OwnerFinanceContext.Provider>
  );
}
