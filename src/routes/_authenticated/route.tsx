import { useEffect } from "react";
import {
  Outlet,
  createFileRoute,
  redirect,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";

import { SecurityErrorView } from "@/components/security-error-page";
import { SECURITY_DETERRENT_404_DESCRIPTION } from "@/lib/error-page";
import { getCachedSession, useSession } from "@/hooks/use-session";

function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: async ({ location }) => {
    if (typeof window === "undefined") return;
    const session = await getCachedSession();
    // Jangan redirect pengunjung tanpa sesi di /admin ke /as/feb/auth/admin atau /auth
    // agar URL portal admin tidak pernah bocor ke publik/pemindai.
    if (!session && !isAdminPath(location.pathname)) {
      throw redirect({ to: "/auth" });
    }
  },
  component: AuthenticatedLayout,
});

function AuthGateSkeleton() {
  return (
    <div
      role="status"
      aria-label="Memeriksa sesi"
      className="min-h-screen bg-background"
    >
      <div className="h-14 border-b border-border/70 bg-card/80 px-4 sm:px-6">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between">
          <div className="h-6 w-28 animate-pulse rounded-md bg-muted" />
          <div className="flex items-center gap-2.5">
            <div className="size-8 animate-pulse rounded-full bg-muted" />
            <div className="size-8 animate-pulse rounded-full bg-muted" />
          </div>
        </div>
      </div>
      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <div className="hidden space-y-2.5 lg:block">
          <div className="h-9 animate-pulse rounded-lg bg-muted" />
          <div className="h-9 animate-pulse rounded-lg bg-muted/80" />
          <div className="h-9 animate-pulse rounded-lg bg-muted/60" />
        </div>
        <div className="space-y-4">
          <div className="h-24 animate-pulse rounded-2xl border border-border/60 bg-card" />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="h-36 animate-pulse rounded-2xl border border-border/60 bg-card" />
            <div className="h-36 animate-pulse rounded-2xl border border-border/60 bg-card" />
          </div>
        </div>
      </div>
      <span className="sr-only">Memeriksa sesi…</span>
    </div>
  );
}

function AuthenticatedLayout() {
  const { session, loading } = useSession();
  const navigate = useNavigate();
  const pathname = useRouterState({
    select: (s) => (s.resolvedLocation ?? s.location).pathname,
  });
  const adminArea = isAdminPath(pathname);

  useEffect(() => {
    if (!loading && !session && !adminArea) navigate({ to: "/auth", replace: true });
  }, [loading, session, navigate, adminArea]);

  if (loading) {
    return <AuthGateSkeleton />;
  }

  if (!session) {
    if (adminArea) {
      return (
        <SecurityErrorView
          status={404}
          description={SECURITY_DETERRENT_404_DESCRIPTION}
          backTo="/"
          backLabel="Kembali ke beranda"
        />
      );
    }
    return <AuthGateSkeleton />;
  }

  return <Outlet />;
}
