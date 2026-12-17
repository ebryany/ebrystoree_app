import { Link } from "@tanstack/react-router";

import { OnlineDot, PresenceLabel } from "@/components/ebry/online-status";
import { formatCategoryLabel } from "@/components/home/category-rail";
import { HomeButton } from "@/components/home/home-astryx";
import { ServiceChatButton } from "@/components/home/service-chat-button";
import { formatRupiah } from "@/lib/format";
import { serviceMediaUrl, type PublicMarketplaceService } from "@/lib/marketplace-service";
import { isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

function serviceMonogram(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return (words[0]?.slice(0, 2) || "JS").toUpperCase();
}

/**
 * Kartu jasa seller bergaya galeri Dark Precision:
 * - Foto cover 16:10 bersih tanpa kotak tempel tebal; tanpa foto memakai monogram tipografi tenang.
 * - Kategori dan metadata durasi/revisi/escrow tampil sebagai teks pendukung tenang,
 *   harga dalam tinta bersih, serta tombol sekunder Astryx agar fokus utama tetap tunggal.
 */
export function ServiceTile({
  item,
  priority = false,
}: {
  item: PublicMarketplaceService;
  priority?: boolean;
}) {
  const cover = item.media?.find((entry) => entry.kind === "image");
  const logo = isRenderableImageUrl(item.store.logo_url) ? item.store.logo_url : null;
  const presence = item.store.presence ?? null;
  const categoryLabel = formatCategoryLabel(item.category.name);
  const monogram = serviceMonogram(item.name);

  return (
    <article className="home-gallery-card group relative flex h-full min-w-0 flex-col overflow-hidden rounded-xl">
      <div className="home-gallery-media relative aspect-[16/10] overflow-hidden rounded-xl">
        {cover ? (
          <img
            src={optimizedMediaUrl(serviceMediaUrl(cover.path), 480)}
            alt=""
            width={480}
            height={300}
            fetchPriority={priority ? "high" : undefined}
            loading={priority ? "eager" : "lazy"}
            decoding="async"
            className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          />
        ) : (
          <span className="flex size-full flex-col items-center justify-center gap-2 px-4 text-center">
            <span
              aria-hidden="true"
              className="grid size-12 place-items-center rounded-2xl border border-[var(--home-border)] bg-[var(--home-surface)] font-display text-base font-bold tracking-[-0.03em] text-[var(--home-accent-text)]"
            >
              {monogram}
            </span>
            <span className="max-w-full truncate text-[11px] font-medium text-[var(--home-ink-muted)]">
              {categoryLabel || "Jasa seller"}
            </span>
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col px-0.5 pt-3.5">
        <p className="truncate text-[11.5px] font-medium text-[var(--home-ink-muted)]">
          {categoryLabel}
        </p>

        <h3 className="mt-1 line-clamp-2 text-sm font-semibold leading-snug tracking-[-0.01em] text-[var(--home-ink)] transition-colors group-hover:text-[var(--home-accent-text)]">
          <Link
            to="/jasa/$id"
            params={{ id: item.id }}
            title={item.name}
            className="rounded-sm after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {item.name}
          </Link>
        </h3>

        <p className="mt-2 font-display text-base font-bold tracking-[-0.02em] tabular-nums text-[var(--home-ink)]">
          {formatRupiah(item.price)}
        </p>

        {/* Metadata durasi, revisi, & escrow sebagai teks tenang (bukan tumpukan pil) */}
        <p className="mt-1.5 text-xs text-[var(--home-ink-muted)] tabular-nums">
          {item.agreement.durationDays} hari · {item.agreement.revisionLimit} revisi · Escrow
        </p>

        {/* Identitas toko dinaikkan di atas stretched-link */}
        <Link
          to="/toko/$slug"
          params={{ slug: item.store.slug }}
          className="relative z-10 mt-auto flex min-h-11 min-w-0 items-center gap-2.5 border-t border-[var(--home-border)] pt-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="relative shrink-0">
            {logo ? (
              <img
                src={optimizedMediaUrl(logo, 96)}
                alt=""
                width={28}
                height={28}
                loading="lazy"
                decoding="async"
                className="size-7 rounded-full object-cover ring-1 ring-[var(--home-border)]"
              />
            ) : (
              <span className="grid size-7 place-items-center rounded-full bg-[var(--home-surface-muted)] text-[11px] font-bold text-[var(--home-ink)]">
                {(item.store.name.trim()[0] ?? "?").toUpperCase()}
              </span>
            )}
            <OnlineDot
              presence={presence}
              className="-bottom-0.5 -right-0.5 size-2.5 sm:size-2.5"
            />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-xs font-semibold text-[var(--home-ink)] hover:underline">
              {item.store.name}
            </span>
            <PresenceLabel presence={presence} className="flex max-w-full text-[10.5px]" />
          </span>
        </Link>
      </div>

      <div className="relative z-10 flex items-center gap-2 px-0.5 pt-3">
        <ServiceChatButton
          serviceId={item.id}
          serviceName={item.name}
          storeName={item.store.name}
          iconOnly
          className="size-11 shrink-0 rounded-full border-[var(--home-border-strong)] bg-transparent px-0 text-[var(--home-ink)] shadow-none hover:bg-[var(--home-control-secondary)]"
        />
        <div className="min-w-0 flex-1">
          <HomeButton
            variant="secondary"
            size="md"
            width="100%"
            href={`/checkout/jasa/${item.id}`}
            label="Pesan jasa"
          />
        </div>
      </div>
    </article>
  );
}
