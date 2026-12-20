import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from "@/components/icons/lucide-compat";
import { getNataExecutiveDashboard } from "@/lib/natagamestore/admin-suite-ops.functions";
import { formatIdr, resolveNataHref } from "@/lib/natagamestore/types";
import { NataAdminShell } from "./nata-admin-shell";

export function NataAdminOverviewView() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["nata-executive-dashboard", days],
    queryFn: () => getNataExecutiveDashboard({ data: { days } }),
    staleTime: 20_000,
  });

  const d = data && !data.unauthenticated ? data : null;

  const urgentItems = d
    ? [
        d.triage.failedOrReview > 0
          ? {
              label: `${d.triage.failedOrReview} pesanan gagal / perlu review`,
              cta: "Tangani antrean",
              href: "/admin/m/order-queue",
            }
          : null,
        d.triage.pendingRefundsCount > 0
          ? {
              label: `${d.triage.pendingRefundsCount} pengajuan refund menunggu`,
              cta: "Buka refund",
              href: "/admin/m/refunds",
            }
          : null,
        d.triage.qrisTokenBad
          ? {
              label: "Token Shopee Partner kedaluwarsa",
              cta: "Perbarui token",
              href: "/admin/pembayaran",
            }
          : null,
        d.triage.depositBlocked
          ? {
              label: "Saldo deposit Digiflazz di bawah batas kritis (Deposit Guard aktif)",
              cta: "Cek saldo",
              href: "/admin/digiflazz",
            }
          : null,
        d.triage.gangguanSkuCount > 0
          ? {
              label: `${d.triage.gangguanSkuCount} produk sedang gangguan / jam cut-off`,
              cta: "Pantau SKU",
              href: "/admin/m/sku-health",
            }
          : null,
      ].filter((x): x is { label: string; cta: string; href: string } => Boolean(x))
    : [];

  const checklistDone = d ? d.checklist.filter((c) => c.done).length : 0;
  const maxDailyRev = d ? Math.max(1, ...d.ledger.daily.map((b) => b.revenue)) : 1;

  return (
    <NataAdminShell
      activeNav="overview"
      title="Beranda Toko"
      subtitle="Pantau antrean mendesak, omzet & laba bersih riil, kesehatan QRIS/Digiflazz/SMTP/WhatsApp, dan transaksi terbaru."
      actions={
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="nata-btn-secondary !text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
          Perbarui Data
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
          {/* ZONA 1: Triase Antrean Mendesak ala Dashboard Admin Ebrystore */}
          <section className="space-y-3">
            {urgentItems.length > 0 ? (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/8 p-4">
                <div className="flex items-center gap-2 text-xs font-extrabold text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>Perlu Dicek Sekarang ({urgentItems.length} item)</span>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {urgentItems.map((item) => (
                    <a
                      key={item.href}
                      href={resolveNataHref(item.href)}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] px-3 py-2.5 text-xs hover:border-[var(--nata-accent)]"
                    >
                      <span className="font-semibold text-[var(--nata-text)]">{item.label}</span>
                      <span className="shrink-0 font-bold text-[var(--nata-accent)]">{item.cta}</span>
                    </a>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/8 px-4 py-3 text-xs">
                <div className="flex items-center gap-2 font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Semua transaksi, QRIS, dan saldo supplier berjalan lancar tanpa antrean macet.</span>
                </div>
                <details className="nata-adm-details">
                  <summary className="font-bold text-[var(--nata-muted)]">Pintasan Cepat</summary>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <a href={resolveNataHref("/admin/m/sn-lookup")} className="nata-btn-secondary !py-1 !px-2.5 !text-xs">
                      Cari SN & Struk WA
                    </a>
                    <a href={resolveNataHref("/admin/m/bulk-reprice")} className="nata-btn-secondary !py-1 !px-2.5 !text-xs">
                      Ubah Harga Massal
                    </a>
                    <a href={resolveNataHref("/admin/m/members")} className="nata-btn-secondary !py-1 !px-2.5 !text-xs">
                      Daftar Pengguna
                    </a>
                    <a href={resolveNataHref("/admin/pengaturan")} className="nata-btn-secondary !py-1 !px-2.5 !text-xs">
                      Pengaturan Website
                    </a>
                  </div>
                </details>
              </div>
            )}
          </section>

          {/* ZONA 2: Asymmetric Financial Ledger & Grafik Tren (7H | 30H | 90H) */}
          <section className="nata-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-[var(--nata-text)]">
                  Ringkasan Keuangan & Tren Penjualan
                </h2>
                <p className="text-xs text-[var(--nata-muted)]">
                  Omzet lunas, laba bersih riil (setelah modal Digiflazz & diskon), serta grafik harian.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-0.5">
                  {([7, 30, 90] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setDays(p)}
                      className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors ${
                        days === p
                          ? "bg-[var(--nata-surface)] text-[var(--nata-text)] shadow-xs"
                          : "text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                      }`}
                    >
                      {p}H
                    </button>
                  ))}
                </div>
                <a
                  href={resolveNataHref("/admin/m/pnl-report")}
                  className="nata-btn-secondary !py-1.5 !px-3 !text-xs"
                >
                  Laporan Lengkap
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-[1.25fr_1.75fr]">
              {/* Kiri: Hero KPI + 3 KPI Pendukung */}
              <div className="space-y-3">
                <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-4">
                  <div className="text-xs font-semibold text-[var(--nata-muted)]">
                    Pendapatan Bersih ({days} Hari)
                  </div>
                  <div className="nata-num mt-1.5 text-3xl font-extrabold text-[var(--nata-text)]">
                    {formatIdr(d.ledger.netRevenue)}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    <span className="nata-num font-bold text-emerald-300">
                      Laba bersih riil: {formatIdr(d.ledger.profit)}
                    </span>
                    <span className="nata-num text-[var(--nata-muted)]">
                      Kotor: {formatIdr(d.ledger.revenue)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] p-3">
                    <div className="text-[11px] font-semibold text-[var(--nata-muted)]">Pesanan</div>
                    <div className="nata-num mt-1 text-lg font-extrabold text-[var(--nata-text)]">
                      {d.ledger.totalOrders}
                    </div>
                    <div className="text-[11px] text-emerald-300">{d.ledger.paidOrders} lunas</div>
                  </div>
                  <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] p-3">
                    <div className="text-[11px] font-semibold text-[var(--nata-muted)]">Rasio Lunas</div>
                    <div className="nata-num mt-1 text-lg font-extrabold text-[var(--nata-text)]">
                      {d.ledger.conversionRate}%
                    </div>
                    <div className="text-[11px] text-[var(--nata-muted)]">dari checkout</div>
                  </div>
                  <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] p-3">
                    <div className="text-[11px] font-semibold text-[var(--nata-muted)]">Rata-Rata</div>
                    <div className="nata-num mt-1 text-sm font-extrabold text-[var(--nata-text)]">
                      {formatIdr(d.ledger.avgOrder)}
                    </div>
                    <div className="text-[11px] text-[var(--nata-muted)]">per order</div>
                  </div>
                </div>
              </div>

              {/* Kanan: Grafik Tren Batang Harian Bersih */}
              <div className="flex flex-col justify-between rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[var(--nata-text)]">Tren Omzet Harian ({days} Hari)</span>
                  <span className="nata-mono text-[11px] text-[var(--nata-muted)]">
                    Puncak: {formatIdr(maxDailyRev)}
                  </span>
                </div>
                <div className="mt-4 flex h-36 items-end gap-1" role="img" aria-label={`Grafik tren omzet ${days} hari`}>
                  {d.ledger.daily.slice(-Math.min(days, 30)).map((b) => {
                    const pct = Math.max(4, Math.round((b.revenue / maxDailyRev) * 100));
                    return (
                      <div
                        key={b.date}
                        title={`${b.date}: Omzet ${formatIdr(b.revenue)} · Laba ${formatIdr(b.profit)} (${b.count} trx)`}
                        className="group relative flex flex-1 flex-col items-center justify-end h-full"
                      >
                        <div
                          className="w-full rounded-t-sm transition-all"
                          style={{
                            height: `${pct}%`,
                            backgroundColor: b.revenue > 0 ? "var(--nata-accent)" : "var(--nata-border-strong)",
                            opacity: b.revenue > 0 ? 0.9 : 0.45,
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="mt-2 flex justify-between text-[10px] text-[var(--nata-subtle)] nata-mono">
                  <span>{d.ledger.daily[Math.max(0, d.ledger.daily.length - Math.min(days, 30))]?.date ?? ""}</span>
                  <span>Hari ini</span>
                </div>
              </div>
            </div>
          </section>

          {/* ZONA 3: 2-Kolom Operasional ala Ebrystore (Kiri: Utama, Kanan: Rail 336px) */}
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_336px]">
            {/* Kolom Utama Kiri */}
            <div className="space-y-6 min-w-0">
              {/* Checklist 5 Langkah Persiapan Owner Baru */}
              <details
                open={checklistDone < d.checklist.length}
                className="nata-adm-details nata-card p-4"
              >
                <summary className="text-sm font-extrabold text-[var(--nata-text)]">
                  <span>Checklist Siap Jualan Owner ({checklistDone}/{d.checklist.length})</span>
                  <span className="ml-auto rounded-full border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-2 py-0.5 text-[11px] font-bold text-[var(--nata-accent)]">
                    {checklistDone === d.checklist.length ? "Lengkap" : "Lanjutkan Setup"}
                  </span>
                </summary>
                <div className="mt-3 grid gap-2 border-t border-[var(--nata-border)] pt-3 sm:grid-cols-2">
                  {d.checklist.map((c, idx) => (
                    <a
                      key={c.id}
                      href={resolveNataHref(c.href)}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2 text-xs hover:border-[var(--nata-accent)]"
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold ${
                            c.done
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-[var(--nata-surface)] text-[var(--nata-muted)] border border-[var(--nata-border-strong)]"
                          }`}
                        >
                          {c.done ? "✓" : idx + 1}
                        </span>
                        <span className={c.done ? "line-through text-[var(--nata-muted)]" : "font-semibold text-[var(--nata-text)]"}>
                          {c.label}
                        </span>
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--nata-muted)]" />
                    </a>
                  ))}
                </div>
              </details>

              {/* Tabel Pesanan Terbaru */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold text-[var(--nata-text)]">Pesanan Terbaru</h2>
                  <a
                    href={resolveNataHref("/admin/pesanan")}
                    className="text-xs font-bold text-[var(--nata-accent)] hover:underline"
                  >
                    Kelola Semua Pesanan
                  </a>
                </div>
                <div tabIndex={0} role="region" aria-label="Pesanan terbaru" className="nata-table-wrap">
                  <table className="nata-table nata-table-stackable">
                    <thead>
                      <tr>
                        <th>Invoice</th>
                        <th>Produk & Tujuan</th>
                        <th>Total</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.recentOrders.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">
                            Belum ada pesanan masuk. Setelah transaksi pertama masuk, status bayar & pengiriman otomatis muncul di sini.
                          </td>
                        </tr>
                      ) : (
                        d.recentOrders.map((o: any) => (
                          <tr key={o.id}>
                            <td data-label="Invoice" className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                              {o.invoice_number}
                            </td>
                            <td data-label="Produk">
                              <div className="text-xs font-bold text-[var(--nata-text)]">
                                {o.game_name} · {o.product_name}
                              </div>
                              <div className="nata-mono text-[11px] text-[var(--nata-muted)]">
                                {o.target_combined} · {o.guest_whatsapp}
                              </div>
                            </td>
                            <td data-label="Total" className="nata-num text-xs font-bold text-[var(--nata-text)]">
                              {formatIdr(o.payable_amount_idr)}
                            </td>
                            <td data-label="Status">
                              <span className="rounded border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-2 py-0.5 text-[11px] font-semibold">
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

              {/* Game Terlaris */}
              <div className="nata-card p-5">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-[var(--nata-accent)]" />
                  <h2 className="text-sm font-extrabold text-[var(--nata-text)]">Game & Layanan Terlaris</h2>
                </div>
                {d.topGames.length === 0 ? (
                  <p className="mt-3 text-xs text-[var(--nata-muted)]">
                    Belum ada transaksi lunas pada periode ini.
                  </p>
                ) : (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {d.topGames.map((g) => (
                      <div
                        key={g.slug}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-bold text-[var(--nata-text)]">{g.name}</div>
                          <div className="text-[11px] text-[var(--nata-muted)]">{g.count} transaksi</div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="nata-num font-bold text-[var(--nata-text)]">{formatIdr(g.revenue)}</div>
                          <div className="nata-num text-[11px] text-emerald-300">+{formatIdr(g.profit)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Rail Konteks Kanan 336px (Kesehatan Layanan + Katalog & Pengguna + Audit Terkini) */}
            <aside className="space-y-4">
              <div className="nata-card p-4 space-y-3">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-[var(--nata-muted)]">
                  Kesehatan Layanan
                </h2>
                <div className="divide-y divide-[var(--nata-border)]">
                  {(
                    [
                      ["QRIS ShopeePay (:3046)", d.serviceHealth.qris],
                      ["Supplier Digiflazz", d.serviceHealth.digiflazz],
                      ["Email SMTP / Mailgun", d.serviceHealth.smtp],
                      ["WhatsApp Gateway", d.serviceHealth.whatsapp],
                      ["Sinkron Otomatis", d.serviceHealth.reconcile],
                    ] as const
                  ).map(([name, info]) => (
                    <a
                      key={name}
                      href={resolveNataHref(info.href)}
                      className="flex items-center justify-between gap-2 py-2.5 text-xs hover:text-[var(--nata-accent)]"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[var(--nata-text)]">{name}</div>
                        <div className="truncate text-[11px] text-[var(--nata-muted)]">{info.label}</div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          info.ok
                            ? "bg-emerald-500/12 text-emerald-300"
                            : "bg-amber-500/12 text-amber-300"
                        }`}
                      >
                        {info.ok ? "OK" : "Cek"}
                      </span>
                    </a>
                  ))}
                </div>
              </div>

              <div className="nata-card p-4 space-y-3">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-[var(--nata-muted)]">
                  Katalog & Pengguna
                </h2>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <a href={resolveNataHref("/admin/katalog")} className="rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-2.5">
                    <div className="text-[11px] text-[var(--nata-muted)]">Game & PPOB</div>
                    <div className="nata-num mt-0.5 text-lg font-extrabold">{d.counts.activeGames}</div>
                  </a>
                  <a href={resolveNataHref("/admin/m/sku-pricing")} className="rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-2.5">
                    <div className="text-[11px] text-[var(--nata-muted)]">SKU Tayang</div>
                    <div className="nata-num mt-0.5 text-lg font-extrabold">{d.counts.activeSkus}</div>
                  </a>
                  <a href={resolveNataHref("/admin/m/members")} className="rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-2.5">
                    <div className="text-[11px] text-[var(--nata-muted)]">Member Daftar</div>
                    <div className="nata-num mt-0.5 text-lg font-extrabold">{d.counts.registeredMembers}</div>
                  </a>
                  <a href={resolveNataHref("/admin/m/members")} className="rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-2.5">
                    <div className="text-[11px] text-[var(--nata-muted)]">Pembeli Guest</div>
                    <div className="nata-num mt-0.5 text-lg font-extrabold">{d.counts.uniqueGuests}</div>
                  </a>
                </div>
              </div>

              <div className="nata-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--nata-muted)]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--nata-accent)]" />
                    Aktivitas Admin Terkini
                  </h2>
                  <a href={resolveNataHref("/admin/m/security")} className="text-[11px] font-bold text-[var(--nata-accent)]">
                    Semua
                  </a>
                </div>
                <div className="space-y-2 text-xs">
                  {d.recentAudits.length === 0 ? (
                    <p className="text-[var(--nata-muted)]">Belum ada aktivitas tercatat.</p>
                  ) : (
                    d.recentAudits.map((a: any) => (
                      <div key={a.id} className="border-b border-[var(--nata-border)] pb-2 last:border-none last:pb-0">
                        <div className="nata-mono truncate text-[11px] font-bold text-[var(--nata-text)]">
                          {a.action}
                        </div>
                        <div className="flex justify-between text-[10px] text-[var(--nata-muted)]">
                          <span className="truncate">{a.admin_email || "Sistem"}</span>
                          <span>
                            {new Date(a.created_at).toLocaleTimeString("id-ID", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </aside>
          </div>
        </div>
      )}
    </NataAdminShell>
  );
}
