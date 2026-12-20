import "@/styles/staff-erp.css";

import { useEffect } from "react";
import { Outlet, createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { StaffErpShell, type StaffShellSession } from "@/components/staff/staff-shell";
import { useSession } from "@/hooks/use-session";
import { getStaffSessionContext } from "@/lib/staff/staff-auth.functions";

export const Route = createFileRoute("/staff")({
  head: () => ({
    meta: [
      { title: "EbryOS Staff ERP | staff.ebrystore.com" },
      { name: "description", content: "Portal ERP Karyawan, Real-Time Chat, & EbryFlow Ebrystore." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: StaffPortalLayout,
});

function StaffPortalLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const { user, loading: authLoading } = useSession();
  const fetchStaffCtx = useServerFn(getStaffSessionContext);

  const isLoginRoute =
    pathname === "/staff/masuk" ||
    pathname === "/staff/masuk/" ||
    pathname === "/masuk" ||
    pathname === "/masuk/";

  const sessionQ = useQuery({
    queryKey: ["staff-session-context", user?.id],
    queryFn: () => fetchStaffCtx(),
    enabled: !isLoginRoute && !authLoading && Boolean(user),
    staleTime: 30_000,
    retry: false,
  });

  useEffect(() => {
    if (isLoginRoute || authLoading) return;
    if (!user) {
      void navigate({ to: "/staff/masuk" });
      return;
    }
    if (!sessionQ.isPending && sessionQ.data && !sessionQ.data.authenticated) {
      void navigate({ to: "/staff/masuk" });
    }
  }, [authLoading, isLoginRoute, navigate, sessionQ.data, sessionQ.isPending, user]);

  if (isLoginRoute) {
    return <Outlet />;
  }

  if (authLoading || !user || sessionQ.isPending || !sessionQ.data?.authenticated) {
    return (
      <div className="staff-erp-shell flex min-h-dvh items-center justify-center p-6">
        <div className="staff-card px-6 py-5 text-center text-xs text-[var(--staff-ink-muted)]">
          Memverifikasi sesi EbryOS Staff...
        </div>
      </div>
    );
  }

  return (
    <StaffErpShell session={sessionQ.data as StaffShellSession}>
      <Outlet />
    </StaffErpShell>
  );
}
