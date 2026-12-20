import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  QrCode,
  RefreshCw,
  Server,
  TrendingUp,
} from "@/components/icons/lucide-compat";
import { getNataAdminDashboard } from "@/lib/natagamestore/admin.functions";
import { formatIdr, resolveNataHref } from "@/lib/natagamestore/types";
import { NataAdminShell } from "./nata-admin-shell";

export function NataAdminOverviewView() {
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["nata-admin-dashboard"],
    queryFn: () => getNataAdminDashboard(),
    staleTime: 20_000,
  });

  const d = data && !data.unauthenticated ? data : null;

  return (
    <NataAdminShell
      activeNav="overview"
      title="Ringkasan Operasional"
      subtitle="Pantau kesehatan QRIS, saldo deposit Digiflazz, omzet, laba bersih riil, dan transaksi terbaru."
      actions={
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="nata-btn-secondary"
        >
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
          Segarkan
        </button>
      }
    >
      {isLoading || !d ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="nata-card h-28 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Strip Kesehatan Sistem: langsung memberi keputusan tindakan cepat */}
          <div className="grid gap-3 md:grid-cols-2">
            <a
              href={resolveNataHref("/admin/pembayaran")}
              className="nata-card-interactive flex items-center justify-between gap-4 p-4"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                    d.health.qrisReady
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-amber-500/15 text-amber-300"
                  }`}
                >
                  <QrCode className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--nata-muted)]">
                    QRIS Khusus ShopeePay ({d.health.qrisSidecarUrl})
                  </div>
                  <div className="truncate text-sm font-bold text-[var(--nata-text)]">
                    {d.health.qrisReady
                      ? d.health.qrisLastTokenValid === false
                        ? "Token Shopee Partner Kedaluwarsa"
                        : "Aktif & Siap Menerima Dana"
                      : "Belum Dikonfigurasi"}
                  </div>
                </div>
              </div>
              {d.health.qrisReady && d.health.qrisLastTokenValid !== false ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
              ) : (
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" />
              )}
            </a>

            <a
              href={resolveNataHref("/admin/digiflazz")}
              className="nata-card-interactive flex items-center justify-between gap-4 p-4"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                    d.health.depositBlocked
                      ? "bg-rose-500/15 text-rose-300"
                      : "bg-amber-500/15 text-amber-300"
                  }`}
                >
                  <Server className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--nata-muted)]">
                    Deposit Digiflazz ({d.health.digiflazzSourceMode === "dedicated_nata" ? "Akun Sendiri" : "Shared"})
                  </div>
                  <div className="nata-num text-sm font-bold text-[var(--nata-text)]">
                    {d.health.depositIdr !== null ? formatIdr(d.health.depositIdr) : "Belum dicek"} ·{" "}
                    <span className="font-normal text-[var(--nata-muted)]">{d.health.activeSkuCount} SKU</span>
                  </div>
                </div>
              </div>
              {d.health.depositBlocked ? (
                <span className="rounded-md bg-rose-500/15 px-2 py-1 text-[11px] font-bold text-rose-300">
                  Deposit Guard Aktif
                </span>
              ) : (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
              )}
            </a>
          </div>

          {/* KPI Keuangan Riil */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="nata-card p-4">
              <div className="text-xs font-semibold text-[var(--nata-muted)]">Omzet Hari Ini</div>
              <div className="nata-num mt-2 text-2xl font-extrabold text-[var(--nata-text)]">
                {formatIdr(d.kpi.revenueToday)}
              </div>
              <div className="mt-1 text-xs text-emerald-300">
                Laba riil: {formatIdr(d.kpi.profitToday)} ({d.kpi.ordersToday} trx)
              </div>
            </div>

            <div className="nata-card p-4">
              <div className="text-xs font-semibold text-[var(--nata-muted)]">Omzet 7 Hari Terakhir</div>
              <div className="nata-num mt-2 text-2xl font-extrabold text-[var(--nata-text)]">
                {formatIdr(d.kpi.revenue7d)}
              </div>
              <div className="mt-1 text-xs text-emerald-300">
                Laba riil 7h: {formatIdr(d.kpi.profit7d)}
              </div>
            </div>

            <div className="nata-card p-4">
              <div className="text-xs font-semibold text-[var(--nata-muted)]">Omzet 30 Hari Terakhir</div>
              <div className="nata-num mt-2 text-2xl font-extrabold text-[var(--nata-accent)]">
                {formatIdr(d.kpi.revenue30d)}
              </div>
              <div className="mt-1 text-xs text-emerald-300">
                Laba riil 30h: {formatIdr(d.kpi.profit30d)}
              </div>
            </div>

            <div className="nata-card p-4">
              <div className="text-xs font-semibold text-[var(--nata-muted)]">Status Fulfillment</div>
              <div className="mt-2 flex items-baseline gap-3">
                <span className="nata-num text-2xl font-extrabold text-emerald-300">
                  {d.kpi.totalSucceeded}
                </span>
                <span className="text-xs text-[var(--nata-muted)]">sukses</span>
              </div>
              <div className="mt-1 text-xs text-[var(--nata-muted)]">
                Pending: <strong className="text-amber-300">{d.kpi.totalPending}</strong> · Gagal/Review:{" "}
                <strong className="text-rose-300">{d.kpi.totalFailed}</strong>
              </div>
            </div>
          </div>

          {/* Game Terlaris & Transaksi Terbaru */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="nata-card p-5 lg:col-span-4">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-[var(--nata-accent)]" />
                <h2 className="text-sm font-bold text-[var(--nata-text)]">Produk Terlaris</h2>
              </div>
              {d.topGames.length === 0 ? (
                <p className="mt-4 text-xs text-[var(--nata-muted)]">
                  Belum ada transaksi lunas. Data peringkat otomatis terisi setelah pembeli bertransaksi.
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-[var(--nata-border)]">
                  {d.topGames.map((g) => (
                    <li key={g.slug} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="truncate font-bold text-[var(--nata-text)]">{g.name}</div>
                        <div className="text-[var(--nata-muted)]">{g.count} transaksi</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="nata-num font-bold text-[var(--nata-text)]">
                          {formatIdr(g.revenue)}
                        </div>
                        <div className="nata-num text-emerald-300">+{formatIdr(g.profit)}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="lg:col-span-8 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[var(--nata-text)]">Transaksi Terbaru</h2>
                <a
                  href={resolveNataHref("/admin/pesanan")}
                  className="text-xs font-semibold text-[var(--nata-accent)] hover:underline"
                >
                  Kelola Semua Pesanan
                </a>
              </div>

              <div tabIndex={0} role="region" aria-label="Transaksi terbaru NataGamestore" className="nata-table-wrap">
                <table className="nata-table nata-table-stackable">
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th>Produk & Tujuan</th>
                      <th>Bayar</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.recentOrders.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="text-center text-xs text-[var(--nata-muted)]">
                          Belum ada pesanan masuk.
                        </td>
                      </tr>
                    ) : (
                      d.recentOrders.map((o) => (
                        <tr key={o.id}>
                          <td data-label="Invoice" className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                            {o.invoice_number}
                          </td>
                          <td data-label="Produk">
                            <div className="text-xs font-bold text-[var(--nata-text)]">{o.product_name}</div>
                            <div className="nata-mono text-[11px] text-[var(--nata-muted)]">
                              {o.target_combined} · {o.guest_whatsapp}
                            </div>
                          </td>
                          <td data-label="Bayar" className="nata-num text-xs font-bold text-[var(--nata-text)]">
                            {formatIdr(o.payable_amount_idr)}
                          </td>
                          <td data-label="Status">
                            <span className="rounded bg-[var(--nata-surface-2)] px-2 py-0.5 text-[11px] font-semibold text-[var(--nata-text)]">
                              {o.payment_status} / {o.fulfillment_status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </NataAdminShell>
  );
}
