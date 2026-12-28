import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Loader2,
  Package,
  Receipt,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  Wallet,
} from "@/components/icons/lucide-compat";
import { getNataExecutiveDashboard } from "@/lib/natagamestore/admin-suite-ops.functions";
import { triggerNataDigiflazzAction } from "@/lib/natagamestore/admin.functions";
import { formatIdr, resolveNataHref } from "@/lib/natagamestore/types";
import { NataAdminShell } from "./nata-admin-shell";
import {LiveCenter} from "./nata-live-center";
import { NataAdminBanner, NataAdminStateBlock, NataAdminStatusBadge } from "./nata-admin-ui";
import "./nata-admin-overview.css";

type Dashboard = Extract<
  Awaited<ReturnType<typeof getNataExecutiveDashboard>>,
  { unauthenticated: false; forbidden: false }
>;
type Period = 7 | 30 | 90;
type ChartMetric = "revenue" | "profit" | "count";

const dateLabel = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function formatCompactAxis(val: number, metric: ChartMetric): string {
  if (metric === "count") return `${Math.round(val)}`;
  if (val >= 1_000_000) return `Rp${(val / 1_000_000).toFixed(1)}jt`;
  if (val >= 1_000) return `Rp${Math.round(val / 1_000)}rb`;
  return `Rp${Math.round(val)}`;
}

function InteractiveRevenueChart({
  ledger,
  days,
}: {
  ledger: Dashboard["ledger"];
  days: Period;
}) {
  const [metric, setMetric] = useState<ChartMetric>("revenue");
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const { daily } = ledger;

  const valueOf = (d: Dashboard["ledger"]["daily"][number]) =>
    metric === "revenue" ? d.revenue : metric === "profit" ? d.profit : d.count;

  const peak = Math.max(0, ...daily.map(valueOf));
  const totalMetric = daily.reduce((s, d) => s + valueOf(d), 0);
  const activeDay = activeIdx != null ? daily[activeIdx] : null;

  // SVG coordinates
  const svgW = 680;
  const svgH = 196;
  const padL = 56;
  const padR = 12;
  const padT = 16;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const slotW = daily.length > 0 ? plotW / daily.length : plotW;
  const barW = Math.max(4, Math.min(24, slotW * 0.64));
  const barColor =
    metric === "profit"
      ? "var(--nata-emerald)"
      : metric === "count"
        ? "var(--nata-text)"
        : "var(--nata-accent)";

  const tickIndices =
    daily.length <= 7
      ? daily.map((_, i) => i)
      : [0, Math.floor(daily.length * 0.33), Math.floor(daily.length * 0.66), daily.length - 1];

  return (
    <section className="no-panel">
      <div className="no-panel-head">
        <div>
          <h2>Performa Harian ({days} Hari)</h2>
          <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
            {metric === "revenue"
              ? "Total pembayaran lunas masuk per hari."
              : metric === "profit"
                ? "Estimasi laba bersih tercatat dari pesanan sukses."
                : "Volume transaksi lunas per hari."}
          </p>
        </div>

        <div className="no-metric-pills" role="group" aria-label="Pilih metrik grafik">
          {(
            [
              ["revenue", "Omzet"],
              ["profit", "Laba"],
              ["count", "Order"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={metric === k}
              onClick={() => setMetric(k)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="no-chart-readout">
        {activeDay ? (
          <>
            <strong className="text-[var(--nata-text)]">
              {dateLabel.format(new Date(activeDay.date))}
            </strong>
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Lunas: <strong className="text-[var(--nata-text)]">{activeDay.count}</strong>
              </span>
              <span>
                Omzet:{" "}
                <strong className="text-[var(--nata-text)]">{formatIdr(activeDay.revenue)}</strong>
              </span>
              <span>
                Laba: <strong className="na-ink-good">{formatIdr(activeDay.profit)}</strong>
              </span>
            </div>
          </>
        ) : (
          <>
            <span>
              Total periode:{" "}
              <strong className="text-[var(--nata-text)]">
                {metric === "count" ? `${totalMetric} order lunas` : formatIdr(totalMetric)}
              </strong>
            </span>
            <span>
              Puncak harian:{" "}
              <strong className="text-[var(--nata-text)]">
                {metric === "count" ? `${peak} order` : formatIdr(peak)}
              </strong>
            </span>
          </>
        )}
      </div>

      {peak === 0 ? (
        <p className="no-empty">
          Belum ada data {metric === "profit" ? "laba tercatat" : "pembayaran lunas"} pada rentang{" "}
          {days} hari ini.
        </p>
      ) : (
        <div className="no-svg-wrap" onPointerLeave={() => setActiveIdx(null)}>
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="h-52 w-full"
            role="img"
            aria-label={`Grafik ${metric} harian selama ${days} hari`}
          >
            {/* Horizontal grid lines + Y-axis labels */}
            {[0, 0.5, 1].map((ratio) => {
              const y = padT + plotH * (1 - ratio);
              const val = peak * ratio;
              return (
                <g key={ratio}>
                  <line
                    x1={padL}
                    x2={svgW - padR}
                    y1={y}
                    y2={y}
                    stroke="var(--nata-border)"
                    strokeDasharray={ratio === 0 ? undefined : "4 4"}
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="10"
                    fill="var(--nata-muted)"
                    fontFamily="JetBrains Mono Variable, ui-monospace, monospace"
                  >
                    {formatCompactAxis(val, metric)}
                  </text>
                </g>
              );
            })}

            {/* Interactive vertical columns */}
            {daily.map((day, i) => {
              const v = valueOf(day);
              const h = peak > 0 ? Math.max(v > 0 ? 4 : 0, (v / peak) * plotH) : 0;
              const cx = padL + i * slotW + slotW / 2;
              const isHover = activeIdx === i;
              return (
                <g
                  key={day.date}
                  onPointerEnter={() => setActiveIdx(i)}
                  className="cursor-pointer"
                >
                  <rect
                    x={padL + i * slotW}
                    y={padT}
                    width={slotW}
                    height={plotH}
                    fill={isHover ? "var(--nata-surface-2)" : "transparent"}
                    rx="4"
                  />
                  {h > 0 ? (
                    <rect
                      x={cx - barW / 2}
                      y={padT + plotH - h}
                      width={barW}
                      height={h}
                      rx="4"
                      fill={barColor}
                      opacity={activeIdx === null || isHover ? 1 : 0.48}
                    />
                  ) : null}
                </g>
              );
            })}

            {/* X-axis date ticks */}
            {tickIndices.map((idx) => {
              const day = daily[idx];
              if (!day) return null;
              const cx = padL + idx * slotW + slotW / 2;
              return (
                <text
                  key={idx}
                  x={cx}
                  y={svgH - 6}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--nata-muted)"
                >
                  {dateLabel.format(new Date(day.date))}
                </text>
              );
            })}
          </svg>
        </div>
      )}

      <details className="mt-3 border-t border-[var(--nata-border)] pt-2.5 text-xs">
        <summary className="cursor-pointer font-bold text-[var(--nata-muted)] hover:text-[var(--nata-text)]">
          Lihat rincian tabel harian (UTC)
        </summary>
        <div className="no-scroll mt-2.5" role="region" aria-label="Rincian harian" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Lunas</th>
                <th>Omzet</th>
                <th>Laba</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((day) => (
                <tr key={day.date}>
                  <th scope="row">{dateLabel.format(new Date(day.date))}</th>
                  <td className="nata-mono">{day.count}</td>
                  <td className="nata-mono">{formatIdr(day.revenue)}</td>
                  <td className="nata-mono na-ink-good">{formatIdr(day.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

type OrderRow = {
  id: string;
  invoice_number: string;
  product_name: string;
  game_name: string;
  target_combined: string;
  guest_whatsapp: string;
  payable_amount_idr: number;
  profit_idr?: number;
  payment_status: string;
  fulfillment_status: string;
};

function RecentOrdersPanel({ orders }: { orders: OrderRow[] }) {
  return (
    <section className="no-panel no-orders">
      <div className="no-panel-head">
        <div>
          <h2>Pesanan Terbaru</h2>
          <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
            Status pembayaran QRIS/Saldo dipisahkan jelas dari status pengiriman ke Digiflazz.
          </p>
        </div>
        <a className="no-link" href={resolveNataHref("/admin/pesanan")}>
          Lihat semua
          <ArrowUpRight aria-hidden className="size-3.5" />
        </a>
      </div>
      {orders.length === 0 ? (
        <p className="no-empty">Belum ada pesanan masuk pada toko ini.</p>
      ) : (
        <div className="no-scroll" role="region" aria-label="Pesanan terbaru" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>Produk & Invoice</th>
                <th>Total</th>
                <th>Pembayaran</th>
                <th>Pengiriman</th>
                <th>Tindakan</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id}>
                  <th scope="row">
                    <div className="text-xs font-bold text-[var(--nata-text)]">
                      {order.product_name || order.game_name}
                    </div>
                    <div className="nata-mono text-[11px] text-[var(--nata-muted)]">
                      {order.invoice_number}
                    </div>
                    <details className="mt-1">
                      <summary className="cursor-pointer text-[11px] font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]">
                        Detail tujuan
                      </summary>
                      <div className="mt-0.5 text-[11px] text-[var(--nata-muted)]">
                        {order.game_name} · ID {order.target_combined} · WA {order.guest_whatsapp}
                      </div>
                    </details>
                  </th>
                  <td data-label="Total">
                    <div className="nata-mono text-xs font-extrabold text-[var(--nata-text)]">
                      {formatIdr(order.payable_amount_idr)}
                    </div>
                    {Number(order.profit_idr ?? 0) > 0 ? (
                      <div className="nata-mono text-[10px] font-semibold na-ink-good">
                        +{formatIdr(Number(order.profit_idr))}
                      </div>
                    ) : null}
                  </td>
                  <td data-label="Pembayaran">
                    <NataAdminStatusBadge value={order.payment_status} />
                  </td>
                  <td data-label="Pengiriman">
                    <NataAdminStatusBadge value={order.fulfillment_status} />
                  </td>
                  <td data-label="Tindakan">
                    <a
                      href={resolveNataHref(`/admin/pesanan?q=${encodeURIComponent(order.invoice_number)}`)}
                      className="nata-btn-secondary !min-h-9 !px-2.5 !py-1 !text-[11px]"
                    >
                      Kelola
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function NataAdminOverviewView() {
  const [days, setDays] = useState<Period>(30);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const qc = useQueryClient();

  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ["nata-executive-dashboard", days],
    queryFn: () => getNataExecutiveDashboard({ data: { days } }),
    staleTime: 20_000,
  });

  const d = data && !data.unauthenticated && !data.forbidden ? data : null;

  const handleQuickSync = async () => {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await triggerNataDigiflazzAction({ data: { action: "sync_catalog" } });
      if (res.ok && "syncedCount" in res) {
        setNotice({
          tone: "good",
          text: `Sinkronisasi Digiflazz berhasil (${res.syncedCount} SKU). Aturan keuntungan custom Anda tetap terjaga otomatis.`,
        });
        await qc.invalidateQueries({ queryKey: ["nata-executive-dashboard"] });
      } else if (!res.ok) {
        setNotice({ tone: "bad", text: res.error });
      }
    } catch {
      setNotice({ tone: "bad", text: "Gagal menghubungi server sinkronisasi Digiflazz." });
    } finally {
      setSyncing(false);
    }
  };

  const marginPct =
    d && d.ledger.revenue > 0 ? ((d.ledger.profit / d.ledger.revenue) * 100).toFixed(1) : "0.0";

  type TriageItem = { title: string; hint: string; href: string; tone: "bad" | "warning" };
  const triageItems: TriageItem[] = [];
  if (d) {
    if (d.triage.failedOrReview > 0) {
      triageItems.push({
        title: `${d.triage.failedOrReview} pesanan gagal / perlu ditinjau`,
        hint: `Buka antrean tindakan · ${days} hari`,
        href: "/admin/m/order-queue",
        tone: "bad",
      });
    }
    if (d.triage.pendingOrders > 0) {
      triageItems.push({
        title: `${d.triage.pendingOrders} pengiriman sedang diproses`,
        hint: "Pantau status supplier",
        href: "/admin/m/order-queue",
        tone: "warning",
      });
    }
    if (d.triage.pendingRefundsCount > 0) {
      triageItems.push({
        title: `${d.triage.pendingRefundsCount} pengajuan refund menunggu`,
        hint: "Tinjau pusat refund",
        href: "/admin/m/refunds",
        tone: "warning",
      });
    }
    if (d.triage.qrisTokenBad) {
      triageItems.push({
        title: "Token QRIS ShopeePay kedaluwarsa",
        hint: "Segera perbarui token agar pembayaran otomatis jalan",
        href: "/admin/pembayaran",
        tone: "bad",
      });
    }
    if (d.triage.depositBlocked) {
      triageItems.push({
        title: "Deposit Digiflazz di bawah batas aman",
        hint: "Isi saldo modal agar transaksi tidak tertahan",
        href: "/admin/digiflazz",
        tone: "bad",
      });
    }
    if (d.triage.gangguanSkuCount > 0) {
      triageItems.push({
        title: `${d.triage.gangguanSkuCount} produk gangguan / jam cut-off`,
        hint: "Cek kesehatan katalog Digiflazz",
        href: "/admin/m/sku-health",
        tone: "warning",
      });
    }
  }

  const maxGameRevenue = d ? Math.max(1, ...d.topGames.map((g) => g.revenue)) : 1;

  return (
    <NataAdminShell
      activeNav="overview"
      title="Beranda Toko"
      subtitle="Pusat kendali operasional transaksi, keuntungan produk Digiflazz, QRIS ShopeePay, dan kesehatan layanan."
      actions={
        <>
          <div className="no-period" role="group" aria-label="Periode ringkasan">
            {([7, 30, 90] as const).map((p) => (
              <button key={p} type="button" aria-pressed={p === days} onClick={() => setDays(p)}>
                {p} hari
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="nata-btn-secondary !min-h-10 !px-3.5 !text-xs"
            aria-label="Perbarui data beranda"
          >
            <RefreshCw
              aria-hidden
              className={`size-3.5 ${isFetching ? "motion-safe:animate-spin" : ""}`}
            />
            <span className="hidden sm:inline">Perbarui</span>
          </button>
        </>
      }
    >
      <div className="no-overview" aria-busy={isFetching}>
        {notice ? (
          <NataAdminBanner tone={notice.tone} onDismiss={() => setNotice(null)}>
            {notice.text}
          </NataAdminBanner>
        ) : null}

        {isPending ? (
          <NataAdminStateBlock kind="loading" title="Memuat ringkasan operasional toko..." />
        ) : !d ? (
          <NataAdminStateBlock
            kind={data && "forbidden" in data && data.forbidden ? "forbidden" : "error"}
            title={
              data?.unauthenticated
                ? "Sesi berakhir"
                : data && "forbidden" in data && data.forbidden
                  ? "Ringkasan keuangan dibatasi"
                  : "Gagal memuat ringkasan toko"
            }
            description={
              data && "forbidden" in data && data.forbidden
                ? data.error
                : "Pilih tombol Perbarui di atas untuk memuat ulang data."
            }
          />
        ) : (
          <>
            {isError ? (
              <NataAdminBanner tone="warning">
                Gagal memperbarui data terbaru. Ringkasan terakhir masih ditampilkan.
              </NataAdminBanner>
            ) : null}

            {d.canMonitor&&<LiveCenter/>}
            {/* Command Quick-Action Strip */}
            <div className="no-command-strip">
              <div className="flex items-center gap-3">
                <span
                  className="no-kpi-icon"
                  data-tone={triageItems.length > 0 ? "warning" : "good"}
                >
                  {triageItems.length > 0 ? (
                    <AlertTriangle aria-hidden className="size-4" />
                  ) : (
                    <ShieldCheck aria-hidden className="size-4" />
                  )}
                </span>
                <div>
                  <div className="text-sm font-extrabold text-[var(--nata-text)]">
                    {triageItems.length > 0
                      ? `${triageItems.length} hal memerlukan perhatian operasional`
                      : "Semua sistem transaksi berjalan normal"}
                  </div>
                  <div className="text-xs text-[var(--nata-muted)]">
                    {d.counts.activeSkus} produk Digiflazz aktif · {d.counts.customProfitSkus ?? 0}{" "}
                    SKU & {d.counts.customBrandRules ?? 0} brand menggunakan keuntungan custom
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={resolveNataHref("/admin/m/sku-pricing")}
                  className="nata-btn-primary !min-h-10 !px-3.5 !text-xs"
                >
                  <SlidersHorizontal aria-hidden className="size-3.5" />
                  Atur Keuntungan Produk
                </a>
                <button
                  type="button"
                  onClick={handleQuickSync}
                  disabled={syncing}
                  className="nata-btn-secondary !min-h-10 !px-3.5 !text-xs"
                >
                  {syncing ? (
                    <Loader2 aria-hidden className="size-3.5 animate-spin" />
                  ) : (
                    <RefreshCw aria-hidden className="size-3.5" />
                  )}
                  Sinkron Digiflazz
                </button>
                <a
                  href={resolveNataHref("/admin/pesanan")}
                  className="nata-btn-secondary !min-h-10 !px-3.5 !text-xs"
                >
                  <Receipt aria-hidden className="size-3.5" />
                  Pesanan
                </a>
              </div>
            </div>

            {/* 4-KPI Executive Cards */}
            <section aria-label="Metrik kunci toko" className="no-kpi-grid">
              <article className="no-kpi-card" data-featured="true">
                <div className="no-kpi-head">
                  <span className="no-kpi-label">Omzet Diterima ({days}H)</span>
                  <span className="no-kpi-icon" data-tone="accent">
                    <TrendingUp aria-hidden className="size-4" />
                  </span>
                </div>
                <div>
                  <div className="no-kpi-val">{formatIdr(d.ledger.revenue)}</div>
                  <div className="mt-1 text-xs text-[var(--nata-muted)]">
                    {d.ledger.paidOrders} lunas dari {d.ledger.totalOrders} order (
                    {d.ledger.conversionRate}%)
                  </div>
                </div>
                <div className="no-kpi-foot">
                  <span>Rata-rata {formatIdr(d.ledger.avgOrder)}</span>
                  <a href={resolveNataHref("/admin/m/pnl-report")} className="no-kpi-link">
                    Laporan
                    <ChevronRight aria-hidden className="size-3.5" />
                  </a>
                </div>
              </article>

              <article className="no-kpi-card">
                <div className="no-kpi-head">
                  <span className="no-kpi-label">Laba Bersih Tercatat</span>
                  <span className="no-kpi-icon" data-tone="good">
                    <Activity aria-hidden className="size-4" />
                  </span>
                </div>
                <div>
                  <div className="no-kpi-val" data-tone="good">
                    {formatIdr(d.ledger.profit)}
                  </div>
                  <div className="mt-1 text-xs text-[var(--nata-muted)]">
                    Rasio margin {marginPct}% dari pembayaran lunas
                  </div>
                </div>
                <div className="no-kpi-foot">
                  <span>{d.counts.customProfitSkus ?? 0} SKU custom</span>
                  <a href={resolveNataHref("/admin/m/sku-pricing")} className="no-kpi-link">
                    Atur Laba
                    <ChevronRight aria-hidden className="size-3.5" />
                  </a>
                </div>
              </article>

              <article className="no-kpi-card">
                <div className="no-kpi-head">
                  <span className="no-kpi-label">Saldo Deposit Digiflazz</span>
                  <span
                    className="no-kpi-icon"
                    data-tone={d.triage.depositBlocked ? "warning" : "good"}
                  >
                    <Wallet aria-hidden className="size-4" />
                  </span>
                </div>
                <div>
                  <div
                    className="no-kpi-val"
                    data-tone={d.triage.depositBlocked ? "bad" : undefined}
                  >
                    {d.depositIdr != null ? formatIdr(d.depositIdr) : "Belum dicek"}
                  </div>
                  <div className="mt-1 text-xs text-[var(--nata-muted)]">
                    Mode:{" "}
                    {d.depositSourceMode === "dedicated_nata" ? "Akun Sendiri" : "Shared Server"}
                  </div>
                </div>
                <div className="no-kpi-foot">
                  <span>{d.triage.depositBlocked ? "Perlu isi saldo" : "Guard aktif"}</span>
                  <a href={resolveNataHref("/admin/digiflazz")} className="no-kpi-link">
                    Kelola
                    <ChevronRight aria-hidden className="size-3.5" />
                  </a>
                </div>
              </article>

              <article className="no-kpi-card">
                <div className="no-kpi-head">
                  <span className="no-kpi-label">Antrean & Katalog</span>
                  <span
                    className="no-kpi-icon"
                    data-tone={d.triage.failedOrReview > 0 ? "warning" : "good"}
                  >
                    <Package aria-hidden className="size-4" />
                  </span>
                </div>
                <div>
                  <div
                    className="no-kpi-val"
                    data-tone={d.triage.failedOrReview > 0 ? "warning" : "good"}
                  >
                    {d.triage.failedOrReview > 0
                      ? `${d.triage.failedOrReview} Perlu Cek`
                      : "0 Bermasalah"}
                  </div>
                  <div className="mt-1 text-xs text-[var(--nata-muted)]">
                    {d.counts.activeSkus} SKU aktif · {d.triage.gangguanSkuCount} gangguan/cut-off
                  </div>
                </div>
                <div className="no-kpi-foot">
                  <span>{d.counts.activeGames} game etalase</span>
                  <a href={resolveNataHref("/admin/m/order-queue")} className="no-kpi-link">
                    Buka Antrean
                    <ChevronRight aria-hidden className="size-3.5" />
                  </a>
                </div>
              </article>
            </section>

            {/* Asymmetric 2-Column Workspace */}
            <div className="no-columns">
              <div className="no-stack">
                <InteractiveRevenueChart key={days} ledger={d.ledger} days={days} />

                <RecentOrdersPanel orders={d.recentOrders} />

                <section className="no-panel">
                  <div className="no-panel-head">
                    <div>
                      <h2>Performa per Game & Layanan ({days} Hari)</h2>
                      <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                        Proporsi kontribusi omzet dan laba per produk yang terjual lunas.
                      </p>
                    </div>
                    <a className="no-link" href={resolveNataHref("/admin/katalog")}>
                      Etalase Game
                      <ArrowUpRight aria-hidden className="size-3.5" />
                    </a>
                  </div>
                  {!d.topGames.length ? (
                    <p className="no-empty">Belum ada pesanan lunas pada periode ini.</p>
                  ) : (
                    <div className="space-y-3.5">
                      {d.topGames.map((game) => {
                        const pct = Math.max(6, Math.round((game.revenue / maxGameRevenue) * 100));
                        return (
                          <div key={game.slug}>
                            <div className="flex items-baseline justify-between gap-3 text-xs">
                              <div className="min-w-0">
                                <strong className="text-[var(--nata-text)]">{game.name}</strong>
                                <span className="ml-2 text-[var(--nata-muted)]">
                                  {game.count} lunas
                                </span>
                              </div>
                              <div className="shrink-0 text-right">
                                <strong className="nata-mono text-[var(--nata-text)]">
                                  {formatIdr(game.revenue)}
                                </strong>
                                <span className="nata-mono ml-2 text-[11px] font-bold na-ink-good">
                                  +{formatIdr(game.profit)}
                                </span>
                              </div>
                            </div>
                            <div className="no-game-bar-track" aria-hidden="true">
                              <div className="no-game-bar-fill" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>

              {/* Right Operations Column */}
              <aside className="no-stack" aria-label="Tindakan cepat dan status layanan">
                <section className="no-panel no-attention">
                  <div className="no-panel-head !mb-2">
                    <h2>
                      {triageItems.length > 0 ? (
                        <AlertTriangle aria-hidden className="size-4 text-[var(--nata-gold-text)]" />
                      ) : (
                        <CheckCircle2 aria-hidden className="size-4 text-[var(--nata-emerald)]" />
                      )}
                      {triageItems.length > 0 ? "Perlu Tindakan" : "Antrean Bersih"}
                    </h2>
                    {triageItems.length > 0 ? (
                      <NataAdminStatusBadge label={`${triageItems.length} item`} tone="warning" />
                    ) : null}
                  </div>
                  {triageItems.length === 0 ? (
                    <p className="no-empty">Tidak ada peringatan operasional saat ini.</p>
                  ) : (
                    <div>
                      {triageItems.map((item) => (
                        <a key={item.title} href={resolveNataHref(item.href)} className="no-row">
                          <span className="min-w-0">
                            <strong className="block text-xs text-[var(--nata-text)]">
                              {item.title}
                            </strong>
                            <span className="block text-[11px] text-[var(--nata-muted)]">
                              {item.hint}
                            </span>
                          </span>
                          <ChevronRight
                            aria-hidden
                            className="size-4 shrink-0 text-[var(--nata-muted)]"
                          />
                        </a>
                      ))}
                    </div>
                  )}
                  <a
                    href={resolveNataHref("/admin/pesanan")}
                    className="nata-btn-secondary mt-3 w-full !min-h-10 !text-xs"
                  >
                    Buka Daftar Pesanan
                  </a>
                </section>

                <section className="no-panel">
                  <div className="no-panel-head !mb-2">
                    <h2>Status Infrastruktur</h2>
                  </div>
                  {(
                    [
                      ["QRIS ShopeePay", d.serviceHealth.qris],
                      ["Digiflazz Supplier", d.serviceHealth.digiflazz],
                      ["Email SMTP Struk", d.serviceHealth.smtp],
                      ["WhatsApp Gateway", d.serviceHealth.whatsapp],
                      ["Rekonsiliasi Cron", d.serviceHealth.reconcile],
                    ] as const
                  ).map(([name, info]) => (
                    <a key={name} href={resolveNataHref(info.href)} className="no-row">
                      <span className="min-w-0">
                        <strong className="block text-xs text-[var(--nata-text)]">{name}</strong>
                        <span className="block truncate text-[11px] text-[var(--nata-muted)]">
                          {info.label}
                        </span>
                      </span>
                      <NataAdminStatusBadge
                        label={info.ok ? "Siap" : "Periksa"}
                        tone={info.ok ? "good" : "warning"}
                      />
                    </a>
                  ))}
                </section>

                <section className="no-panel">
                  <div className="no-panel-head !mb-2">
                    <h2>Katalog & Keuntungan</h2>
                  </div>
                  {(
                    [
                      ["Game & PPOB aktif", d.counts.activeGames, "/admin/katalog"],
                      ["Total produk Digiflazz", d.counts.activeSkus, "/admin/m/sku-pricing"],
                      [
                        "Produk ber-laba custom",
                        `${d.counts.customProfitSkus ?? 0} SKU`,
                        "/admin/m/sku-pricing",
                      ],
                      [
                        "Aturan margin per brand",
                        `${d.counts.customBrandRules ?? 0} brand`,
                        "/admin/m/sku-pricing",
                      ],
                      ["Member terdaftar", d.counts.registeredMembers, "/admin/m/members"],
                    ] as const
                  ).map(([label, val, href]) => (
                    <a key={label} href={resolveNataHref(href)} className="no-row text-xs">
                      <span className="text-[var(--nata-muted)]">{label}</span>
                      <strong className="nata-mono text-[var(--nata-text)]">{val}</strong>
                    </a>
                  ))}
                  <a
                    href={resolveNataHref("/admin/m/sku-pricing")}
                    className="nata-btn-primary mt-3 w-full !min-h-10 !text-xs"
                  >
                    <SlidersHorizontal aria-hidden className="size-3.5" />
                    Buka Studio Keuntungan
                  </a>
                </section>

                <details className="no-panel">
                  <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between text-xs font-extrabold text-[var(--nata-text)]">
                    <span>
                      Persiapan Toko ({d.checklist.filter((x) => x.done).length}/{d.checklist.length})
                    </span>
                    <ChevronRight aria-hidden className="size-4 text-[var(--nata-muted)]" />
                  </summary>
                  <div className="mt-2 border-t border-[var(--nata-border)] pt-1">
                    {d.checklist.map((item) => (
                      <a key={item.id} href={resolveNataHref(item.href)} className="no-row text-xs">
                        <span className="pr-2 text-[var(--nata-text)]">
                          {item.id === "order" ? "Terima pembayaran pertama" : item.label}
                        </span>
                        <NataAdminStatusBadge
                          label={item.done ? "Selesai" : "Tinjau"}
                          tone={item.done ? "good" : "neutral"}
                        />
                      </a>
                    ))}
                  </div>
                </details>

                <details className="no-panel">
                  <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between text-xs font-extrabold text-[var(--nata-text)]">
                    <span>Aktivitas Admin Terbaru</span>
                    <ChevronRight aria-hidden className="size-4 text-[var(--nata-muted)]" />
                  </summary>
                  <div className="mt-2 border-t border-[var(--nata-border)] pt-1">
                    {!d.recentAudits.length ? (
                      <p className="no-empty">Belum ada log aktivitas.</p>
                    ) : (
                      d.recentAudits.map(
                        (a: {
                          id: string;
                          action: string;
                          admin_email: string | null;
                          created_at: string;
                        }) => (
                          <div key={a.id} className="no-row text-xs">
                            <span className="min-w-0">
                              <strong className="nata-mono block truncate text-[11px] text-[var(--nata-text)]">
                                {a.action}
                              </strong>
                              <span className="block truncate text-[11px] text-[var(--nata-muted)]">
                                {a.admin_email || "Sistem"}
                              </span>
                            </span>
                            <span className="nata-mono shrink-0 text-[10px] text-[var(--nata-muted)]">
                              {new Date(a.created_at).toLocaleTimeString("id-ID", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                        ),
                      )
                    )}
                  </div>
                </details>
              </aside>
            </div>
          </>
        )}
      </div>
    </NataAdminShell>
  );
}
