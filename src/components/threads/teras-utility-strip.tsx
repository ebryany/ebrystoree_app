import { useEffect, useId, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaArrowRightIcon,
  MetaCloseIcon,
  MetaPackageIcon,
  MetaPlusIcon,
  MetaReceiptIcon,
  MetaWalletIcon,
} from "@/components/icons/meta-icons";
import { TopUpReceiptTicket, type TopUpReceiptData } from "@/components/ebry/order-receipt-ticket";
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
  const [topupReceipt, setTopupReceipt] = useState<TopUpReceiptData | null>(null);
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
        className="teras-utility-strip flex items-center justify-between gap-2 px-4 py-1 xl:hidden"
      >
        <button
          type="button"
          onClick={() => setTopupOpen(true)}
          aria-label={`Saldo ${formatRupiah(balance)}, isi saldo`}
          className="ios-press group inline-flex min-h-11 min-w-0 items-center focus-visible:outline-none"
        >
          <span className="inline-flex h-9 min-w-0 items-center gap-2 rounded-full border border-border bg-card pl-3 pr-2.5 transition-colors group-hover:border-foreground/25 group-focus-visible:ring-2 group-focus-visible:ring-ring">
            <MetaWalletIcon active className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate font-display text-[13px] font-semibold tabular-nums text-foreground">
              {formatRupiah(balance)}
            </span>
            <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-border" />
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#C6F432] px-2 py-0.5 text-[11px] font-semibold text-[#08090A]">
              <MetaPlusIcon className="size-3" aria-hidden="true" />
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
              <MetaReceiptIcon active className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{awaiting} tagihan</span>
              <MetaArrowRightIcon className="size-3" aria-hidden="true" />
            </span>
          </Link>
        ) : activeOrders > 0 ? (
          <Link
            to="/dashboard/pesanan"
            search={{ filter: "active" }}
            className="ios-press group inline-flex min-h-11 shrink-0 items-center focus-visible:outline-none"
          >
            <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-primary/25 bg-primary/8 px-3 text-xs font-semibold text-primary transition-colors group-hover:bg-primary/14 group-focus-visible:ring-2 group-focus-visible:ring-ring">
              <MetaReceiptIcon active className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{activeOrders} diproses</span>
              <MetaArrowRightIcon className="size-3" aria-hidden="true" />
            </span>
          </Link>
        ) : (
          <Link
            to="/dashboard/produk-saya"
            className="ios-press group inline-flex min-h-11 shrink-0 items-center focus-visible:outline-none"
          >
            <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-xs font-medium text-muted-foreground transition-colors group-hover:border-foreground/20 group-hover:text-foreground group-focus-visible:ring-2 group-focus-visible:ring-ring">
              <MetaPackageIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="tabular-nums">
                {entitlements > 0 ? `${entitlements} produk` : "Produk saya"}
              </span>
              <MetaArrowRightIcon className="size-3" aria-hidden="true" />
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
          setTopupReceipt(null);
          setTopupOpen(false);
        }}
        className="ebry-bottom-sheet-dialog fixed inset-x-0 bottom-0 top-auto mx-auto mb-0 mt-auto w-full max-w-[460px] max-h-[90dvh] overflow-y-auto rounded-t-[30px] border-x border-t border-border/80 bg-card p-0 text-foreground shadow-[0_-14px_48px_rgba(15,23,42,0.16)]"
      >
        {topupOpen ? (
          <div className="relative px-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] pt-3.5 sm:px-6">
            <div className="flex items-center justify-center gap-1 pb-2" aria-hidden="true">
              <span className="h-1 w-2.5 rounded-full bg-primary/45" />
              <span className="h-1 w-2.5 rounded-full bg-primary/45" />
              <span className="h-1 w-2.5 rounded-full bg-primary/45" />
              <span className="h-1 w-2.5 rounded-full bg-primary/45" />
            </div>

            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Tutup panel isi saldo"
              className="ios-press absolute right-4 top-3.5 grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <MetaCloseIcon className="size-4" aria-hidden="true" />
            </button>

            {topupReceipt ? (
              <div className="pt-2">
                <h1 id={titleId} className="sr-only">
                  Top-up Saldo Berhasil
                </h1>
                <TopUpReceiptTicket
                  receipt={topupReceipt}
                  onClose={() => dialogRef.current?.close()}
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
                    Saldo aktif saat ini{" "}
                    <strong className="font-semibold tabular-nums text-foreground">
                      {formatRupiah(balance)}
                    </strong>
                  </p>
                </div>

                <TopupPanel
                  onCancel={() => dialogRef.current?.close()}
                  onPaid={(receipt) => {
                    void queryClient.invalidateQueries({ queryKey: ["my-credit"] });
                    if (receipt) {
                      setTopupReceipt({ ...receipt, balanceAfter: balance + receipt.amount });
                    } else {
                      dialogRef.current?.close();
                    }
                  }}
                />
              </>
            )}
          </div>
        ) : null}
      </dialog>
    </>
  );
}
