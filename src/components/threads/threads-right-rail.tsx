import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  BadgeCheck,
  Check,
  ChevronRight,
  Copy,
  Hash,
  MessageSquare,
  Package,
  Plus,
  ReceiptText,
  Search,
  SquarePen,
  Store,
  Wallet,
} from "lucide-react";

import { openMiniChat } from "@/components/chat/mini-chat-dock";
import { TopupBottomSheet } from "@/components/ebry/topup-sheet-dialog";
import { useSession } from "@/hooks/use-session";
import { formatRupiah } from "@/lib/format";
import { listInquiryUnreadCounts, listMyInquiries } from "@/lib/inquiries.functions";
import { getCustomerSummary, getMyCredit } from "@/lib/orders.functions";
import {
  formatRelativeThreadTime,
  type SocialAuthor,
  type SuggestedCreator,
  type TrendingHashtag,
} from "@/lib/social-threads.shared";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";
import { AuthorAvatar } from "./thread-card";
import { pushSocialToast } from "./social-toast";
import { SocialVerificationBadge } from "./social-verification-badge";
import { TerasStarterPacksPanel, TerasWeeklyHypeSpotlight } from "./teras-community-widgets";

type InquirySummaryItem = {
  id: string;
  store_name: string;
  store_slug: string | null;
  store_logo_url: string | null;
  subject: string | null;
  last_message_body: string | null;
  last_message_at: string | null;
  status: string | null;
};

/**
 * Panel kanan 3-kolom Desktop Teras (`xl+`, sintesis referensi + identitas Ebrystore):
 * 1. Pesan / Chat Toko real (`listMyInquiries`) dengan pencarian & tab Utama/Belum dibaca + buka MiniChatDock.
 * 2. Saran Kreator & Toko (`Saran untuk Anda`) dengan tombol Ikuti 1-klik.
 * 3. Ringkasan Saldo Ebrystore, Pesanan, Produk Siap & Tautan Toko.
 * 4. Sorotan Hype Mingguan, Starter Packs 1-klik, & Topik Aktif.
 */
export function ThreadsRightRail({
  me,
  trendingTags,
  suggestedCreators,
  activeTag,
  onSelectTag,
  onFollowCreator,
}: {
  me: SocialAuthor | null;
  trendingTags: TrendingHashtag[];
  suggestedCreators: SuggestedCreator[];
  activeTag: string | null;
  onSelectTag: (tag: string | null) => void;
  onFollowCreator: (userId: string) => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user } = useSession();
  const [showTopup, setShowTopup] = useState(false);
  const [copiedBio, setCopiedBio] = useState(false);
  const [msgTab, setMsgTab] = useState<"primary" | "unread">("primary");
  const [msgSearch, setMsgSearch] = useState("");

  const fetchSummary = useServerFn(getCustomerSummary);
  const fetchCredit = useServerFn(getMyCredit);
  const fetchInquiries = useServerFn(listMyInquiries);
  const fetchUnreadCounts = useServerFn(listInquiryUnreadCounts);

  const { data: summary } = useQuery({
    queryKey: ["customer-summary"],
    queryFn: () => fetchSummary({}),
    enabled: Boolean(user),
    staleTime: 60_000,
  });
  const { data: credit } = useQuery({
    queryKey: ["my-credit"],
    queryFn: () => fetchCredit({}),
    enabled: Boolean(user),
    staleTime: 60_000,
  });
  const { data: inquiriesData } = useQuery({
    queryKey: ["my-inquiries"],
    queryFn: () => fetchInquiries({}),
    enabled: Boolean(user),
    staleTime: 30_000,
  });
  const { data: unreadData } = useQuery({
    queryKey: ["inquiry-unread"],
    queryFn: () => fetchUnreadCounts({}),
    enabled: Boolean(user),
    staleTime: 25_000,
  });

  const unreadMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of unreadData?.items ?? []) {
      map.set(row.inquiry_id, Number(row.unread) || 0);
    }
    return map;
  }, [unreadData?.items]);

  const inquiries = (inquiriesData?.items ?? []) as InquirySummaryItem[];
  const unreadThreadsCount = useMemo(
    () => inquiries.filter((it) => (unreadMap.get(it.id) ?? 0) > 0).length,
    [inquiries, unreadMap],
  );

  const filteredInquiries = useMemo(() => {
    const needle = msgSearch.trim().toLowerCase();
    return inquiries
      .filter((it) => {
        if (msgTab === "unread" && (unreadMap.get(it.id) ?? 0) <= 0) return false;
        if (!needle) return true;
        return (
          it.store_name.toLowerCase().includes(needle) ||
          (it.subject ?? "").toLowerCase().includes(needle) ||
          (it.last_message_body ?? "").toLowerCase().includes(needle)
        );
      })
      .slice(0, 5);
  }, [inquiries, msgSearch, msgTab, unreadMap]);

  const balance = credit?.balance ?? 0;
  const awaiting = summary?.awaitingPayment ?? 0;
  const activeOrders = summary?.activeOrders ?? 0;
  const entitlements = summary?.entitlements ?? 0;

  function handleCopyBio() {
    if (!me) return;
    const url = `${window.location.origin}/u/${me.handle}`;
    void navigator.clipboard?.writeText(url);
    setCopiedBio(true);
    pushSocialToast({
      id: `copy-bio:${me.handle}`,
      kind: "copy",
      message: `Tautan /u/${me.handle} disalin`,
    });
    window.setTimeout(() => setCopiedBio(false), 1800);
  }

  function handleOpenChat(item: InquirySummaryItem) {
    const opened = openMiniChat({
      inquiryId: item.id,
      title: item.store_name,
    });
    if (!opened) {
      void navigate({ to: "/dashboard/chat/$id", params: { id: item.id } });
    }
  }

  return (
    <aside
      aria-label="Pesan, saran kreator, saldo, dan topik aktif"
      className="sticky top-[80px] hidden max-h-[calc(100dvh-5.5rem)] w-[316px] shrink-0 space-y-4 overflow-y-auto overscroll-contain pb-8 [scrollbar-width:none] xl:block [&::-webkit-scrollbar]:hidden"
    >
      {/* 1. Panel Pesan / Chat Toko Real (Referensi 2 + klik buka MiniChatDock ala Referensi 3) */}
      <section
        aria-labelledby="teras-right-messages-heading"
        className="overflow-hidden rounded-2xl border border-border/75 bg-card shadow-[var(--elev-1)]"
      >
        <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
          <h2
            id="teras-right-messages-heading"
            className="font-display text-[14px] font-bold tracking-[-0.015em] text-foreground"
          >
            Pesan
          </h2>
          <Link
            to="/dashboard/chat"
            aria-label="Buka semua percakapan Chat Toko"
            title="Buka Chat Toko"
            className="ios-press grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SquarePen className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="px-3.5 pb-2.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={msgSearch}
              onChange={(e) => setMsgSearch(e.target.value)}
              placeholder="Cari toko atau pesan..."
              aria-label="Cari percakapan Chat Toko"
              className="h-9 w-full rounded-xl border border-border/75 bg-surface/75 pl-8.5 pr-3 text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/35"
            />
          </div>

          <div
            role="tablist"
            aria-label="Filter pesan"
            className="mt-2.5 flex items-center gap-4 border-b border-border/60 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={msgTab === "primary"}
              onClick={() => setMsgTab("primary")}
              className={cn(
                "relative pb-2 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs",
                msgTab === "primary"
                  ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Utama
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={msgTab === "unread"}
              onClick={() => setMsgTab("unread")}
              className={cn(
                "relative inline-flex items-center gap-1.5 pb-2 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs",
                msgTab === "unread"
                  ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span>Belum dibaca</span>
              {unreadThreadsCount > 0 ? (
                <span className="grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold tabular-nums text-primary-foreground">
                  {unreadThreadsCount}
                </span>
              ) : null}
            </button>
          </div>
        </div>

        {filteredInquiries.length > 0 ? (
          <ul className="divide-y divide-border/45">
            {filteredInquiries.map((item) => {
              const unreadCount = unreadMap.get(item.id) ?? 0;
              const safeLogo = isRenderableImageUrl(item.store_logo_url)
                ? item.store_logo_url
                : null;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => handleOpenChat(item)}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-surface/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full border border-border/70 bg-surface font-display text-xs font-bold text-foreground">
                      {safeLogo ? (
                        <img
                          src={optimizedMediaUrl(safeLogo, 96)}
                          alt=""
                          width={36}
                          height={36}
                          loading="lazy"
                          className="size-full object-cover"
                        />
                      ) : (
                        (item.store_name[0] ?? "E").toUpperCase()
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold text-foreground">
                          {item.store_name}
                        </span>
                        {item.last_message_at ? (
                          <span className="shrink-0 text-[10.5px] tabular-nums text-muted-foreground">
                            {formatRelativeThreadTime(item.last_message_at)}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
                        {item.last_message_body || item.subject || "Buka percakapan toko"}
                      </p>
                    </div>
                    {unreadCount > 0 ? (
                      <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-[10.5px] font-bold tabular-nums text-primary-foreground">
                        {unreadCount > 9 ? "9+" : unreadCount}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="px-4 py-5 text-center">
            <MessageSquare
              className="mx-auto size-5 text-muted-foreground/70"
              aria-hidden="true"
            />
            <p className="mt-1.5 text-xs text-muted-foreground">
              {msgTab === "unread"
                ? "Semua pesan sudah dibaca."
                : msgSearch.trim()
                  ? "Percakapan tidak ditemukan."
                  : "Belum ada obrolan toko aktif."}
            </p>
          </div>
        )}

        <div className="border-t border-border/55 px-4 py-2.5">
          <Link
            to="/dashboard/chat"
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
          >
            <span>Lihat semua pesan</span>
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* 2. Panel Saran Kreator & Toko ("Saran untuk Anda" - Referensi 1) */}
      {suggestedCreators.length > 0 ? (
        <section
          aria-labelledby="teras-right-suggestions-heading"
          className="overflow-hidden rounded-2xl border border-border/75 bg-card shadow-[var(--elev-1)]"
        >
          <div className="flex items-center justify-between border-b border-border/55 px-4 py-3">
            <h2
              id="teras-right-suggestions-heading"
              className="font-display text-[13.5px] font-bold tracking-[-0.01em] text-foreground"
            >
              Saran untuk Anda
            </h2>
            <span className="text-[11px] font-medium text-muted-foreground">Kreator &amp; toko</span>
          </div>
          <ul className="divide-y divide-border/45">
            {suggestedCreators.map((creator) => {
              const subtitle = creator.verifiedStore?.name ?? creator.displayName;
              const isStore = Boolean(creator.verifiedStore);
              return (
                <li
                  key={creator.id}
                  className="flex items-center gap-2.5 px-4 py-3 transition-colors hover:bg-surface/60"
                >
                  <Link
                    to="/u/$handle"
                    params={{ handle: creator.handle }}
                    className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <AuthorAvatar
                      authorId={creator.id}
                      displayName={creator.displayName}
                      avatarUrl={creator.avatarUrl}
                      size="md"
                    />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link
                      to="/u/$handle"
                      params={{ handle: creator.handle }}
                      className="flex items-center gap-1 rounded-xs hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="truncate text-[13px] font-semibold leading-tight text-foreground">
                        {creator.handle}
                      </span>
                      <SocialVerificationBadge
                        tier={creator.verificationTier}
                        label={creator.verificationLabel}
                        size="xs"
                      />
                      {isStore &&
                      (!creator.verificationTier || creator.verificationTier === "none") ? (
                        <BadgeCheck
                          className="size-3.5 shrink-0 text-primary"
                          aria-label="Toko terverifikasi"
                        />
                      ) : null}
                    </Link>
                    <p className="mt-0.5 flex items-center gap-1 truncate text-[11.5px] text-muted-foreground">
                      {isStore ? (
                        <Store className="size-3 shrink-0 text-muted-foreground/80" aria-hidden="true" />
                      ) : null}
                      <span className="truncate">{subtitle}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onFollowCreator(creator.id)}
                    aria-pressed={creator.isFollowedByMe}
                    className={cn(
                      "ios-press h-8 shrink-0 rounded-full px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      creator.isFollowedByMe
                        ? "border border-border bg-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                        : "bg-primary text-primary-foreground hover:opacity-92",
                    )}
                  >
                    {creator.isFollowedByMe ? "Mengikuti" : "Ikuti"}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* 3. Kartu Saldo & Ringkasan Transaksi Ebrystore */}
      <section
        aria-label="Ringkasan saldo dan pesanan Ebrystore"
        className="overflow-hidden rounded-2xl border border-border/75 bg-card shadow-[var(--elev-1)]"
      >
        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground">
              <Wallet className="size-3.5 text-primary" aria-hidden="true" />
              <span>Saldo Ebrystore</span>
            </p>
            {me ? (
              <button
                type="button"
                onClick={handleCopyBio}
                title={`Salin tautan /u/${me.handle}`}
                aria-label={`Salin tautan profil /u/${me.handle}`}
                className="ios-press inline-flex items-center gap-1 rounded-full border border-border/75 px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {copiedBio ? (
                  <Check className="size-3 text-primary" aria-hidden="true" />
                ) : (
                  <Copy className="size-3" aria-hidden="true" />
                )}
                <span>{copiedBio ? "Disalin" : "Salin bio"}</span>
              </button>
            ) : null}
          </div>

          <div className="mt-2 flex items-end justify-between gap-3">
            <p className="truncate font-display text-[21px] font-bold leading-none tracking-[-0.025em] tabular-nums text-foreground">
              {formatRupiah(balance)}
            </p>
            <button
              type="button"
              onClick={() => setShowTopup(true)}
              className="ios-press inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>Top up</span>
            </button>
          </div>

          <TopupBottomSheet
            open={showTopup}
            onOpenChange={setShowTopup}
            balance={balance}
            onPaid={() => {
              void queryClient.invalidateQueries({ queryKey: ["my-credit"] });
            }}
          />
        </div>

        <div className="grid grid-cols-2 divide-x divide-border/55 border-t border-border/55">
          <Link
            to="/dashboard/pesanan"
            search={{ filter: awaiting > 0 ? "unpaid" : "all" }}
            className="group flex flex-col gap-0.5 px-4 py-2.5 transition-colors hover:bg-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <ReceiptText className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{awaiting > 0 ? "Menunggu bayar" : "Pesanan aktif"}</span>
            </span>
            <span className="flex items-center justify-between pt-0.5">
              <span
                className={cn(
                  "font-display text-[16px] font-bold tabular-nums",
                  awaiting > 0 ? "text-warning-foreground dark:text-warning" : "text-foreground",
                )}
              >
                {awaiting > 0 ? awaiting : activeOrders}
              </span>
              <ChevronRight
                className="size-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </span>
          </Link>

          <Link
            to="/dashboard/produk-saya"
            className="group flex flex-col gap-0.5 px-4 py-2.5 transition-colors hover:bg-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Package className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">Produk siap</span>
            </span>
            <span className="flex items-center justify-between pt-0.5">
              <span className="font-display text-[16px] font-bold tabular-nums text-foreground">
                {entitlements}
              </span>
              <ChevronRight
                className="size-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </span>
          </Link>
        </div>

        {me ? (
          <Link
            to="/seller"
            className="group flex min-h-10 items-center justify-between gap-2 border-t border-border/55 px-4 text-xs font-semibold text-foreground transition-colors hover:bg-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="inline-flex items-center gap-2">
              <Store className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span>{me.verifiedStore ? "Kelola toko saya" : "Buka toko seller"}</span>
            </span>
            <ArrowUpRight
              className="size-3.5 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </Link>
        ) : null}
      </section>

      {/* 4. Sorotan Hype Mingguan & Starter Packs 1-klik */}
      <TerasWeeklyHypeSpotlight />
      <TerasStarterPacksPanel />

      {/* 5. Panel Topik Aktif (#hashtag) */}
      {trendingTags.length > 0 ? (
        <section className="overflow-hidden rounded-2xl border border-border/75 bg-card shadow-[var(--elev-1)]">
          <div className="flex items-center justify-between border-b border-border/55 px-4 py-3">
            <h2 className="font-display text-[13.5px] font-bold tracking-[-0.01em] text-foreground">
              Topik aktif
            </h2>
            {activeTag ? (
              <button
                type="button"
                onClick={() => onSelectTag(null)}
                className="rounded-xs text-[11px] font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Reset
              </button>
            ) : null}
          </div>
          <ul className="divide-y divide-border/45">
            {trendingTags.map((item) => {
              const active = activeTag === item.tag;
              return (
                <li key={item.tag}>
                  <button
                    type="button"
                    onClick={() => onSelectTag(active ? null : item.tag)}
                    aria-pressed={active}
                    className={cn(
                      "flex min-h-10 w-full items-center justify-between gap-2 px-4 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      active
                        ? "bg-surface-selected font-semibold text-foreground"
                        : "text-foreground/90 hover:bg-surface/65",
                    )}
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <Hash
                        className={cn(
                          "size-3.5 shrink-0",
                          active ? "text-primary" : "text-muted-foreground/75",
                        )}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.tag}</span>
                    </span>
                    <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                      {item.count} kiriman
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </aside>
  );
}
