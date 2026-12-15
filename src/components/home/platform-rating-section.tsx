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
import { BadgeCheck, Check, ChevronDown, ChevronUp, MessageSquarePlus, ShieldCheck, Star, X } from "lucide-react";
import { toast } from "sonner";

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
    <article className="flex h-full flex-col justify-between gap-3.5 rounded-2xl border border-border/85 bg-background/80 p-4 transition-colors hover:border-foreground/20 motion-reduce:transition-none sm:p-5">
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="grid size-9 shrink-0 place-items-center rounded-full border border-border/80 bg-surface font-display text-xs font-bold text-foreground"
            >
              {initial}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-sm font-semibold text-foreground">
                  {item.reviewerName}
                </p>
                {item.isVerifiedBuyer ? (
                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-border/80 bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                    <BadgeCheck className="size-3 text-foreground" aria-hidden="true" />
                    <span>Terverifikasi</span>
                  </span>
                ) : null}
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {item.reviewerRole || (item.isVerifiedBuyer ? "Pembeli Ebrystore" : "Pengguna Ebrystore")}
              </p>
            </div>
          </div>

          <span className="shrink-0 text-[11px] font-medium tabular-nums text-muted-foreground">
            {timeLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span id={labelId} className="sr-only">
            Penilaian {item.reviewerName}: {item.rating} dari 5 bintang
          </span>
          <RatingMeter value={item.rating} labelId={labelId} size="sm" />
          <span className="text-xs font-semibold tabular-nums text-foreground">
            {item.rating}.0
          </span>
        </div>

        {item.comment ? (
          <blockquote className="text-sm leading-relaxed text-foreground/90 [text-wrap:pretty]">
            "{item.comment}"
          </blockquote>
        ) : (
          <p className="text-xs italic text-muted-foreground">
            Memberikan rating {item.rating} bintang untuk Ebrystore.
          </p>
        )}
      </div>

      {item.tags.length > 0 ? (
        <ul role="list" className="flex flex-wrap gap-1.5 border-t border-border/65 pt-3">
          {item.tags.map((tag) => (
            <li
              key={tag}
              className="rounded-full border border-border/80 bg-surface/80 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground"
            >
              {PLATFORM_RATING_TAG_META[tag].label}
            </li>
          ))}
        </ul>
      ) : null}
    </article>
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
  const [selectedTags, setSelectedTags] = useState<PlatformRatingTagKey[]>(existingRating?.tags ?? []);
  const [website, setWebsite] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  // Sinkronkan state saat modal dibuka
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

  // Sinkronkan native <dialog> showModal / close
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Hapus preview hover bintang jika jendela kehilangan fokus (Modern Web Guidance `rating`)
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
    PLATFORM_RATING_LABELS[(Math.max(1, Math.min(5, rating)) as 1 | 2 | 3 | 4 | 5)] ??
    "Sangat puas";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      // Atribut standar light-dismiss (didukung fallback pointer di bawah untuk browser lama)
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
      className="teras-sheet-dialog m-auto max-h-[92dvh] w-[min(34rem,calc(100dvw-1.25rem))] overflow-hidden rounded-3xl border border-border/85 bg-card p-0 text-card-foreground shadow-2xl"
    >
      <div className="flex max-h-[92dvh] flex-col">
        {/* Header modal */}
        <div className="flex items-start justify-between gap-3 border-b border-border/80 bg-surface/55 px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h1
              id={titleId}
              className="font-display text-lg font-bold tracking-tight text-foreground"
            >
              {existingRating ? "Perbarui rating Ebrystore" : "Beri rating untuk Ebrystore"}
            </h1>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              {isAuthenticated
                ? "Terhubung ke akun kamu. Riwayat order nyata otomatis memberi lencana Pembeli Terverifikasi."
                : "Terbuka untuk publik tanpa harus masuk akun. Penilaianmu langsung tampil di beranda."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Tutup jendela beri rating Ebrystore"
            className="grid size-10 shrink-0 place-items-center rounded-full border border-border/80 bg-card text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Form body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-5 sm:px-6">
          <div className="space-y-5">
            {/* Pemilih bintang semantik berbasis <input type="range"> (Modern Web Guidance `rating`) */}
            <div className="rounded-2xl border border-border/80 bg-surface/65 p-4 text-center">
              <label
                htmlFor={ratingInputId}
                className="block text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground"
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
                  className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card px-3 py-1 text-xs font-semibold text-foreground tabular-nums"
                >
                  <span>{rating}.0 / 5</span>
                  <span className="text-border">·</span>
                  <span className="text-muted-foreground">{ratingLabel}</span>
                </output>
              </div>
            </div>

            {/* Sorotan cepat (maksimal 4) */}
            <div>
              <p className="text-xs font-semibold text-foreground">
                Hal yang paling kamu suka <span className="font-normal text-muted-foreground">(opsional, maks. 4)</span>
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
                        "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45",
                        active
                          ? "border-[#111418] bg-[#111418] text-white dark:border-foreground dark:bg-foreground dark:text-background"
                          : "border-border/85 bg-card text-foreground hover:bg-surface",
                      )}
                    >
                      {active ? <Check className="size-3.5" aria-hidden="true" /> : null}
                      <span>{PLATFORM_RATING_TAG_META[key].label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Identitas tampilan */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor={nameInputId} className="block text-xs font-semibold text-foreground">
                  Nama tampilan <span className="text-destructive">*</span>
                </label>
                <input
                  id={nameInputId}
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  autoComplete="name"
                  placeholder="Contoh: Raka Pratama"
                  value={reviewerName}
                  onChange={(e) => setReviewerName(e.target.value)}
                  className="h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor={roleInputId} className="block text-xs font-semibold text-foreground">
                  Peran <span className="font-normal text-muted-foreground">(opsional)</span>
                </label>
                <input
                  id={roleInputId}
                  type="text"
                  maxLength={60}
                  placeholder="Mis. Mahasiswa, Kreator, Seller"
                  value={reviewerRole}
                  onChange={(e) => setReviewerRole(e.target.value)}
                  className="h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>

            {/* Ulasan singkat */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={commentInputId} className="block text-xs font-semibold text-foreground">
                  Pengalamanmu memakai Ebrystore{" "}
                  <span className="font-normal text-muted-foreground">(opsional)</span>
                </label>
                <span className="text-[11px] tabular-nums text-muted-foreground">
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
                className="w-full resize-none rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            {/* Honeypot anti-bot tersembunyi */}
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
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={mutation.isPending}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#111418] px-5 text-sm font-semibold text-white shadow-xs transition-opacity hover:opacity-92 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-foreground dark:text-background"
              >
                <Star className="size-4 fill-current" aria-hidden="true" />
                <span>
                  {mutation.isPending
                    ? "Menyimpan..."
                    : existingRating
                      ? "Simpan perubahan"
                      : "Kirim rating"}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </dialog>
  );
}

/**
 * Section Penilaian Publik Platform Ebrystore di halaman Home (`#rating-ebrystore`).
 * - Menampilkan rata-rata bintang semantik (`<meter class="ebry-rating">`), sebaran 5..1,
 *   lencana Pembeli Terverifikasi, dan kartu penilaian terbaru dari pengunjung & pembeli.
 * - Menyediakan tombol 1-klik "Beri Rating Ebrystore" berbasis modal `<dialog>` native
 *   dengan `<input type="range" class="ebry-rating">` yang terbuka untuk user publik.
 */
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
      className="scroll-mt-20 rounded-3xl border border-border/85 bg-card p-5 shadow-[var(--elev-1)] sm:p-7 lg:p-9"
    >
      {/* Baris header */}
      <div className="flex flex-col gap-4 border-b border-border/75 pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-border/85 bg-surface px-3 py-1 text-xs font-semibold text-foreground">
            <ShieldCheck className="size-3.5 text-foreground" aria-hidden="true" />
            <span>Penilaian Publik Ebrystore</span>
            {summary.total > 0 ? (
              <>
                <span aria-hidden="true" className="text-border">
                  ·
                </span>
                <span className="tabular-nums">{summary.average.toFixed(1)} / 5</span>
              </>
            ) : null}
          </div>

          <h2
            id="rating-ebrystore-heading"
            className="mt-3 font-display text-[clamp(1.45rem,1.15rem+1.1vw,2.1rem)] font-bold leading-tight tracking-[-0.03em] text-foreground [text-wrap:balance]"
          >
            Rating pengguna untuk Ebrystore
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground [text-wrap:pretty]">
            Suara terbuka dari pengunjung dan pembeli. Bagikan penilaianmu secara langsung agar
            orang lain tahu pengalaman nyata bertransaksi di Ebrystore.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={setupPending}
            onClick={() => setModalOpen(true)}
            className="home-studio-lift inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#111418] px-5 text-sm font-semibold text-white shadow-xs transition-opacity hover:opacity-92 disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-foreground dark:text-background"
          >
            <MessageSquarePlus className="size-4 shrink-0" aria-hidden="true" />
            <span>{myRating ? "Perbarui rating kamu" : "Beri rating Ebrystore"}</span>
          </button>
        </div>
      </div>

      {/* Konten utama: Ringkasan skor (kiri) + Daftar rating publik (kanan) */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Panel skor agregat & distribusi bintang */}
        <aside
          aria-label="Ringkasan skor rating Ebrystore"
          className="rounded-2xl border border-border/80 bg-surface/70 p-5 lg:col-span-4"
        >
          {summary.total > 0 ? (
            <>
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="font-display text-4xl font-bold leading-none tracking-[-0.04em] tabular-nums text-foreground sm:text-[2.75rem]">
                    {summary.average.toFixed(1)}
                    <span className="ml-1 text-base font-medium text-muted-foreground">/ 5.0</span>
                  </p>
                  <p id={avgMeterLabelId} className="sr-only">
                    Rata-rata rating Ebrystore {summary.average.toFixed(1)} dari 5 bintang
                  </p>
                  <div className="mt-2.5">
                    <RatingMeter value={summary.average} labelId={avgMeterLabelId} size="lg" />
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold tabular-nums text-foreground">
                    {summary.total} rating
                  </p>
                  {summary.verifiedCount > 0 ? (
                    <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground tabular-nums">
                      <BadgeCheck className="size-3.5 text-foreground" aria-hidden="true" />
                      <span>{summary.verifiedCount} pembeli terverifikasi</span>
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[11px] text-muted-foreground">Penilaian publik</p>
                  )}
                </div>
              </div>

              {/* Sebaran 5 -> 1 bintang */}
              <ul
                role="list"
                aria-label="Sebaran bintang penilaian Ebrystore"
                className="mt-5 space-y-2 border-t border-border/75 pt-4"
              >
                {summary.distribution.map((bin) => (
                  <li key={bin.star} className="flex items-center gap-2.5 text-xs">
                    <span className="inline-flex w-9 shrink-0 items-center gap-1 font-semibold tabular-nums text-foreground">
                      <span>{bin.star}</span>
                      <Star
                        className="size-3 fill-[#f59e0b] text-[#f59e0b]"
                        aria-hidden="true"
                      />
                    </span>
                    <span
                      aria-hidden="true"
                      className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-border/80"
                    >
                      <span
                        className="block h-full rounded-full bg-[#111418] transition-[width] duration-300 dark:bg-foreground motion-reduce:transition-none"
                        style={{ width: `${bin.percent}%` }}
                      />
                    </span>
                    <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground">
                      {bin.count}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="space-y-3">
              <span
                aria-hidden="true"
                className="grid size-11 place-items-center rounded-2xl border border-border/80 bg-card text-foreground"
              >
                <Star className="size-5 fill-[#f59e0b] text-[#f59e0b]" />
              </span>
              <div>
                <p className="font-display text-base font-bold text-foreground">
                  Belum ada rating publik
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Jadilah pengguna pertama yang menilai pengalaman memakai Ebrystore. Skor rata-rata
                  akan dihitung otomatis dari penilaian nyata.
                </p>
              </div>
              <button
                type="button"
                disabled={setupPending}
                onClick={() => setModalOpen(true)}
                className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-background disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <MessageSquarePlus className="size-3.5" aria-hidden="true" />
                <span>Tulis rating pertama</span>
              </button>
            </div>
          )}

          {/* Catatan transparansi */}
          <p className="mt-4 border-t border-border/75 pt-3.5 text-[11px] leading-relaxed text-muted-foreground">
            Akun yang pernah menyelesaikan pesanan di Ebrystore otomatis mendapat lencana{" "}
            <strong className="font-semibold text-foreground">Terverifikasi</strong>.
          </p>
        </aside>

        {/* Daftar kartu penilaian */}
        <div className="min-w-0 lg:col-span-8">
          {items.length >= 3 ? (
            <div
              role="group"
              aria-label="Filter penilaian Ebrystore"
              className="mb-4 flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  { key: "all", label: `Semua (${items.length})` },
                  ...(summary.verifiedCount > 0
                    ? [{ key: "verified" as const, label: `Pembeli terverifikasi (${summary.verifiedCount})` }]
                    : []),
                  {
                    key: "five" as const,
                    label: `5 Bintang (${summary.distribution[0]?.count ?? 0})`,
                  },
                ] as Array<{ key: FilterMode; label: string }>
              ).map((tab) => {
                const selected = filterMode === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setFilterMode(tab.key);
                      setExpanded(false);
                    }}
                    className={cn(
                      "min-h-9 rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "bg-[#111418] text-white dark:bg-foreground dark:text-background"
                        : "border border-border/80 bg-surface/65 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          {displayedItems.length > 0 ? (
            <>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {displayedItems.map((item) => (
                  <PlatformRatingCard key={item.id} item={item} />
                ))}
              </div>

              {filteredItems.length > 6 ? (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setExpanded((prev) => !prev)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border/85 bg-card px-4 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {expanded ? (
                      <>
                        <span>Tampilkan lebih ringkas</span>
                        <ChevronUp className="size-3.5" aria-hidden="true" />
                      </>
                    ) : (
                      <>
                        <span>Lihat semua {filteredItems.length} rating</span>
                        <ChevronDown className="size-3.5" aria-hidden="true" />
                      </>
                    )}
                  </button>
                </div>
              ) : null}
            </>
          ) : (
            <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-dashed border-border/90 bg-surface/40 p-5 sm:p-6">
              <div>
                <p className="font-display text-base font-bold text-foreground">
                  {items.length > 0
                    ? "Belum ada rating di filter ini"
                    : "Bagaimana pengalamanmu di Ebrystore?"}
                </p>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  {items.length > 0
                    ? "Pilih filter Semua untuk melihat seluruh penilaian publik."
                    : "Beri bintang 1 sampai 5 dan pilih hal yang paling kamu rasakan. Penilaian terbuka untuk semua pengunjung dan langsung tampil di sini."}
                </p>
              </div>
              {items.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setFilterMode("all")}
                  className="inline-flex min-h-10 items-center rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Tampilkan semua rating
                </button>
              ) : (
                <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <span className="rounded-full border border-border/80 bg-card px-3 py-1 font-medium text-foreground">
                    1 sampai 5 bintang
                  </span>
                  <span className="rounded-full border border-border/80 bg-card px-3 py-1 font-medium text-foreground">
                    Terbuka tanpa login
                  </span>
                  <span className="rounded-full border border-border/80 bg-card px-3 py-1 font-medium text-foreground">
                    Langsung tampil di beranda
                  </span>
                </div>
              )}
            </div>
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
