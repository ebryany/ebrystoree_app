import { useCallback, useEffect, useId, useRef, useState } from "react";
import { X } from "@/components/icons/lucide-compat";

import { TopupPanel } from "@/components/ebry/topup-panel";
import { TopUpReceiptTicket, type TopUpReceiptData } from "@/components/ebry/order-receipt-ticket";
import { formatRupiah } from "@/lib/format";

let cachedDisplayTransitionSupport: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
  if (
    typeof window === "undefined" ||
    !window.CSS?.supports?.("transition-behavior", "allow-discrete") ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement("div");
  probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  const initialDisplay = window.getComputedStyle(probe).display;
  probe.style.display = "none";
  cachedDisplayTransitionSupport =
    initialDisplay === "block" && window.getComputedStyle(probe).display === "block";
  probe.remove();
  return cachedDisplayTransitionSupport;
}

function supportsTopLayerExit(): boolean {
  return Boolean(
    typeof window !== "undefined" &&
      window.CSS?.supports?.("overlay", "auto") &&
      canTransitionDisplay(),
  );
}

/**
 * Bottom-to-Top Sheet Isi Saldo Ebrystore menggunakan native `<dialog>` Top Layer:
 * - Meluncur halus dari bawah ke atas (`translateY(100%)` -> `0`) dengan `@starting-style`
 *   dan fallback animasi keluar `data-closing` untuk Firefox/Safari (`modern-web-guidance: dialog`,
 *   `animate-to-from-top-layer`).
 * - Indikator 4-segmen aksen primer di puncak sheet, tipografi lega, dan aksi dual-pill penuh.
 * - Langsung menampilkan `TopUpReceiptTicket` di dalam sheet yang sama saat top-up berhasil.
 */
export function TopupBottomSheet({
  open,
  onOpenChange,
  balance,
  onPaid,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  balance?: number | null;
  onPaid: (receipt?: TopUpReceiptData) => void | Promise<void>;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const [receipt, setReceipt] = useState<TopUpReceiptData | null>(null);

  const requestClose = useCallback(async () => {
    const dialog = dialogRef.current;
    if (!dialog || !dialog.open) return;

    if (!supportsTopLayerExit()) {
      dialog.setAttribute("data-closing", "");
      const animations = dialog.getAnimations({ subtree: true });
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((r) => window.setTimeout(r, 400)),
        ]);
      }
      if (!dialog.hasAttribute("data-closing")) return;
      dialog.removeAttribute("data-closing");
    }

    dialog.close();
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      dialog.removeAttribute("data-closing");
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      void requestClose();
    }
  }, [open, requestClose]);

  // Intersep Esc / cancel agar animasi keluar tetap halus di browser tanpa overlay transition
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onCancel = (event: Event) => {
      event.preventDefault();
      void requestClose();
    };
    dialog.addEventListener("cancel", onCancel);
    return () => dialog.removeEventListener("cancel", onCancel);
  }, [requestClose]);

  // Progressive light-dismiss fallback untuk Safari / browser tanpa <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) void requestClose();
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, [requestClose]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.removeAttribute("data-closing");
          dialogRef.current.returnValue = "";
        }
        setReceipt(null);
        onOpenChange(false);
      }}
      className="ebry-bottom-sheet-dialog fixed inset-x-0 bottom-0 top-auto mx-auto mb-0 mt-auto w-full max-w-[460px] max-h-[90dvh] overflow-y-auto rounded-t-[30px] border-x border-t border-border/80 bg-card p-0 text-foreground shadow-[0_-14px_48px_rgba(15,23,42,0.16)]"
    >
      {open ? (
        <div className="relative px-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] pt-3.5 sm:px-6">
          {/* Indikator 4-segmen aksen primer di puncak bottom sheet */}
          <div className="flex items-center justify-center gap-1 pb-2" aria-hidden="true">
            <span className="h-1 w-2.5 rounded-full bg-primary/45" />
            <span className="h-1 w-2.5 rounded-full bg-primary/45" />
            <span className="h-1 w-2.5 rounded-full bg-primary/45" />
            <span className="h-1 w-2.5 rounded-full bg-primary/45" />
          </div>

          <button
            type="button"
            onClick={() => void requestClose()}
            aria-label="Tutup panel isi saldo"
            className="ios-press absolute right-4 top-3.5 grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>

          {receipt ? (
            <div className="pt-2">
              <h1 id={titleId} className="sr-only">
                Top-up Saldo Berhasil
              </h1>
              <TopUpReceiptTicket
                receipt={receipt}
                onClose={() => void requestClose()}
              />
            </div>
          ) : (
            <>
              <div className="px-6 pb-5 pt-2 text-center">
                <h1
                  id={titleId}
                  className="font-display text-[21px] font-bold tracking-[-0.025em] text-foreground"
                >
                  Isi Saldo Ebrystore
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {typeof balance === "number" ? (
                    <>
                      Saldo aktif saat ini{" "}
                      <strong className="font-semibold tabular-nums text-foreground">
                        {formatRupiah(balance)}
                      </strong>
                    </>
                  ) : (
                    "Pilih nominal dan metode untuk isi saldo instan."
                  )}
                </p>
              </div>

              <TopupPanel
                onCancel={() => void requestClose()}
                onPaid={async (paidReceipt) => {
                  await onPaid(paidReceipt);
                  if (paidReceipt) {
                    setReceipt({
                      ...paidReceipt,
                      balanceAfter:
                        typeof balance === "number" ? balance + paidReceipt.amount : null,
                    });
                  } else {
                    void requestClose();
                  }
                }}
              />
            </>
          )}
        </div>
      ) : null}
    </dialog>
  );
}
