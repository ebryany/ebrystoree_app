import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaArrowUpRightIcon,
  MetaChatIcon,
  MetaCheckIcon,
  MetaChevronRightIcon,
  MetaCloseIcon,
  MetaComposeIcon,
  MetaCopyIcon,
  MetaHashIcon,
  MetaPackageIcon,
  MetaPlusIcon,
  MetaReceiptIcon,
  MetaSealCheckIcon,
  MetaSearchIcon,
  MetaStoreIcon,
  MetaWalletIcon,
} from "@/components/icons/meta-icons";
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
 * Kolom utilitas kanan Desktop Teras (`xl+`) dalam 3 modul bersih low-elevation
 * selaras dengan `rounded-2xl border border-border/80 bg-card` pada seluruh rute `/dashboard/*`:
 * 1. Saldo & Aktivitas (angka tabular + Top up + Pesanan + Produk + TerasPPOB).
 * 2. Pesan Toko (inbox ringkas + filter pencarian on-demand + buka MiniChatDock).
 * 3. Komunitas & Saran (Saran untuk Anda, Hype Mingguan, Starter Packs, & Topik Aktif).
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
  const [msgSearchOpen, setMsgSearchOpen] = useState(false);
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
      .slice(0, 3);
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
      className="sticky top-[84px] hidden max-h-[calc(100dvh-6rem)] w-[316px] shrink-0 space-y-4 overflow-y-auto overscroll-contain pb-6 [scrollbar-width:none] xl:block 2xl:w-[328px] [&::-webkit-scrollbar]:hidden"
    >
      {/* Modul 1: Saldo & Ringkasan Akun */}
      <section
        aria-label="Ringkasan saldo dan pesanan Ebrystore"
        className="overflow-hidden rounded-2xl border border-border/80 bg-card"
      >
        <div className="p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <MetaWalletIcon active className="size-3.5 text-primary" aria-hidden="true" />
              <span>Saldo Ebrystore</span>
            </p>
            {me ? (
              <button
                type="button"
                onClick={handleCopyBio}
                title={`Salin tautan /u/${me.handle}`}
                aria-label={`Salin tautan profil /u/${me.handle}`}
                className="ios-press inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {copiedBio ? (
                  <MetaCheckIcon className="size-3 text-primary" aria-hidden="true" />
                ) : (
                  <MetaCopyIcon className="size-3" aria-hidden="true" />
                )}
                <span>{copiedBio ? "Disalin" : "Salin bio"}</span>
              </button>
            ) : null}
          </div>

          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="truncate font-display text-[21px] font-bold leading-none tracking-[-0.03em] tabular-nums text-foreground">
              {formatRupiah(balance)}
            </p>
            <button
              type="button"
              onClick={() => setShowTopup(true)}
              className="ios-press inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[#C6F432] px-3.5 text-xs font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] dark:hover:bg-[#D4F95C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <MetaPlusIcon className="size-3.5" aria-hidden="true" />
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

        <div className="grid grid-cols-2 divide-x divide-border/70 border-t border-border/70">
          <Link
            to="/dashboard/pesanan"
            search={{ filter: awaiting > 0 ? "unpaid" : "all" }}
            className="flex items-center justify-between gap-2 px-4 py-2.5 transition-colors hover:bg-surface/70 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
          >
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted-foreground">
              <MetaReceiptIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{awaiting > 0 ? "Belum bayar" : "Pesanan"}</span>
            </span>
            <span
              className={cn(
                "font-display text-sm font-bold tabular-nums",
                awaiting > 0 ? "text-warning-foreground dark:text-warning" : "text-foreground",
              )}
            >
              {awaiting > 0 ? awaiting : activeOrders}
            </span>
          </Link>

          <Link
            to="/dashboard/produk-saya"
            className="flex items-center justify-between gap-2 px-4 py-2.5 transition-colors hover:bg-surface/70 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
          >
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted-foreground">
              <MetaPackageIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">Produk</span>
            </span>
            <span className="font-display text-sm font-bold tabular-nums text-foreground">
              {entitlements}
            </span>
          </Link>
        </div>

        {me ? (
          <div className="flex items-center justify-between gap-2 border-t border-border/70 bg-surface/40 px-4 py-2 text-xs">
            <Link
              to="/terasppob"
              className="inline-flex items-center gap-1 font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>TerasPPOB 24 Jam</span>
              <MetaArrowUpRightIcon className="size-3" aria-hidden="true" />
            </Link>
            <Link
              to="/seller"
              className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <MetaStoreIcon className="size-3" aria-hidden="true" />
              <span>{me.verifiedStore ? "Kelola toko" : "Buka toko"}</span>
            </Link>
          </div>
        ) : null}
      </section>

      {/* Modul 2: Pesan Toko Ringkas */}
      <section
        aria-labelledby="teras-right-messages-heading"
        className="overflow-hidden rounded-2xl border border-border/80 bg-card"
      >
        <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2">
          <h2
            id="teras-right-messages-heading"
            className="font-display text-[13.5px] font-bold tracking-[-0.01em] text-foreground"
          >
            Pesan Toko
          </h2>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => {
                setMsgSearchOpen((v) => !v);
                if (msgSearchOpen) setMsgSearch("");
              }}
              aria-label="Cari percakapan Chat Toko"
              aria-expanded={msgSearchOpen}
              className={cn(
                "ios-press grid size-7 place-items-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                msgSearchOpen || msgSearch
                  ? "bg-surface-selected text-primary"
                  : "text-muted-foreground hover:bg-surface hover:text-foreground",
              )}
            >
              <MetaSearchIcon active={msgSearchOpen} className="size-3.5" aria-hidden="true" />
            </button>
            <Link
              to="/dashboard/chat"
              aria-label="Buka semua percakapan Chat Toko"
              title="Buka Chat Toko"
              className="ios-press grid size-7 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <MetaComposeIcon className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {msgSearchOpen ? (
          <div className="px-3.5 pb-2">
            <div className="relative">
              <input
                type="search"
                autoFocus
                value={msgSearch}
                onChange={(e) => setMsgSearch(e.target.value)}
                placeholder="Cari toko atau pesan..."
                aria-label="Kata kunci percakapan Chat Toko"
                className="h-8 w-full rounded-lg border border-border bg-surface/65 px-2.5 pr-7 text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring/30"
              />
              {msgSearch ? (
                <button
                  type="button"
                  onClick={() => setMsgSearch("")}
                  aria-label="Hapus pencarian pesan"
                  className="absolute right-1 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:text-foreground"
                >
                  <MetaCloseIcon className="size-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <div
          role="tablist"
          aria-label="Filter pesan"
          className="flex items-center gap-4 border-b border-border/70 px-4 text-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={msgTab === "primary"}
            onClick={() => setMsgTab("primary")}
            className={cn(
              "relative pb-2 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              msgTab === "primary"
                ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-primary"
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
              "relative inline-flex items-center gap-1.5 pb-2 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              msgTab === "unread"
                ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span>Belum dibaca</span>
            {unreadThreadsCount > 0 ? (
              <span className="grid h-4 min-w-4 place-items-center rounded bg-primary/12 px-1 text-[10px] font-bold tabular-nums text-primary">
                {unreadThreadsCount}
              </span>
            ) : null}
          </button>
        </div>

        {filteredInquiries.length > 0 ? (
          <ul className="divide-y divide-border/55">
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
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-surface/65 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
                  >
                    <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full border border-border/75 bg-surface font-display text-xs font-bold text-foreground">
                      {safeLogo ? (
                        <img
                          src={optimizedMediaUrl(safeLogo, 96)}
                          alt=""
                          width={32}
                          height={32}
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
                      <span className="grid h-4 min-w-4 shrink-0 place-items-center rounded bg-primary px-1 text-[10px] font-bold tabular-nums text-primary-foreground">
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
            <MetaChatIcon
              className="mx-auto size-4 text-muted-foreground/70"
              aria-hidden="true"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              {msgTab === "unread"
                ? "Semua pesan sudah dibaca."
                : msgSearch.trim()
                  ? "Percakapan tidak ditemukan."
                  : "Belum ada obrolan toko aktif."}
            </p>
          </div>
        )}

        <div className="border-t border-border/65 px-4 py-2">
          <Link
            to="/dashboard/chat"
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span>Lihat semua pesan</span>
            <MetaChevronRightIcon className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Modul 3: Komunitas Terpadu (Saran Kreator + Hype + Starter Packs + Topik Aktif dalam 1 kartu bersih) */}
      <div className="divide-y divide-border/75 overflow-hidden rounded-2xl border border-border/80 bg-card">
        {suggestedCreators.length > 0 ? (
          <section aria-labelledby="teras-right-suggestions-heading" className="p-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h2
                id="teras-right-suggestions-heading"
                className="font-display text-[13.5px] font-bold tracking-[-0.01em] text-foreground"
              >
                Saran untuk Anda
              </h2>
              <span className="text-[11px] text-muted-foreground">Kreator &amp; toko</span>
            </div>
            <ul className="space-y-1">
              {suggestedCreators.slice(0, 4).map((creator) => {
                const subtitle = creator.verifiedStore?.name ?? creator.displayName;
                const isStore = Boolean(creator.verifiedStore);
                return (
                  <li
                    key={creator.id}
                    className="-mx-2 flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition-colors hover:bg-surface/75"
                  >
                    <Link
                      to="/u/$handle"
                      params={{ handle: creator.handle }}
                      className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <AuthorAvatar
                        authorId={creator.id}
                        displayName={creator.displayName}
                        avatarUrl={creator.avatarUrl}
                        size="sm"
                      />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <Link
                        to="/u/$handle"
                        params={{ handle: creator.handle }}
                        className="flex items-center gap-1 rounded-xs hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
                          <MetaSealCheckIcon
                            className="size-3.5 shrink-0 text-primary"
                            aria-label="Toko terverifikasi"
                          />
                        ) : null}
                      </Link>
                      <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                        {isStore ? (
                          <MetaStoreIcon className="size-3 shrink-0 text-muted-foreground/80" aria-hidden="true" />
                        ) : null}
                        <span className="truncate">{subtitle}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onFollowCreator(creator.id)}
                      aria-pressed={creator.isFollowedByMe}
                      className={cn(
                        "ios-press h-7 shrink-0 rounded-full px-2.5 text-[11.5px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        creator.isFollowedByMe
                          ? "border border-border bg-transparent text-muted-foreground hover:text-foreground"
                          : "bg-surface text-foreground hover:bg-foreground hover:text-background",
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

        <TerasWeeklyHypeSpotlight />
        <TerasStarterPacksPanel />

        {trendingTags.length > 0 ? (
          <section className="p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="font-display text-[13.5px] font-bold tracking-[-0.01em] text-foreground">
                Topik aktif
              </h2>
              {activeTag ? (
                <button
                  type="button"
                  onClick={() => onSelectTag(null)}
                  className="rounded-xs text-[11px] font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Reset
                </button>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {trendingTags.map((item) => {
                const active = activeTag === item.tag;
                return (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => onSelectTag(active ? null : item.tag)}
                    aria-pressed={active}
                    className={cn(
                      "ios-press inline-flex min-h-8 items-center gap-1 rounded-lg border px-2.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      active
                        ? "border-primary bg-primary text-primary-foreground font-semibold"
                        : "border-border/75 bg-surface/65 font-medium text-foreground/90 hover:bg-surface",
                    )}
                  >
                    <MetaHashIcon active={active} className="size-3 opacity-75" aria-hidden="true" />
                    <span>{item.tag}</span>
                    <span className="text-[10.5px] tabular-nums opacity-70">{item.count}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}
      </div>
    </aside>
  );
}
