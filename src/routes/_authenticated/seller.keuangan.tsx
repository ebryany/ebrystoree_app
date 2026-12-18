import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaArrowDownLeftIcon,
  MetaArrowUpRightIcon,
  MetaCaretDownIcon,
  MetaInfoIcon,
  MetaReceiptIcon,
  MetaRefreshIcon,
  MetaTimeIcon,
  MetaTrendUpIcon,
  MetaWalletIcon,
} from "@/components/icons/meta-icons";

import {
  SellerFilterTabs,
  SellerPageHeader,
  SellerSectionCard,
} from "@/components/seller/seller-ui";
import { BankListRow, InlineEmpty } from "@/components/ebry/cards";
import { CardSkeleton, ErrorState } from "@/components/ebry/states";
import { WithdrawalPanel } from "@/components/ebry/withdrawal-panel";
import { Button } from "@/components/ui/button";
import { useSession } from "@/hooks/use-session";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { formatRupiah } from "@/lib/format";
import { listSellerLedger } from "@/lib/seller.functions";

export const Route = createFileRoute("/_authenticated/seller/keuangan")({
  head: () => ({
    meta: [
      { title: "Saldo & Pendapatan | Ebrystore" },
      { name: "description", content: "Saldo dan riwayat pendapatan toko digital Anda." },
      { property: "og:title", content: "Saldo & Pendapatan | Ebrystore" },
      { property: "og:description", content: "Lihat saldo dan riwayat pendapatan toko Anda." },
      { property: "og:type", content: "website" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SellerFinance,
});

const SOURCE_LABEL: Record<string, string> = {
  sale: "Penjualan",
  refund: "Refund",
  adjustment: "Penyesuaian",
  reversal: "Koreksi",
  payout: "Penarikan",
};

type LedgerFilter = "all" | "credit" | "debit";

function shortDateTime(value: string | null | undefined) {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "-"
    : d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

function SellerFinance() {
  const { user } = useSession();
  const [filter, setFilter] = useState<LedgerFilter>("all");
  const fetchLedger = useServerFn(listSellerLedger);
  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: ["seller-ledger"],
    queryFn: () => fetchLedger({}),
  });
  useRealtimeRefresh({
    channel: "seller-keuangan",
    tables: ["notifications"],
    filter: user ? `recipient_id=eq.${user.id}` : undefined,
    keys: [["seller-ledger"], ["withdrawal-policy"], ["my-withdrawals"]],
    enabled: Boolean(user),
  });
  // Mutasi ledger dan status payout langsung dari tabelnya; RLS membatasi ke toko sendiri.
  useRealtimeRefresh({
    channel: "seller-keuangan-ledger",
    tables: ["seller_ledger", "withdrawals"],
    keys: [["seller-ledger"], ["withdrawal-policy"], ["my-withdrawals"]],
    enabled: Boolean(user),
  });

  const items: any[] = useMemo(() => data?.items ?? [], [data?.items]);
  const creditItems = useMemo(() => items.filter((e: any) => e.direction === "credit"), [items]);
  const debitItems = useMemo(() => items.filter((e: any) => e.direction !== "credit"), [items]);
  const totalIncome = useMemo(
    () => creditItems.reduce((sum: number, e: any) => sum + Number(e.amount), 0),
    [creditItems],
  );
  const visibleItems = useMemo(() => {
    if (filter === "credit") return creditItems;
    if (filter === "debit") return debitItems;
    return items;
  }, [filter, items, creditItems, debitItems]);

  if (isPending) {
    return (
      <div className="space-y-5">
        <SellerPageHeader
          title="Saldo & Penarikan"
          description="Memuat posisi saldo dan riwayat mutasi toko..."
        />
        <div className="h-44 animate-pulse rounded-[var(--radius-panel)] border border-border bg-muted/60 motion-reduce:animate-none" />
        <CardSkeleton rows={3} />
      </div>
    );
  }

  if (error || data?.error) {
    return (
      <div className="space-y-5">
        <SellerPageHeader title="Saldo & Penarikan" />
        <ErrorState
          title="Saldo toko gagal dimuat"
          description={data?.error ?? "Periksa koneksi lalu coba lagi."}
          onRetry={() => void refetch()}
        />
      </div>
    );
  }

  const balance = data?.balance ?? 0;
  const held = data?.held ?? 0;
  const reserved = data?.reserved ?? 0;
  const releasedTotal = data?.releasedTotal ?? totalIncome;

  return (
    <div className="space-y-5">
      <SellerPageHeader
        title="Saldo & Penarikan"
        description="Kelola dana penjualan yang sudah dilepas, pantau dana tertahan, dan ajukan pencairan ke rekening."
        actions={
          <Button
            variant="outline"
            className="min-h-11 rounded-full px-4"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            <MetaRefreshIcon
              className={isFetching ? "size-4 animate-spin" : "size-4"}
              aria-hidden="true"
            />
            Muat ulang
          </Button>
        }
      />

      {/* Obsidian Balance Vault + 3 kolom breakdown hairline 1px */}
      <section aria-label="Ringkasan posisi dana toko" className="space-y-3.5">
        <div className="seller-vault-surface rounded-2xl border p-5 sm:p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.11em] text-white/75">
                <span className="size-2 rounded-full bg-[#C6F432]" aria-hidden="true" />
                <MetaWalletIcon active className="size-3.5 shrink-0 text-white/80" aria-hidden="true" />
                Saldo tersedia untuk ditarik
              </p>
              <p className="mt-2.5 truncate font-display text-[clamp(2rem,1.5rem+1.6vw,2.75rem)] font-semibold leading-none tracking-[-0.035em] tabular-nums text-white">
                {formatRupiah(balance)}
              </p>
              <p className="mt-2.5 text-xs leading-relaxed text-white/70">
                {balance > 0
                  ? "Dana sudah dilepas dan siap diajukan ke rekening terdaftar."
                  : "Saldo akan bertambah otomatis setelah pembeli mengonfirmasi penerimaan pesanan."}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:flex">
              <a
                href="#tarik-saldo"
                className="ios-press inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-[#C6F432] px-5 text-sm font-semibold text-[#0A0A0B] transition-colors hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <MetaArrowUpRightIcon className="size-4" aria-hidden="true" />
                Tarik saldo
              </a>
              <a
                href="#mutasi-heading"
                className="ios-press inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-white/16 bg-white/[0.06] px-4 text-sm font-semibold text-white transition-colors hover:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F432]"
              >
                <MetaReceiptIcon className="size-4" aria-hidden="true" />
                Mutasi
              </a>
            </div>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-3">
          {[
            {
              icon: MetaTimeIcon,
              label: "Dana ditahan",
              value: held,
              hint: "Estimasi neto menunggu konfirmasi penerimaan pembeli.",
              spanClass: "",
            },
            {
              icon: MetaInfoIcon,
              label: "Cadangan refund",
              value: reserved,
              hint: "Dibekukan selama proses refund aktif.",
              spanClass: "",
            },
            {
              icon: MetaTrendUpIcon,
              label: "Total pendapatan dilepas",
              value: releasedTotal,
              hint: `Akumulasi neto penjualan (${items.length.toLocaleString("id-ID")} mutasi terakhir).`,
              spanClass: "col-span-2 sm:col-span-1",
            },
          ].map((k) => (
            <div
              key={k.label}
              className={`min-w-0 bg-card px-4 py-4 sm:px-5 sm:py-5 ${k.spanClass}`}
            >
              <dt className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground sm:text-xs">
                <k.icon
                  className="size-3.5 shrink-0 text-foreground dark:text-primary"
                  aria-hidden="true"
                />
                <span className="truncate">{k.label}</span>
              </dt>
              <dd className="mt-2 break-words font-display text-lg font-semibold tracking-[-0.025em] tabular-nums text-foreground sm:text-xl">
                {formatRupiah(k.value)}
              </dd>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{k.hint}</p>
            </div>
          ))}
        </dl>

        <details className="ebry-faq-details group rounded-xl border border-border bg-card px-4 text-xs text-muted-foreground">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 py-2 font-medium text-foreground [&::-webkit-details-marker]:hidden">
            <MetaInfoIcon
              className="size-4 shrink-0 text-foreground dark:text-primary"
              aria-hidden="true"
            />
            <span>Bagaimana alur pelepasan dana bekerja?</span>
            <MetaCaretDownIcon
              className="ml-auto size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          <p className="border-t border-border py-3.5 leading-relaxed">
            Pembayaran pembeli terlebih dahulu masuk ke status <strong>Dana ditahan</strong> sampai
            pembeli mengonfirmasi penerimaan. Jika ada pengajuan refund, nominal terkait berpindah
            ke <strong>Cadangan refund</strong> sampai keputusan selesai. Hanya saldo yang sudah
            dilepas yang dapat ditarik ke rekening bank Anda.
          </p>
        </details>
      </section>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Panel tarik saldo: tampil dulu di mobile, sticky di kanan pada desktop. */}
        <div
          id="tarik-saldo"
          className="scroll-mt-24 lg:sticky lg:top-24 lg:order-2 lg:border-l lg:border-border/80 lg:pl-8"
        >
          <WithdrawalPanel available={balance} onChanged={() => void refetch()} />
        </div>

        <SellerSectionCard
          title="Riwayat mutasi"
          description="Seluruh catatan masuk dan keluar pada buku besar toko Anda."
          headingId="mutasi-heading"
          className="lg:order-1"
          bodyClassName="pt-0"
        >
          <div className="pt-2">
            <SellerFilterTabs<LedgerFilter>
              ariaLabel="Filter jenis mutasi"
              value={filter}
              onChange={setFilter}
              items={[
                { key: "all", label: "Semua", count: items.length },
                { key: "credit", label: "Masuk", count: creditItems.length },
                { key: "debit", label: "Keluar", count: debitItems.length },
              ]}
            />
          </div>

          {visibleItems.length === 0 ? (
            <div className="py-6">
              <InlineEmpty
                icon={MetaWalletIcon}
                text={
                  items.length === 0
                    ? "Belum ada mutasi saldo."
                    : "Tidak ada mutasi pada kategori filter ini."
                }
              />
            </div>
          ) : (
            <ul aria-label="Daftar mutasi">
              {visibleItems.map((e: any, index: number) => {
                const credit = e.direction === "credit";
                const baseLabel = SOURCE_LABEL[e.source_type] ?? e.source_type;
                return (
                  <BankListRow
                    key={e.id}
                    className={index >= 6 ? "cv-row" : undefined}
                    icon={credit ? MetaArrowDownLeftIcon : MetaArrowUpRightIcon}
                    title={e.note ? `${baseLabel}: ${e.note}` : baseLabel}
                    subtitle={shortDateTime(e.created_at)}
                    value={`${credit ? "+" : "-"}${formatRupiah(Number(e.amount))}`}
                    valueTone={credit ? "positive" : "warning"}
                  />
                );
              })}
            </ul>
          )}
        </SellerSectionCard>
      </div>
    </div>
  );
}
