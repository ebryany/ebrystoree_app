import { useEffect, useRef } from "react";
import { Outlet, createFileRoute, Link, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, ClipboardList, Compass, Home } from "@/components/icons/lucide-compat";

import { AdminLoading } from "@/components/admin/admin-ui";
import { AnnouncementPopup } from "@/components/ebry/announcement-popup";
import { BottomNavigation, type BottomNavItem } from "@/components/ebry/bottom-nav";
import { SecurityErrorView } from "@/components/security-error-page";
import { SiteHeader } from "@/components/site-header";
import { getMyAccess } from "@/lib/admin.functions";
import { SECURITY_DETERRENT_404_DESCRIPTION } from "@/lib/error-page";
import { reportUnauthorizedRouteAccess } from "@/lib/security.functions";

export const Route = createFileRoute("/_authenticated/operator")({
  component: OperatorLayout,
});

const tabs = [
  { to: "/operator", label: "Tugas saya", exact: true },
  { to: "/dashboard", label: "Dashboard akun" },
  { to: "/dashboard/notifikasi", label: "Notifikasi" },
] as const;

const bottomNav: BottomNavItem[] = [
  { to: "/operator", label: "Tugas", icon: ClipboardList, exact: true },
  { to: "/dashboard", label: "Akun", icon: Home },
  { to: "/dashboard/notifikasi", label: "Notifikasi", icon: Bell },
  { to: "/layanan", label: "Layanan", icon: Compass },
];

function OperatorLayout() {
  const fetchAccess = useServerFn(getMyAccess);
  const reportDenied = useServerFn(reportUnauthorizedRouteAccess);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const reportedRef = useRef<string | null>(null);

  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["my-access"],
    queryFn: () => fetchAccess({}),
  });

  const canEnter =
    Boolean(data) &&
    (Boolean(data?.isSuperAdmin) || Boolean(data?.permissions?.includes("orders.fulfill")));

  useEffect(() => {
    if (isPending || error || !data || canEnter) return;
    if (reportedRef.current === pathname) return;
    reportedRef.current = pathname;
    void reportDenied({ data: { area: "operator", route: pathname } }).catch(() => {});
  }, [isPending, error, data, canEnter, pathname, reportDenied]);

  if (isPending) {
    return (
      <div className="mx-auto w-full max-w-[1440px] px-4 py-10">
        <AdminLoading label="Memeriksa izin akses..." />
      </div>
    );
  }

  if (error) {
    return (
      <SecurityErrorView
        status={500}
        title="Gagal memeriksa akses."
        description="Izin akses belum dapat dimuat saat ini. Muat ulang halaman atau kembali ke akun Anda."
        onRetry={() => void refetch()}
        backTo="/dashboard"
        backLabel="Kembali ke akun saya"
      />
    );
  }

  if (!canEnter) {
    return (
      <SecurityErrorView
        status={404}
        description={SECURITY_DETERRENT_404_DESCRIPTION}
        backTo="/"
        backLabel="Kembali ke beranda"
      />
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />
      <div className="hidden border-b border-border bg-card/50 md:block">
        <nav
          aria-label="Menu operator"
          className="mx-auto flex w-full max-w-6xl gap-1 overflow-x-auto px-4"
        >
          {tabs.map((tab) => (
            <Link
              key={tab.to}
              to={tab.to}
              activeOptions={{ exact: "exact" in tab }}
              activeProps={{ className: "border-accent text-foreground" }}
              inactiveProps={{ className: "border-transparent text-muted-foreground" }}
              className="whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition-colors hover:text-foreground"
            >
              {tab.label}
            </Link>
          ))}
        </nav>
      </div>
      <main
        id="konten-utama"
        className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 md:pb-12 md:pt-8"
      >
        <Outlet />
      </main>
      <BottomNavigation items={bottomNav} ariaLabel="Navigasi operator" />
      <AnnouncementPopup />
    </div>
  );
}
