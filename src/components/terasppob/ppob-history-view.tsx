import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Clock,
  PlusCircle,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Wallet,
  XCircle,
} from "lucide-react";

import { formatRupiah } from "@/lib/format";
import {
  formatPpobTargetPreview,
  resolvePpobGroup,
  type PpobGroupKey,
} from "@/lib/terasppob";
import {
  listMyPpobHistory,
  type PpobHistoryOrderItem,
  type PpobHistoryTopupItem,
} from "@/lib/terasppob.functions";
import { cn } from "@/lib/utils";
import { OperatorBadge } from "./ppob-icons";
import { PpobCopyButton } from "./ppob-motion";

type HistoryFilter = "all" | "succeeded" | "pending" | "topup";

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getOrderVisualStatus(item: PpobHistoryOrderItem): {
  label: string;
  tone: "success" | "pending" | "danger";
} {
  if (item.jobState === "succeeded" || item.orderStatus === "completed" || item.orderStatus === "delivered") {
    return { label: "Sukses", tone: "success" };
  }
  if (item.jobState === "failed_refunded" || item.orderStatus === "refunded") {
    return { label: "Auto-Refund", tone: "danger" };
  }
  if (item.orderStatus === "cancelled" || item.orderStatus === "expired") {
    return { label: item.orderStatus === "expired" ? "Kedaluwarsa" : "Dibatalkan", tone: "danger" };
  }
  if (item.orderStatus === "awaiting_payment") {
    return { label: "Menunggu bayar", tone: "pending" };
  }
  if (item.jobState === "review") {
    return { label: "Dalam tinjauan", tone: "pending" };
  }
  return { label: "Diproses", tone: "pending" };
}

function topupSourceLabel(item: PpobHistoryTopupItem): string {
  const src = item.sourceType.toLowerCase();
  if (src.includes("refund")) return "Auto-Refund Saldo";
  if (src.includes("topup") || src.includes("credit")) return "Isi Saldo Ebrystore";
  if (item.note && item.note.trim()) return item.note.trim();
  return "Saldo Masuk";
}

interface PpobHistoryViewProps {
  isLoggedIn: boolean;
  onBack: () => void;
  onOpenOrder: (orderId: string) => void;
  onRepeatOrder: (group: PpobGroupKey, target: string) => void;
  onOpenTopup: () => void;
}

/**
 * Layar Riwayat native TerasPPOB (`/terasppob?layar=riwayat`).
 * Menampilkan transaksi Pulsa/Data/PLN/E-Wallet/Game dengan tombol salin SN instan
 * dan beli lagi, serta riwayat Isi Saldo & Auto-Refund dalam satu tema gelap konsisten.
 */
export function PpobHistoryView({
  isLoggedIn,
  onBack,
  onOpenOrder,
  onRepeatOrder,
  onOpenTopup,
}: PpobHistoryViewProps) {
  const fetchHistory = useServerFn(listMyPpobHistory);
  const [filter, setFilter] = useState<HistoryFilter>("all");

  const historyQ = useQuery({
    queryKey: ["terasppob-history"],
    queryFn: () => fetchHistory({ data: { limit: 25 } }),
    enabled: isLoggedIn,
    staleTime: 15_000,
  });

  const orders = historyQ.data?.orders ?? [];
  const topups = historyQ.data?.topups ?? [];

  const visibleOrders = useMemo(() => {
    if (filter === "topup") return [];
    if (filter === "succeeded") {
      return orders.filter((o) => getOrderVisualStatus(o).tone === "success");
    }
    if (filter === "pending") {
      return orders.filter((o) => getOrderVisualStatus(o).tone === "pending");
    }
    return orders;
  }, [orders, filter]);

  const showTopups = filter === "topup" || filter === "all";

  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl px-4 pb-24 pt-[max(0.75rem,env(safe-area-inset-top))] lg:max-w-none lg:px-0 lg:pb-10 lg:pt-0">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-2 pb-3">
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali ke Beranda TerasPPOB"
            className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-[var(--ppob-text)] transition-colors hover:bg-[var(--ppob-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
          >
            <ArrowLeft className="size-5" aria-hidden="true" />
          </button>
          <h1 className="truncate font-display text-xl font-bold tracking-tight text-[var(--ppob-text)]">
            Riwayat transaksi
          </h1>
        </div>
        {isLoggedIn ? (
          <button
            type="button"
            disabled={historyQ.isFetching}
            onClick={() => void historyQ.refetch()}
            aria-label="Muat ulang riwayat"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-panel)] px-3.5 text-xs font-semibold text-[var(--ppob-text)] transition-colors hover:border-[var(--ppob-line-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
          >
            <RefreshCw className={cn("size-3.5", historyQ.isFetching && "animate-spin")} aria-hidden="true" />
            Muat ulang
          </button>
        ) : null}
      </div>

      {!isLoggedIn ? (
        <section className="ppob-surface-panel mt-2 rounded-[22px] p-6 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-[var(--ppob-green-tint)] text-[#0E7C71]">
            <ReceiptText className="size-6" aria-hidden="true" />
          </span>
          <h2 className="mt-3 font-display text-base font-bold text-[var(--ppob-text)]">
            Masuk untuk melihat riwayat &amp; SN
          </h2>
          <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-[var(--ppob-muted)]">
            Semua transaksi Pulsa, Data, Token PLN, dan bukti Isi Saldo tersimpan aman di akun Ebrystore kamu.
          </p>
          <Link
            to="/auth"
            search={{ next: "/terasppob?layar=riwayat" } as never}
            className="ppob-cta-btn mt-4 inline-flex min-h-11 items-center justify-center rounded-full px-6 text-sm font-bold text-white"
          >
            Masuk sekarang
          </Link>
        </section>
      ) : (
        <>
          {/* Filter Pills */}
          <div className="flex w-full min-w-0 gap-2 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {(
              [
                { key: "all", label: "Semua" },
                { key: "succeeded", label: "Sukses" },
                { key: "pending", label: "Berjalan" },
                { key: "topup", label: "Isi Saldo" },
              ] as Array<{ key: HistoryFilter; label: string }>
            ).map((pill) => (
              <button
                key={pill.key}
                type="button"
                aria-pressed={filter === pill.key}
                onClick={() => setFilter(pill.key)}
                className={cn(
                  "min-h-10 shrink-0 rounded-full px-4 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]",
                  filter === pill.key
                    ? "bg-[#0E7C71] text-white shadow-[0_2px_8px_rgba(14,124,113,0.22)]"
                    : "border border-[var(--ppob-line)] bg-[var(--ppob-panel)] text-[var(--ppob-muted)] hover:text-[var(--ppob-text)]",
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>

          {historyQ.isPending ? (
            <div className="mt-3 space-y-2.5">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-24 animate-pulse rounded-[20px] border border-[var(--ppob-line)] bg-[var(--ppob-panel)]"
                />
              ))}
            </div>
          ) : (
            <div className="mt-2 space-y-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6 lg:space-y-0">
              {/* Daftar Transaksi TerasPPOB */}
              {filter !== "topup" ? (
                <div className={cn("min-w-0", showTopups ? "lg:col-span-8" : "lg:col-span-12")}>
                {visibleOrders.length > 0 ? (
                  <section aria-label="Daftar transaksi TerasPPOB" className="space-y-2.5">
                    {visibleOrders.map((item) => {
                      const status = getOrderVisualStatus(item);
                      const group = resolvePpobGroup(item.category || "Pulsa", item.brand);
                      const targetPreview = item.customerNo
                        ? formatPpobTargetPreview(group, item.customerNo)
                        : item.orderNumber;
                      return (
                        <article
                          key={item.orderId}
                          className="ppob-surface-panel overflow-hidden rounded-[20px] transition-[border-color,box-shadow] duration-150 hover:border-[var(--ppob-line-strong)]"
                        >
                          <div className="p-3.5 sm:p-4">
                            <div className="flex items-start gap-3">
                              <OperatorBadge brand={item.brand || group} size={42} />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-start justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() => onOpenOrder(item.orderId)}
                                    className="min-w-0 text-left focus-visible:outline-none focus-visible:underline"
                                  >
                                    <p className="truncate font-display text-[14.5px] font-bold text-[var(--ppob-text)]">
                                      {item.displayName}
                                    </p>
                                    <p className="mt-0.5 truncate font-mono text-xs text-[var(--ppob-muted)]">
                                      {targetPreview}
                                      {item.customerLabel ? ` · ${item.customerLabel}` : ""}
                                    </p>
                                  </button>
                                  <div className="shrink-0 text-right">
                                    <p className="font-display text-sm font-bold tabular-nums text-[var(--ppob-text)]">
                                      {formatRupiah(item.total)}
                                    </p>
                                    <span
                                      className={cn(
                                        "mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold",
                                        status.tone === "success"
                                          ? "text-[var(--ppob-go-text)]"
                                          : status.tone === "danger"
                                            ? "text-[var(--ppob-danger)]"
                                            : "text-[#D97706]",
                                      )}
                                    >
                                      {status.tone === "success" ? (
                                        <CheckCircle2 className="size-3" aria-hidden="true" />
                                      ) : status.tone === "danger" ? (
                                        <XCircle className="size-3" aria-hidden="true" />
                                      ) : (
                                        <Clock className="size-3" aria-hidden="true" />
                                      )}
                                      {status.label}
                                    </span>
                                  </div>
                                </div>

                                {/* Baris SN / Token jika sudah terbit */}
                                {item.providerSn ? (
                                  <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[var(--ppob-select)]/30 bg-[var(--ppob-field)] px-3 py-2">
                                    <div className="min-w-0">
                                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ppob-go-text)]">
                                        {group === "pln" ? "Token PLN" : "SN Resmi"}
                                      </p>
                                      <p className="truncate font-mono text-xs font-bold text-[var(--ppob-text)]">
                                        {item.providerSn}
                                      </p>
                                    </div>
                                    <PpobCopyButton value={item.providerSn} label="Salin SN" />
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 border-t border-[var(--ppob-line)] bg-[var(--ppob-card-foot)] px-3.5 py-2 sm:px-4">
                            <span className="truncate text-[11px] text-[var(--ppob-muted)]">
                              {formatShortDate(item.createdAt)} · {item.orderNumber}
                            </span>
                            <div className="flex shrink-0 items-center gap-2">
                              {item.customerNo ? (
                                <button
                                  type="button"
                                  onClick={() => onRepeatOrder(group, item.customerNo)}
                                  className="inline-flex min-h-8 items-center gap-1 rounded-full border border-[var(--ppob-line-strong)] bg-[var(--ppob-card)] px-3 text-[11.5px] font-semibold text-[var(--ppob-text)] transition-colors hover:border-[var(--ppob-select)]/60"
                                >
                                  <RotateCcw className="size-3" aria-hidden="true" />
                                  Beli lagi
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => onOpenOrder(item.orderId)}
                                className="inline-flex min-h-8 items-center gap-0.5 rounded-full bg-[#0E7C71] px-3 text-[11.5px] font-semibold text-white transition-colors hover:bg-[#0B665D]"
                              >
                                Struk
                                <ChevronRight className="size-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </section>
                ) : (
                  <section className="ppob-surface-panel rounded-[22px] p-6 text-center">
                    <ReceiptText className="mx-auto size-10 text-[var(--ppob-muted)]" aria-hidden="true" />
                    <p className="mt-3 text-sm font-bold text-[var(--ppob-text)]">
                      Belum ada transaksi TerasPPOB
                    </p>
                    <p className="mt-1 text-xs text-[var(--ppob-muted)]">
                      Mulai beli Pulsa, Paket Data, Token PLN, atau E-Wallet dari Beranda.
                    </p>
                    <button
                      type="button"
                      onClick={onBack}
                      className="ppob-cta-btn mt-4 inline-flex min-h-10 items-center rounded-full px-5 text-xs font-bold text-white"
                    >
                      Mulai transaksi
                    </button>
                  </section>
                )}
                </div>
              ) : null}

              {/* Riwayat Isi Saldo / Kredit Masuk */}
              {showTopups ? (
                <section
                  aria-labelledby="ppob-topup-history-title"
                  className={cn(
                    "min-w-0 space-y-2.5",
                    filter === "topup" ? "lg:col-span-12" : "lg:sticky lg:top-[5.5rem] lg:col-span-4",
                  )}
                >
                  <div className="flex items-center justify-between px-1">
                    <h2
                      id="ppob-topup-history-title"
                      className="font-display text-[15px] font-bold text-[var(--ppob-text)]"
                    >
                      Saldo masuk &amp; Isi Saldo
                    </h2>
                    <button
                      type="button"
                      onClick={onOpenTopup}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#0E7C71] hover:underline"
                    >
                      <PlusCircle className="size-3.5" aria-hidden="true" />
                      Top up
                    </button>
                  </div>

                  {topups.length > 0 ? (
                    <div className="ppob-surface-panel divide-y divide-[var(--ppob-line)] overflow-hidden rounded-[22px]">
                      {topups.slice(0, filter === "topup" ? 25 : 6).map((entry) => (
                        <div key={entry.id} className="flex items-center justify-between gap-3 px-4 py-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--ppob-green-tint)] text-[var(--ppob-go-text)]">
                              <Wallet className="size-4" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-[13.5px] font-bold text-[var(--ppob-text)]">
                                {topupSourceLabel(entry)}
                              </p>
                              <p className="truncate text-[11.5px] text-[var(--ppob-muted)]">
                                {formatShortDate(entry.createdAt)}
                                {entry.reference ? ` · ${entry.reference}` : ""}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 font-display text-sm font-bold tabular-nums text-[var(--ppob-go-text)]">
                            +{formatRupiah(entry.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="ppob-surface-panel rounded-[22px] px-4 py-6 text-center text-xs text-[var(--ppob-muted)]">
                      Belum ada riwayat isi saldo di akun ini.
                    </div>
                  )}
                </section>
              ) : null}

              {/* Pintu ke riwayat marketplace lengkap */}
              <div className="pt-1 text-center lg:col-span-12">
                <Link
                  to="/dashboard/pesanan"
                  search={{ filter: "all" } as never}
                  className="text-xs font-semibold text-[var(--ppob-muted)] hover:text-[var(--ppob-text)] hover:underline"
                >
                  Lihat semua pesanan Marketplace Ebrystore
                </Link>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
