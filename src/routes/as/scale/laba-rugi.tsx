import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, Plus, Trash2 } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import {
  ScaleCard,
  ScaleMetricTile,
  ScaleSectionHeader,
  ScaleSegmentedControl,
  ScaleStatusPill,
  ScaleTableRegion,
} from "@/components/scale/scale-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatRupiah } from "@/lib/format";
import {
  OPEX_CATEGORIES,
  OPEX_CATEGORY_LABEL,
  currentYearMonth,
  type OpexCategoryKey,
} from "@/lib/scale-economics";
import { getScaleFraudAndForecast } from "@/lib/scale-domains.functions";
import {
  deleteOperatingExpense,
  getScalePulseOverview,
  upsertOperatingExpense,
} from "@/lib/scale-economics.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/as/scale/laba-rugi")({
  component: ScaleLabaRugiPage,
});

function ScaleLabaRugiPage() {
  const qc = useQueryClient();
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [periodMonth, setPeriodMonth] = useState(currentYearMonth());
  const [category, setCategory] = useState<OpexCategoryKey>("vps_server");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [isRecurring, setIsRecurring] = useState(true);

  const fetchOverview = useServerFn(getScalePulseOverview);
  const fetchMom = useServerFn(getScaleFraudAndForecast);
  const saveOpex = useServerFn(upsertOperatingExpense);
  const removeOpex = useServerFn(deleteOperatingExpense);

  const overviewQ = useQuery({
    queryKey: ["scale-overview", days, periodMonth],
    queryFn: () => fetchOverview({ data: { days: Number(days), periodMonth } }),
    staleTime: 20_000,
  });
  const momQ = useQuery({
    queryKey: ["scale-fraud", days],
    queryFn: () => fetchMom({ data: { days: Number(days) } }),
    staleTime: 30_000,
  });

  const addMut = useMutation({
    mutationFn: () =>
      saveOpex({
        data: {
          periodMonth,
          category,
          label: label.trim(),
          amountIdr: Math.round(Number(amount.replace(/[^0-9]/g, ""))),
          isRecurring,
          note: note.trim() || null,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Pos biaya operasional ditambahkan.");
      setLabel("");
      setAmount("");
      setNote("");
      void qc.invalidateQueries({ queryKey: ["scale-overview"] });
    },
    onError: () => toast.error("Gagal menyimpan OPEX."),
  });

  const delMut = useMutation({
    mutationFn: (id: string) => removeOpex({ data: { id } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Pos OPEX dihapus.");
      void qc.invalidateQueries({ queryKey: ["scale-overview"] });
    },
    onError: () => toast.error("Gagal menghapus OPEX."),
  });

  function handleSubmitOpex(e: FormEvent) {
    e.preventDefault();
    const numeric = Math.round(Number(amount.replace(/[^0-9]/g, "")));
    if (label.trim().length < 2) return toast.error("Nama biaya minimal 2 karakter.");
    if (!Number.isFinite(numeric) || numeric <= 0) {
      return toast.error("Nominal biaya harus lebih besar dari Rp0.");
    }
    addMut.mutate();
  }

  if (overviewQ.isPending) return <AdminLoading />;
  if (overviewQ.error || !overviewQ.data?.ok) {
    return (
      <AdminError
        message={
          overviewQ.data && !overviewQ.data.ok
            ? overviewQ.data.error
            : "Laporan Laba Rugi tidak dapat dimuat."
        }
      />
    );
  }

  const res = overviewQ.data;
  const { metrics } = res;
  const rb = metrics.revenueBreakdown;
  const providerRows = Object.entries(res.gatewayByProvider);

  const waterfallRows = [
    { label: "Nilai Transaksi Lunas (GMV)", value: metrics.gmv, kind: "context" as const },
    { label: "Pendapatan Biaya Layanan (Admin Fee)", value: rb.admin_fee ?? 0, kind: "plus" as const },
    { label: "Komisi Produk Digital Seller", value: rb.digital_commission ?? 0, kind: "plus" as const },
    { label: "Komisi Jasa Marketplace", value: rb.service_commission ?? 0, kind: "plus" as const },
    { label: "Pendapatan Fee Penarikan (Withdraw)", value: rb.withdrawal_fee ?? 0, kind: "plus" as const },
    { label: "Selisih Modal Reseller (Spread)", value: rb.reseller_spread ?? 0, kind: "plus" as const },
    {
      label: "Subtotal Pendapatan Platform Bruto",
      value: metrics.platformGrossRevenue,
      kind: "subtotal" as const,
    },
    {
      label: `Biaya Payment Gateway (${metrics.gatewayActualRecordedCount}/${metrics.paidPaymentCount} aktual)`,
      value: -metrics.gatewayCostTotal,
      kind: "minus" as const,
    },
    {
      label: `Biaya Transfer Payout Bank (${metrics.completedWithdrawalCount} payout)`,
      value: -metrics.disbursementCostTotal,
      kind: "minus" as const,
    },
    {
      label: "Kontribusi Margin Transaksi Bersih",
      value: metrics.netTransactionContribution,
      kind: "subtotal" as const,
    },
    {
      label: `Biaya Operasional Bulanan / OPEX (${periodMonth})`,
      value: -metrics.totalOpexIdr,
      kind: "minus" as const,
    },
    {
      label: "Laba / Rugi Bersih (Net Profit / Loss)",
      value: metrics.netProfitIdr,
      kind: "final" as const,
    },
  ];

  const fixedCostPerOrder =
    metrics.paidOrders > 0 ? Math.round(metrics.totalOpexIdr / metrics.paidOrders) : 0;

  function handleExportCsv() {
    const csvLines = [
      ["Komponen", "Nominal_IDR"].join(","),
      ...waterfallRows.map((r) => `"${r.label.replace(/"/g, '""')}",${r.value}`),
    ];
    const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Ebrystore-PnL-${periodMonth}-${days}d.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success("Laporan P&L CSV berhasil diunduh.");
  }

  return (
    <div className="space-y-6 sm:space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Domain 4 &amp; 5 · Waterfall P&amp;L, OPEX &amp; Liabilitas
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            Laporan Laba Rugi &amp; Biaya Operasional
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <span>Bulan OPEX</span>
            <Input
              type="month"
              value={periodMonth}
              onChange={(e) => {
                if (/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)) setPeriodMonth(e.target.value);
              }}
              className="h-10 w-40 rounded-full bg-card px-3 text-xs tabular-nums"
            />
          </label>
          <ScaleSegmentedControl
            label="Periode transaksi"
            value={days}
            onChange={setDays}
            options={[
              { value: "7", label: "7 Hari" },
              { value: "30", label: "30 Hari" },
              { value: "90", label: "90 Hari" },
            ]}
          />
          <Button
            type="button"
            variant="outline"
            className="min-h-10 rounded-full bg-card"
            onClick={handleExportCsv}
          >
            <Download className="size-4" aria-hidden="true" />
            Ekspor CSV
          </Button>
        </div>
      </div>

      {/* Ringkasan 4 Pilar Kas + MoM & Fixed Cost per Order */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ScaleMetricTile
          label="Kontribusi Margin Transaksi"
          value={formatRupiah(metrics.netTransactionContribution)}
          subtext={
            momQ.data?.ok
              ? `Pertumbuhan pendapatan vs periode lalu: ${momQ.data.mom.revGrowthPct >= 0 ? "+" : ""}${momQ.data.mom.revGrowthPct}%`
              : `Bruto ${formatRupiah(metrics.platformGrossRevenue)}`
          }
          tone={metrics.netTransactionContribution >= 0 ? "positive" : "danger"}
        />
        <ScaleMetricTile
          label={`Total OPEX (${periodMonth})`}
          value={formatRupiah(metrics.totalOpexIdr)}
          subtext={`${res.opexItems.length} pos · fixed cost/order ${formatRupiah(fixedCostPerOrder)}`}
        />
        <ScaleMetricTile
          label="Pertumbuhan GMV (MoM)"
          value={
            momQ.data?.ok
              ? `${momQ.data.mom.gmvGrowthPct >= 0 ? "+" : ""}${momQ.data.mom.gmvGrowthPct}%`
              : "-"
          }
          subtext={
            momQ.data?.ok
              ? `Periode lalu: ${formatRupiah(momQ.data.mom.previousGmv)}`
              : "Memuat perbandingan periode..."
          }
          tone={momQ.data?.ok && momQ.data.mom.gmvGrowthPct >= 0 ? "positive" : "neutral"}
        />
        <ScaleMetricTile
          label="Dana Pihak Ketiga (Bukan Profit)"
          value={formatRupiah(metrics.totalThirdPartyLiability)}
          subtext={`Pembeli ${formatRupiah(metrics.buyerCreditLiability)} + Seller ${formatRupiah(metrics.sellerBalanceLiability)}${metrics.negativeSellerCount > 0 ? ` · ${metrics.negativeSellerCount} toko minus` : ""}`}
          tone={metrics.negativeSellerCount > 0 ? "warning" : "neutral"}
        />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        {/* Tabel Waterfall P&L */}
        <ScaleCard contain className="space-y-4">
          <ScaleSectionHeader
            id="pnl-waterfall-heading"
            eyebrow="F-061 · Laporan Laba Rugi Nyata"
            title={`Waterfall P&L (${days} Hari + OPEX ${periodMonth})`}
            description="Memisahkan tegas omzet GMV, pendapatan platform bruto, biaya gateway & transfer bank, hingga laba bersih setelah biaya server dan maintainer."
          />

          <ScaleTableRegion labelledBy="pnl-waterfall-heading">
            <table className="w-full border-separate border-spacing-0 text-left text-xs sm:text-[13px]">
              <caption className="sr-only">Laporan Waterfall Laba Rugi Ebrystore</caption>
              <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
                <tr className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  <th scope="col" className="border-b border-border/70 px-4 py-2.5">
                    Komponen Keuangan
                  </th>
                  <th scope="col" className="border-b border-border/70 px-4 py-2.5 text-right">
                    Nominal (Rp)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {waterfallRows.map((row) => (
                  <tr
                    key={row.label}
                    className={cn(
                      row.kind === "subtotal" && "bg-surface/75 font-semibold",
                      row.kind === "final" && "bg-foreground/[0.04] font-semibold",
                    )}
                  >
                    <th
                      scope="row"
                      className={cn(
                        "px-4 py-3 font-medium text-foreground",
                        (row.kind === "subtotal" || row.kind === "final") && "font-semibold",
                        row.kind === "minus" && "pl-7 text-muted-foreground",
                        row.kind === "plus" && "pl-7 text-muted-foreground",
                      )}
                    >
                      {row.label}
                    </th>
                    <td
                      className={cn(
                        "whitespace-nowrap px-4 py-3 text-right tabular-nums",
                        row.kind === "minus" && "text-destructive",
                        row.kind === "final" &&
                          (row.value >= 0
                            ? "font-display text-base text-emerald-700 dark:text-emerald-400"
                            : "font-display text-base text-destructive"),
                      )}
                    >
                      {row.value < 0 ? "-" : row.kind === "final" && row.value > 0 ? "+" : ""}
                      {formatRupiah(Math.abs(row.value))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScaleTableRegion>

          {/* Breakdown Biaya Gateway per Provider */}
          {providerRows.length > 0 ? (
            <div className="space-y-2 pt-2">
              <p className="text-xs font-semibold text-foreground">
                Rincian Biaya Gateway per Provider ({days} hari)
              </p>
              <div className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-surface/50 px-4 text-xs">
                {providerRows.map(([prov, info]) => (
                  <div key={prov} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div>
                      <span className="font-semibold capitalize text-foreground">{prov}</span>
                      <span className="ml-2 text-muted-foreground tabular-nums">
                        {info.count} transaksi · volume {formatRupiah(info.volume)}
                      </span>
                    </div>
                    <span className="font-semibold tabular-nums text-destructive">
                      -{formatRupiah(info.fee)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </ScaleCard>

        {/* Manajemen OPEX Bulanan */}
        <ScaleCard contain className="space-y-5">
          <ScaleSectionHeader
            eyebrow={`F-062 · OPEX Bulan ${periodMonth}`}
            title="Biaya Operasional Bulanan"
            description="Catat biaya VPS, Supabase, domain/Cloudflare, maintainer, dan iklan agar meteran Break-Even menghitung angka riil."
          />

          {res.canManage ? (
            <form onSubmit={handleSubmitOpex} className="space-y-3 rounded-2xl border border-border/60 bg-surface/60 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="opex-cat" className="text-xs">
                    Kategori
                  </Label>
                  <select
                    id="opex-cat"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as OpexCategoryKey)}
                    className="h-11 w-full rounded-xl border border-input bg-background px-3 text-xs"
                  >
                    {OPEX_CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="opex-amount" className="text-xs">
                    Nominal (Rp)
                  </Label>
                  <Input
                    id="opex-amount"
                    inputMode="numeric"
                    placeholder="Contoh: 450000"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="h-11 rounded-xl tabular-nums text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="opex-label" className="text-xs">
                  Keterangan Pos Biaya
                </Label>
                <Input
                  id="opex-label"
                  placeholder="Contoh: VPS Produksi Tencent 4vCPU + Backup"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  className="h-11 rounded-xl text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="flex min-h-10 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={isRecurring}
                    onChange={(e) => setIsRecurring(e.target.checked)}
                    className="size-4 rounded border-border accent-primary"
                  />
                  Biaya rutin bulanan
                </label>
                <Button
                  type="submit"
                  className="min-h-11 rounded-full px-5"
                  disabled={addMut.isPending}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  {addMut.isPending ? "Menyimpan..." : "Tambah Pos OPEX"}
                </Button>
              </div>
            </form>
          ) : null}

          {res.opexItems.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border/80 p-5 text-center text-xs text-muted-foreground">
              Belum ada biaya operasional yang dicatat untuk bulan {periodMonth}.
            </p>
          ) : (
            <ul className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-background/50">
              {res.opexItems.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-foreground">{item.label}</p>
                    <p className="text-muted-foreground">
                      {OPEX_CATEGORY_LABEL[item.category] ?? item.category}
                      {item.isRecurring ? " · Rutin" : " · Sekali bayar"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-semibold tabular-nums text-foreground">
                      {formatRupiah(item.amountIdr)}
                    </span>
                    {res.canManage ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="min-h-10 min-w-10 rounded-full text-muted-foreground hover:text-destructive"
                        aria-label={`Hapus pos OPEX ${item.label}`}
                        disabled={delMut.isPending}
                        onClick={() => delMut.mutate(item.id)}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {metrics.refundedGmv > 0 ? (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/[0.06] px-4 py-3 text-xs">
              <span className="text-muted-foreground">
                GMV direfund ({metrics.refundCount} kasus dalam {days} hari)
              </span>
              <ScaleStatusPill tone="warn">{formatRupiah(metrics.refundedGmv)}</ScaleStatusPill>
            </div>
          ) : null}
        </ScaleCard>
      </div>
    </div>
  );
}
