import { useState, type KeyboardEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, BadgeCheck, Heart, ShoppingBag, Store, Users } from "lucide-react";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import { MarketplaceProductCard } from "@/components/home/catalog-cards";
import { FollowStoreButton } from "@/components/store/social-buttons";
import { OnlineDot, PresenceLabel } from "@/components/ebry/online-status";
import { SocialVerificationBadge } from "@/components/threads/social-verification-badge";
import { AuthorAvatar } from "@/components/threads/thread-card";
import { listMyFollowsAndLikes } from "@/lib/social.functions";
import { getSocialBootstrap } from "@/lib/social-threads.functions";
import { cn, optimizedMediaUrl } from "@/lib/utils";

type DisukaiTab = "all" | "creators" | "stores" | "products";

export const Route = createFileRoute("/_authenticated/dashboard/disukai")({
  head: () => ({
    meta: [
      { title: "Disukai & Diikuti | Ebrystore" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DisukaiPage,
});

function DisukaiPage() {
  const [tab, setTab] = useState<DisukaiTab>("all");
  const fetchList = useServerFn(listMyFollowsAndLikes);
  const fetchSocial = useServerFn(getSocialBootstrap);

  const { data, isPending, error } = useQuery({
    queryKey: ["my-follows-likes"],
    queryFn: () => fetchList(),
  });

  const socialQ = useQuery({
    queryKey: ["social-bootstrap"],
    queryFn: () => fetchSocial({}),
    staleTime: 60_000,
  });

  const creators = socialQ.data?.followedContacts ?? [];
  const stores = data?.stores ?? [];
  const products = data?.products ?? [];

  const tabs: Array<{ id: DisukaiTab; label: string; count: number }> = [
    { id: "all", label: "Semua", count: creators.length + stores.length + products.length },
    { id: "creators", label: "Kreator Teras", count: creators.length },
    { id: "stores", label: "Toko", count: stores.length },
    { id: "products", label: "Produk", count: products.length },
  ];

  function handleTabKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const idx = tabs.findIndex((t) => t.id === tab);
    if (idx < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setTab(tabs[next].id);
    const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    buttons[next]?.focus();
  }

  return (
    <div className="min-w-0 space-y-5">
      {/* Header SaaS selaras dengan Notifikasi & Beranda */}
      <header className="overflow-hidden rounded-2xl border border-border/80 bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-4 sm:px-5">
          <div className="min-w-0">
            <h1 className="font-display text-[19px] font-bold tracking-[-0.025em] text-foreground sm:text-[21px]">
              Disukai &amp; Diikuti
            </h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Kreator Teras, toko diikuti, dan produk digital favorit Anda dalam satu tempat.
            </p>
          </div>
          <Link
            to="/produk"
            className="ios-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-border/80 bg-surface/65 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ShoppingBag className="size-3.5 text-primary" aria-hidden="true" />
            <span>Jelajahi Katalog</span>
          </Link>
        </div>

        <div
          role="tablist"
          aria-label="Filter daftar disukai dan diikuti"
          onKeyDown={handleTabKeyDown}
          className="flex items-stretch gap-1 overflow-x-auto border-t border-border/75 px-3 sm:px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => setTab(t.id)}
                className={cn(
                  "ebry-saas-tab inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{t.label}</span>
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums",
                    active ? "bg-primary/12 text-primary" : "bg-surface text-muted-foreground",
                  )}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {isPending ? (
        <AdminLoading label="Memuat daftar..." />
      ) : error ? (
        <AdminError />
      ) : data.error ? (
        <AdminError message={data.error} />
      ) : (
        <div className="space-y-6">
          {/* 1. Kreator Teras yang diikuti */}
          {tab === "all" || tab === "creators" ? (
            <section aria-labelledby="kreator-diikuti" className="space-y-3">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <h2
                  id="kreator-diikuti"
                  className="inline-flex items-center gap-2 font-display text-[15px] font-bold tracking-[-0.015em] text-foreground"
                >
                  <Users className="size-4 text-primary" aria-hidden="true" />
                  <span>Kreator Teras diikuti</span>
                  <span className="text-xs font-medium tabular-nums text-muted-foreground">
                    ({creators.length})
                  </span>
                </h2>
                <Link
                  to="/dashboard"
                  className="text-xs font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Temukan di Teras
                </Link>
              </div>

              {creators.length === 0 ? (
                <div className="rounded-2xl border border-border/80 bg-card px-6 py-10 text-center">
                  <span className="mx-auto grid size-11 place-items-center rounded-xl border border-border bg-surface text-primary">
                    <Users className="size-5" aria-hidden="true" />
                  </span>
                  <p className="mt-3 font-display text-sm font-bold text-foreground">
                    Belum ada kreator Teras yang diikuti
                  </p>
                  <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
                    Ikuti kreator di Beranda Teras agar kiriman dan catatan 24 jam mereka tampil lebih
                    awal.
                  </p>
                  <Link
                    to="/dashboard"
                    className="ios-press mt-4 inline-flex min-h-10 items-center rounded-control bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92"
                  >
                    Buka Beranda Teras
                  </Link>
                </div>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {creators.map((c) => (
                    <li
                      key={c.id}
                      className="rounded-2xl border border-border/80 bg-card p-3.5 transition-colors hover:border-primary/35"
                    >
                      <Link
                        to="/u/$handle"
                        params={{ handle: c.handle }}
                        className="group flex items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <AuthorAvatar
                          authorId={c.id}
                          displayName={c.displayName}
                          avatarUrl={c.avatarUrl}
                          size="md"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <span className="truncate text-[13.5px] font-semibold text-foreground group-hover:underline">
                              {c.verifiedStore?.name ?? c.displayName}
                            </span>
                            {c.verificationTier && c.verificationTier !== "none" ? (
                              <SocialVerificationBadge
                                tier={c.verificationTier}
                                label={c.verificationLabel}
                                size="xs"
                              />
                            ) : c.verifiedStore ? (
                              <BadgeCheck
                                className="size-3.5 shrink-0 text-primary"
                                aria-hidden="true"
                              />
                            ) : null}
                          </div>
                          <p className="truncate text-xs text-muted-foreground">@{c.handle}</p>
                        </div>
                        <ArrowUpRight
                          className="size-4 shrink-0 text-muted-foreground/70 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          {/* 2. Toko diikuti */}
          {tab === "all" || tab === "stores" ? (
            <section aria-labelledby="toko-diikuti" className="space-y-3">
              <h2
                id="toko-diikuti"
                className="inline-flex items-center gap-2 px-0.5 font-display text-[15px] font-bold tracking-[-0.015em] text-foreground"
              >
                <Store className="size-4 text-primary" aria-hidden="true" />
                <span>Toko diikuti</span>
                <span className="text-xs font-medium tabular-nums text-muted-foreground">
                  ({stores.length})
                </span>
              </h2>
              {stores.length === 0 ? (
                <div className="rounded-2xl border border-border/80 bg-card px-6 py-10 text-center">
                  <span className="mx-auto grid size-11 place-items-center rounded-xl border border-border bg-surface text-primary">
                    <Store className="size-5" aria-hidden="true" />
                  </span>
                  <p className="mt-3 font-display text-sm font-bold text-foreground">
                    Belum ada toko yang diikuti
                  </p>
                  <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
                    Produk baru dari toko yang Anda ikuti akan dikabarkan langsung melalui notifikasi.
                  </p>
                  <Link
                    to="/produk"
                    className="ios-press mt-4 inline-flex min-h-10 items-center rounded-control bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92"
                  >
                    Cari produk &amp; toko
                  </Link>
                </div>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {stores.map((s) => (
                    <li
                      key={s.id}
                      className="flex items-center gap-3 rounded-2xl border border-border/80 bg-card p-3.5 transition-colors hover:border-primary/35"
                    >
                      <Link
                        to="/toko/$slug"
                        params={{ slug: s.slug }}
                        className="group flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <span className="relative shrink-0">
                          <span className="grid size-11 place-items-center overflow-hidden rounded-full border border-border/75 bg-surface font-display text-sm font-bold text-primary">
                            {s.logo_url ? (
                              <img
                                src={optimizedMediaUrl(s.logo_url, 96)}
                                alt=""
                                width={44}
                                height={44}
                                loading="lazy"
                                decoding="async"
                                className="size-full object-cover"
                              />
                            ) : (
                              <span aria-hidden="true">{s.name.charAt(0).toUpperCase()}</span>
                            )}
                          </span>
                          <OnlineDot presence={s.presence} className="bottom-0 right-0 size-3 sm:size-3" />
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1 truncate text-[13.5px] font-semibold text-foreground group-hover:underline">
                            <span className="truncate">{s.name}</span>
                            {s.is_platform ? (
                              <BadgeCheck
                                className="size-4 shrink-0 text-primary"
                                aria-label="Toko resmi"
                              />
                            ) : null}
                          </span>
                          <PresenceLabel presence={s.presence} className="flex" />
                        </span>
                      </Link>
                      <FollowStoreButton storeId={s.id} className="shrink-0 px-3" />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          {/* 3. Produk disukai */}
          {tab === "all" || tab === "products" ? (
            <section aria-labelledby="produk-disukai" className="space-y-3">
              <h2
                id="produk-disukai"
                className="inline-flex items-center gap-2 px-0.5 font-display text-[15px] font-bold tracking-[-0.015em] text-foreground"
              >
                <Heart className="size-4 text-primary" aria-hidden="true" />
                <span>Produk disukai</span>
                <span className="text-xs font-medium tabular-nums text-muted-foreground">
                  ({products.length})
                </span>
              </h2>
              {products.length === 0 ? (
                <div className="rounded-2xl border border-border/80 bg-card px-6 py-10 text-center">
                  <span className="mx-auto grid size-11 place-items-center rounded-xl border border-border bg-surface text-primary">
                    <Heart className="size-5" aria-hidden="true" />
                  </span>
                  <p className="mt-3 font-display text-sm font-bold text-foreground">
                    Belum ada produk yang disukai
                  </p>
                  <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
                    Tandai produk digital menarik agar mudah ditemukan kembali saat ingin membeli.
                  </p>
                  <Link
                    to="/produk"
                    className="ios-press mt-4 inline-flex min-h-10 items-center rounded-control bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92"
                  >
                    Ke katalog produk
                  </Link>
                </div>
              ) : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-3.5">
                  {products.map((p) => (
                    <MarketplaceProductCard key={p.id} item={p} />
                  ))}
                </div>
              )}
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
