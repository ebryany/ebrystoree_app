import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { Badge } from "@astryxdesign/core/Badge";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import {
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  ReceiptText,
  Star,
  Store,
  X,
  ZoomIn,
} from "@/components/icons/lucide-compat";

import { HomeButton } from "@/components/home/home-astryx";
import {
  formatProofDateId,
  TESTIMONIAL_CATEGORY_META,
  TESTIMONIAL_CHANNEL_META,
  type PublicTestimonialProof,
  type TestimonialCategory,
  type TestimonialChannel,
} from "@/lib/testimonial-proofs";
import { listPublicTestimonialProofs } from "@/lib/testimonial-proofs.functions";
import { cn, optimizedMediaUrl } from "@/lib/utils";

export const homeTestimonialProofsQuery = queryOptions({
  queryKey: ["home-testimonial-proofs"],
  queryFn: () => listPublicTestimonialProofs(),
  staleTime: 60_000,
});

function ChannelIcon({ channel }: { channel: TestimonialChannel }) {
  if (channel === "whatsapp") {
    return <MessageCircle className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
  }
  if (channel === "chat_toko") {
    return <Store className="size-3.5 shrink-0 text-[var(--home-accent-text)]" aria-hidden="true" />;
  }
  if (channel === "qris") {
    return <ReceiptText className="size-3.5 shrink-0 text-[var(--home-accent-text)]" aria-hidden="true" />;
  }
  return <Star className="size-3.5 shrink-0 fill-amber-500 text-amber-500" aria-hidden="true" />;
}

function ProofCard({
  item,
  position,
  total,
  onOpen,
}: {
  item: PublicTestimonialProof;
  position: number;
  total: number;
  onOpen: () => void;
}) {
  const initial = item.customerName.trim()[0]?.toUpperCase() ?? "E";
  const formattedDate = formatProofDateId(item.proofDate);

  return (
    <article
      role="group"
      aria-roledescription="slide"
      aria-label={`${position} dari ${total}: Bukti testimoni ${item.customerName}`}
      className="home-gallery-card group flex h-full flex-col overflow-hidden rounded-xl"
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Perbesar bukti testimoni ${item.customerName} untuk ${item.productName}`}
        className="home-gallery-media relative block aspect-[4/5] w-full overflow-hidden rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <img
          src={optimizedMediaUrl(item.imageUrl, 640)}
          alt={`Bukti testimoni ${item.customerName} (${item.productName})`}
          loading="lazy"
          decoding="async"
          width={480}
          height={600}
          className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none"
        />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/65 via-black/15 to-transparent"
        />

        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-between gap-2">
          <span className="truncate rounded-md bg-black/75 px-2 py-1 text-[11px] font-medium text-white">
            {TESTIMONIAL_CHANNEL_META[item.channel].label}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--home-surface)]/95 px-2 py-1 text-[11px] font-semibold text-[var(--home-ink)]">
            <ZoomIn className="size-3.5" aria-hidden="true" />
            Perbesar
          </span>
        </div>
      </button>

      <div className="flex flex-1 flex-col justify-between gap-3 px-0.5 pt-3.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--home-ink-muted)]">
            <span className="inline-flex items-center gap-1 font-medium text-[var(--home-ink)]">
              <Star className="size-3.5 fill-amber-500 text-amber-500" aria-hidden="true" />
              <span className="tabular-nums">{item.rating}.0</span>
              <span className="sr-only">dari 5</span>
            </span>
            {formattedDate ? <span className="tabular-nums">{formattedDate}</span> : null}
          </div>

          <p className="line-clamp-1 font-display text-sm font-semibold tracking-[-0.01em] text-[var(--home-ink)]">
            {item.productName}
          </p>

          {item.quote ? (
            <blockquote className="line-clamp-2 text-xs leading-relaxed text-[var(--home-ink-muted)]">
              "{item.quote}"
            </blockquote>
          ) : null}
        </div>

        <div className="flex items-center gap-2.5 border-t border-[var(--home-border)] pt-3">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--home-surface-muted)] text-xs font-bold text-[var(--home-ink)]"
          >
            {initial}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1 text-xs font-semibold text-[var(--home-ink)]">
              <span className="truncate">{item.customerName}</span>
              <BadgeCheck
                className="size-3.5 shrink-0 text-[var(--home-accent-text)]"
                aria-label="Bukti terverifikasi"
              />
            </p>
            <p className="truncate text-[11px] text-[var(--home-ink-muted)]">
              {item.customerRole || TESTIMONIAL_CATEGORY_META[item.category].label}
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}

/**
 * Lightbox native modal `<dialog>` sesuai Modern Web Guidance:
 * - Memakai `showModal()` bawaan browser untuk top-layer, focus trap, dan Esc.
 */
function ProofLightboxDialog({
  items,
  activeIndex,
  onSelectIndex,
  onClose,
}: {
  items: PublicTestimonialProof[];
  activeIndex: number | null;
  onSelectIndex: (next: number) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);

  const isOpen = activeIndex !== null && items[activeIndex] !== undefined;
  const activeItem = isOpen ? items[activeIndex] : null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  const goPrev = useCallback(() => {
    if (activeIndex === null || items.length < 2) return;
    onSelectIndex((activeIndex - 1 + items.length) % items.length);
  }, [activeIndex, items.length, onSelectIndex]);

  const goNext = useCallback(() => {
    if (activeIndex === null || items.length < 2) return;
    onSelectIndex((activeIndex + 1) % items.length);
  }, [activeIndex, items.length, onSelectIndex]);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, goPrev, goNext]);

  function isPointerOutside(event: React.PointerEvent<HTMLDialogElement>) {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="proof-lightbox-title"
      onClose={onClose}
      onPointerDown={(e) => {
        pressedOutsideRef.current = isPointerOutside(e);
      }}
      onPointerUp={(e) => {
        if (pressedOutsideRef.current && isPointerOutside(e)) {
          dialogRef.current?.close();
        }
        pressedOutsideRef.current = false;
      }}
      className="testimonial-lightbox m-auto max-h-[92dvh] w-[min(56rem,calc(100dvw-1.5rem))] overflow-hidden rounded-2xl border border-[var(--home-border-strong)] bg-[var(--home-surface)] p-0 text-[var(--home-ink)] shadow-[0_18px_48px_rgba(10,10,11,0.16)]"
    >
      {activeItem && activeIndex !== null ? (
        <div className="grid max-h-[92dvh] grid-cols-1 overflow-y-auto md:grid-cols-[minmax(0,1.25fr)_minmax(17rem,0.75fr)]">
          <div className="relative flex min-h-[260px] items-center justify-center bg-neutral-950 p-3 sm:p-5">
            <img
              src={activeItem.imageUrl}
              alt={`Bukti testimoni penuh ${activeItem.customerName} (${activeItem.productName})`}
              className="max-h-[72dvh] w-auto max-w-full rounded-xl object-contain"
            />
            {items.length > 1 ? (
              <span className="absolute bottom-3 left-3 rounded-md bg-black/75 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-white">
                {activeIndex + 1} / {items.length}
              </span>
            ) : null}
          </div>

          <div className="flex flex-col justify-between gap-5 p-5 sm:p-6">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant="neutral"
                    icon={<ChannelIcon channel={activeItem.channel} />}
                    label={TESTIMONIAL_CHANNEL_META[activeItem.channel].label}
                  />
                  <Badge
                    variant="teal"
                    label={TESTIMONIAL_CATEGORY_META[activeItem.category].label}
                  />
                </div>
                <IconButton
                  variant="ghost"
                  size="sm"
                  label="Tutup pratinjau bukti testimoni"
                  icon={<X className="size-4" aria-hidden="true" />}
                  onClick={() => dialogRef.current?.close()}
                />
              </div>

              <div>
                <h2
                  id="proof-lightbox-title"
                  className="font-display text-lg font-bold leading-snug tracking-tight text-[var(--home-ink)]"
                >
                  {activeItem.productName}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--home-ink-muted)]">
                  <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-[var(--home-ink)]">
                    <Star className="size-3.5 fill-amber-500 text-amber-500" aria-hidden="true" />
                    {activeItem.rating}.0 / 5
                  </span>
                  {activeItem.proofDate ? (
                    <span>· {formatProofDateId(activeItem.proofDate)}</span>
                  ) : null}
                </div>
              </div>

              {activeItem.quote ? (
                <blockquote className="rounded-xl border border-[var(--home-border)] bg-[var(--home-bg-subtle)] p-3.5 text-sm leading-relaxed text-[var(--home-ink)]">
                  "{activeItem.quote}"
                </blockquote>
              ) : null}

              <div className="flex items-center gap-3 border-t border-[var(--home-border)] pt-4">
                <span
                  aria-hidden="true"
                  className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--home-accent-soft)] font-display text-sm font-bold text-[var(--home-accent-text)]"
                >
                  {activeItem.customerName.trim()[0]?.toUpperCase() ?? "E"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--home-ink)]">
                    <span className="truncate">{activeItem.customerName}</span>
                    <BadgeCheck
                      className="size-4 shrink-0 text-[var(--home-accent-text)]"
                      aria-hidden="true"
                    />
                  </p>
                  <p className="truncate text-xs text-[var(--home-ink-muted)]">
                    {activeItem.customerRole || "Pelanggan Terverifikasi Ebrystore"}
                  </p>
                </div>
              </div>
            </div>

            {items.length > 1 ? (
              <div className="grid grid-cols-2 gap-2 border-t border-[var(--home-border)] pt-4">
                <HomeButton
                  variant="secondary"
                  size="md"
                  width="100%"
                  label="Sebelumnya"
                  icon={<ChevronLeft className="size-4" aria-hidden="true" />}
                  onClick={goPrev}
                />
                <HomeButton
                  variant="primary"
                  size="md"
                  width="100%"
                  label="Berikutnya"
                  endContent={<ChevronRight className="size-4" aria-hidden="true" />}
                  onClick={goNext}
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

export function TestimonialProofSection() {
  const { data } = useQuery(homeTestimonialProofsQuery);
  const allItems = useMemo(() => data?.items ?? [], [data?.items]);

  const [category, setCategory] = useState<"all" | TestimonialCategory>("all");
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const trackRef = useRef<HTMLDivElement>(null);

  const availableCategories = useMemo(() => {
    const present = new Set(allItems.map((item) => item.category));
    return (Object.keys(TESTIMONIAL_CATEGORY_META) as TestimonialCategory[]).filter((k) =>
      present.has(k),
    );
  }, [allItems]);

  const visibleItems = useMemo(() => {
    if (category === "all") return allItems;
    return allItems.filter((item) => item.category === category);
  }, [allItems, category]);

  const avgRating = useMemo(() => {
    if (!allItems.length) return "5.0";
    const sum = allItems.reduce((acc, item) => acc + item.rating, 0);
    return (sum / allItems.length).toFixed(1);
  }, [allItems]);

  if (allItems.length === 0) return null;

  const useCarousel = visibleItems.length >= 4;

  function scrollCarousel(direction: -1 | 1) {
    const track = trackRef.current;
    if (!track) return;
    const firstCard = track.firstElementChild as HTMLElement | null;
    const step = firstCard ? firstCard.offsetWidth + 16 : Math.max(280, track.clientWidth * 0.8);
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.scrollBy({
      left: direction * step,
      behavior: reduced ? "auto" : "smooth",
    });
    setStatusMessage(
      direction > 0
        ? "Menggeser ke bukti testimoni berikutnya."
        : "Menggeser ke bukti testimoni sebelumnya.",
    );
  }

  return (
    <section
      id="bukti-testimoni"
      aria-labelledby="bukti-testimoni-heading"
      aria-roledescription={useCarousel ? "carousel" : undefined}
      className="scroll-mt-20 space-y-6"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="bukti-testimoni-heading"
              className="hp-heading text-[clamp(1.6rem,1.2rem+1.4vw,2.25rem)]"
            >
              Bukti Testimoni Ebrystore
            </h2>
            <span className="inline-flex items-center gap-1 text-sm font-semibold tabular-nums text-[var(--home-ink)]">
              <Star className="size-3.5 fill-amber-500 text-amber-500" aria-hidden="true" />
              <span>{avgRating}</span>
            </span>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--home-ink-muted)] [text-wrap:pretty]">
            {allItems.length} tangkapan layar asli chat pelanggan dan bukti transaksi selesai. Ketuk
            gambar untuk melihat detail penuh.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {availableCategories.length >= 2 ? (
            <SegmentedControl
              label="Filter kategori bukti testimoni"
              size="sm"
              value={category}
              onChange={(val) => setCategory(val as "all" | TestimonialCategory)}
            >
              <SegmentedControlItem value="all" label={`Semua (${allItems.length})`} />
              {availableCategories.map((cat) => (
                <SegmentedControlItem
                  key={cat}
                  value={cat}
                  label={TESTIMONIAL_CATEGORY_META[cat].shortLabel}
                />
              ))}
            </SegmentedControl>
          ) : null}

          {useCarousel ? (
            <div className="hidden items-center gap-1.5 sm:flex">
              <IconButton
                variant="secondary"
                size="sm"
                label="Bukti testimoni sebelumnya"
                icon={<ChevronLeft className="size-4" aria-hidden="true" />}
                onClick={() => scrollCarousel(-1)}
              />
              <IconButton
                variant="secondary"
                size="sm"
                label="Bukti testimoni berikutnya"
                icon={<ChevronRight className="size-4" aria-hidden="true" />}
                onClick={() => scrollCarousel(1)}
              />
            </div>
          ) : null}
        </div>
      </div>

      {useCarousel ? (
        <div
          ref={trackRef}
          tabIndex={0}
          role="group"
          aria-label="Daftar bukti testimoni Ebrystore"
          className="testimonial-proof-track -mx-1 flex gap-4 overflow-x-auto px-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {visibleItems.map((item, idx) => (
            <div
              key={item.id}
              className="w-[82%] shrink-0 snap-start sm:w-[46%] lg:w-[31.5%] xl:w-[23.8%]"
            >
              <ProofCard
                item={item}
                position={idx + 1}
                total={visibleItems.length}
                onOpen={() => setLightboxIdx(idx)}
              />
            </div>
          ))}
        </div>
      ) : (
        <div
          className={cn(
            "grid gap-4",
            visibleItems.length === 1
              ? "mx-auto max-w-sm grid-cols-1"
              : visibleItems.length === 2
                ? "grid-cols-1 sm:grid-cols-2 lg:mx-auto lg:max-w-3xl"
                : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
          )}
        >
          {visibleItems.map((item, idx) => (
            <ProofCard
              key={item.id}
              item={item}
              position={idx + 1}
              total={visibleItems.length}
              onOpen={() => setLightboxIdx(idx)}
            />
          ))}
        </div>
      )}

      <p className="sr-only" role="status" aria-live="polite">
        {statusMessage}
      </p>

      <ProofLightboxDialog
        items={visibleItems}
        activeIndex={lightboxIdx}
        onSelectIndex={(next) => setLightboxIdx(next)}
        onClose={() => setLightboxIdx(null)}
      />
    </section>
  );
}
