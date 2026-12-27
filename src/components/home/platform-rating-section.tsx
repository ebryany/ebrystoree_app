import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import {
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronUp,
  MessageSquarePlus,
  Star,
  X,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { HomeButton } from "@/components/home/home-astryx";
import { onceRevealTransition, useOnceReveal } from "@/components/home/motion-primitives";
import { motion } from "motion/react";
import { useSession } from "@/hooks/use-session";
import {
  computePlatformRatingSummary,
  formatRelativeTimeId,
  PLATFORM_RATING_LABELS,
  PLATFORM_RATING_TAG_KEYS,
  PLATFORM_RATING_TAG_META,
  type PlatformRatingTagKey,
  type PublicPlatformRating,
  type PublicPlatformRatingsPayload,
} from "@/lib/community-proof";
import {
  getPublicPlatformRatings,
  submitPublicPlatformRating,
} from "@/lib/community-proof.functions";
import { cn } from "@/lib/utils";

export const homePlatformRatingsQuery = queryOptions({
  queryKey: ["home-platform-ratings"],
  queryFn: () => getPublicPlatformRatings(),
  staleTime: 30_000,
});

type FilterMode = "all" | "verified" | "five";

function RatingMeter({
  value,
  labelId,
  size = "default",
  className,
}: {
  value: number;
  labelId: string;
  size?: "sm" | "default" | "lg";
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(5, Number.isFinite(value) ? value : 0));
  const formatted = clamped.toFixed(1);
  return (
    <meter
      min={0}
      max={5}
      value={clamped}
      aria-labelledby={labelId}
      aria-valuetext={`${formatted} dari 5 bintang`}
      style={
        {
          "--min": 0,
          "--max": 5,
          "--control-value": clamped,
        } as CSSProperties
      }
      className={cn(
        "ebry-rating",
        size === "sm" && "ebry-rating-sm",
        size === "lg" && "ebry-rating-lg",
        className,
      )}
    >
      {formatted} dari 5 bintang
    </meter>
  );
}

function PlatformRatingCard({ item }: { item: PublicPlatformRating }) {
  const labelId = useId();
  const initial = item.reviewerName.trim().charAt(0).toUpperCase() || "E";
  const timeLabel = formatRelativeTimeId(item.updatedAt || item.createdAt);

  return (
    <Card padding={5} height="100%">
      <article className="flex h-full flex-col justify-between gap-3.5">
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--home-surface-muted)] font-display text-xs font-bold text-[var(--home-ink)]"
              >
                {initial}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate text-sm font-semibold text-[var(--home-ink)]">
                    {item.reviewerName}
                  </p>
                  {item.isVerifiedBuyer ? (
                    <Badge
                      variant="teal"
                      label="Terverifikasi"
                      icon={<BadgeCheck className="size-3" aria-hidden="true" />}
                    />
                  ) : null}
                </div>
                <p className="truncate text-xs text-[var(--home-ink-muted)]">
                  {item.reviewerRole ||
                    (item.isVerifiedBuyer ? "Pembeli Ebrystore" : "Pengguna Ebrystore")}
                </p>
              </div>
            </div>

            <span className="shrink-0 text-[11px] font-medium tabular-nums text-[var(--home-ink-muted)]">
              {timeLabel}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span id={labelId} className="sr-only">
              Penilaian {item.reviewerName}: {item.rating} dari 5 bintang
            </span>
            <RatingMeter value={item.rating} labelId={labelId} size="sm" />
            <span className="text-xs font-semibold tabular-nums text-[var(--home-ink)]">
              {item.rating}.0
            </span>
          </div>

          {item.comment ? (
            <blockquote className="text-sm leading-relaxed text-[var(--home-ink)]/90 [text-wrap:pretty]">
              "{item.comment}"
            </blockquote>
          ) : (
            <p className="text-xs italic text-[var(--home-ink-muted)]">
              Memberikan rating {item.rating} bintang untuk Ebrystore.
            </p>
          )}
        </div>

        {item.tags.length > 0 ? (
          <p className="border-t border-[var(--home-border)] pt-3 text-xs font-medium text-[var(--home-ink-muted)]">
            {item.tags.map((tag) => PLATFORM_RATING_TAG_META[tag].label).join(" · ")}
          </p>
        ) : null}
      </article>
    </Card>
  );
}

function PlatformRatingModal({
  open,
  onClose,
  existingRating,
  defaultName,
  isAuthenticated,
  onSubmitted,
}: {
  open: boolean;
  onClose: () => void;
  existingRating: PublicPlatformRating | null;
  defaultName: string;
  isAuthenticated: boolean;
  onSubmitted: (saved: PublicPlatformRating, updated: boolean) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const rangeRef = useRef<HTMLInputElement>(null);
  const pressedOutsideRef = useRef(false);

  const titleId = useId();
  const ratingInputId = useId();
  const nameInputId = useId();
  const roleInputId = useId();
  const commentInputId = useId();

  const submitFn = useServerFn(submitPublicPlatformRating);

  const [rating, setRating] = useState<number>(existingRating?.rating ?? 5);
  const [reviewerName, setReviewerName] = useState(existingRating?.reviewerName ?? defaultName);
  const [reviewerRole, setReviewerRole] = useState(existingRating?.reviewerRole ?? "");
  const [comment, setComment] = useState(existingRating?.comment ?? "");
  const [selectedTags, setSelectedTags] = useState<PlatformRatingTagKey[]>(
    existingRating?.tags ?? [],
  );
  const [website, setWebsite] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRating(existingRating?.rating ?? 5);
    setReviewerName(existingRating?.reviewerName ?? defaultName);
    setReviewerRole(existingRating?.reviewerRole ?? "");
    setComment(existingRating?.comment ?? "");
    setSelectedTags(existingRating?.tags ?? []);
    setWebsite("");
    setFormError(null);
  }, [defaultName, existingRating, open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const clearPreview = () => {
      rangeRef.current?.style.removeProperty("--pointer-x");
    };
    window.addEventListener("blur", clearPreview);
    return () => window.removeEventListener("blur", clearPreview);
  }, [open]);

  const mutation = useMutation({
    mutationFn: () =>
      submitFn({
        data: {
          rating,
          reviewerName: reviewerName.trim(),
          reviewerRole: reviewerRole.trim() || undefined,
          comment: comment.trim() || undefined,
          tags: selectedTags,
          website: website || undefined,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        setFormError(res.error ?? "Penilaian gagal disimpan. Coba lagi.");
        return;
      }
      if (res.item) {
        onSubmitted(res.item, res.updated);
      }
      toast.success(
        res.updated
          ? "Rating Ebrystore milikmu berhasil diperbarui."
          : "Terima kasih, rating Ebrystore kamu sudah tampil di beranda.",
      );
      dialogRef.current?.close();
    },
    onError: () => {
      setFormError("Penilaian gagal dikirim. Periksa koneksi lalu coba lagi.");
    },
  });

  function isPointerOutside(event: ReactPointerEvent<HTMLDialogElement>) {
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

  function handleRangePointerMove(event: ReactPointerEvent<HTMLInputElement>) {
    const el = rangeRef.current;
    if (!el || event.pointerType === "touch" || el.disabled) return;
    const { left, right, width } = el.getBoundingClientRect();
    if (width <= 0) return;
    const x =
      getComputedStyle(el).direction === "rtl" ? right - event.clientX : event.clientX - left;
    el.style.setProperty("--pointer-x", String(Math.min(1, Math.max(0, x / width))));
  }

  function clearRangePreview() {
    rangeRef.current?.style.removeProperty("--pointer-x");
  }

  function toggleTag(tag: PlatformRatingTagKey) {
    setSelectedTags((prev) => {
      if (prev.includes(tag)) return prev.filter((item) => item !== tag);
      if (prev.length >= 4) return prev;
      return [...prev, tag];
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (reviewerName.trim().length < 2) {
      setFormError("Tulis nama tampilan minimal 2 karakter.");
      return;
    }
    if (rating < 1 || rating > 5) {
      setFormError("Pilih rating 1 sampai 5 bintang.");
      return;
    }
    mutation.mutate();
  }

  const ratingLabel =
    PLATFORM_RATING_LABELS[Math.max(1, Math.min(5, rating)) as 1 | 2 | 3 | 4 | 5] ??
    "Sangat puas";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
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
      className="teras-sheet-dialog m-auto max-h-[92dvh] w-[min(34rem,calc(100dvw-1.25rem))] overflow-hidden rounded-2xl border border-[var(--home-border-strong)] bg-[var(--home-surface)] p-0 text-[var(--home-ink)] shadow-[0_18px_48px_rgba(10,10,11,0.16)]"
    >
      <div className="flex max-h-[92dvh] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--home-border)] px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="font-display text-lg font-bold tracking-tight text-[var(--home-ink)]"
            >
              {existingRating ? "Perbarui rating Ebrystore" : "Beri rating untuk Ebrystore"}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--home-ink-muted)]">
              {isAuthenticated
                ? "Terhubung ke akun kamu. Riwayat order nyata otomatis memberi lencana Pembeli Terverifikasi."
                : "Terbuka untuk publik tanpa harus masuk akun. Penilaianmu langsung tampil di beranda."}
            </p>
          </div>
          <IconButton
            variant="ghost"
            size="sm"
            label="Tutup jendela beri rating Ebrystore"
            icon={<X className="size-4" aria-hidden="true" />}
            onClick={() => dialogRef.current?.close()}
          />
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-5 sm:px-6">
          <div className="space-y-5">
            <div className="rounded-xl border border-[var(--home-border)] bg-[var(--home-bg-subtle)] p-4 text-center">
              <label
                htmlFor={ratingInputId}
                className="block text-xs font-semibold text-[var(--home-ink-muted)]"
              >
                Seberapa puas kamu dengan Ebrystore?
              </label>

              <div className="mt-3 flex flex-col items-center gap-2">
                <input
                  ref={rangeRef}
                  id={ratingInputId}
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={rating}
                  aria-valuetext={`${rating} dari 5 bintang, ${ratingLabel}`}
                  onChange={(e) => {
                    clearRangePreview();
                    setRating(Number(e.target.value));
                  }}
                  onPointerMove={handleRangePointerMove}
                  onPointerLeave={clearRangePreview}
                  onPointerCancel={clearRangePreview}
                  onBlur={clearRangePreview}
                  style={
                    {
                      "--min": 1,
                      "--max": 5,
                      "--step": 1,
                      "--control-value": rating,
                    } as CSSProperties
                  }
                  className="ebry-rating"
                />
                <output
                  htmlFor={ratingInputId}
                  aria-hidden="true"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums text-[var(--home-ink)]"
                >
                  <span>{rating}.0 / 5</span>
                  <span className="text-[var(--home-ink-muted)]">·</span>
                  <span className="font-medium text-[var(--home-ink-muted)]">{ratingLabel}</span>
                </output>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-[var(--home-ink)]">
                Hal yang paling kamu suka{" "}
                <span className="font-normal text-[var(--home-ink-muted)]">
                  (opsional, maks. 4)
                </span>
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PLATFORM_RATING_TAG_KEYS.map((key) => {
                  const active = selectedTags.includes(key);
                  const disabled = !active && selectedTags.length >= 4;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={active}
                      disabled={disabled}
                      onClick={() => toggleTag(key)}
                      className={cn(
                        "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45",
                        active
                          ? "border-[var(--home-accent)] bg-[var(--home-accent)] text-[var(--home-accent-ink)]"
                          : "border-[var(--home-border)] bg-[var(--home-surface)] text-[var(--home-ink)] hover:bg-[var(--home-surface-muted)]",
                      )}
                    >
                      {active ? <Check className="size-3.5" aria-hidden="true" /> : null}
                      <span>{PLATFORM_RATING_TAG_META[key].label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor={nameInputId}
                  className="block text-xs font-semibold text-[var(--home-ink)]"
                >
                  Nama tampilan <span className="text-destructive">*</span>
                </label>
                <input
                  id={nameInputId}
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  autoComplete="name"
                  placeholder="Nama tampilan kamu"
                  value={reviewerName}
                  onChange={(e) => setReviewerName(e.target.value)}
                  className="h-11 w-full rounded-[10px] border border-[var(--home-border-strong)] bg-[var(--home-surface)] px-3.5 text-sm text-[var(--home-ink)] placeholder:text-[var(--home-ink-muted)]/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={roleInputId}
                  className="block text-xs font-semibold text-[var(--home-ink)]"
                >
                  Peran{" "}
                  <span className="font-normal text-[var(--home-ink-muted)]">(opsional)</span>
                </label>
                <input
                  id={roleInputId}
                  type="text"
                  maxLength={60}
                  placeholder="Mis. Mahasiswa, Kreator, Seller"
                  value={reviewerRole}
                  onChange={(e) => setReviewerRole(e.target.value)}
                  className="h-11 w-full rounded-[10px] border border-[var(--home-border-strong)] bg-[var(--home-surface)] px-3.5 text-sm text-[var(--home-ink)] placeholder:text-[var(--home-ink-muted)]/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={commentInputId}
                  className="block text-xs font-semibold text-[var(--home-ink)]"
                >
                  Pengalamanmu memakai Ebrystore{" "}
                  <span className="font-normal text-[var(--home-ink-muted)]">(opsional)</span>
                </label>
                <span className="text-[11px] tabular-nums text-[var(--home-ink-muted)]">
                  {comment.length}/500
                </span>
              </div>
              <textarea
                id={commentInputId}
                rows={3}
                maxLength={500}
                placeholder="Ceritakan singkat kesanmu soal kecepatan transaksi, escrow, Teras, atau TerasPPOB..."
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="w-full resize-none rounded-[10px] border border-[var(--home-border-strong)] bg-[var(--home-surface)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--home-ink)] placeholder:text-[var(--home-ink-muted)]/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="sr-only" aria-hidden="true">
              <label htmlFor={`${ratingInputId}-hp`}>Website</label>
              <input
                id={`${ratingInputId}-hp`}
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </div>

            {formError ? (
              <p className="rounded-xl border border-destructive/30 bg-destructive/8 px-3.5 py-2.5 text-xs font-medium text-destructive">
                {formError}
              </p>
            ) : null}

            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <HomeButton
                variant="secondary"
                size="md"
                label="Batal"
                onClick={() => dialogRef.current?.close()}
              />
              <HomeButton
                type="submit"
                variant="primary"
                size="md"
                isLoading={mutation.isPending}
                icon={<Star className="size-4 fill-current" aria-hidden="true" />}
                label={
                  mutation.isPending
                    ? "Menyimpan..."
                    : existingRating
                      ? "Simpan perubahan"
                      : "Kirim rating"
                }
              />
            </div>
          </div>
        </form>
      </div>
    </dialog>
  );
}

/**
 * Section Penilaian Publik Platform Ebrystore di halaman Home (`#rating-ebrystore`):
 * - Terbuka langsung di kanvas tanpa kotak raksasa pembungkus.
 * - Menggunakan Astryx `<Card>`, `<SegmentedControl>`, `<Badge>`, dan `<Button>`
 *   dengan rating semantik `<meter>` + `<input type="range">` di modal `<dialog>`.
 */
/**
 * Sebaran bintang: bar mengisi dari kiri secara berurutan sekali saat terlihat.
 * Memakai translateX di dalam track overflow-hidden (compositor, ujung bulat tidak gepeng),
 * bukan transisi `width` yang memicu hitung ulang layout.
 */
function RatingDistributionList({
  distribution,
}: {
  distribution: Array<{ star: number; count: number; percent: number }>;
}) {
  const { ref, state } = useOnceReveal<HTMLUListElement>(0.4);
  const armed = state === "armed";

  return (
    <ul
      ref={ref}
      role="list"
      aria-label="Sebaran bintang penilaian Ebrystore"
      className="mt-5 space-y-2 border-t border-[var(--home-border)] pt-4"
    >
      {distribution.map((bin, i) => {
        const pct = Math.max(0, Math.min(100, bin.percent));
        return (
          <li key={bin.star} className="flex items-center gap-2.5 text-xs">
            <span className="inline-flex w-9 shrink-0 items-center gap-1 font-semibold tabular-nums text-[var(--home-ink)]">
              <span>{bin.star}</span>
              <Star className="size-3 fill-amber-500 text-amber-500" aria-hidden="true" />
            </span>
            <span
              aria-hidden="true"
              className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--home-border)]"
            >
              <motion.span
                initial={false}
                animate={{ x: `${armed ? -100 : pct - 100}%` }}
                transition={onceRevealTransition(state, i * 0.07, 0.55)}
                className="block h-full w-full rounded-full bg-[var(--home-accent)]"
              />
            </span>
            <span className="w-8 shrink-0 text-right tabular-nums text-[var(--home-ink-muted)]">
              {bin.count}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function PlatformRatingSection({
  initialData,
}: {
  initialData?: PublicPlatformRatingsPayload | null;
} = {}) {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const avgMeterLabelId = useId();

  const { data } = useQuery({
    ...homePlatformRatingsQuery,
    initialData: initialData ?? undefined,
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [expanded, setExpanded] = useState(false);

  const items = useMemo(() => data?.items ?? [], [data?.items]);
  const summary = useMemo(
    () => data?.summary ?? computePlatformRatingSummary(items),
    [data?.summary, items],
  );
  const myRating = data?.myRating ?? null;
  const setupPending = Boolean(data?.setupPending);

  const defaultName = useMemo(() => {
    const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
    const raw =
      typeof meta.full_name === "string"
        ? meta.full_name
        : typeof meta.name === "string"
          ? meta.name
          : "";
    return raw.trim().slice(0, 60);
  }, [user]);

  const filteredItems = useMemo(() => {
    if (filterMode === "verified") return items.filter((item) => item.isVerifiedBuyer);
    if (filterMode === "five") return items.filter((item) => item.rating === 5);
    return items;
  }, [filterMode, items]);

  const displayedItems = expanded ? filteredItems : filteredItems.slice(0, 6);

  const handleSubmitted = useCallback(
    (saved: PublicPlatformRating, updated: boolean) => {
      queryClient.setQueryData<PublicPlatformRatingsPayload>(
        homePlatformRatingsQuery.queryKey,
        (prev) => {
          const prevItems = prev?.items ?? [];
          const nextItems = updated
            ? [saved, ...prevItems.filter((item) => item.id !== saved.id)]
            : [saved, ...prevItems.filter((item) => item.id !== saved.id)].slice(0, 24);
          return {
            summary: computePlatformRatingSummary(nextItems),
            items: nextItems,
            myRating: user ? saved : (prev?.myRating ?? null),
            setupPending: false,
            error: null,
          };
        },
      );
      void queryClient.invalidateQueries({ queryKey: homePlatformRatingsQuery.queryKey });
    },
    [queryClient, user],
  );

  return (
    <section
      id="rating-ebrystore"
      aria-labelledby="rating-ebrystore-heading"
      className="scroll-mt-20 space-y-6"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="rating-ebrystore-heading"
              className="hp-heading text-[clamp(1.6rem,1.2rem+1.4vw,2.25rem)]"
            >
              Rating pengguna untuk Ebrystore
            </h2>
            {summary.total > 0 ? (
              <Badge variant="teal" label={`${summary.average.toFixed(1)} / 5`} />
            ) : null}
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--home-ink-muted)] [text-wrap:pretty]">
            Penilaian terbuka dari pengunjung dan pembeli. Bagikan pengalamanmu agar pengguna lain
            mengetahui kualitas transaksi di Ebrystore.
          </p>
        </div>

        <div className="flex shrink-0 items-center">
          <HomeButton
            variant="primary"
            size="md"
            isDisabled={setupPending}
            icon={<MessageSquarePlus className="size-4" aria-hidden="true" />}
            label={myRating ? "Perbarui rating kamu" : "Beri rating Ebrystore"}
            onClick={() => setModalOpen(true)}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <aside aria-label="Ringkasan skor rating Ebrystore" className="lg:col-span-4">
          <Card variant="muted" padding={5}>
            {summary.total > 0 ? (
              <>
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="font-display text-4xl font-bold leading-none tracking-[-0.04em] tabular-nums text-[var(--home-ink)]">
                      {summary.average.toFixed(1)}
                      <span className="ml-1 text-base font-medium text-[var(--home-ink-muted)]">
                        / 5.0
                      </span>
                    </p>
                    <p id={avgMeterLabelId} className="sr-only">
                      Rata-rata rating Ebrystore {summary.average.toFixed(1)} dari 5 bintang
                    </p>
                    <div className="mt-2.5">
                      <RatingMeter value={summary.average} labelId={avgMeterLabelId} size="lg" />
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold tabular-nums text-[var(--home-ink)]">
                      {summary.total} rating
                    </p>
                    {summary.verifiedCount > 0 ? (
                      <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium tabular-nums text-[var(--home-ink-muted)]">
                        <BadgeCheck
                          className="size-3.5 text-[var(--home-accent-text)]"
                          aria-hidden="true"
                        />
                        <span>{summary.verifiedCount} pembeli terverifikasi</span>
                      </p>
                    ) : (
                      <p className="mt-0.5 text-[11px] text-[var(--home-ink-muted)]">
                        Penilaian publik
                      </p>
                    )}
                  </div>
                </div>

                <RatingDistributionList distribution={summary.distribution} />
              </>
            ) : (
              <div className="space-y-3.5">
                <Star className="size-6 fill-amber-500 text-amber-500" aria-hidden="true" />
                <div>
                  <p className="font-display text-base font-bold text-[var(--home-ink)]">
                    Belum ada rating publik
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--home-ink-muted)]">
                    Jadilah pengguna pertama yang menilai pengalaman memakai Ebrystore. Skor
                    rata-rata dihitung otomatis dari penilaian nyata.
                  </p>
                </div>
                <HomeButton
                  variant="secondary"
                  size="md"
                  width="100%"
                  isDisabled={setupPending}
                  icon={<MessageSquarePlus className="size-4" aria-hidden="true" />}
                  label="Tulis rating pertama"
                  onClick={() => setModalOpen(true)}
                />
              </div>
            )}

            <p className="mt-4 border-t border-[var(--home-border)] pt-3.5 text-[11px] leading-relaxed text-[var(--home-ink-muted)]">
              Akun yang pernah menyelesaikan pesanan otomatis mendapat lencana{" "}
              <strong className="font-semibold text-[var(--home-ink)]">Terverifikasi</strong>.
            </p>
          </Card>
        </aside>

        <div className="min-w-0 lg:col-span-8">
          {items.length >= 3 ? (
            <div className="mb-4">
              <SegmentedControl
                label="Filter penilaian Ebrystore"
                size="sm"
                value={filterMode}
                onChange={(val) => {
                  setFilterMode(val as FilterMode);
                  setExpanded(false);
                }}
              >
                <SegmentedControlItem value="all" label={`Semua (${items.length})`} />
                {summary.verifiedCount > 0 ? (
                  <SegmentedControlItem
                    value="verified"
                    label={`Terverifikasi (${summary.verifiedCount})`}
                  />
                ) : null}
                <SegmentedControlItem
                  value="five"
                  label={`5 Bintang (${summary.distribution[0]?.count ?? 0})`}
                />
              </SegmentedControl>
            </div>
          ) : null}

          {displayedItems.length > 0 ? (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {displayedItems.map((item) => (
                  <PlatformRatingCard key={item.id} item={item} />
                ))}
              </div>

              {filteredItems.length > 6 ? (
                <div className="mt-5 flex justify-center">
                  <HomeButton
                    variant="secondary"
                    size="sm"
                    label={
                      expanded
                        ? "Tampilkan lebih ringkas"
                        : `Lihat semua ${filteredItems.length} penilaian`
                    }
                    endContent={
                      expanded ? (
                        <ChevronUp className="size-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="size-4" aria-hidden="true" />
                      )
                    }
                    onClick={() => setExpanded((prev) => !prev)}
                  />
                </div>
              ) : null}
            </>
          ) : (
            <Card variant="muted" padding={6}>
              <div className="flex flex-col items-center justify-center py-4 text-center">
                <p className="text-sm font-semibold text-[var(--home-ink)]">
                  {items.length > 0
                    ? "Belum ada rating yang cocok dengan filter ini."
                    : "Suara pengguna akan tampil di sini."}
                </p>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--home-ink-muted)]">
                  {items.length > 0
                    ? "Coba pilih filter Semua untuk melihat seluruh penilaian."
                    : "Klik Beri rating Ebrystore untuk menulis penilaian singkatmu sekarang."}
                </p>
              </div>
            </Card>
          )}
        </div>
      </div>

      <PlatformRatingModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        existingRating={myRating}
        defaultName={defaultName}
        isAuthenticated={Boolean(user)}
        onSubmitted={handleSubmitted}
      />
    </section>
  );
}
