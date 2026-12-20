import { useCallback, useEffect, useId, useRef, useState } from "react";
import { X } from "@/components/icons/lucide-compat";
import { ShieldCheckIcon, WalletIcon } from "@/components/icons/ebry/src";

import { TopupPanel } from "@/components/ebry/topup-panel";
import { TopUpReceiptTicket, type TopUpReceiptData } from "@/components/ebry/order-receipt-ticket";
import { formatRupiah } from "@/lib/format";

const TOPUP_APP_STRIP = [
  { name: "DANA", src: "/images/payments/dana.webp" },
  { name: "OVO", src: "/images/payments/ovo.webp" },
  { name: "GoPay", src: "/images/payments/gopay.webp" },
  { name: "ShopeePay", src: "/images/payments/shopeepay.webp" },
] as const;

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
 * Pop-Up Isi Saldo Ebrystore (Precision SaaS Adaptif + Native `<dialog>` Top Layer):
 * - Mobile: bottom sheet halus (`rounded-t-[26px]`) dengan single tactile handle.
 * - Desktop (`sm+`): modal terpusat berbingkai tajam (`sm:inset-0 sm:my-auto sm:rounded-2xl`).
 * - Header terang adaptif (`bg-surface/75`, tanpa blok hitam di Light Mode) menampilkan Saldo Aktif,
 *   Proyeksi Saldo live, dan strip aplikasi QRIS resmi.
 * - Menerapkan `closedby="any"` + fallback pointer light-dismiss + `overscroll-contain` (`modern-web-guidance: dialog`).
 * - Menampilkan `TopUpReceiptTicket` langsung di dalam dialog saat top-up berhasil.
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
  const [selectedAmount, setSelectedAmount] = useState<number>(25_000);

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

  const projectedBalance =
    typeof balance === "number" && selectedAmount >= 10_000
      ? balance + selectedAmount
      : null;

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
        setSelectedAmount(25_000);
        onOpenChange(false);
      }}
      className="ebry-bottom-sheet-dialog fixed inset-x-0 bottom-0 top-auto mx-auto mb-0 mt-auto w-full max-w-[480px] max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-[26px] border-x border-t border-border/80 bg-card p-0 text-foreground shadow-[0_24px_64px_rgba(8,9,10,0.28)] backdrop:overscroll-contain sm:inset-0 sm:my-auto sm:rounded-2xl sm:border"
    >
      {open ? (
        <div className="relative flex flex-col">
          {receipt ? (
            <div className="relative px-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] pt-4 sm:px-6 sm:pb-6">
              <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-border sm:hidden" aria-hidden="true" />
              <button
                type="button"
                onClick={() => void requestClose()}
                aria-label="Tutup panel isi saldo"
                className="ios-press absolute right-4 top-3.5 grid size-9 place-items-center rounded-full border border-border/80 bg-surface text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
              <h1 id={titleId} className="sr-only">
                Top-up Saldo Berhasil
              </h1>
              <div className="pt-2">
                <TopUpReceiptTicket
                  receipt={receipt}
                  onClose={() => void requestClose()}
                />
              </div>
            </div>
          ) : (
            <>
              {/* Clean Precision Balance Header (terang adaptif, tanpa blok hitam) */}
              <div className="relative border-b border-border/80 bg-surface/75 px-5 pb-4.5 pt-3.5 text-foreground sm:px-6 sm:pt-5">
                <div
                  className="mx-auto mb-3 h-1 w-9 rounded-full bg-border sm:hidden"
                  aria-hidden="true"
                />

                <button
                  type="button"
                  onClick={() => void requestClose()}
                  aria-label="Tutup panel isi saldo"
                  className="ios-press absolute right-4 top-3.5 grid size-9 place-items-center rounded-full border border-border/80 bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:right-5 sm:top-4.5"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>

                <div className="pr-11">
                  <p className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#3B6300] dark:text-[#C6F432]">
                    <WalletIcon className="size-3.5" aria-hidden="true" />
                    <span>Saldo Ebrystore</span>
                  </p>
                  <h1
                    id={titleId}
                    className="mt-1 font-display text-[20px] font-bold tracking-[-0.025em] text-foreground sm:text-[21px]"
                  >
                    Isi Saldo Instan
                  </h1>
                </div>

                {/* Live Balance Summary */}
                <div className="mt-3.5 grid grid-cols-2 gap-2 rounded-xl border border-border/85 bg-card p-3 shadow-2xs">
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-medium text-muted-foreground">Saldo aktif</p>
                    <p className="mt-0.5 truncate font-display text-[16px] font-bold tabular-nums text-foreground">
                      {typeof balance === "number" ? formatRupiah(balance) : "Rp 0"}
                    </p>
                  </div>
                  <div className="min-w-0 border-l border-border/80 pl-3">
                    <p className="text-[10.5px] font-medium text-muted-foreground">
                      Estimasi setelah isi
                    </p>
                    <p className="mt-0.5 truncate font-display text-[16px] font-bold tabular-nums text-[#3B6300] dark:text-[#C6F432]">
                      {projectedBalance !== null
                        ? formatRupiah(projectedBalance)
                        : selectedAmount >= 10_000
                          ? `+${formatRupiah(selectedAmount)}`
                          : "Pilih nominal"}
                    </p>
                  </div>
                </div>

                {/* Strip aplikasi QRIS resmi self-hosted */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheckIcon
                      className="size-3.5 shrink-0 text-[#3B6300] dark:text-[#C6F432]"
                      aria-hidden="true"
                    />
                    <span>Otomatis masuk via QRIS</span>
                  </span>
                  <div
                    className="flex items-center gap-1.5"
                    aria-label="Mendukung DANA, OVO, GoPay, dan ShopeePay"
                  >
                    {TOPUP_APP_STRIP.map((app) => (
                      <img
                        key={app.name}
                        src={app.src}
                        alt={app.name}
                        width={18}
                        height={18}
                        loading="lazy"
                        decoding="async"
                        className="size-[18px] rounded-[5px] border border-border/70 bg-white object-contain"
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Body Panel */}
              <div className="px-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] pt-4.5 sm:px-6 sm:pb-6">
                <TopupPanel
                  onAmountChange={setSelectedAmount}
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
              </div>
            </>
          )}
        </div>
      ) : null}
    </dialog>
  );
}
