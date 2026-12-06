import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import {
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  ReceiptText,
  Sparkles,
  Star,
  Store,
  X,
  ZoomIn,
} from "lucide-react";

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
  if (channel === "whatsapp") return <MessageCircle className="size-3.5 shrink-0 text-success" aria-hidden="true" />;
  if (channel === "chat_toko") return <Store className="size-3.5 shrink-0 text-primary" aria-hidden="true" />;
  if (channel === "qris") return <ReceiptText className="size-3.5 shrink-0 text-primary" aria-hidden="true" />;
  return <Star className="size-3.5 shrink-0 fill-aurora text-aurora" aria-hidden="true" />;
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
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border/85 bg-card transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-[var(--elev-2)] motion-reduce:transition-none"
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Perbesar bukti testimoni ${item.customerName} untuk ${item.productName}`}
        className="relative block aspect-[4/5] w-full overflow-hidden bg-surface text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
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

        {/* Scrim lembut bawah agar lencana Perbesar selalu kontras > 7:1 di screenshot terang maupun gelap */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/65 via-black/20 to-transparent"
        />

        {/* Lencana sumber bukti & pilihan */}
        <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border/75 bg-background/92 px-2.5 py-1 text-[11px] font-semibold text-foreground shadow-xs backdrop-blur-md">
            <ChannelIcon channel={item.channel} />
            <span>{TESTIMONIAL_CHANNEL_META[item.channel].label}</span>
          </span>
          {item.isFeatured ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-aurora px-2.5 py-1 text-[10.5px] font-bold text-aurora-foreground shadow-xs">
              <Sparkles className="size-3" aria-hidden="true" />
              Pilihan
            </span>
          ) : null}
        </div>

        {/* Petunjuk perbesar */}
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-between gap-2">
          <span className="truncate rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
            {TESTIMONIAL_CATEGORY_META[item.category].label}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-neutral-900 shadow-xs transition-transform group-hover:scale-105 motion-reduce:transition-none">
            <ZoomIn className="size-3.5" aria-hidden="true" />
            Perbesar
          </span>
        </div>
      </button>

      <div className="flex flex-1 flex-col justify-between gap-3 p-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-0.5" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  className={cn(
                    "size-3.5",
                    star <= item.rating ? "fill-aurora text-aurora" : "text-muted-foreground/30",
                  )}
                />
              ))}
            </span>
            <span className="sr-only">Penilaian {item.rating} dari 5</span>
            {formattedDate ? (
              <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                {formattedDate}
              </span>
            ) : null}
          </div>

          <p className="line-clamp-1 font-display text-sm font-semibold tracking-tight text-foreground">
            {item.productName}
          </p>

          {item.quote ? (
            <blockquote className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
              "{item.quote}"
            </blockquote>
          ) : null}
        </div>

        <div className="flex items-center gap-2.5 border-t border-border/70 pt-3">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-selected text-xs font-bold text-primary"
          >
            {initial}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1 text-xs font-semibold text-foreground">
              <span className="truncate">{item.customerName}</span>
              <BadgeCheck
                className="size-3.5 shrink-0 text-success"
                aria-label="Bukti terverifikasi"
              />
            </p>
            <p className="truncate text-[11px] text-muted-foreground">
              {item.customerRole || "Pelanggan Ebrystore"}
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}

/**
 * Lightbox native modal `<dialog>` sesuai Modern Web Guidance:
 * - Memakai `showModal()` bawaan browser untuk semantik modal, top-layer, dan Esc
 * - Fokus kembali otomatis ke tombol pemicu, dan light-dismiss saat klik di luar kotak
 * - `overscroll-behavior: contain` pada dialog:modal dan ::backdrop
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
      className="testimonial-lightbox m-auto max-h-[92dvh] w-[min(56rem,calc(100dvw-1.5rem))] overflow-hidden rounded-3xl border border-border/80 bg-card p-0 text-card-foreground shadow-2xl"
    >
      {activeItem && activeIndex !== null ? (
        <div className="grid max-h-[92dvh] grid-cols-1 overflow-y-auto md:grid-cols-[minmax(0,1.25fr)_minmax(17rem,0.75fr)]">
          {/* Area gambar penuh tanpa terpotong */}
          <div className="relative flex min-h-[260px] items-center justify-center bg-neutral-950 p-3 sm:p-5">
            <img
              src={activeItem.imageUrl}
              alt={`Bukti testimoni penuh ${activeItem.customerName} (${activeItem.productName})`}
              className="max-h-[72dvh] w-auto max-w-full rounded-xl object-contain"
            />
            {items.length > 1 ? (
              <span className="absolute bottom-3 left-3 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-white backdrop-blur-sm">
                {activeIndex + 1} / {items.length}
              </span>
            ) : null}
          </div>

          {/* Detail & navigasi bukti */}
          <div className="flex flex-col justify-between gap-5 p-5 sm:p-6">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-[11px] font-semibold text-foreground">
                    <ChannelIcon channel={activeItem.channel} />
                    {TESTIMONIAL_CHANNEL_META[activeItem.channel].label}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-border/80 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                    {TESTIMONIAL_CATEGORY_META[activeItem.category].label}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => dialogRef.current?.close()}
                  aria-label="Tutup pratinjau bukti testimoni"
                  className="ios-press grid size-10 shrink-0 place-items-center rounded-full border border-border/80 bg-surface text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>

              <div>
                <h1
                  id="proof-lightbox-title"
                  className="font-display text-lg font-bold leading-snug tracking-tight text-foreground"
                >
                  {activeItem.productName}
                </h1>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={cn(
                          "size-4",
                          star <= activeItem.rating
                            ? "fill-aurora text-aurora"
                            : "text-muted-foreground/30",
                        )}
                      />
                    ))}
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-foreground">
                    {activeItem.rating}.0 / 5
                  </span>
                  {activeItem.proofDate ? (
                    <span className="text-xs text-muted-foreground">
                      · {formatProofDateId(activeItem.proofDate)}
                    </span>
                  ) : null}
                </div>
              </div>

              {activeItem.quote ? (
                <blockquote className="rounded-2xl border border-border/75 bg-surface/65 p-3.5 text-sm leading-relaxed text-foreground">
                  "{activeItem.quote}"
                </blockquote>
              ) : null}

              <div className="flex items-center gap-3 rounded-2xl border border-border/70 bg-background p-3">
                <span
                  aria-hidden="true"
                  className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-selected font-display text-sm font-bold text-primary"
                >
                  {activeItem.customerName.trim()[0]?.toUpperCase() ?? "E"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <span className="truncate">{activeItem.customerName}</span>
                    <BadgeCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {activeItem.customerRole || "Pelanggan Terverifikasi Ebrystore"}
                  </p>
                </div>
              </div>
            </div>

            {items.length > 1 ? (
              <div className="grid grid-cols-2 gap-2 border-t border-border/75 pt-4">
                <button
                  type="button"
                  onClick={goPrev}
                  className="ios-press inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                  Sebelumnya
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  className="ios-press inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Berikutnya
                  <ChevronRight className="size-4" aria-hidden="true" />
                </button>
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
      direction > 0 ? "Menggeser ke bukti testimoni berikutnya." : "Menggeser ke bukti testimoni sebelumnya.",
    );
  }

  return (
    <section
      id="bukti-testimoni"
      aria-labelledby="bukti-testimoni-heading"
      aria-roledescription={useCarousel ? "carousel" : undefined}
      className="scroll-mt-20 rounded-3xl border border-border/80 bg-surface/55 p-4 sm:p-6 lg:p-8"
    >
      {/* Header editorial & kontrol kategori */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-success/25 bg-background px-3 py-1 text-xs font-semibold text-foreground shadow-xs">
            <BadgeCheck className="size-3.5 text-success" aria-hidden="true" />
            <span>Bukti Testimoni Resmi</span>
            <span aria-hidden="true" className="text-border">
              ·
            </span>
            <span className="inline-flex items-center gap-0.5 tabular-nums">
              <Star className="size-3 fill-aurora text-aurora" aria-hidden="true" />
              {avgRating}
            </span>
          </div>

          <h2
            id="bukti-testimoni-heading"
            className="mt-3 font-display text-[clamp(1.4rem,1.15rem+1vw,2rem)] font-bold leading-tight tracking-[-0.03em] text-foreground [text-wrap:balance]"
          >
            Bukti Testimoni Ebrystore
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground [text-wrap:pretty]">
            {allItems.length} tangkapan layar asli chat pelanggan dan bukti transaksi selesai. Ketuk
            kartu untuk melihat gambar penuh secara jelas.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 lg:justify-end">
          {availableCategories.length >= 2 ? (
            <div
              role="group"
              aria-label="Filter kategori bukti testimoni"
              className="flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                aria-pressed={category === "all"}
                onClick={() => setCategory("all")}
                className={cn(
                  "ios-press min-h-10 rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  category === "all"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "border border-border/80 bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                Semua ({allItems.length})
              </button>
              {availableCategories.map((cat) => {
                const selected = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setCategory(cat)}
                    className={cn(
                      "ios-press min-h-10 rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "border border-border/80 bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {TESTIMONIAL_CATEGORY_META[cat].shortLabel}
                  </button>
                );
              })}
            </div>
          ) : null}

          {useCarousel ? (
            <div className="hidden items-center gap-1.5 sm:flex">
              <button
                type="button"
                onClick={() => scrollCarousel(-1)}
                aria-label="Bukti testimoni sebelumnya"
                className="ios-press grid size-10 place-items-center rounded-full border border-border/85 bg-card text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => scrollCarousel(1)}
                aria-label="Bukti testimoni berikutnya"
                className="ios-press grid size-10 place-items-center rounded-full border border-border/85 bg-card text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Jalur kartu: carousel scroll-snap saat >= 4 item, grid rapi saat 1-3 item */}
      {useCarousel ? (
        <div
          ref={trackRef}
          tabIndex={0}
          role="group"
          aria-label="Daftar bukti testimoni Ebrystore"
          className="testimonial-proof-track -mx-1 mt-5 flex gap-4 overflow-x-auto px-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
            "mt-5 grid gap-4",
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
