import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BadgeCheck,
  Check,
  Copy,
  Hash,
  Package,
  Plus,
  ReceiptText,
  Store,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { TopupPanel } from "@/components/ebry/topup-panel";
import { useSession } from "@/hooks/use-session";
import { formatRupiah } from "@/lib/format";
import { getCustomerSummary, getMyCredit } from "@/lib/orders.functions";
import type { SocialAuthor, SuggestedCreator, TrendingHashtag } from "@/lib/social-threads.shared";
import { AuthorAvatar } from "./thread-card";

/**
 * Panel kanan editorial untuk Teras (`xl+`):
 * - Satu kolom tenang ber-border tipis (tanpa blok hitam fintech atau triple-card melayang).
 * - Menampilkan saldo nyata, 2 baris aktivitas akun, daftar kreator disarankan, dan topik aktif.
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
    toast.success(`Link bio /u/${me.handle} disalin.`);
    window.setTimeout(() => setCopiedBio(false), 1800);
  }

  return (
    <aside
      aria-label="Ringkasan akun, saldo, dan komunitas"
      className="sticky top-[57px] hidden w-[296px] shrink-0 py-4 xl:block"
    >
      <div className="divide-y divide-border rounded-xl border border-border bg-card">
        {/* 1. Identitas & Saldo Ebrystore */}
        <section className="p-4">
          {me ? (
            <div className="mb-3.5 flex items-center gap-2.5">
              <Link to="/dashboard/profil" className="shrink-0">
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
                  className="flex items-center gap-1 text-sm font-bold leading-snug text-foreground hover:underline"
                >
                  <span className="truncate">{me.displayName}</span>
                  {me.verifiedStore ? (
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
                className="grid size-9 shrink-0 place-items-center rounded-control border border-border bg-surface text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {copiedBio ? (
                  <Check className="size-3.5 text-primary" aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          ) : null}

          {/* Saldo dalam surface terang konsisten dengan palet Ebrystore */}
          <div className="rounded-lg border border-border bg-surface p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Wallet className="size-3.5 text-primary" aria-hidden="true" />
                  <span>Saldo Ebrystore</span>
                </p>
                <p className="mt-1 truncate font-display text-lg font-bold tracking-tight tabular-nums text-foreground">
                  {formatRupiah(balance)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTopup((v) => !v)}
                aria-expanded={showTopup}
                className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-control bg-primary px-3 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>Top up</span>
              </button>
            </div>
          </div>

          {showTopup ? (
            <div className="mt-3 rounded-lg border border-border bg-background p-3">
              <TopupPanel
                onPaid={() => {
                  void queryClient.invalidateQueries({ queryKey: ["my-credit"] });
                  setShowTopup(false);
                }}
              />
            </div>
          ) : null}

          {/* Daftar ringkas 2 metrik nyata + akses toko */}
          <ul role="list" className="mt-3 divide-y divide-border/70 text-xs">
            <li>
              <Link
                to="/dashboard/pesanan"
                search={{ filter: awaiting > 0 ? "unpaid" : "all" }}
                className="flex min-h-10 items-center justify-between gap-2 rounded-md px-1 text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="inline-flex items-center gap-2 text-muted-foreground">
                  <ReceiptText className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{awaiting > 0 ? "Menunggu pembayaran" : "Pesanan berjalan"}</span>
                </span>
                <span className="font-semibold tabular-nums text-foreground">
                  {awaiting > 0 ? awaiting : activeOrders}
                </span>
              </Link>
            </li>
            <li>
              <Link
                to="/dashboard/produk-saya"
                className="flex min-h-10 items-center justify-between gap-2 rounded-md px-1 text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="inline-flex items-center gap-2 text-muted-foreground">
                  <Package className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Produk siap unduh</span>
                </span>
                <span className="font-semibold tabular-nums text-foreground">{entitlements}</span>
              </Link>
            </li>
            {me ? (
              <li>
                <Link
                  to="/seller"
                  className="flex min-h-10 items-center justify-between gap-2 rounded-md px-1 font-semibold text-primary transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="inline-flex items-center gap-2">
                    <Store className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{me.verifiedStore ? "Kelola toko saya" : "Buka toko seller"}</span>
                  </span>
                </Link>
              </li>
            ) : null}
          </ul>
        </section>

        {/* 2. Kreator & Toko Disarankan */}
        {suggestedCreators.length > 0 ? (
          <section className="p-4">
            <h2 className="text-xs font-bold text-foreground">Kreator &amp; toko</h2>
            <ul className="mt-3 space-y-2.5">
              {suggestedCreators.map((creator) => (
                <li key={creator.id} className="flex items-center gap-2.5">
                  <Link to="/u/$handle" params={{ handle: creator.handle }} className="shrink-0">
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
                      className="flex items-center gap-1 hover:underline"
                    >
                      <span className="truncate text-[13px] font-semibold text-foreground">
                        {creator.handle}
                      </span>
                      {creator.verifiedStore ? (
                        <BadgeCheck
                          className="size-3.5 shrink-0 text-primary"
                          aria-label="Toko terverifikasi"
                        />
                      ) : null}
                    </Link>
                    <p className="truncate text-[11.5px] text-muted-foreground">
                      {creator.verifiedStore?.name ?? creator.displayName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onFollowCreator(creator.id)}
                    className={
                      creator.isFollowedByMe
                        ? "min-h-8 shrink-0 rounded-control border border-border bg-card px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        : "min-h-8 shrink-0 rounded-control bg-primary px-2.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    }
                  >
                    {creator.isFollowedByMe ? "Mengikuti" : "Ikuti"}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* 3. Topik Aktif */}
        {trendingTags.length > 0 ? (
          <section className="p-4">
            <h2 className="text-xs font-bold text-foreground">Topik aktif</h2>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {trendingTags.map((item) => {
                const active = activeTag === item.tag;
                return (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => onSelectTag(active ? null : item.tag)}
                    aria-pressed={active}
                    className={
                      active
                        ? "inline-flex min-h-8 items-center gap-1 rounded-control bg-primary px-2.5 text-xs font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        : "inline-flex min-h-8 items-center gap-1 rounded-control border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    }
                  >
                    <Hash className="size-3 opacity-70" aria-hidden="true" />
                    <span>{item.tag}</span>
                    <span className="tabular-nums opacity-70">{item.count}</span>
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
