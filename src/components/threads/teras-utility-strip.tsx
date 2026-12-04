import { useEffect, useId, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Package, Plus, ReceiptText, Wallet, X } from "lucide-react";

import { TopupPanel } from "@/components/ebry/topup-panel";
import { formatRupiah } from "@/lib/format";
import { getCustomerSummary, getMyCredit } from "@/lib/orders.functions";

/**
 * Compact Wallet & Active Order Strip shown below the `xl` breakpoint (`< 1280px`),
 * where the desktop right rail is hidden. Uses real server balance and order counts.
 */
export function TerasUtilityStrip() {
  const queryClient = useQueryClient();
  const [topupOpen, setTopupOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  const fetchSummary = useServerFn(getCustomerSummary);
  const fetchCredit = useServerFn(getMyCredit);

  const { data: summary } = useQuery({
    queryKey: ["customer-summary"],
    queryFn: () => fetchSummary({}),
    staleTime: 60_000,
  });
  const { data: credit } = useQuery({
    queryKey: ["my-credit"],
    queryFn: () => fetchCredit({}),
    staleTime: 60_000,
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (topupOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [topupOpen]);

  // Progressive light-dismiss fallback for browsers without native <dialog closedby="any">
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
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  const balance = credit?.balance ?? 0;
  const awaiting = summary?.awaitingPayment ?? 0;
  const activeOrders = summary?.activeOrders ?? 0;
  const entitlements = summary?.entitlements ?? 0;

  return (
    <>
      <div
        aria-label="Ringkasan saldo dan pesanan"
        className="teras-utility-strip flex items-center justify-between gap-2 border-b border-border/55 bg-card px-3.5 pb-2 pt-2 sm:px-5 xl:hidden"
      >
        <button
          type="button"
          onClick={() => setTopupOpen(true)}
          aria-label={`Saldo ${formatRupiah(balance)}, isi saldo`}
          className="ios-press group inline-flex min-h-11 min-w-0 items-center focus-visible:outline-none"
        >
          <span className="inline-flex h-9 min-w-0 items-center gap-2 rounded-full border border-border/65 bg-surface/80 pl-3 pr-2.5 transition-colors group-hover:border-border group-hover:bg-surface group-focus-visible:ring-2 group-focus-visible:ring-ring">
            <Wallet className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate font-display text-[13px] font-semibold tabular-nums text-foreground">
              {formatRupiah(balance)}
            </span>
            <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-border/85" />
            <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-primary">
              <Plus className="size-3.5" aria-hidden="true" />
              <span>Top up</span>
            </span>
          </span>
        </button>

        {awaiting > 0 ? (
          <Link
            to="/dashboard/pesanan"
            search={{ filter: "unpaid" }}
            className="ios-press group inline-flex min-h-11 shrink-0 items-center focus-visible:outline-none"
          >
            <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-warning/35 bg-warning/10 px-3 text-xs font-semibold text-warning-foreground transition-colors group-hover:bg-warning/15 group-focus-visible:ring-2 group-focus-visible:ring-ring dark:text-warning">
              <ReceiptText className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{awaiting} tagihan</span>
              <ArrowRight className="size-3" aria-hidden="true" />
            </span>
          </Link>
        ) : activeOrders > 0 ? (
          <Link
            to="/dashboard/pesanan"
            search={{ filter: "active" }}
            className="ios-press group inline-flex min-h-11 shrink-0 items-center focus-visible:outline-none"
          >
            <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-primary/25 bg-primary/8 px-3 text-xs font-semibold text-primary transition-colors group-hover:bg-primary/14 group-focus-visible:ring-2 group-focus-visible:ring-ring">
              <ReceiptText className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{activeOrders} diproses</span>
              <ArrowRight className="size-3" aria-hidden="true" />
            </span>
          </Link>
        ) : (
          <Link
            to="/dashboard/produk-saya"
            className="ios-press group inline-flex min-h-11 shrink-0 items-center focus-visible:outline-none"
          >
            <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border/65 bg-surface/55 px-3 text-xs font-medium text-muted-foreground transition-colors group-hover:border-border group-hover:bg-surface group-hover:text-foreground group-focus-visible:ring-2 group-focus-visible:ring-ring">
              <Package className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="tabular-nums">
                {entitlements > 0 ? `${entitlements} produk` : "Produk saya"}
              </span>
              <ArrowRight className="size-3" aria-hidden="true" />
            </span>
          </Link>
        )}
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        {...({ closedby: "any" } as Record<string, string>)}
        onClose={() => {
          if (dialogRef.current) dialogRef.current.returnValue = "";
          setTopupOpen(false);
        }}
        className="teras-sheet-dialog mx-auto mb-0 mt-auto w-full max-w-[28rem] max-h-[88dvh] overflow-y-auto rounded-t-[28px] border border-border/85 bg-card p-0 text-foreground shadow-[var(--elev-3)] sm:m-auto sm:w-[min(100dvw-1.5rem,28rem)] sm:rounded-[28px]"
      >
        {topupOpen ? (
          <div>
            <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-border" />
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border/80 px-5 py-3.5">
              <div>
                <h1 id={titleId} className="font-display text-base font-semibold text-foreground">
                  Isi Saldo Ebrystore
                </h1>
                <p className="text-xs text-muted-foreground">
                  Saldo saat ini:{" "}
                  <strong className="tabular-nums text-foreground">{formatRupiah(balance)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                aria-label="Tutup panel isi saldo"
                className="ios-press grid size-9 shrink-0 place-items-center rounded-full bg-surface text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))]">
              <TopupPanel
                onPaid={() => {
                  void queryClient.invalidateQueries({ queryKey: ["my-credit"] });
                  setTopupOpen(false);
                }}
              />
            </div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
