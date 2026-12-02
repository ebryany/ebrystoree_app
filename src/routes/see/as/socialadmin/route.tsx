import { useEffect, useRef, useState } from "react";
import { Link, Outlet, createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  AlertTriangle,
  BadgeCheck,
  ExternalLink,
  FileText,
  Flag,
  LogOut,
  Menu,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { AccessProvider, AdminLoading } from "@/components/admin/admin-ui";
import { SecurityErrorView } from "@/components/security-error-page";
import { adminPortalSignOut } from "@/lib/admin-auth.functions";
import { getMyAccess, markAdminBadgeSeen } from "@/lib/admin.functions";
import { reportUnauthorizedRouteAccess } from "@/lib/security.functions";
import { getSocialAdminOverview } from "@/lib/social-admin.functions";
import { useSession } from "@/hooks/use-session";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

/**
 * Shell mandiri Social Media Command Center (`/see/as/socialadmin`).
 *
 * Isolasi ketat:
 * - Berdiri terpisah dari `/see/_dashboard` (Growth/SEO) maupun `/admin` (Marketplace).
 * - WAJIB `adminPortalVerified === true` (cookie HMAC dari `/as/feb/auth/admin`,
 *   MENOLAK sesi `/see/masuk` maupun `/auth`) DAN `isSuperAdmin === true`.
 */
export const Route = createFileRoute("/see/as/socialadmin")({
  head: () => ({
    meta: [
      { title: "Social Admin (Teras & Klip) - Ebrystore" },
      {
        name: "description",
        content: "Pusat komando tata kelola Teras & Klip khusus Super Administrator.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: SocialAdminLayout,
});

type SocialAdminNavItem = {
  to:
    | "/see/as/socialadmin"
    | "/see/as/socialadmin/moderasi"
    | "/see/as/socialadmin/verifikasi"
    | "/see/as/socialadmin/konten"
    | "/see/as/socialadmin/commerce"
    | "/see/as/socialadmin/kreator"
    | "/see/as/socialadmin/pengaturan";
  label: string;
  description: string;
  icon: typeof Activity;
  exact?: boolean;
  badgeField?: "openReports" | "verificationQueue";
};

const SOCIAL_ADMIN_NAV: readonly SocialAdminNavItem[] = [
  {
    to: "/see/as/socialadmin",
    label: "Ringkasan",
    description: "KPI harian, SLA laporan, dan pulse Teras",
    icon: Activity,
    exact: true,
  },
  {
    to: "/see/as/socialadmin/moderasi",
    label: "Antrean Moderasi",
    description: "Triage laporan scam, pelecehan, dan takedown",
    icon: Flag,
    badgeField: "openReports",
  },
  {
    to: "/see/as/socialadmin/verifikasi",
    label: "Verifikasi & Lencana",
    description: "Centang Biru, Centang Emas, dan anti-peniruan",
    icon: BadgeCheck,
    badgeField: "verificationQueue",
  },
  {
    to: "/see/as/socialadmin/konten",
    label: "Konten & Klip",
    description: "Cari kiriman, pin resmi, dan pemulihan",
    icon: FileText,
  },
  {
    to: "/see/as/socialadmin/commerce",
    label: "Auto-DM & Freebie",
    description: "Audit tautan eksternal dan kampanye Auto-DM",
    icon: Sparkles,
  },
  {
    to: "/see/as/socialadmin/kreator",
    label: "Kreator & Sanksi",
    description: "Direktori handle, mute, dan penangguhan sosial",
    icon: Users,
  },
  {
    to: "/see/as/socialadmin/pengaturan",
    label: "Pengaturan & Media",
    description: "Kill-switch, aturan blokir, storage Klip, dan audit",
    icon: SlidersHorizontal,
  },
];

function SocialAdminNavList({
  pathname,
  counts,
  onNavigate,
}: {
  pathname: string;
  counts: { openReports: number; verificationQueue: number };
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Navigasi Social Media Super Admin" className="space-y-1 px-3 py-4">
      <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        Teras &amp; Klip
      </p>
      {SOCIAL_ADMIN_NAV.map((item) => {
        const isActive = item.exact
          ? pathname === item.to
          : pathname === item.to || pathname.startsWith(`${item.to}/`);
        const count =
          "badgeField" in item
            ? item.badgeField === "openReports"
              ? counts.openReports
              : counts.verificationQueue
            : 0;

        return (
          <Link
            key={item.to}
            to={item.to}
            activeOptions={{ exact: Boolean(item.exact) }}
            aria-current={isActive ? "page" : undefined}
            onClick={onNavigate}
            className={cn(
              "flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isActive
                ? "bg-primary/10 font-semibold text-primary"
                : "font-medium text-foreground/85 hover:bg-muted hover:text-foreground",
            )}
          >
            <item.icon className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {count > 0 ? (
              <span className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-bold leading-5 tabular-nums text-destructive-foreground">
                {count > 99 ? "99+" : count}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

function SocialAdminLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { session, loading: sessionLoading } = useSession();
  const fetchAccess = useServerFn(getMyAccess);
  const fetchOverview = useServerFn(getSocialAdminOverview);
  const markBadgeSeenFn = useServerFn(markAdminBadgeSeen);
  const signOutPortal = useServerFn(adminPortalSignOut);
  const reportDenied = useServerFn(reportUnauthorizedRouteAccess);

  const pathname = useRouterState({
    select: (s) => s.location.pathname.replace(/\/$/, "") || "/see/as/socialadmin",
  });

  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [deniedRefId, setDeniedRefId] = useState<string | null>(null);
  const reportedRef = useRef<string | null>(null);
  const badgeMarkedRef = useRef(false);

  const accessQuery = useQuery({
    queryKey: ["my-access"],
    queryFn: () => fetchAccess({}),
    enabled: Boolean(session),
    staleTime: 60_000,
  });

  const access = accessQuery.data;
  const canEnter = Boolean(access && access.adminPortalVerified && access.isSuperAdmin);

  const overviewQuery = useQuery({
    queryKey: ["social-admin-overview"],
    queryFn: () => fetchOverview({}),
    enabled: canEnter,
    staleTime: 30_000,
  });

  // Catat percobaan akses tidak sah oleh user login non-super_admin atau tanpa cookie adminVerified
  useEffect(() => {
    if (
      sessionLoading ||
      !session ||
      accessQuery.isPending ||
      accessQuery.error ||
      !access ||
      canEnter
    ) {
      return;
    }
    if (reportedRef.current === pathname) return;
    reportedRef.current = pathname;
    void reportDenied({ data: { area: "social_admin", route: pathname } })
      .then((res) => {
        if (res?.requestId) setDeniedRefId(res.requestId);
      })
      .catch(() => {});
  }, [
    sessionLoading,
    session,
    accessQuery.isPending,
    accessQuery.error,
    access,
    canEnter,
    pathname,
    reportDenied,
  ]);

  // Tandai badge sidebar admin 'socialReports' sudah dilihat ketika Super Admin membuka command center
  useEffect(() => {
    if (!canEnter || badgeMarkedRef.current) return;
    badgeMarkedRef.current = true;
    void markBadgeSeenFn({ data: { badgeKey: "socialReports" } }).catch(() => {});
  }, [canEnter, markBadgeSeenFn]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await queryClient.cancelQueries();
      queryClient.clear();
      await signOutPortal({}).catch(() => {});
      await supabase.auth.signOut();
      await navigate({ to: "/as/feb/auth/admin", replace: true });
    } catch {
      toast.error("Gagal keluar dari sesi. Coba lagi.");
    } finally {
      setSigningOut(false);
    }
  }

  if (sessionLoading || (session && accessQuery.isPending)) {
    return (
      <div className="mx-auto w-full max-w-[1440px] px-4 py-12">
        <AdminLoading label="Memverifikasi izin Super Administrator..." />
      </div>
    );
  }

  if (!session || accessQuery.error || !access || !canEnter) {
    return (
      <SecurityErrorView
        variant="card"
        status={accessQuery.error ? 500 : 403}
        title={
          accessQuery.error
            ? "Gagal memeriksa otorisasi"
            : "Akses dibatasi khusus Super Administrator"
        }
        description={
          accessQuery.error
            ? "Status izin belum dapat dimuat saat ini. Coba lagi beberapa saat."
            : "Dashboard Social Media Command Center hanya dapat diakses oleh akun Super Administrator dengan sesi portal admin terverifikasi."
        }
        requestId={deniedRefId}
        onRetry={accessQuery.error ? () => void accessQuery.refetch() : null}
        backTo="/dashboard"
        backLabel="Kembali ke beranda"
      />
    );
  }

  const overviewData =
    overviewQuery.data && !("forbidden" in overviewQuery.data && overviewQuery.data.forbidden)
      ? overviewQuery.data
      : null;

  const counts = {
    openReports: overviewData && "kpis" in overviewData ? overviewData.kpis.openReports : 0,
    verificationQueue:
      overviewData && "kpis" in overviewData
        ? overviewData.kpis.pendingVerifications + overviewData.kpis.verificationReviewFlagged
        : 0,
  };

  const activeKillSwitches: string[] = [];
  if (overviewData && "flags" in overviewData) {
    const f = overviewData.flags;
    if (!f.social_enabled) activeKillSwitches.push("Teras Nonaktif");
    if (f.social_read_only) activeKillSwitches.push("Mode Baca-Saja");
    if (!f.social_posting_enabled) activeKillSwitches.push("Posting Dijeda");
    if (!f.social_reels_upload_enabled) activeKillSwitches.push("Upload Klip Dijeda");
    if (!f.social_autodm_enabled) activeKillSwitches.push("Auto-DM Nonaktif");
    if (!f.social_freebie_enabled) activeKillSwitches.push("Freebie Nonaktif");
  }

  const totalQueue = counts.openReports + counts.verificationQueue;

  return (
    <AccessProvider value={access}>
      <div className="min-h-dvh bg-background text-foreground">
        <a
          href="#social-admin-main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-[60] focus:flex focus:min-h-11 focus:items-center focus:rounded-md focus:bg-primary focus:px-4 focus:text-primary-foreground"
        >
          Lewati ke konten utama
        </a>

        {/* Topbar tipis operasional */}
        <header className="sticky top-0 z-30 h-16 border-b border-border bg-card">
          <div className="flex h-full items-center justify-between gap-3 px-4 lg:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="relative min-h-11 min-w-11 shrink-0 lg:hidden"
                    aria-label="Buka menu Social Admin"
                  >
                    <Menu className="size-5" aria-hidden="true" />
                    {totalQueue > 0 ? (
                      <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-4 tabular-nums text-destructive-foreground">
                        {totalQueue > 99 ? "99+" : totalQueue}
                      </span>
                    ) : null}
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="flex w-72 flex-col gap-0 p-0">
                  <SheetHeader className="border-b border-border px-4 py-4 text-left">
                    <SheetTitle className="font-display text-base">Social Admin</SheetTitle>
                    <SheetDescription className="text-xs">
                      Pusat komando Teras &amp; Klip
                    </SheetDescription>
                  </SheetHeader>
                  <div className="min-h-0 flex-1 overflow-y-auto">
                    <SocialAdminNavList
                      pathname={pathname}
                      counts={counts}
                      onNavigate={() => setMobileOpen(false)}
                    />
                  </div>
                </SheetContent>
              </Sheet>

              <Link
                to="/see/as/socialadmin"
                className="flex min-h-11 items-center gap-2 rounded-lg font-display text-base font-bold tracking-tight text-foreground"
              >
                <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
                  <Shield className="size-4" aria-hidden="true" />
                </span>
                <span className="truncate">
                  Ebrystore <span className="font-medium text-muted-foreground">Social Admin</span>
                </span>
              </Link>

              <span className="hidden rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary sm:inline-flex">
                Super Administrator
              </span>
            </div>

            <div className="flex items-center gap-2">
              <Link
                to="/admin"
                className="hidden min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground sm:inline-flex"
              >
                <span>Admin Marketplace</span>
              </Link>
              <Link
                to="/dashboard"
                className="hidden min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground md:inline-flex"
              >
                <span>Buka Teras</span>
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </Link>
              <Button
                variant="ghost"
                size="sm"
                disabled={signingOut}
                onClick={handleSignOut}
                className="min-h-9 gap-1.5 text-xs text-muted-foreground hover:text-destructive"
              >
                <LogOut className="size-4" aria-hidden="true" />
                <span className="hidden sm:inline">Keluar</span>
              </Button>
            </div>
          </div>
        </header>

        {/* Banner darurat bila ada kill-switch aktif */}
        {activeKillSwitches.length > 0 ? (
          <div
            role="status"
            className="border-b border-amber-300/80 bg-amber-50 px-4 py-2 text-xs text-amber-950 lg:pl-[280px]"
          >
            <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-semibold">
                <AlertTriangle className="size-4 shrink-0 text-amber-600" aria-hidden="true" />
                <span>Pembatasan darurat aktif: {activeKillSwitches.join(" · ")}</span>
              </span>
              <Link
                to="/see/as/socialadmin/pengaturan"
                className="font-semibold text-amber-900 underline underline-offset-2 hover:opacity-80"
              >
                Kelola saklar
              </Link>
            </div>
          </div>
        ) : null}

        {/* Sidebar kiri tetap di desktop */}
        <aside className="fixed bottom-0 left-0 top-16 z-20 hidden w-64 border-r border-border bg-card lg:block">
          <div className="flex h-full flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <SocialAdminNavList pathname={pathname} counts={counts} />
            </div>
            <div className="border-t border-border p-3 text-[11px] text-muted-foreground">
              <p className="font-semibold text-foreground">Jalur terisolasi</p>
              <p className="mt-0.5 font-mono text-[10.5px]">/see/as/socialadmin</p>
            </div>
          </div>
        </aside>

        {/* Konten utama */}
        <main id="social-admin-main" className="lg:pl-64">
          <div className="mx-auto w-full max-w-[1360px] px-4 py-6 lg:px-8">
            <Outlet />
          </div>
        </main>
      </div>
    </AccessProvider>
  );
}
