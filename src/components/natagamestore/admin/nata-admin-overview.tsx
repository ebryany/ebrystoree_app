import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronRight, RefreshCw } from "@/components/icons/lucide-compat";
import { getNataExecutiveDashboard } from "@/lib/natagamestore/admin-suite-ops.functions";
import { formatIdr, resolveNataHref } from "@/lib/natagamestore/types";
import { NataAdminShell } from "./nata-admin-shell";
import "./nata-admin-overview.css";

type Dashboard = Extract<
  Awaited<ReturnType<typeof getNataExecutiveDashboard>>,
  { unauthenticated: false }
>;
type Period = 7 | 30 | 90;

const statuses: Record<string, [string, string]> = {
  paid: ["Lunas", "good"],
  waiting_payment: ["Menunggu bayar", "neutral"],
  expired: ["Kedaluwarsa", "neutral"],
  cancelled: ["Dibatalkan", "neutral"],
  refunded: ["Dikembalikan", "neutral"],
  queued: ["Dalam antrean", "neutral"],
  pending: ["Menunggu", "warning"],
  dispatching: ["Sedang dikirim", "warning"],
  succeeded: ["Terkirim", "good"],
  failed: ["Gagal", "bad"],
  review: ["Perlu ditinjau", "warning"],
};

function Status({ value }: { value: string }) {
  const [label, tone] = statuses[value] ?? [value || "Belum diketahui", "neutral"];
  return (
    <span className="no-status" data-tone={tone}>
      {label}
    </span>
  );
}

const dateLabel = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function PaymentTrend({ ledger }: { ledger: Dashboard["ledger"] }) {
  const [index, setIndex] = useState<number | null>(null);
  const { daily } = ledger;
  const peak = Math.max(0, ...daily.map((day) => day.revenue));
  const active = daily[index ?? -1];
  if (!peak) return <p className="no-empty">Belum ada pembayaran pada grafik harian.</p>;

  return (
    <figure>
      <figcaption className="no-between">
        <strong>Pembayaran harian</strong>
        <span>
          {active
            ? `${dateLabel.format(new Date(active.date))} · ${active.count} lunas · ${formatIdr(active.revenue)}`
            : `Tertinggi ${formatIdr(peak)}`}
        </span>
      </figcaption>
      <div className="no-chart" onPointerLeave={() => setIndex(null)}>
        {daily.map((day, i) => (
          <div key={day.date} aria-hidden="true" onPointerEnter={() => setIndex(i)}>
            <span style={{ height: `${(100 * day.revenue) / peak}%` }} />
          </div>
        ))}
      </div>
      <div className="no-between no-dates">
        {[0, Math.floor(daily.length / 2), daily.length - 1].map((i) => (
          <span key={i}>{dateLabel.format(new Date(daily[i].date))}</span>
        ))}
      </div>
      <details>
        <summary>Rincian harian (UTC)</summary>
        <div className="no-scroll" role="region" aria-label="Pembayaran harian" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Lunas</th>
                <th>Total</th>
                <th>Laba</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((day) => (
                <tr key={day.date}>
                  <th scope="row">{dateLabel.format(new Date(day.date))}</th>
                  <td>{day.count}</td>
                  <td>{formatIdr(day.revenue)}</td>
                  <td>{formatIdr(day.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

function Attention({ triage: t, days }: { triage: Dashboard["triage"]; days: Period }) {
  const items = [
    t.failedOrReview > 0 && {
      title: `${t.failedOrReview} pesanan gagal atau perlu ditinjau`,
      hint: `Buka antrean · ${days} hari`,
      href: "/admin/m/order-queue",
    },
    t.pendingOrders > 0 && {
      title: `${t.pendingOrders} pengiriman dalam proses`,
      hint: `Pantau antrean · ${days} hari`,
      href: "/admin/m/order-queue",
    },
    t.pendingRefundsCount > 0 && {
      title: `${t.pendingRefundsCount} pengembalian dana menunggu`,
      hint: "Periksa pengajuan",
      href: "/admin/m/refunds",
    },
    t.qrisTokenBad && {
      title: "Token QRIS kedaluwarsa",
      hint: "Perbarui token ShopeePay",
      href: "/admin/pembayaran",
    },
    t.depositBlocked && {
      title: "Saldo pemasok di bawah batas",
      hint: "Periksa deposit Digiflazz",
      href: "/admin/digiflazz",
    },
    t.gangguanSkuCount > 0 && {
      title: `${t.gangguanSkuCount} produk tidak tersedia`,
      hint: "Periksa gangguan dan jam layanan",
      href: "/admin/m/sku-health",
    },
  ].filter((item) => !!item);

  return (
    <section className="no-panel no-attention">
      <h2>
        {items.length > 0 && (
          <AlertTriangle aria-hidden className="size-5 text-[var(--nata-gold-text)]" />
        )}
        {items.length ? "Perlu perhatian" : "Antrean toko"}
      </h2>
      {items.length === 0 && (
        <p className="no-empty">Tidak ada peringatan pada data yang dimuat.</p>
      )}
      {items.map((item) => (
        <a key={item.title} href={resolveNataHref(item.href)} className="no-row">
          <span>
            <strong>{item.title}</strong>
            <small>{item.hint}</small>
          </span>
          <ChevronRight aria-hidden className="size-4 shrink-0" />
        </a>
      ))}
      <a className="no-link" href={resolveNataHref("/admin/pesanan")}>
        Kelola pesanan
      </a>
    </section>
  );
}

type Order = {
  id: string;
  invoice_number: string;
  product_name: string;
  game_name: string;
  target_combined: string;
  guest_whatsapp: string;
  payable_amount_idr: number;
  payment_status: string;
  fulfillment_status: string;
};

function RecentOrders({ orders }: { orders: Order[] }) {
  return (
    <section className="no-panel no-orders">
      <div className="no-between">
        <h2>Pesanan terbaru</h2>
        <a className="no-link" href={resolveNataHref("/admin/pesanan")}>
          Lihat semua
        </a>
      </div>
      {orders.length === 0 ? (
        <p className="no-empty">Belum ada pesanan masuk.</p>
      ) : (
        <div className="no-scroll" role="region" aria-label="Pesanan terbaru" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>Produk dan invoice</th>
                <th>Total</th>
                <th>Pembayaran</th>
                <th>Pengiriman</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id}>
                  <th scope="row">
                    {order.product_name || order.game_name}
                    <small>{order.invoice_number}</small>
                    <details>
                      <summary>Tujuan</summary>
                      <small>
                        {order.game_name} · ID {order.target_combined} · WA {order.guest_whatsapp}
                      </small>
                    </details>
                  </th>
                  <td data-label="Total">
                    <strong>{formatIdr(order.payable_amount_idr)}</strong>
                  </td>
                  <td data-label="Pembayaran">
                    <Status value={order.payment_status} />
                  </td>
                  <td data-label="Pengiriman">
                    <Status value={order.fulfillment_status} />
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

function StoreTools({ data: d }: { data: Dashboard }) {
  const health = d.serviceHealth;
  const done = d.checklist.filter((item) => item.done).length;
  return (
    <aside className="no-stack" aria-label="Operasional toko">
      <section className="no-panel">
        <h2>Status layanan</h2>
        {(
          [
            ["QRIS ShopeePay", health.qris],
            ["Digiflazz", health.digiflazz],
            ["Email", health.smtp],
            ["WhatsApp", health.whatsapp],
            ["Sinkronisasi", health.reconcile],
          ] as const
        ).map(([name, info]) => (
          <a className="no-row" href={resolveNataHref(info.href)} key={name}>
            <span>
              <strong>{name}</strong>
              <small>{info.label}</small>
            </span>
            {info === health.reconcile ||
            (info === health.digiflazz && info.label === "Saldo belum dicek") ? (
              <ChevronRight aria-hidden className="size-4" />
            ) : (
              <span className="no-status" data-tone={info.ok ? "good" : "warning"}>
                {info.ok ? "Siap" : "Periksa"}
              </span>
            )}
          </a>
        ))}
      </section>
      <section className="no-panel">
        <h2>Katalog dan pelanggan</h2>
        {(
          [
            ["Game dan PPOB aktif", d.counts.activeGames, "/admin/katalog"],
            ["Produk di katalog", d.counts.activeSkus, "/admin/m/sku-pricing"],
            ["Member terdaftar", d.counts.registeredMembers, "/admin/m/members"],
            [`Nomor pembeli (${d.days} hari)`, d.counts.uniqueGuests, "/admin/m/members"],
          ] as const
        ).map(([name, count, href]) => (
          <a className="no-row" key={name} href={resolveNataHref(href)}>
            {name}
            <strong>{count}</strong>
          </a>
        ))}
      </section>
      <details className="no-panel">
        <summary>
          Persiapan toko ({done}/{d.checklist.length})
        </summary>
        {d.checklist.map((item) => (
          <a key={item.id} className="no-row" href={resolveNataHref(item.href)}>
            {item.id === "order" ? "Terima pembayaran pada periode ini" : item.label}
            <span data-tone={item.done ? "good" : "neutral"} className="no-status">
              {item.done ? "Selesai" : "Tinjau"}
            </span>
          </a>
        ))}
      </details>
      <details className="no-panel">
        <summary>Pintasan toko</summary>
        {[
          ["Cari nomor seri dan struk", "/admin/m/sn-lookup"],
          ["Ubah harga massal", "/admin/m/bulk-reprice"],
          ["Daftar pengguna", "/admin/m/members"],
          ["Pengaturan toko", "/admin/pengaturan"],
        ].map(([label, href]) => (
          <a key={href} href={resolveNataHref(href)} className="no-row">
            {label}
          </a>
        ))}
      </details>
    </aside>
  );
}

export function NataAdminOverviewView() {
  const [days, setDays] = useState<Period>(30);
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ["nata-executive-dashboard", days],
    queryFn: () => getNataExecutiveDashboard({ data: { days } }),
    staleTime: 20_000,
  });
  const d = data && !data.unauthenticated ? data : null;

  return (
    <NataAdminShell
      activeNav="overview"
      title="Beranda Toko"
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
            className="nata-btn-secondary min-h-11 min-w-11"
            aria-label="Perbarui data"
          >
            <RefreshCw
              aria-hidden
              className={`size-4 ${isFetching ? "motion-safe:animate-spin" : ""}`}
            />
            <span className="hidden sm:inline">Perbarui</span>
          </button>
        </>
      }
    >
      <div className="no-overview" aria-busy={isFetching}>
        {isPending ? (
          <p role="status" className="no-panel">
            Memuat ringkasan toko…
          </p>
        ) : !d ? (
          <p role="alert" className="no-panel">
            {data?.unauthenticated
              ? "Sesi berakhir. Silakan masuk kembali."
              : "Ringkasan gagal dimuat. Pilih Perbarui untuk mencoba lagi."}
          </p>
        ) : (
          <>
            {isError && (
              <p role="alert">Gagal memperbarui data. Ringkasan terakhir masih ditampilkan.</p>
            )}
            <div className="no-columns">
              <div className="no-stack">
                <section className="no-panel no-finance">
                  <div className="no-between">
                    <h2>Ringkasan {days} hari</h2>
                    <a className="no-link" href={resolveNataHref("/admin/m/pnl-report")}>
                      Laporan keuangan
                    </a>
                  </div>
                  <dl className="no-metrics">
                    <div>
                      <dt>Pembayaran diterima</dt>
                      <dd>{formatIdr(d.ledger.revenue)}</dd>
                      <small>Termasuk pesanan belum terkirim</small>
                    </div>
                    <div>
                      <dt>Laba tercatat</dt>
                      <dd>{formatIdr(d.ledger.profit)}</dd>
                      <small>Dari pesanan lunas</small>
                    </div>
                    <div>
                      <dt>Pesanan lunas</dt>
                      <dd>
                        {d.ledger.paidOrders} <span>/ {d.ledger.totalOrders}</span>
                      </dd>
                      <small>{d.ledger.conversionRate}% dari semua pesanan</small>
                    </div>
                  </dl>
                  <PaymentTrend key={days} ledger={d.ledger} />
                </section>
                <RecentOrders orders={d.recentOrders} />
                <section className="no-panel">
                  <h2>Pembayaran per layanan · {days} hari</h2>
                  {!d.topGames.length && <p className="no-empty">Belum ada pesanan lunas.</p>}
                  {d.topGames.map((game) => (
                    <div className="no-row" key={game.slug}>
                      <span>
                        <strong>{game.name}</strong>
                        <small>{game.count} pembayaran</small>
                      </span>
                      <span className="text-right">
                        <strong>{formatIdr(game.revenue)}</strong>
                        <small>Laba {formatIdr(game.profit)}</small>
                      </span>
                    </div>
                  ))}
                </section>
                <details className="no-panel">
                  <summary>Aktivitas admin terbaru</summary>
                  {!d.recentAudits.length && <p className="no-empty">Belum ada aktivitas.</p>}
                  {d.recentAudits.map(
                    (a: {
                      id: string;
                      action: string;
                      admin_email: string | null;
                      created_at: string;
                    }) => (
                      <div key={a.id} className="no-row">
                        <span>
                          {a.action}
                          <small>{a.admin_email || "Sistem"}</small>
                        </span>
                        <time dateTime={a.created_at}>
                          {new Date(a.created_at).toLocaleString("id-ID", {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </time>
                      </div>
                    ),
                  )}
                  <a className="no-link" href={resolveNataHref("/admin/m/security")}>
                    Semua aktivitas
                  </a>
                </details>
              </div>
              <div className="no-stack">
                <Attention triage={d.triage} days={days} />
                <StoreTools data={d} />
              </div>
            </div>
            <details className="no-panel">
              <summary>Cara membaca ringkasan</summary>
              <p>
                Periode mengikuti tanggal pesanan dibuat. Pembayaran lunas belum tentu sudah
                terkirim. Periksa kolom pengiriman sebelum menindaklanjuti pesanan.
              </p>
              <p>
                Pesanan terbaru menampilkan hingga delapan pesanan lintas periode. Status layanan
                dan pengajuan pengembalian dana tidak mengikuti filter hari.
              </p>
              <p>
                Rata-rata pembayaran per pesanan lunas: {formatIdr(d.ledger.avgOrder)}. Nilai
                setelah pengembalian dana: {formatIdr(d.ledger.netRevenue)}. Pengembalian yang
                dikurangkan ({formatIdr(d.ledger.refundedTotal)}) tidak dibatasi periode, sehingga
                angka ini tidak mewakili pendapatan bersih periode tersebut.
              </p>
            </details>
          </>
        )}
      </div>
    </NataAdminShell>
  );
}
