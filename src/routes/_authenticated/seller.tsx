import { useState } from "react";
import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, Plus, Store } from "lucide-react";

import { AnnouncementPopup } from "@/components/ebry/announcement-popup";
import { ErrorState } from "@/components/ebry/states";
import { StatusPill } from "@/components/ebry/status";
import { OnlineDot, PresenceLabel } from "@/components/ebry/online-status";
import { useStorePresence } from "@/hooks/use-store-presence";
import { DashboardSidebar } from "@/components/ebry/dashboard-sidebar";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { SellerBottomNav, SellerQuickCreateSheet } from "@/components/seller/seller-bottom-nav";
import { SellerOnboarding, StoreStatusBanner } from "@/components/seller/seller-onboarding";
import {
  SellerMobileTabs,
  SellerNavbarDrawerContent,
  SellerSidebar,
} from "@/components/seller/seller-sidebar";
import { useSession } from "@/hooks/use-session";
import { useSellerBadges } from "@/hooks/use-seller-badges";
import { listMyNotifications } from "@/lib/orders.functions";
import { getMyStore } from "@/lib/seller.functions";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/seller")({
  head: () => ({
    meta: [
      { title: "Dashboard Seller | Ebrystore" },
      { name: "description", content: "Kelola toko dan produk digital Anda di Ebrystore." },
      { property: "og:title", content: "Dashboard Seller | Ebrystore" },
      { property: "og:description", content: "Kelola toko dan produk Anda." },
      { property: "og:type", content: "website" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SellerLayout,
});

const STORE_STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Menunggu verifikasi", tone: "waiting" },
  active: { label: "Aktif", tone: "success" },
  suspended: { label: "Ditangguhkan", tone: "danger" },
  rejected: { label: "Ditolak", tone: "neutral" },
};

function SellerLayout() {
  const { user } = useSession();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isChatSurface = pathname === "/seller/chat" || pathname.startsWith("/seller/chat/");
  const isMobileChatThread = /^\/seller\/chat\/[^/]+$/.test(pathname);
  const [openedAt] = useState(() => new Date().toISOString());
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const fetchStore = useServerFn(getMyStore);
  const fetchNotifications = useServerFn(listMyNotifications);
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["my-store"],
    queryFn: () => fetchStore({}),
    staleTime: 5 * 60_000,
  });
  const { data: notifData } = useQuery({
    queryKey: ["my-notifications"],
    queryFn: () => fetchNotifications({}),
    enabled: Boolean(user),
    staleTime: 25_000,
    refetchOnWindowFocus: false,
  });
  const unread = (((notifData as any)?.items ?? []) as any[]).filter((n) => !n.read_at).length;

  const storeRecord = data?.store as { id?: string; status?: string } | null | undefined;
  const hasActiveStore = storeRecord?.status === "active";
  const badges = useSellerBadges(hasActiveStore);
  // Panggil satu kali di layout agar listener & query presence tidak duplikat.
  const ownPresence = useStorePresence(
    hasActiveStore ? storeRecord?.id : null,
    hasActiveStore ? { online: true, lastSeenAt: openedAt } : null,
  );

  if (isPending) {
    return (
      <div className="seller-mobile-shell flex min-h-dvh flex-col bg-background">
        <SiteHeader dashboardShell />
        <div
          aria-busy="true"
          aria-label="Memuat data toko"
          className="mx-auto flex w-full max-w-[1400px] flex-1 items-start gap-8 px-4 py-6 lg:px-6 lg:py-8"
        >
          <aside className="hidden w-60 shrink-0 space-y-3 lg:block">
            <div className="h-24 rounded-2xl border border-border/70 bg-muted/45 motion-safe:animate-pulse" />
            <div className="space-y-2 pt-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-10 rounded-xl bg-muted/40 motion-safe:animate-pulse"
                />
              ))}
            </div>
          </aside>
          <main className="min-w-0 flex-1 space-y-5">
            <div className="space-y-2">
              <div className="h-4 w-32 rounded-md bg-muted/50 motion-safe:animate-pulse" />
              <div className="h-8 w-64 rounded-lg bg-muted/60 motion-safe:animate-pulse" />
            </div>
            <div className="h-36 rounded-2xl border border-border/70 bg-muted/45 motion-safe:animate-pulse" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="h-28 rounded-2xl border border-border/70 bg-muted/40 motion-safe:animate-pulse"
                />
              ))}
            </div>
          </main>
        </div>
      </div>
    );
  }

  if (error || data?.error) {
    return (
      <div className="seller-mobile-shell flex min-h-dvh flex-col">
        <SiteHeader />
        <main className="mx-auto flex w-full max-w-xl flex-1 items-center px-4 py-12">
          <ErrorState
            title="Data toko gagal dimuat"
            description={data?.error ?? "Periksa koneksi internet lalu coba muat ulang."}
            onRetry={() => void refetch()}
          />
        </main>
        <SiteFooter />
      </div>
    );
  }

  if (!data?.store) {
    return (
      <div className="seller-mobile-shell flex min-h-dvh flex-col">
        <SiteHeader />
        <div className="mx-auto flex w-full max-w-[1400px] flex-1 items-start gap-8 px-4 pb-[calc(5.75rem+env(safe-area-inset-bottom))] pt-4 md:pb-12 md:pt-8 lg:px-6">
          <aside className="sticky top-24 hidden w-60 shrink-0 lg:block">
            <DashboardSidebar unread={unread} />
          </aside>
          <main className="seller-workspace-main min-w-0 flex-1">
            <div className="mx-auto w-full max-w-6xl lg:mx-0">
              <SellerOnboarding />
            </div>
          </main>
        </div>
        <div className="hidden md:block">
          <SiteFooter />
        </div>
        <SellerBottomNav hasActiveStore={false} />
      </div>
    );
  }

  const store = data.store as any;
  const meta = STORE_STATUS[store.status] ?? { label: store.status, tone: "neutral" };
  const isActive = store.status === "active";
  const isReseller = isActive && Boolean(store.reseller_enabled);

  const logo = isRenderableImageUrl(store.logo_url)
    ? optimizedMediaUrl(store.logo_url as string, 128)
    : null;

  const avatar = (size: "sm" | "md") => {
    const boxClass = size === "sm" ? "h-11 w-11" : "h-14 w-14";
    const radiusClass = size === "sm" ? "rounded-xl" : "rounded-2xl";
    const px = size === "sm" ? 44 : 56;
    return (
      <span className={cn("relative block shrink-0", boxClass)}>
        <span
          className={cn(
            "block h-full w-full overflow-hidden bg-surface-selected text-accent ring-1 ring-border/70",
            radiusClass,
          )}
        >
          {logo ? (
            <img
              src={logo}
              alt=""
              width={px}
              height={px}
              decoding="async"
              className="block h-full w-full object-cover object-center"
            />
          ) : (
            <span className="grid h-full w-full place-items-center">
              <Store className={size === "sm" ? "size-5" : "size-6"} aria-hidden="true" />
            </span>
          )}
        </span>
        {isActive ? (
          <OnlineDot
            presence={ownPresence}
            className={cn(
              "-bottom-0.5 -right-0.5 ring-2 ring-card",
              size === "sm" ? "size-3" : "size-3.5",
            )}
          />
        ) : null}
      </span>
    );
  };

  // Kartu identitas toko di sidebar desktop (lg+) & header drawer mobile.
  const storeIdentity = (
    <div className="flex items-center gap-3">
      {avatar("md")}
      <div className="min-w-0 flex-1">
        <p className="truncate font-display text-sm font-bold text-foreground">{store.name}</p>
        {isActive ? (
          <PresenceLabel presence={ownPresence} className="mt-0.5 flex text-xs" />
        ) : (
          <div className="mt-1">
            <StatusPill value={meta.tone as any} kind="raw" label={meta.label} />
          </div>
        )}
      </div>
    </div>
  );

  const storeCard = (
    <div className="rounded-2xl border border-border/75 bg-surface/65 p-3">
      {storeIdentity}
      {isActive ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
          {isReseller ? (
            <span className="inline-flex items-center rounded-md bg-background px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-primary ring-1 ring-border/70">
              Reseller
            </span>
          ) : (
            <span className="text-[11px] font-medium text-muted-foreground">Toko aktif</span>
          )}
          <Link
            to="/toko/$slug"
            params={{ slug: store.slug }}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-primary transition-colors hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Etalase
            <ExternalLink className="size-3" aria-hidden="true" />
          </Link>
        </div>
      ) : null}
    </div>
  );

  const totalSellerBadge = badges.orders + badges.serviceOrders + badges.chats;

  return (
    <div className="seller-mobile-shell flex min-h-dvh flex-col bg-background">
      <SiteHeader
        dashboardShell
        mobileDrawerTitle="Dashboard Seller"
        mobileMenuBadge={isActive ? totalSellerBadge : undefined}
        chatTo="/seller/chat"
        mobileDrawer={({ close, signOut }) => (
          <SellerNavbarDrawerContent
            storeHeader={storeIdentity}
            storeSlug={store.slug}
            badges={badges}
            canSell={isActive}
            isReseller={isReseller}
            onClose={close}
            onSignOut={signOut}
          />
        )}
      />

      {/* Mobile (< md): gulir alami agar tidak memakan ruang baca vertikal; tablet (md..lg): sticky */}
      {!isMobileChatThread ? (
        <div
          className={cn(
            "relative z-20 border-b border-border/70 bg-background/95 backdrop-blur-md md:sticky md:top-[56px] md:z-30 lg:hidden",
            isChatSurface && "hidden md:block",
          )}
        >
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 py-2 sm:py-2.5">
            <div className="flex items-center gap-2.5">
              {avatar("sm")}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate font-display text-sm font-semibold leading-tight text-foreground">
                    {store.name}
                  </p>
                  {isReseller ? (
                    <span className="hidden shrink-0 rounded-md bg-surface px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.06em] text-primary ring-1 ring-border/70 sm:inline-flex">
                      Reseller
                    </span>
                  ) : null}
                </div>
                {isActive ? (
                  <PresenceLabel presence={ownPresence} className="mt-0.5 flex text-xs" />
                ) : (
                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                    /toko/{store.slug}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {isActive ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setQuickCreateOpen(true)}
                      aria-haspopup="dialog"
                      aria-expanded={quickCreateOpen}
                      className="ios-press inline-flex min-h-10 items-center gap-1 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-xs hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Plus className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                      Jual
                    </button>
                    <Link
                      to="/toko/$slug"
                      params={{ slug: store.slug }}
                      aria-label="Lihat etalase toko"
                      title="Lihat etalase"
                      className="ios-press grid size-10 place-items-center rounded-full border border-border/80 bg-card text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ExternalLink className="size-4" aria-hidden="true" />
                    </Link>
                  </>
                ) : (
                  <StatusPill value={meta.tone as any} kind="raw" label={meta.label} />
                )}
              </div>
            </div>
            {/* Di tablet (md..lg), SellerBottomNav tersembunyi sehingga tab ringkas tampil di sini. */}
            {isActive ? (
              <div className="hidden md:block">
                <SellerMobileTabs badges={badges} />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <div
        className={cn(
          "mx-auto flex w-full max-w-[1440px] flex-1 items-start",
          isChatSurface
            ? cn(
                "gap-6 px-0 pt-0 md:px-6 md:pb-6 md:pt-4 lg:gap-9 lg:px-8 lg:pb-6 lg:pt-6",
                isMobileChatThread
                  ? "pb-0"
                  : "pb-[calc(4.25rem+env(safe-area-inset-bottom,0px))]",
              )
            : cn(
                "gap-6 px-4 pt-4 sm:px-6 sm:pt-5 md:pb-14 md:pt-7 lg:gap-9 lg:px-8 lg:pt-8",
                isMobileChatThread
                  ? "pb-3"
                  : "pb-[calc(5.75rem+env(safe-area-inset-bottom))]",
              ),
        )}
      >
        <aside className="sticky top-20 hidden max-h-[calc(100dvh-5.5rem)] w-60 shrink-0 overflow-y-auto border-r border-border/80 pr-6 lg:block">
          <SellerSidebar
            storeCard={storeCard}
            badges={badges}
            canSell={isActive}
            isReseller={isReseller}
          />
        </aside>
        <main className="seller-workspace-main min-w-0 flex-1">
          <div className="mx-auto w-full max-w-6xl lg:mx-0">
            {!isActive ? <StoreStatusBanner store={store} /> : null}
            <Outlet />
          </div>
        </main>
      </div>
      {!isChatSurface ? (
        <div className="hidden md:block">
          <SiteFooter />
        </div>
      ) : null}
      {!isMobileChatThread ? (
        <SellerBottomNav hasActiveStore={isActive} badges={badges} />
      ) : null}
      {isActive ? (
        <SellerQuickCreateSheet
          open={quickCreateOpen}
          onOpenChange={setQuickCreateOpen}
          isReseller={isReseller}
        />
      ) : null}
      <AnnouncementPopup />
    </div>
  );
}
