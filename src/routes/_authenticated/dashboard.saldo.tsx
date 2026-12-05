import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Info, Wallet } from "lucide-react";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import { BankListRow, InlineEmpty } from "@/components/ebry/cards";
import { TopUpReceiptTicket, type TopUpReceiptData } from "@/components/ebry/order-receipt-ticket";
import { TopupPanel } from "@/components/ebry/topup-panel";
import { Button } from "@/components/ui/button";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { useSession } from "@/hooks/use-session";
import { getMyCredit } from "@/lib/orders.functions";
import { formatRupiah } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/dashboard/saldo")({
  head: () => ({
    meta: [
      { title: "Saldo Ebrystore | Ebrystore" },
      {
        name: "description",
        content: "Saldo Ebrystore Anda dari isi saldo maupun refund beserta riwayat penggunaannya.",
      },
      { property: "og:title", content: "Saldo Ebrystore | Ebrystore" },
      { property: "og:description", content: "Lihat saldo dan riwayat mutasi saldo Anda." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SaldoSaya,
});

const SOURCE_LABEL: Record<string, string> = {
  refund: "Refund",
  adjustment: "Penyesuaian",
  reversal: "Koreksi",
  topup: "Isi saldo",
};

function SaldoSaya() {
  const fetchCredit = useServerFn(getMyCredit);
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["my-credit"],
    queryFn: () => fetchCredit({}),
  });
  const [showTopup, setShowTopup] = useState(false);
  const [topupReceipt, setTopupReceipt] = useState<TopUpReceiptData | null>(null);

  const { user } = useSession();
  useRealtimeRefresh({
    channel: "my-credit",
    tables: ["credit_ledger", "credit_topups"],
    filter: user ? `user_id=eq.${user.id}` : undefined,
    enabled: Boolean(user),
    keys: [["my-credit"]],
  });

  const balance = data?.balance ?? 0;
  const items: any[] = data?.items ?? [];

  return (
    <div className="space-y-8">
      <header className="border-b border-border/80 pb-5">
        <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
          Saldo Ebrystore
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Saldo dari isi saldo QRIS maupun refund yang dapat langsung dipakai untuk berbelanja.
        </p>
      </header>

      {isPending ? (
        <AdminLoading label="Memuat saldo..." />
      ) : error || data?.error ? (
        <AdminError message={data?.error ?? "Saldo tidak dapat dimuat."} />
      ) : (
        <>
          {/* Ringkasan saldo unboxed bergaya fintech */}
          <section className="border-b border-border/80 pb-8" aria-label="Saldo aktif">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Saldo aktif
                </p>
                <p className="mt-2 font-display text-4xl font-bold tracking-tight tabular-nums text-foreground sm:text-5xl">
                  {formatRupiah(balance)}
                </p>
                <p className="mt-2 max-w-xl text-xs leading-relaxed text-muted-foreground">
                  Gunakan saldo untuk melunasi pesanan instan atau mengurangi sisa tagihan checkout.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  size="sm"
                  variant={showTopup ? "outline" : "default"}
                  className="min-h-11 px-4 font-semibold"
                  onClick={() => setShowTopup((v) => !v)}
                  aria-expanded={showTopup}
                  aria-controls="panel-isi-saldo"
                >
                  <Wallet className="mr-1.5 size-4" aria-hidden="true" />
                  {showTopup ? "Tutup panel" : "Isi Saldo"}
                </Button>
                <Button asChild variant="outline" size="sm" className="min-h-11 px-4">
                  <Link to="/dashboard/pesanan" search={{ filter: "all" }}>
                    Lihat pesanan
                  </Link>
                </Button>
              </div>
            </div>

            {showTopup ? (
              <div id="panel-isi-saldo" className="mt-6 border-t border-border/80 pt-6">
                <TopupPanel
                  onPaid={async (receipt) => {
                    setShowTopup(false);
                    const updated = await refetch();
                    if (receipt) {
                      setTopupReceipt({
                        ...receipt,
                        balanceAfter: updated.data?.balance ?? balance + receipt.amount,
                      });
                    }
                  }}
                />
              </div>
            ) : null}

            {topupReceipt ? (
              <div className="mt-6">
                <TopUpReceiptTicket
                  receipt={topupReceipt}
                  onClose={() => setTopupReceipt(null)}
                />
              </div>
            ) : null}

            <p className="mt-6 flex items-start gap-2 border-l-2 border-primary/40 pl-3.5 text-xs leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>
                Saldo pembeli belum dapat dicairkan ke rekening bank dan hanya digunakan untuk
                berbelanja di Ebrystore.
              </span>
            </p>
          </section>

          {/* Riwayat mutasi unboxed */}
          <section aria-labelledby="riwayat-heading">
            <div className="flex items-baseline justify-between gap-2 pb-3">
              <h2
                id="riwayat-heading"
                className="font-display text-base font-semibold tracking-tight text-foreground sm:text-lg"
              >
                Riwayat mutasi saldo
              </h2>
              {items.length > 0 ? (
                <span className="text-xs tabular-nums text-muted-foreground">
                  {items.length} catatan
                </span>
              ) : null}
            </div>
            {items.length === 0 ? (
              <div className="border-y border-border/80 py-4">
                <InlineEmpty icon={Wallet} text="Belum ada mutasi saldo." />
              </div>
            ) : (
              <ul className="border-y border-border/80">
                {items.map((e: any, index: number) => {
                  const isCredit = e.direction === "credit";
                  return (
                    <BankListRow
                      key={e.id}
                      className={index >= 6 ? "cv-row" : undefined}
                      icon={isCredit ? ArrowDownLeft : ArrowUpRight}
                      title={`${SOURCE_LABEL[e.source_type] ?? e.source_type}${e.reference ? ` · ${e.reference}` : ""}`}
                      subtitle={new Date(e.created_at).toLocaleString("id-ID", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                      value={`${isCredit ? "+" : "-"}${formatRupiah(Number(e.amount))}`}
                      valueTone={isCredit ? "positive" : "default"}
                    />
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
