import { useEffect } from "react";
import { Outlet, createFileRoute, Link, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { AnnouncementPopup } from "@/components/ebry/announcement-popup";
import { OmniSearchDialog } from "@/components/ebry/omni-search-dialog";
import { QuickCheckoutHost } from "@/components/ebry/quick-checkout-sheet";
import { MiniChatDock } from "@/components/chat/mini-chat-dock";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { ThreadsDesktopRail, ThreadsMobileDock } from "@/components/threads/threads-nav-rail";
import { ThreadsOnlineProvider } from "@/components/threads/threads-online";
import { useSession } from "@/hooks/use-session";
import { hydrateCart, setCartOwner, useCart } from "@/lib/cart-store";
import { notificationDomain } from "@/components/ebry/notification-meta";
import { listInquiryUnreadCounts } from "@/lib/inquiries.functions";
import { getCustomerSummary, listMyNotifications } from "@/lib/orders.functions";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: DashboardLayout,
});

const tabs = [
  { to: "/dashboard", label: "Teras", exact: true },
  { to: "/dashboard/profil", label: "Profil" },
  { to: "/dashboard/chat", label: "Chat Toko" },
  { to: "/dashboard/pesanan", label: "Pesanan" },
  { to: "/dashboard/keranjang", label: "Keranjang" },
  { to: "/dashboard/jasa-penawaran", label: "Penawaran Jasa" },
  { to: "/dashboard/produk-saya", label: "Produk Saya" },
  { to: "/dashboard/disukai", label: "Disukai" },
  { to: "/dashboard/po", label: "PO Custom" },
  { to: "/dashboard/notifikasi", label: "Notifikasi" },
  { to: "/dashboard/pengaturan", label: "Pengaturan" },
] as const;

function DashboardLayout() {
  const { user } = useSession();
  const cart = useCart();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    setCartOwner(user?.id ?? null);
    hydrateCart();
  }, [user?.id]);
  const fetchNotifications = useServerFn(listMyNotifications);
  const fetchChatUnread = useServerFn(listInquiryUnreadCounts);
  const fetchCustomerSummary = useServerFn(getCustomerSummary);
  const { data } = useQuery({
    queryKey: ["my-notifications"],
    queryFn: () => fetchNotifications({}),
    enabled: Boolean(user),
    staleTime: 25_000,
    refetchOnWindowFocus: false,
  });
  const { data: chatUnreadData } = useQuery({
    queryKey: ["inquiry-unread"],
    queryFn: () => fetchChatUnread({}),
    enabled: Boolean(user),
    staleTime: 25_000,
    refetchOnWindowFocus: false,
  });
  const { data: summaryData } = useQuery({
    queryKey: ["customer-summary"],
    queryFn: () => fetchCustomerSummary({}),
    enabled: Boolean(user),
    staleTime: 60_000,
  });
  const notifItems = (((data as { items?: Array<{ read_at?: string | null; type?: string | null; related_type?: string | null }> } | undefined)?.items ?? []));
  const unreadOrders = notifItems.filter(
    (n) => !n.read_at && notificationDomain(n.type, n.related_type) === "pesanan",
  ).length;
  const unreadSocial = notifItems.filter(
    (n) => !n.read_at && notificationDomain(n.type, n.related_type) === "sosial",
  ).length;
  const unread = unreadOrders + unreadSocial;
  const unreadChats = (chatUnreadData?.items ?? []).reduce(
    (sum, item) => sum + (Number(item.unread) > 0 ? 1 : 0),
    0,
  );
  const pendingOrdersCount = (summaryData?.awaitingPayment ?? 0) + (summaryData?.activeOrders ?? 0);
  const railDisplayName =
    (user?.user_metadata?.full_name as string | undefined) ??
    user?.email?.split("@")[0] ??
    "Akun";
  const railAvatarUrl =
    (user?.user_metadata?.avatar_url as string | undefined) ??
    (user?.user_metadata?.picture as string | undefined) ??
    null;

  const isChatThreadMobile =
    pathname.startsWith("/dashboard/chat/") && pathname !== "/dashboard/chat/";
  const isChatSurface = pathname.startsWith("/dashboard/chat");
  const isThreadsSurface =
    pathname === "/dashboard" ||
    pathname === "/dashboard/" ||
    pathname.startsWith("/dashboard/profil") ||
    pathname.startsWith("/dashboard/thread/");
  const needsThreadsOnline =
    isThreadsSurface || pathname.replace(/\/$/, "") === "/dashboard/pengaturan";

  function openOmniSearch() {
    window.dispatchEvent(new CustomEvent("ebry:open-omni-search"));
  }

  return (
    <div className="home-precision teras-shell-bg flex min-h-dvh w-full max-w-full flex-col overflow-x-clip">
      <SiteHeader dashboardShell onOpenOmniSearch={openOmniSearch} />

      {/* Bilah navigasi ringkas untuk tablet (md..lg) */}
      <div className="sticky top-[56px] z-30 hidden border-b border-border bg-background/95 backdrop-blur-md md:block lg:hidden">
        <nav
          aria-label="Menu akun"
          className="mx-auto flex h-12 w-full max-w-7xl items-center gap-1.5 overflow-x-auto overscroll-x-contain px-4 sm:px-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {tabs.map((tab) => (
            <Link
              key={tab.to}
              to={tab.to}
              activeOptions={{ exact: "exact" in tab }}
              activeProps={{
                className: "bg-primary text-primary-foreground",
              }}
              inactiveProps={{
                className:
                  "bg-transparent text-muted-foreground hover:bg-surface hover:text-foreground",
              }}
              className="ios-press inline-flex min-h-8 items-center whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {tab.label}
            </Link>
          ))}
        </nav>
      </div>

      {/* Unified Locked Shell Geometry untuk SEMUA rute /dashboard/* (selaras persis dengan SiteHeader max-w-7xl lg:px-8, nol pergeseran saat pindah tab) */}
      <div className="mx-auto flex w-full min-w-0 max-w-7xl flex-1 items-start pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))] md:pb-8 lg:gap-6 lg:px-8 lg:pt-5 2xl:max-w-[88rem]">
        <ThreadsDesktopRail
          unread={unread}
          unreadOrders={unreadOrders}
          unreadSocial={unreadSocial}
          unreadChats={unreadChats}
          pendingOrdersCount={pendingOrdersCount}
          cartCount={cart.count}
          userDisplayName={railDisplayName}
          userAvatarUrl={railAvatarUrl}
        />
        <main className="min-w-0 flex-1">
          <div
            className={
              isThreadsSurface
                ? "min-w-0 w-full"
                : isChatSurface
                  ? "min-w-0 w-full px-0 md:px-4 md:pt-3 lg:px-0 lg:pt-0"
                  : "min-w-0 w-full px-4 pt-3 lg:px-0 lg:pt-0"
            }
          >
            {needsThreadsOnline && user ? (
              <ThreadsOnlineProvider key={user.id} userId={user.id} broadcast={isThreadsSurface}>
                <Outlet />
              </ThreadsOnlineProvider>
            ) : (
              <Outlet />
            )}
          </div>
        </main>
      </div>

      {!isThreadsSurface && !isChatSurface ? (
        <div className="hidden md:block">
          <SiteFooter />
        </div>
      ) : null}

      {!isChatThreadMobile ? (
        <ThreadsMobileDock
          pendingOrdersCount={pendingOrdersCount}
          unreadChats={unreadChats}
          userDisplayName={railDisplayName}
          userAvatarUrl={railAvatarUrl}
        />
      ) : null}

      <QuickCheckoutHost />
      <OmniSearchDialog />
      <MiniChatDock />
      <AnnouncementPopup />
    </div>
  );
}
