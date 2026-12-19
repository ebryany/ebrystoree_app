import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, X } from "@/components/icons/lucide-compat";

import type { SocialMediaItem } from "@/lib/social-threads.shared";
import { optimizedMediaUrl } from "@/lib/utils";

/**
 * Native modal `<dialog>` image lightbox following modern-web-guidance `dialog` rules:
 * - Uses `showModal()` for native top-layer, inert background, Esc dismissal, and focus return.
 * - Uses `closedby="any"` with pointer bounding-rect fallback for browsers lacking `closedBy` (e.g., Safari).
 * - Relies on native modal semantics without redundant ARIA overrides.
 */
export function ThreadImageLightbox({
  items,
  index,
  onIndexChange,
  onClose,
}: {
  items: SocialMediaItem[];
  index: number;
  onIndexChange: (next: number) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && items.length > 1) {
        e.preventDefault();
        onIndexChange((index - 1 + items.length) % items.length);
      } else if (e.key === "ArrowRight" && items.length > 1) {
        e.preventDefault();
        onIndexChange((index + 1) % items.length);
      }
    };

    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("keydown", handleKey);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("keydown", handleKey);
      if (dialog.open) dialog.close();
    };
  }, [index, items.length, onClose, onIndexChange]);

  const current = items[index];
  if (!current) return null;

  const isOutsideContent = (e: React.PointerEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label="Pratinjau foto utas"
      {...({ closedby: "any" } as Record<string, string>)}
      onPointerDown={(e) => {
        if (!("closedBy" in HTMLDialogElement.prototype)) {
          pressedOutsideRef.current = isOutsideContent(e);
        }
      }}
      onPointerUp={(e) => {
        if (
          !("closedBy" in HTMLDialogElement.prototype) &&
          pressedOutsideRef.current &&
          isOutsideContent(e)
        ) {
          dialogRef.current?.close();
        }
        pressedOutsideRef.current = false;
      }}
      className="m-auto max-h-[94dvh] w-fit max-w-[94vw] overflow-visible bg-transparent p-0 text-white backdrop:bg-black/88 backdrop:backdrop-blur-md"
    >
      <div className="relative flex flex-col items-center gap-3">
        {/* Bilah atas terintegrasi (tidak terpotong di layar pendek) */}
        <div className="flex w-full items-center justify-between gap-4 px-1">
          {items.length > 1 ? (
            <span className="inline-flex h-8 items-center rounded-full border border-white/15 bg-black/55 px-3 text-xs font-semibold tabular-nums text-white/95 backdrop-blur-md">
              {index + 1} / {items.length}
            </span>
          ) : (
            <span className="text-xs font-medium text-white/75">Pratinjau foto</span>
          )}

          <button
            type="button"
            autoFocus
            onClick={() => dialogRef.current?.close()}
            aria-label="Tutup pratinjau gambar"
            className="ios-press grid size-9 place-items-center rounded-full border border-white/15 bg-black/55 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Panggung foto */}
        <div className="relative flex items-center justify-center">
          {items.length > 1 ? (
            <button
              type="button"
              onClick={() => onIndexChange((index - 1 + items.length) % items.length)}
              aria-label="Foto sebelumnya"
              className="ios-press absolute left-3 z-10 grid size-10 place-items-center rounded-full border border-white/15 bg-black/60 text-white backdrop-blur-md transition-colors hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
          ) : null}

          <img
            src={optimizedMediaUrl(current.url, 1200)}
            alt={current.alt || "Foto utas"}
            className="max-h-[78dvh] max-w-[90vw] rounded-2xl border border-white/10 object-contain shadow-2xl"
          />

          {items.length > 1 ? (
            <button
              type="button"
              onClick={() => onIndexChange((index + 1) % items.length)}
              aria-label="Foto berikutnya"
              className="ios-press absolute right-3 z-10 grid size-10 place-items-center rounded-full border border-white/15 bg-black/60 text-white backdrop-blur-md transition-colors hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Indikator titik atau caption halus */}
        {items.length > 1 ? (
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Pilih foto">
            {items.map((item, i) => (
              <button
                key={`${item.url}-${i}`}
                type="button"
                role="tab"
                aria-selected={i === index}
                aria-label={`Foto ${i + 1}`}
                onClick={() => onIndexChange(i)}
                className={
                  i === index
                    ? "h-1.5 w-5 rounded-full bg-white transition-all"
                    : "size-1.5 rounded-full bg-white/40 transition-all hover:bg-white/70"
                }
              />
            ))}
          </div>
        ) : current.alt && current.alt !== "Foto utas" ? (
          <p className="max-w-lg truncate rounded-full border border-white/12 bg-black/50 px-3.5 py-1 text-xs text-white/85 backdrop-blur-md">
            {current.alt}
          </p>
        ) : null}
      </div>
    </dialog>
  );
}
