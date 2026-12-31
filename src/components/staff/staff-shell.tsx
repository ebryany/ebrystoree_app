import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  BookOpen,
  Bot,
  Briefcase,
  Clock,
  FileSignature,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Plug,
  Shield,
  Sun,
  Users,
  Wallet,
  X,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { usePortalSwitch } from "@/components/security/portal-switcher";
import { staffPortalSignOut } from "@/lib/staff/staff-auth.functions";
import { updateStaffAvailability } from "@/lib/staff/staff-erp.functions";
import {
  STAFF_AVAILABILITY_META,
  STAFF_DEPARTMENT_LABELS,
  type StaffAvailability,
  type StaffDepartment,
} from "@/lib/staff/staff.shared";
import { cn } from "@/lib/utils";

export type StaffShellSession = {
  authenticated: true;
  portalScope: string;
  profile: {
    user_id: string;
    employee_code: string;
    full_name: string;
    department: string;
    job_title: string;
    availability_status: string;
  };
  roles: string[];
  permissions: string[];
  isSuperAdmin: boolean;
  isAdmin: boolean;
  badges: {
    approvals: number;
    tickets: number;
    tasks: number;
    unreadSops: number;
  };
};

type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: number;
  exact?: boolean;
};

type NavGroup = {
  label: string;
  items: NavItem[];
};

export function StaffErpShell({
  session,
  children,
}: {
  session: StaffShellSession;
  children: ReactNode;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { switchPortal } = usePortalSwitch();
  const signOutFn = useServerFn(staffPortalSignOut);
  const setAvailFn = useServerFn(updateStaffAvailability);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [onlinePresenceCount, setOnlinePresenceCount] = useState<number>(1);
  const [availability, setAvailability] = useState<StaffAvailability>(
    (session.profile.availability_status as StaffAvailability) || "online",
  );

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  useEffect(() => {
    setAvailability((session.profile.availability_status as StaffAvailability) || "online");
  }, [session.profile.availability_status]);

  // Supabase Realtime Presence untuk memantau rekan kerja yang sedang aktif di portal
  useEffect(() => {
    const channel = supabase.channel("staff:presence", {
      config: {
        private: true,
        presence: { key: session.profile.user_id },
      },
    });

    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        setOnlinePresenceCount(Math.max(1, Object.keys(state).length));
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await channel.track({
            user_id: session.profile.user_id,
            full_name: session.profile.full_name,
            department: session.profile.department,
            availability,
            online_at: new Date().toISOString(),
          });
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [availability, session.profile.department, session.profile.full_name, session.profile.user_id]);

  const availMutation = useMutation({
    mutationFn: (next: StaffAvailability) => setAvailFn({ data: { status: next } }),
    onSuccess: (res, next) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setAvailability(next);
      toast.success(`Status shift diubah ke ${STAFF_AVAILABILITY_META[next].label}`);
      void queryClient.invalidateQueries({ queryKey: ["staff-overview"] });
    },
  });

  function toggleTheme() {
    const next = !isDark;
    document.documentElement.classList.toggle("dark", next);
    setIsDark(next);
    try {
      window.localStorage.setItem("ebrystore.theme", next ? "dark" : "light");
    } catch {
      // abaikan
    }
  }

  async function handleSignOut() {
    await signOutFn();
    await supabase.auth.signOut().catch(() => null);
    await navigate({ to: "/staff/masuk" });
  }

  const navGroups: NavGroup[] = [
    {
      label: "Hari Ini & Kehadiran",
      items: [
        { to: "/staff", label: "Beranda Shift", icon: LayoutDashboard, exact: true },
        {
          to: "/staff/absensi",
          label: "Absensi, Shift & Approval",
          icon: Clock,
          badge: session.badges.approvals,
        },
      ],
    },
    {
      label: "Real-Time & Otomasi",
      items: [
        { to: "/staff/ai", label: "Karyawan AI & 9Router", icon: Bot },
        {
          to: "/staff/chat",
          label: "Chat Tim & CS Inbox",
          icon: MessageSquare,
          badge: session.badges.tickets,
        },
        { to: "/staff/flow", label: "EbryFlow Studio (n8n)", icon: GitBranch },
      ],
    },
    {
      label: "Operasional",
      items: [
        {
          to: "/staff/tugas",
          label: "Papan Tugas & Operator",
          icon: Briefcase,
          badge: session.badges.tasks,
        },
        {
          to: "/staff/sop",
          label: "SOP & EbrySkill",
          icon: BookOpen,
          badge: session.badges.unreadSops,
        },
      ],
    },
    {
      label: "ERP SDM & Integrasi",
      items: [
        { to: "/staff/karyawan", label: "Karyawan & Offboarding", icon: Users },
        { to: "/staff/payroll", label: "Payroll TER, Komisi & Flex", icon: Wallet },
        { to: "/staff/kontrak", label: "Kontrak & EbrySign", icon: FileSignature },
        { to: "/staff/composio", label: "Composio HR Ops", icon: Plug },
      ],
    },
  ];

  const isRouteActive = (item: NavItem) => {
    const norm = pathname.replace(/\/$/, "") || "/staff";
    if (item.exact) return norm === "/staff" || norm === "/";
    const cleanSuffix = item.to.replace(/^\/staff/, "");
    return norm === item.to || norm.startsWith(`${item.to}/`) || norm === cleanSuffix || norm.startsWith(`${cleanSuffix}/`);
  };

  const deptLabel =
    STAFF_DEPARTMENT_LABELS[session.profile.department as StaffDepartment] ??
    session.profile.department;

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand Lockup */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--staff-border)] px-4 py-3.5">
        <Link to="/staff" className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-xl bg-[#C6F432] font-display text-sm font-black text-[#08090A]">
            E
          </span>
          <div className="min-w-0">
            <p className="truncate font-display text-[14px] font-bold tracking-[-0.02em]">
              EbryOS Staff
            </p>
            <p className="truncate font-mono text-[10px] text-[var(--staff-ink-muted)]">
              staff.ebrystore.com
            </p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Tutup navigasi"
          className="grid size-8 place-items-center rounded-lg text-[var(--staff-ink-muted)] hover:bg-[var(--staff-surface)] lg:hidden"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      {/* Live Status Shift Switcher */}
      <div className="border-b border-[var(--staff-border)] px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold">{session.profile.full_name}</p>
            <p className="truncate text-[10.5px] text-[var(--staff-ink-muted)]">
              {session.profile.employee_code} · {deptLabel}
            </p>
          </div>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
              STAFF_AVAILABILITY_META[availability].badgeClass,
            )}
          >
            <span
              className={cn("size-1.5 rounded-full", STAFF_AVAILABILITY_META[availability].dotClass)}
              aria-hidden="true"
            />
            {STAFF_AVAILABILITY_META[availability].label}
          </span>
        </div>

        <div className="mt-2.5 grid grid-cols-4 gap-1 rounded-xl bg-[var(--staff-surface)] p-1">
          {(["online", "busy", "break", "offline"] as StaffAvailability[]).map((st) => (
            <button
              key={st}
              type="button"
              disabled={availMutation.isPending}
              onClick={() => availMutation.mutate(st)}
              className={cn(
                "min-h-7 rounded-lg text-[10px] font-semibold transition-colors",
                availability === st
                  ? "bg-[var(--staff-card)] text-[var(--staff-ink)] shadow-2xs ring-1 ring-[var(--staff-border)]"
                  : "text-[var(--staff-ink-muted)] hover:text-[var(--staff-ink)]",
              )}
            >
              {st === "online"
                ? "Online"
                : st === "busy"
                  ? "Fokus"
                  : st === "break"
                    ? "Rehat"
                    : "Off"}
            </button>
          ))}
        </div>
      </div>

      {/* Nav Groups */}
      <nav aria-label="Menu ERP Karyawan" className="flex-1 space-y-4 overflow-y-auto px-3 py-3.5">
        {navGroups.map((group) => (
          <div key={group.label}>
            <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--staff-ink-muted)]">
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = isRouteActive(item);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to as never}
                    onClick={() => setMobileMenuOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-9 items-center gap-2.5 rounded-xl px-2.5 text-[13px] transition-colors",
                      active
                        ? "bg-[#C6F432]/25 font-semibold text-[#0A0A0B] dark:bg-[#C6F432]/18 dark:text-[#C6F432]"
                        : "font-medium text-[var(--staff-ink-muted)] hover:bg-[var(--staff-surface)] hover:text-[var(--staff-ink)]",
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.badge && item.badge > 0 ? (
                      <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#C6F432] px-1.5 text-[10.5px] font-bold tabular-nums text-[#08090A]">
                        {item.badge > 99 ? "99+" : item.badge}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer Actions */}
      <div className="space-y-1.5 border-t border-[var(--staff-border)] p-3">
        {session.isAdmin ? (
          <button
            type="button"
            onClick={() => void switchPortal("admin", "/admin")}
            className="flex min-h-9 w-full items-center gap-2 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-card)] px-3 text-xs font-semibold text-[var(--staff-ink)] transition-colors hover:bg-[var(--staff-surface)]"
          >
            <Shield className="size-3.5 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
            <span>Buka Admin Cockpit</span>
          </button>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-card)] px-2.5 text-xs font-medium text-[var(--staff-ink)] hover:bg-[var(--staff-surface)]"
          >
            {isDark ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
            <span>{isDark ? "Terang" : "Gelap"}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-destructive hover:bg-destructive/10"
          >
            <LogOut className="size-3.5" aria-hidden="true" />
            <span>Keluar</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="staff-erp-shell flex min-h-dvh w-full">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-[264px] shrink-0 border-r border-[var(--staff-border)] bg-[var(--staff-card)] lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-[280px] max-w-[85vw] border-r border-[var(--staff-border)] bg-[var(--staff-card)] shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--staff-border)] bg-[var(--staff-card)]/92 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="grid size-9 place-items-center rounded-xl border border-[var(--staff-border)] lg:hidden"
            >
              <Menu className="size-4" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-bold tracking-[-0.02em]">
                EbryOS Staff ERP
              </p>
              <p className="hidden truncate text-[11px] text-[var(--staff-ink-muted)] sm:block">
                Mekari-Grade HRIS · Real-Time Chat · EbryFlow Interactive Canvas
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1 text-[11px] font-semibold tabular-nums">
              <Activity className="size-3.5 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
              <span>{onlinePresenceCount} online live</span>
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
