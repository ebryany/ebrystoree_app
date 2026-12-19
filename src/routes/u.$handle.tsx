import { useState } from "react";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { UserPlus } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  MetaArrowLeftIcon,
  MetaArrowUpRightIcon,
  MetaBriefcaseIcon,
  MetaCheckIcon,
  MetaCopyIcon,
  MetaPackageIcon,
  MetaSealCheckIcon,
  MetaStoreIcon,
} from "@/components/icons/meta-icons";

import { MiniChatDock } from "@/components/chat/mini-chat-dock";
import { notificationDomain } from "@/components/ebry/notification-meta";
import { OmniSearchDialog } from "@/components/ebry/omni-search-dialog";
import { QuickCheckoutHost } from "@/components/ebry/quick-checkout-sheet";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { pushSocialToast } from "@/components/threads/social-toast";
import { SocialVerificationBadge } from "@/components/threads/social-verification-badge";
import { TerasMark } from "@/components/threads/teras-brand";
import { AuthorAvatar } from "@/components/threads/thread-card";
import { ThreadsDesktopRail, ThreadsMobileDock } from "@/components/threads/threads-nav-rail";
import { ThreadsOnlineProvider } from "@/components/threads/threads-online";
import { ThreadsProfileView } from "@/components/threads/threads-profile-view";
import { useSession } from "@/hooks/use-session";
import { formatRupiah } from "@/lib/format";
import { listInquiryUnreadCounts } from "@/lib/inquiries.functions";
import { getCustomerSummary, listMyNotifications } from "@/lib/orders.functions";
import {
  getPublicCreatorProfile,
  getSocialBootstrap,
  toggleUserFollow,
} from "@/lib/social-threads.functions";
import type {
  AttachedCommerceItem,
  SocialAuthor,
  SuggestedCreator,
} from "@/lib/social-threads.shared";
import { isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

export const Route = createFileRoute("/u/$handle")({
  loader: async ({ params }) => {
    const clean = (params.handle ?? "").trim().replace(/^@+/, "");
    if (!/^[a-zA-Z0-9._-]{2,40}$/.test(clean)) {
      return {
        creator: null,
        threads: [],
        replies: [],
        reels: [],
        products: [],
        services: [],
        bannerUrl: null,
        bannerPosition: 50,
        isAuthenticated: false,
      };
    }
    return getPublicCreatorProfile({ data: { handle: clean } });
  },
  head: ({ loaderData, params }) => {
    const creator = loaderData?.creator;
    const title = creator
      ? `${creator.displayName} (@${creator.handle}) | Ebrystore`
      : `@${params.handle} | Ebrystore`;
    const desc =
      creator?.bio ||
      `Profil kreator, kiriman Teras, video Reels, dan produk digital milik @${params.handle} di Ebrystore.`;
    return {
      meta: [
        { title },
        { name: "description", content: desc },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
        { property: "og:type", content: "profile" },
      ],
    };
  },
  component: PublicCreatorProfilePage,
});

function CreatorContextRail({
  creator,
  threadsCount,
  reelsCount,
  products,
  services,
  suggestedCreators,
  isLoggedIn,
  onFollowSuggested,
}: {
  creator: SocialAuthor;
  threadsCount: number;
  reelsCount: number;
  products: AttachedCommerceItem[];
  services: AttachedCommerceItem[];
  suggestedCreators: SuggestedCreator[];
  isLoggedIn: boolean;
  onFollowSuggested?: (targetUserId: string) => void;
}) {
  const [copiedLink, setCopiedLink] = useState(false);

  const featuredItems = [...products, ...services].slice(0, 3);
  const otherCreators = suggestedCreators.filter((c) => c.id !== creator.id).slice(0, 4);

  function handleCopyProfileLink() {
    const url = `${window.location.origin}/u/${creator.handle}`;
    void navigator.clipboard?.writeText(url);
    setCopiedLink(true);
    pushSocialToast({
      id: `copy-bio:${creator.handle}`,
      kind: "copy",
      message: `Tautan /u/${creator.handle} disalin`,
    });
    window.setTimeout(() => setCopiedLink(false), 1800);
  }

  return (
    <aside
      aria-label={`Ringkasan toko dan kreator ${creator.displayName}`}
      className="sticky top-[84px] hidden max-h-[calc(100dvh-6rem)] w-[316px] shrink-0 space-y-4 overflow-y-auto overscroll-contain pb-6 [scrollbar-width:none] xl:block 2xl:w-[328px] [&::-webkit-scrollbar]:hidden"
    >
      {/* Modul 1: Ringkasan Toko / Identitas Kreator */}
      <section className="overflow-hidden rounded-2xl border border-border/80 bg-card">
        <div className="p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <MetaStoreIcon active className="size-3.5 text-primary" aria-hidden="true" />
              <span>{creator.verifiedStore ? "Toko Terverifikasi" : "Profil Kreator"}</span>
            </p>
            <button
              type="button"
              onClick={handleCopyProfileLink}
              className="ios-press inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {copiedLink ? (
                <MetaCheckIcon className="size-3 text-primary" aria-hidden="true" />
              ) : (
                <MetaCopyIcon className="size-3" aria-hidden="true" />
              )}
              <span>{copiedLink ? "Disalin" : "Salin bio"}</span>
            </button>
          </div>

          {creator.verifiedStore ? (
            <div className="mt-2.5">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate font-display text-[16px] font-bold tracking-[-0.02em] text-foreground">
                  {creator.verifiedStore.name}
                </h2>
                <MetaSealCheckIcon className="size-4 shrink-0 text-primary" aria-hidden="true" />
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Katalog produk digital dan jasa resmi milik @{creator.handle}.
              </p>

              <Link
                to="/toko/$slug"
                params={{ slug: creator.verifiedStore.slug }}
                className="ios-press mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] dark:hover:bg-[#D4F95C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span>Kunjungi Etalase Toko</span>
                <MetaArrowUpRightIcon className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <div className="mt-2.5">
              <h2 className="truncate font-display text-[15.5px] font-bold tracking-[-0.02em] text-foreground">
                {creator.displayName}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Anggota komunitas Teras Ebrystore (@{creator.handle}).
              </p>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 divide-x divide-border/70 border-t border-border/70">
          <div className="flex items-center justify-between gap-2 px-4 py-2.5">
            <span className="text-[11.5px] text-muted-foreground">
              {creator.verifiedStore ? "Katalog" : "Kiriman"}
            </span>
            <span className="font-display text-sm font-bold tabular-nums text-foreground">
              {creator.verifiedStore ? products.length + services.length : threadsCount}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 px-4 py-2.5">
            <span className="text-[11.5px] text-muted-foreground">Reels</span>
            <span className="font-display text-sm font-bold tabular-nums text-foreground">
              {reelsCount}
            </span>
          </div>
        </div>
      </section>

      {/* Modul 2: Sorotan Produk & Jasa milik kreator ini (bila tersedia) */}
      {featuredItems.length > 0 ? (
        <section
          aria-label="Sorotan etalase kreator"
          className="overflow-hidden rounded-2xl border border-border/80 bg-card"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
            <h2 className="font-display text-[13.5px] font-bold tracking-[-0.015em] text-foreground">
              Sorotan Etalase
            </h2>
            {creator.verifiedStore ? (
              <Link
                to="/toko/$slug"
                params={{ slug: creator.verifiedStore.slug }}
                className="text-[11.5px] font-semibold text-primary hover:underline"
              >
                Semua
              </Link>
            ) : null}
          </div>

          <ul className="divide-y divide-border/65">
            {featuredItems.map((item) => {
              const isProduct = item.kind === "product";
              const thumb =
                isProduct && isRenderableImageUrl(item.thumbnailUrl) ? item.thumbnailUrl : null;
              const price = isProduct ? (item.discountPrice ?? item.price) : item.price;
              const inner = (
                <>
                  <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border border-border/70 bg-surface text-primary">
                    {thumb ? (
                      <img
                        src={optimizedMediaUrl(thumb, 96)}
                        alt=""
                        className="size-full object-cover"
                      />
                    ) : isProduct ? (
                      <MetaPackageIcon className="size-4" aria-hidden="true" />
                    ) : (
                      <MetaBriefcaseIcon className="size-4" aria-hidden="true" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-semibold text-foreground group-hover:underline">
                      {item.name}
                    </span>
                    <span className="block text-[11.5px] font-semibold tabular-nums text-primary">
                      {formatRupiah(price)}
                    </span>
                  </span>
                </>
              );

              return (
                <li key={item.id}>
                  {isProduct ? (
                    <Link
                      to="/produk/$slug"
                      params={{ slug: item.slug }}
                      className="group flex items-center gap-2.5 px-4 py-2.5 transition-colors hover:bg-surface/65"
                    >
                      {inner}
                    </Link>
                  ) : (
                    <Link
                      to="/jasa/$id"
                      params={{ id: item.id }}
                      className="group flex items-center gap-2.5 px-4 py-2.5 transition-colors hover:bg-surface/65"
                    >
                      {inner}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* Modul 3: Saran Kreator Lain (saat login) atau Ajakan Gabung Bersih (tamu) */}
      {isLoggedIn && otherCreators.length > 0 ? (
        <section
          aria-label="Kreator lainnya di Teras"
          className="overflow-hidden rounded-2xl border border-border/80 bg-card p-4"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="font-display text-[13.5px] font-bold tracking-[-0.015em] text-foreground">
              Kreator lainnya
            </h2>
            <Link
              to="/dashboard"
              className="text-[11px] font-semibold text-primary hover:underline"
            >
              Lihat Teras
            </Link>
          </div>
          <ul className="space-y-1.5">
            {otherCreators.map((other) => (
              <li key={other.id} className="flex items-center gap-2.5 py-0.5">
                <Link
                  to="/u/$handle"
                  params={{ handle: other.handle }}
                  className="group flex min-w-0 flex-1 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <AuthorAvatar
                    authorId={other.id}
                    displayName={other.displayName}
                    avatarUrl={other.avatarUrl}
                    size="sm"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1">
                      <span className="truncate text-[12.5px] font-semibold text-foreground group-hover:underline">
                        {other.displayName}
                      </span>
                      {other.verificationTier && other.verificationTier !== "none" ? (
                        <SocialVerificationBadge
                          tier={other.verificationTier}
                          label={other.verificationLabel}
                          size="xs"
                        />
                      ) : other.verifiedStore ? (
                        <MetaSealCheckIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                      ) : null}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {other.verifiedStore?.name ?? `@${other.handle}`}
                    </span>
                  </span>
                </Link>
                {onFollowSuggested ? (
                  <button
                    type="button"
                    onClick={() => onFollowSuggested(other.id)}
                    className="ios-press inline-flex h-7 shrink-0 items-center rounded-lg border border-border/80 bg-surface/65 px-2.5 text-[11.5px] font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-surface hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    Ikuti
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : !isLoggedIn ? (
        <section
          aria-label="Bergabung ke Teras Ebrystore"
          className="rounded-2xl border border-border/80 bg-card p-4"
        >
          <span className="grid size-9 place-items-center rounded-xl border border-border bg-surface text-primary">
            <TerasMark className="size-4" />
          </span>
          <h2 className="mt-3 font-display text-[14.5px] font-bold tracking-[-0.015em] text-foreground">
            Ikuti @{creator.handle} di Teras
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Masuk untuk mengikuti kreator, membalas kiriman, dan belanja produk digital langsung
            dari profil mereka.
          </p>
          <div className="mt-3.5 flex flex-col gap-2">
            <Link
              to="/auth"
              className="ios-press inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] dark:hover:bg-[#D4F95C]"
            >
              <UserPlus className="size-3.5" aria-hidden="true" />
              <span>Masuk atau Daftar</span>
            </Link>
            <Link
              to="/produk"
              className="ios-press inline-flex min-h-9 items-center justify-center rounded-full border border-border bg-surface/65 px-4 text-xs font-semibold text-foreground transition-colors hover:bg-surface"
            >
              Jelajahi Katalog
            </Link>
          </div>
        </section>
      ) : null}
    </aside>
  );
}

/**
 * Halaman Profil Kreator (`/u/$handle`):
 * - Saat login: menyatu penuh dengan Shell 3-Kolom Teras (Left Nav Rail + Profil Tengah + Panel Konteks Kreator/Toko).
 * - Saat tamu: tata letak editorial 2-kolom seimbang (Profil Tengah + Panel Toko/Katalog Kreator).
 */
function PublicCreatorProfilePage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const queryClient = useQueryClient();
  const creator = data.creator;
  const { user } = useSession();
  const isLoggedIn = Boolean(user) || data.isAuthenticated;

  const fetchNotifications = useServerFn(listMyNotifications);
  const fetchChatUnread = useServerFn(listInquiryUnreadCounts);
  const fetchCustomerSummary = useServerFn(getCustomerSummary);
  const fetchBootstrap = useServerFn(getSocialBootstrap);
  const followFn = useServerFn(toggleUserFollow);

  const { data: notifData } = useQuery({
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
  const { data: bootstrapData } = useQuery({
    queryKey: ["social-bootstrap"],
    queryFn: () => fetchBootstrap({}),
    enabled: Boolean(user),
    staleTime: 60_000,
  });

  const notifItems =
    (
      notifData as
        | { items?: Array<{ read_at?: string | null; type?: string | null; related_type?: string | null }> }
        | undefined
    )?.items ?? [];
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
  const pendingOrdersCount =
    (summaryData?.awaitingPayment ?? 0) + (summaryData?.activeOrders ?? 0);
  const railDisplayName =
    (user?.user_metadata?.full_name as string | undefined) ??
    user?.email?.split("@")[0] ??
    "Akun";
  const railAvatarUrl =
    (user?.user_metadata?.avatar_url as string | undefined) ??
    (user?.user_metadata?.picture as string | undefined) ??
    null;

  function openOmniSearch() {
    window.dispatchEvent(new CustomEvent("ebry:open-omni-search"));
  }

  async function handleFollowSuggested(targetUserId: string) {
    const matched = (bootstrapData?.suggestedCreators ?? []).find((c) => c.id === targetUserId);
    const res = await followFn({ data: { targetUserId } });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const who = matched?.handle ? `@${matched.handle}` : matched?.displayName;
    pushSocialToast({
      id: `follow:${targetUserId}`,
      kind: res.following ? "follow" : "unfollow",
      message: res.following
        ? who
          ? `Mengikuti ${who}`
          : "Mengikuti akun ini"
        : who
          ? `Berhenti mengikuti ${who}`
          : "Berhenti mengikuti",
      actorName: matched?.displayName,
      actorHandle: matched?.handle,
      actorAvatarUrl: matched?.avatarUrl,
    });
    void queryClient.invalidateQueries({ queryKey: ["social-bootstrap"] });
  }

  const profileTopBar = (
    <div className="flex items-center justify-between gap-3 border-b border-border/75 bg-card px-4 py-2.5 sm:px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <Link
          to={isLoggedIn ? "/dashboard" : "/"}
          aria-label={isLoggedIn ? "Kembali ke Teras" : "Jelajahi Ebrystore"}
          className="ios-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface/65 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <MetaArrowLeftIcon className="size-3.5" aria-hidden="true" />
          <span>{isLoggedIn ? "Kembali ke Teras" : "Jelajahi Ebrystore"}</span>
        </Link>
        {creator ? (
          <span className="hidden truncate text-xs text-muted-foreground sm:inline">
            @{creator.handle}
          </span>
        ) : null}
      </div>

      {creator?.verifiedStore ? (
        <Link
          to="/toko/$slug"
          params={{ slug: creator.verifiedStore.slug }}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring xl:hidden"
        >
          <MetaStoreIcon className="size-3.5" aria-hidden="true" />
          <span>Toko</span>
        </Link>
      ) : null}
    </div>
  );

  const mainProfileNode = !creator ? (
    <div className="threads-stage-column teras-center-stage min-w-0 flex-1 space-y-3 overflow-hidden p-10 text-center md:rounded-2xl md:border md:border-border/80">
      <span className="mx-auto grid size-11 place-items-center rounded-xl border border-border bg-surface text-primary">
        <TerasMark className="size-5" />
      </span>
      <h1 className="font-display text-base font-bold text-foreground">
        Profil kreator tidak ditemukan
      </h1>
      <p className="mx-auto max-w-xs text-xs leading-relaxed text-muted-foreground">
        Username yang Anda cari mungkin telah berubah atau belum terdaftar di Teras Ebrystore.
      </p>
      <div className="pt-1">
        <Link
          to={isLoggedIn ? "/dashboard" : "/produk"}
          className="inline-flex min-h-10 items-center rounded-control bg-primary px-5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92"
        >
          {isLoggedIn ? "Kembali ke Teras" : "Jelajahi Katalog Ebrystore"}
        </Link>
      </div>
    </div>
  ) : (
    <div className="flex w-full min-w-0 items-start gap-6">
      <ThreadsProfileView
        creator={creator}
        threads={data.threads}
        replies={data.replies}
        reels={data.reels}
        products={data.products}
        services={data.services}
        isAuthenticated={isLoggedIn}
        fullWidth
        topBar={profileTopBar}
        onRefresh={() => void router.invalidate()}
      />
      <CreatorContextRail
        creator={creator}
        threadsCount={data.threads.length}
        reelsCount={data.reels.length}
        products={data.products}
        services={data.services}
        suggestedCreators={bootstrapData?.suggestedCreators ?? []}
        isLoggedIn={isLoggedIn}
        onFollowSuggested={isLoggedIn ? (uid) => void handleFollowSuggested(uid) : undefined}
      />
    </div>
  );

  if (isLoggedIn) {
    return (
      <div className="home-precision teras-shell-bg flex min-h-dvh w-full max-w-full flex-col overflow-x-clip">
        <SiteHeader dashboardShell onOpenOmniSearch={openOmniSearch} />

        <div className="mx-auto flex w-full min-w-0 max-w-7xl flex-1 items-start pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))] md:pb-8 lg:gap-6 lg:px-8 lg:pt-5 2xl:max-w-[88rem]">
          <ThreadsDesktopRail
            unread={unread}
            unreadOrders={unreadOrders}
            unreadSocial={unreadSocial}
            unreadChats={unreadChats}
            pendingOrdersCount={pendingOrdersCount}
            userDisplayName={railDisplayName}
            userAvatarUrl={railAvatarUrl}
          />
          <main className="min-w-0 flex-1">
            {user ? (
              <ThreadsOnlineProvider key={user.id} userId={user.id} broadcast={false}>
                {mainProfileNode}
              </ThreadsOnlineProvider>
            ) : (
              mainProfileNode
            )}
          </main>
        </div>

        <ThreadsMobileDock
          pendingOrdersCount={pendingOrdersCount}
          unreadChats={unreadChats}
          userDisplayName={railDisplayName}
          userAvatarUrl={railAvatarUrl}
        />
        <QuickCheckoutHost />
        <OmniSearchDialog />
        <MiniChatDock />
      </div>
    );
  }

  return (
    <div className="home-precision teras-shell-bg flex min-h-dvh w-full max-w-full flex-col overflow-x-clip">
      <SiteHeader />

      <main className="mx-auto w-full max-w-[1060px] flex-1 px-0 py-0 md:px-6 md:py-6">
        {mainProfileNode}
      </main>

      <SiteFooter />
    </div>
  );
}
