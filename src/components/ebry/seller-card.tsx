import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { BadgeCheck, Store } from "@/components/icons/lucide-compat";

import { Button } from "@/components/ui/button";
import { OnlineDot, PresenceLabel } from "@/components/ebry/online-status";
import { useStorePresence } from "@/hooks/use-store-presence";
import type { StorePresence } from "@/lib/store-presence";
import { isRenderableImageUrl } from "@/lib/utils";

/** Tombol aksi profil penjual: ikon di atas label di HP, sebaris mulai sm. */
export const SELLER_ACTION =
  "h-auto min-h-11 w-full min-w-0 flex-col gap-0.5 px-1.5 py-1.5 text-xs sm:flex-row sm:gap-2 sm:px-3 sm:text-sm";

export type SellerCardStore = {
  id?: string;
  name: string;
  slug: string;
  is_platform: boolean;
  logo_url: string | null;
  created_at: string;
  presence?: StorePresence | null;
};

const monthYearFmt = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" });

export function joinedLabel(createdAt: string) {
  return monthYearFmt.format(new Date(createdAt));
}

export function ratingLabel(stats: { rating: number | null; reviews: number } | null | undefined) {
  return stats?.rating != null ? `${stats.rating.toFixed(1)} (${stats.reviews})` : "Belum ada";
}

/**
 * Strip profil "Dijual oleh" unboxed dengan batas hairline untuk halaman produk dan jasa.
 * Hanya statistik nyata; slot `chat` dan `thirdAction` diisi halaman pemakai.
 */
export function SellerCard({
  store,
  stats,
  chat,
  thirdAction,
  label = "Dijual oleh",
}: {
  store: SellerCardStore;
  stats: Array<{ label: string; value: string }>;
  chat: ReactNode;
  thirdAction: ReactNode;
  label?: string;
}) {
  const presence = useStorePresence(store.id, store.presence ?? null);
  return (
    <section
      aria-labelledby="penjual-judul"
      className="mt-10 border-y border-border/80 py-6 sm:py-7"
    >
      <h2 id="penjual-judul" className="sr-only">
        Penjual
      </h2>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:gap-10">
        <div className="flex min-w-0 items-center gap-4 lg:w-[440px] lg:shrink-0 lg:border-r lg:border-border/80 lg:pr-8">
          <div className="relative shrink-0">
            {isRenderableImageUrl(store.logo_url) ? (
              <img
                src={store.logo_url!}
                alt=""
                loading="lazy"
                className="size-16 rounded-full border border-border/80 bg-surface object-cover sm:size-[4.5rem]"
              />
            ) : (
              <span
                className="grid size-16 place-items-center rounded-full border border-border/80 bg-surface font-display text-2xl font-bold text-primary sm:size-[4.5rem]"
                aria-hidden="true"
              >
                {(store.name.trim()[0] ?? "?").toUpperCase()}
              </span>
            )}
            <OnlineDot presence={presence} />
            {store.is_platform ? (
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
                Official
              </span>
            ) : null}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            <p className="mt-0.5 flex min-w-0 items-center gap-1.5">
              <span className="truncate font-display text-base font-semibold tracking-tight text-foreground">
                {store.name}
              </span>
              {store.is_platform ? (
                <BadgeCheck className="size-4 shrink-0 text-primary" aria-label="Toko resmi" />
              ) : null}
            </p>
            <PresenceLabel presence={presence} className="mt-0.5" />
            <div className="mt-3 grid grid-cols-3 gap-2">
              {chat}
              <Button asChild variant="outline" className={SELLER_ACTION}>
                <Link to="/toko/$slug" params={{ slug: store.slug }}>
                  <Store className="size-4" aria-hidden="true" /> Kunjungi
                </Link>
              </Button>
              {thirdAction}
            </div>
          </div>
        </div>

        <dl className="grid min-w-0 flex-1 grid-cols-2 gap-x-8 gap-y-4 text-sm sm:grid-cols-3">
          {stats.map((s) => (
            <div key={s.label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{s.label}</dt>
              <dd className="mt-0.5 truncate font-semibold tabular-nums text-foreground">
                {s.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
