import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaBinocularsIcon,
  MetaBriefcaseIcon,
  MetaCloseIcon,
  MetaCoinsIcon,
  MetaPackageIcon,
  MetaShopIcon,
  MetaSpinnerIcon,
  MetaTagIcon,
  MetaTimeIcon,
  MetaWalletIcon,
} from "@/components/icons/meta-icons";
import { toast } from "sonner";

import { openQuickCheckout } from "@/components/ebry/quick-checkout-sheet";
import { formatRupiah } from "@/lib/format";
import { getMyCredit } from "@/lib/orders.functions";
import { sendThreadTip } from "@/lib/social-threads.functions";
import {
  TERAS_BOUNTY_CATEGORIES,
  TERAS_TIP_AMOUNTS,
  type HydratedPhotoHotspot,
  type TerasBountyCategory,
  type TerasTipAmount,
  type ThreadBountyPayload,
  type ThreadTipSummary,
} from "@/lib/social-threads.shared";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";
import { pushSocialToast } from "./social-toast";

const BOUNTY_CATEGORY_LABEL: Record<TerasBountyCategory, string> = Object.fromEntries(
  TERAS_BOUNTY_CATEGORIES.map((c) => [c.id, c.label]),
) as Record<TerasBountyCategory, string>;

/**
 * 1. Photo Hotspot Product Tagging Overlay (ala Xiaohongshu):
 *    Menampilkan titik produk interaktif langsung di atas foto pertama utas.
 *    Ketuk titik untuk membuka gelembung kaca harga resmi & tombol Beli cepat 1-ketuk.
 */
export function ThreadPhotoHotspotsOverlay({
  hotspots,
  readOnly = false,
}: {
  hotspots: HydratedPhotoHotspot[];
  readOnly?: boolean;
}) {
  const [pinsVisible, setPinsVisible] = useState(true);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeIdx === null) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setActiveIdx(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveIdx(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [activeIdx]);

  if (!hotspots.length) return null;

  const activePin = activeIdx !== null ? hotspots[activeIdx] : null;

  function handleBuyHotspot(pin: HydratedPhotoHotspot) {
    const item = pin.item;
    if (!readOnly) {
      const opened = openQuickCheckout(
        item.kind === "product"
          ? {
              kind: "product",
              id: item.id,
              slug: item.slug,
              name: item.name,
              price: item.price,
              discountPrice: item.discountPrice,
              thumbnailUrl: item.thumbnailUrl,
              storeId: item.storeId,
              storeName: item.storeName,
            }
          : {
              kind: "service",
              id: item.id,
              name: item.name,
              price: item.price,
              durationDays: item.durationDays,
              revisionLimit: item.revisionLimit,
              storeId: item.storeId,
              storeName: item.storeName,
            },
      );
      if (opened) {
        setActiveIdx(null);
        return;
      }
    }
    setActiveIdx(null);
  }

  return (
    <div ref={wrapRef} className="pointer-events-none absolute inset-0 z-10">
      {/* Titik interaktif pada koordinat (x%, y%) */}
      {pinsVisible
        ? hotspots.map((pin, idx) => {
            const isActive = activeIdx === idx;
            return (
              <button
                key={`${pin.item.id}-${idx}`}
                type="button"
                style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
                aria-label={`Lihat produk ditandai: ${pin.label || pin.item.name}`}
                aria-expanded={isActive}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setActiveIdx((cur) => (cur === idx ? null : idx));
                }}
                className={cn(
                  "pointer-events-auto ios-press absolute grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/85 bg-black/65 text-white shadow-md backdrop-blur-md transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
                  isActive && "scale-110 bg-foreground ring-2 ring-white",
                )}
              >
                <span className="size-2 rounded-full bg-white" aria-hidden="true" />
              </button>
            );
          })
        : null}

      {/* Kartu popover kaca produk aktif */}
      {activePin ? (
        <div
          role="region"
          aria-label="Detail produk ditandai"
          onClick={(e) => e.stopPropagation()}
          className="teras-ios-glass-card pointer-events-auto absolute bottom-12 left-2.5 right-2.5 z-20 flex items-center gap-2.5 p-2.5 shadow-lg sm:max-w-[320px]"
        >
          <div className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-border/60 bg-surface text-foreground">
            {activePin.item.kind === "product" &&
            isRenderableImageUrl(activePin.item.thumbnailUrl) ? (
              <img
                src={optimizedMediaUrl(activePin.item.thumbnailUrl!, 128)}
                alt={activePin.item.name}
                className="size-full object-cover"
              />
            ) : activePin.item.kind === "product" ? (
              <MetaPackageIcon className="size-4" aria-hidden="true" />
            ) : (
              <MetaBriefcaseIcon className="size-4" aria-hidden="true" />
            )}
          </div>

          <div className="min-w-0 flex-1 text-left">
            <p className="truncate text-xs font-semibold text-foreground">
              {activePin.label || activePin.item.name}
            </p>
            <p className="mt-0.5 truncate text-[12px] font-bold tabular-nums text-foreground">
              {formatRupiah(
                activePin.item.kind === "product"
                  ? (activePin.item.discountPrice ?? activePin.item.price)
                  : activePin.item.price,
              )}
            </p>
          </div>

          {!readOnly ? (
            <button
              type="button"
              onClick={() => handleBuyHotspot(activePin)}
              className="ios-press inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full bg-[#C6F432] px-3 text-[11.5px] font-semibold text-[#08090A] hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <MetaShopIcon active className="size-3" aria-hidden="true" />
              <span>Beli</span>
            </button>
          ) : (
            <Link
              to={activePin.item.kind === "product" ? "/produk/$slug" : "/jasa/$id"}
              params={
                activePin.item.kind === "product"
                  ? { slug: activePin.item.slug }
                  : { id: activePin.item.id }
              }
              className="ios-press inline-flex min-h-8 shrink-0 items-center rounded-full bg-[#0A0A0B] px-3 text-[11.5px] font-semibold text-[#FBFBFA] dark:bg-[#C6F432] dark:text-[#08090A]"
            >
              Lihat
            </Link>
          )}
        </div>
      ) : null}

      {/* Tombol kecil tampilkan/sembunyikan titik produk */}
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setPinsVisible((v) => {
            if (v) setActiveIdx(null);
            return !v;
          });
        }}
        aria-pressed={pinsVisible}
        className="pointer-events-auto ios-press absolute bottom-2.5 left-2.5 inline-flex h-7 items-center gap-1 rounded-full border border-white/20 bg-black/60 px-2.5 text-[11px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <MetaTagIcon active className="size-3" aria-hidden="true" />
        <span className="tabular-nums">{hotspots.length} produk</span>
      </button>
    </div>
  );
}

/**
 * 2. Request / Bounty Board Card ("Cari Produk / Jasa"):
 *    Pembeli menuliskan kebutuhan + kisaran budget, seller terverifikasi klik "Ajukan penawaran"
 *    untuk membalas langsung dengan kartu produk/jasa resmi mereka.
 */
export function ThreadBountyCard({
  bounty,
  isSelf,
  readOnly = false,
  onPitchOffer,
}: {
  bounty: ThreadBountyPayload;
  isSelf: boolean;
  readOnly?: boolean;
  onPitchOffer?: () => void;
}) {
  const budgetText =
    bounty.budgetMin === bounty.budgetMax
      ? formatRupiah(bounty.budgetMin)
      : `${formatRupiah(bounty.budgetMin)} - ${formatRupiah(bounty.budgetMax)}`;

  return (
    <div className="teras-ios-glass-card mt-2.5 space-y-2.5 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#0A0A0B] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#C6F432] dark:bg-[#C6F432] dark:text-[#08090A]">
            <MetaBinocularsIcon active className="size-3" aria-hidden="true" />
            <span>Dicari</span>
          </span>
          <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
            {BOUNTY_CATEGORY_LABEL[bounty.category]}
          </span>
        </div>

        {bounty.deadlineDays ? (
          <span className="inline-flex items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
            <MetaTimeIcon className="size-3" aria-hidden="true" />
            <span>Target {bounty.deadlineDays} hari</span>
          </span>
        ) : null}
      </div>

      <div>
        <h3 className="text-[14px] font-bold leading-snug text-foreground">{bounty.title}</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Kisaran anggaran:{" "}
          <strong className="font-display font-bold tabular-nums text-foreground">
            {budgetText}
          </strong>
        </p>
      </div>

      {!isSelf && !readOnly && onPitchOffer ? (
        <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5">
          <span className="text-[11px] text-muted-foreground">
            Punya produk atau jasa yang cocok?
          </span>
          <button
            type="button"
            onClick={onPitchOffer}
            className="ios-press inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full bg-[#C6F432] px-3.5 text-xs font-semibold text-[#08090A] hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MetaShopIcon active className="size-3.5" aria-hidden="true" />
            <span>Ajukan penawaran</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * 3. Traktir Saldo Ebrystore 1-Ketuk (Panel inline frosted glass tanpa pop-up modal).
 */
export function ThreadTipInlinePanel({
  postId,
  authorHandle,
  open,
  onClose,
  onTipped,
}: {
  postId: string;
  authorHandle: string;
  open: boolean;
  onClose: () => void;
  onTipped: (tips: ThreadTipSummary) => void;
}) {
  const queryClient = useQueryClient();
  const noteFieldId = useId();
  const fetchCredit = useServerFn(getMyCredit);
  const sendTipFn = useServerFn(sendThreadTip);

  const creditQ = useQuery({
    queryKey: ["my-credit"],
    queryFn: () => fetchCredit({}),
    enabled: open,
    staleTime: 30_000,
  });

  const [amount, setAmount] = useState<TerasTipAmount>(5000);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);

  if (!open) return null;

  const balance = Number(creditQ.data?.balance ?? 0);
  const insufficient = !creditQ.isPending && balance < amount;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending) return;
    if (insufficient) {
      toast.error("Saldo Ebrystore belum mencukupi. Top up saldo terlebih dahulu.");
      return;
    }
    setSending(true);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      const res = await sendTipFn({
        data: {
          postId,
          amount,
          ...(note.trim() ? { note: note.trim() } : {}),
          idempotencyKey,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      onTipped(res.tips);
      setNote("");
      onClose();
      void queryClient.invalidateQueries({ queryKey: ["my-credit"] });
      pushSocialToast({
        id: `tip:${res.tipId}`,
        kind: "info",
        message: `Traktir ${formatRupiah(res.amount)} terkirim ke @${authorHandle}`,
      });
    } catch {
      toast.error("Traktir saldo belum berhasil dikirim. Coba lagi.");
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      aria-label={`Traktir saldo untuk @${authorHandle}`}
      aria-busy={sending}
      className="teras-ios-glass-card mt-2.5 space-y-3 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <MetaCoinsIcon active className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
          <span>Traktir @{authorHandle} dari Saldo</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup panel traktir"
          className="grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MetaCloseIcon className="size-3.5" weight="bold" aria-hidden="true" />
        </button>
      </div>

      <div
        role="radiogroup"
        aria-label="Pilih nominal traktir"
        className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
      >
        {TERAS_TIP_AMOUNTS.map((tier) => {
          const active = amount === tier;
          return (
            <button
              key={tier}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setAmount(tier)}
              className={cn(
                "ios-press min-h-9 rounded-lg border px-2.5 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "border-[#0A0A0B] bg-[#0A0A0B] text-[#FBFBFA] dark:border-[#C6F432] dark:bg-[#C6F432] dark:text-[#08090A]"
                  : "border-border bg-surface text-foreground hover:border-foreground/30",
              )}
            >
              {formatRupiah(tier)}
            </button>
          );
        })}
      </div>

      <input
        id={noteFieldId}
        type="text"
        maxLength={100}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Catatan apresiasi singkat (opsional)..."
        aria-label="Catatan apresiasi opsional"
        className="min-h-10 w-full rounded-lg border border-border bg-surface/60 px-3 text-base text-foreground placeholder:text-muted-foreground/75 focus:border-foreground/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-xs"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
          <MetaWalletIcon className="size-3.5 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
          <span>
            Saldo:{" "}
            <strong className="font-semibold tabular-nums text-foreground">
              {creditQ.isPending ? "..." : formatRupiah(balance)}
            </strong>
          </span>
        </span>

        {insufficient ? (
          <Link
            to="/dashboard/saldo"
            className="ios-press inline-flex min-h-8 items-center rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-surface"
          >
            Top up saldo
          </Link>
        ) : (
          <button
            type="submit"
            disabled={sending || creditQ.isPending}
            className="ios-press inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {sending ? <MetaSpinnerIcon className="size-3.5 animate-spin" aria-hidden="true" /> : null}
            <span>Kirim {formatRupiah(amount)}</span>
          </button>
        )}
      </div>
    </form>
  );
}
