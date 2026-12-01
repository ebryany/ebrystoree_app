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
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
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
        className="flex items-center justify-between gap-2 border-b border-border/80 bg-surface/65 px-3.5 py-2 sm:px-5 xl:hidden"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/12 text-primary">
            <Wallet className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[10.5px] font-medium leading-none text-muted-foreground">
              Saldo Ebrystore
            </p>
            <p className="mt-0.5 truncate text-xs font-bold leading-tight tabular-nums text-foreground sm:text-sm">
              {formatRupiah(balance)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTopupOpen(true)}
            className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Top up</span>
          </button>
        </div>

        {awaiting > 0 ? (
          <Link
            to="/dashboard/pesanan"
            search={{ filter: "unpaid" }}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-warning/60 bg-warning/15 px-2.5 text-xs font-semibold text-warning-foreground transition-colors hover:bg-warning/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ReceiptText className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">{awaiting} tagihan</span>
          </Link>
        ) : activeOrders > 0 ? (
          <Link
            to="/dashboard/pesanan"
            search={{ filter: "active" }}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/10 px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ReceiptText className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">{activeOrders} diproses</span>
          </Link>
        ) : (
          <Link
            to="/dashboard/produk-saya"
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface-selected focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Package className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="tabular-nums">
              {entitlements > 0 ? `${entitlements} produk` : "Produk saya"}
            </span>
            <ArrowRight className="size-3 text-muted-foreground" aria-hidden="true" />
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
        className="teras-sheet-dialog m-auto w-[min(100dvw-1.5rem,28rem)] max-h-[88dvh] overflow-y-auto rounded-2xl border border-border bg-card p-0 text-foreground shadow-[var(--elev-3)]"
      >
        {topupOpen ? (
          <div>
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
              <div>
                <h1 id={titleId} className="font-display text-base font-bold text-foreground">
                  Isi Saldo Ebrystore
                </h1>
                <p className="text-xs text-muted-foreground">
                  Saldo saat ini: <strong className="tabular-nums text-foreground">{formatRupiah(balance)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                aria-label="Tutup panel isi saldo"
                className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-4 sm:p-5">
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
