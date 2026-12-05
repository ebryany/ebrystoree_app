import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  BadgeCheck,
  Check,
  ChevronRight,
  Copy,
  Hash,
  Package,
  Plus,
  ReceiptText,
  Store,
  Wallet,
} from "lucide-react";

import { TopupPanel } from "@/components/ebry/topup-panel";
import { useSession } from "@/hooks/use-session";
import { formatRupiah } from "@/lib/format";
import { getCustomerSummary, getMyCredit } from "@/lib/orders.functions";
import type { SocialAuthor, SuggestedCreator, TrendingHashtag } from "@/lib/social-threads.shared";
import { cn } from "@/lib/utils";
import { AuthorAvatar } from "./thread-card";
import { pushSocialToast } from "./social-toast";
import { SocialVerificationBadge } from "./social-verification-badge";

/**
 * Panel kanan editorial untuk Teras Desktop (`xl+`):
 * - Tanpa card-in-card: pembatas hairline bersih di atas kanvas monokrom.
 * - Satu aksen finansial utama (`Top up` Ink-Teal), kontrol sosial monokrom tajam (`Ikuti`).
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
  const { user } = useSession();
  const [showTopup, setShowTopup] = useState(false);
  const [copiedBio, setCopiedBio] = useState(false);

  const fetchSummary = useServerFn(getCustomerSummary);
  const fetchCredit = useServerFn(getMyCredit);

  const { data: summary } = useQuery({
    queryKey: ["customer-summary"],
    queryFn: () => fetchSummary({}),
    staleTime: 60_000,
  });
  const { data: credit } = useQuery({
    queryKey: ["my-credit"],
    queryFn: () => fetchCredit({}),
    staleTime: 60_000,
  });

  const balance = credit?.balance ?? 0;
  const awaiting = summary?.awaitingPayment ?? 0;
  const activeOrders = summary?.activeOrders ?? 0;
  const entitlements = summary?.entitlements ?? 0;

  const sessionAvatar =
    (user?.user_metadata?.avatar_url as string | undefined) ||
    (user?.user_metadata?.picture as string | undefined) ||
    null;
  const resolvedAvatar = me?.avatarUrl || sessionAvatar;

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

  return (
    <aside
      aria-label="Ringkasan akun, saldo, dan komunitas"
      className="sticky top-[80px] hidden w-[320px] shrink-0 space-y-4 pb-8 xl:block"
    >
      {/* 1. Panel Akun & Saldo Ebrystore: satu bidang hairline tanpa nested box */}
      <section className="overflow-hidden rounded-2xl border border-border/60 bg-white dark:bg-[#0a0a0a]">
        {me ? (
          <div className="flex items-center gap-3 px-4 py-3.5">
            <Link
              to="/dashboard/profil"
              className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <AuthorAvatar
                authorId={me.id}
                displayName={me.displayName}
                avatarUrl={resolvedAvatar}
                size="md"
              />
            </Link>
            <div className="min-w-0 flex-1">
              <Link
                to="/dashboard/profil"
                className="flex items-center gap-1 text-[14px] font-semibold leading-snug tracking-[-0.01em] text-foreground hover:underline"
              >
                <span className="truncate">{me.displayName}</span>
                <SocialVerificationBadge
                  tier={me.verificationTier}
                  label={me.verificationLabel}
                  size="sm"
                />
                {me.verifiedStore && (!me.verificationTier || me.verificationTier === "none") ? (
                  <BadgeCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
                ) : null}
              </Link>
              <p className="truncate text-xs text-muted-foreground">@{me.handle}</p>
            </div>
            <button
              type="button"
              onClick={handleCopyBio}
              title={`Salin tautan /u/${me.handle}`}
              aria-label={`Salin tautan profil /u/${me.handle}`}
              className="ios-press grid size-8 shrink-0 place-items-center rounded-lg border border-border/65 text-muted-foreground transition-colors hover:bg-foreground/[0.045] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {copiedBio ? (
                <Check className="size-3.5 text-primary" aria-hidden="true" />
              ) : (
                <Copy className="size-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        ) : null}

        {/* Saldo Ebrystore: hierarki nominal tegas + satu tombol Top up Ink-Teal */}
        <div className="border-t border-border/50 px-4 py-3.5">
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground">
                <Wallet className="size-3.5 text-primary" aria-hidden="true" />
                <span>Saldo Ebrystore</span>
              </p>
              <p className="mt-1 truncate font-display text-[22px] font-bold leading-none tracking-[-0.025em] tabular-nums text-foreground">
                {formatRupiah(balance)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowTopup((v) => !v)}
              aria-expanded={showTopup}
              className="ios-press inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{showTopup ? "Tutup" : "Top up"}</span>
            </button>
          </div>

          {showTopup ? (
            <div className="mt-3.5 border-t border-border/55 pt-3.5">
              <TopupPanel
                onPaid={() => {
                  void queryClient.invalidateQueries({ queryKey: ["my-credit"] });
                  setShowTopup(false);
                }}
              />
            </div>
          ) : null}
        </div>

        {/* Dua metrik akun sejajar dengan hairline vertikal */}
        <div className="grid grid-cols-2 divide-x divide-border/50 border-t border-border/50">
          <Link
            to="/dashboard/pesanan"
            search={{ filter: awaiting > 0 ? "unpaid" : "all" }}
            className="group flex flex-col gap-0.5 px-4 py-3 transition-colors hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-white/[0.03]"
          >
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
              <ReceiptText className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{awaiting > 0 ? "Menunggu bayar" : "Pesanan aktif"}</span>
            </span>
            <span className="flex items-center justify-between pt-0.5">
              <span
                className={cn(
                  "font-display text-[17px] font-bold tabular-nums",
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
            className="group flex flex-col gap-0.5 px-4 py-3 transition-colors hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-white/[0.03]"
          >
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
              <Package className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">Produk siap</span>
            </span>
            <span className="flex items-center justify-between pt-0.5">
              <span className="font-display text-[17px] font-bold tabular-nums text-foreground">
                {entitlements}
              </span>
              <ChevronRight
                className="size-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </span>
          </Link>
        </div>

        {/* Tautan operasional seller bersih */}
        {me ? (
          <Link
            to="/seller"
            className="group flex min-h-11 items-center justify-between gap-2 border-t border-border/50 px-4 text-xs font-semibold text-foreground transition-colors hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-white/[0.03]"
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

      {/* 2. Panel Kreator & Toko: daftar editorial bersih dengan tombol Ikuti monokrom */}
      {suggestedCreators.length > 0 ? (
        <section className="overflow-hidden rounded-2xl border border-border/60 bg-white dark:bg-[#0a0a0a]">
          <div className="flex items-center justify-between border-b border-border/50 px-4 py-3">
            <h2 className="font-display text-[13px] font-semibold tracking-[-0.01em] text-foreground">
              Kreator &amp; toko
            </h2>
            <span className="text-[11px] font-medium text-muted-foreground">Saran untuk Anda</span>
          </div>
          <ul className="divide-y divide-border/45">
            {suggestedCreators.map((creator) => {
              const subtitle = creator.verifiedStore?.name ?? creator.displayName;
              const isStore = Boolean(creator.verifiedStore);
              return (
                <li
                  key={creator.id}
                  className="flex items-center gap-2.5 px-4 py-3 transition-colors hover:bg-foreground/[0.025] dark:hover:bg-white/[0.025]"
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
                      className="flex items-center gap-1 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
                    >
                      <span className="truncate text-[13.5px] font-semibold leading-tight text-foreground">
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
                    <p className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-muted-foreground">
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
                      "ios-press h-8 shrink-0 rounded-lg px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      creator.isFollowedByMe
                        ? "border border-border/80 bg-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                        : "bg-foreground text-background hover:opacity-90",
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

      {/* 3. Panel Topik Aktif: daftar editorial bersih, bukan tag-cloud pil */}
      {trendingTags.length > 0 ? (
        <section className="overflow-hidden rounded-2xl border border-border/60 bg-white dark:bg-[#0a0a0a]">
          <div className="flex items-center justify-between border-b border-border/50 px-4 py-3">
            <h2 className="font-display text-[13px] font-semibold tracking-[-0.01em] text-foreground">
              Topik aktif
            </h2>
            {activeTag ? (
              <button
                type="button"
                onClick={() => onSelectTag(null)}
                className="text-[11px] font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
              >
                Reset
              </button>
            ) : null}
          </div>
          <ul className="divide-y divide-border/40">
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
                        ? "bg-foreground/[0.06] font-semibold text-foreground dark:bg-white/[0.08]"
                        : "text-foreground/90 hover:bg-foreground/[0.03] dark:hover:bg-white/[0.03]",
                    )}
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <Hash
                        className={cn("size-3.5 shrink-0", active ? "text-primary" : "text-muted-foreground/75")}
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
