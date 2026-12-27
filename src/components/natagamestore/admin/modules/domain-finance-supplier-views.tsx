import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, Loader2, Plus, ShieldCheck, Trash2 } from "@/components/icons/lucide-compat";
import { escapeCsvFormulaCell } from "@/lib/natagamestore/admin-modules";
import {
  addNataDepositLedgerEntry,
  deleteNataFeeTier,
  getNataDigiflazzAntiBoncos,
  getNataFinanceSuite,
  listNataDepositLedger,
  listNataSupplierLogs,
  runNataDigiflazzSandbox,
  saveNataDigiflazzAntiBoncos,
  upsertNataFeeTier,
} from "@/lib/natagamestore/admin-suite-ops.functions";
import { formatIdr } from "@/lib/natagamestore/types";
import { NataAdminShell } from "../nata-admin-shell";
import {
  NataAdminBanner,
  NataAdminConfirmDialog,
  NataAdminField,
  NataAdminMetricStrip,
  NataAdminStateBlock,
  NataAdminStatusBadge,
  NataAdminSubNav,
} from "../nata-admin-ui";

const DIGIFLAZZ_SUBNAV = [
  { key: "digiflazz", label: "Koneksi & Saldo", href: "/admin/digiflazz" },
  { key: "anti-boncos", label: "Pengaman Anti Rugi", href: "/admin/m/anti-boncos" },
  { key: "sku-health", label: "Produk Gangguan & Cut-Off", href: "/admin/m/sku-health" },
  { key: "deposit-ledger", label: "Buku Besar Saldo Modal", href: "/admin/m/deposit-ledger" },
  { key: "supplier-logs", label: "Log Supplier & Sandbox", href: "/admin/m/supplier-logs" },
] as const;

const shortDateFmt = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/* ── Modul #16: Cek Uang Masuk & Pool Kode Unik QRIS ── */
export function NataQrisPoolModuleView() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-finance-suite", 30],
    queryFn: () => getNataFinanceSuite({ data: { days: 30 } }),
    staleTime: 20_000,
  });
  const rows = data?.ok ? data.qrisReservations ?? [] : [];

  return (
    <NataAdminShell
      activeNav="qris-pool"
      title="Cek Uang Masuk & Pool Kode Unik QRIS"
      subtitle="Audit reservasi kode unik (+1..+999) dan status pencocokan dana masuk ke Shopee Partner owner."
    >
      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat pool kode unik QRIS..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat data QRIS"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <>
          <NataAdminMetricStrip
            items={[
              { label: "Total Masuk QRIS (30H)", value: formatIdr(data?.reconcile?.qrisInflow ?? 0) },
              {
                label: "Akumulasi Kode Unik (30H)",
                value: `+${formatIdr(data?.reconcile?.totalUniqueCodes ?? 0)}`,
                tone: "good",
              },
              {
                label: "Reservasi Aktif Saat Ini",
                value: String(rows.filter((r: any) => r.status === "pending").length),
              },
            ]}
          />

          <div
            tabIndex={0}
            role="region"
            aria-label="Daftar reservasi kode unik QRIS"
            className="nata-table-wrap"
          >
            <table className="nata-table nata-table-stackable">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Tagihan Dasar</th>
                  <th>Kode Unik</th>
                  <th>Total Pas</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-[var(--nata-muted)]">
                      Belum ada riwayat tagihan QRIS.
                    </td>
                  </tr>
                ) : (
                  rows.map((r: any) => (
                    <tr key={r.id}>
                      <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">
                        {new Date(r.created_at).toLocaleString("id-ID")}
                      </td>
                      <td data-label="Dasar" className="nata-num text-xs">
                        {formatIdr(r.base_amount)}
                      </td>
                      <td data-label="Kode" className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                        +{r.unique_code}
                      </td>
                      <td data-label="Total Pas" className="nata-num text-xs font-bold">
                        {formatIdr(r.payable_amount)}
                      </td>
                      <td data-label="Status">
                        <NataAdminStatusBadge value={r.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </NataAdminShell>
  );
}

/* ── Modul #17: Laporan Untung & Omzet (P&L) ── */
export function NataPnlReportModuleView() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-finance-suite", days],
    queryFn: () => getNataFinanceSuite({ data: { days } }),
    staleTime: 20_000,
  });

  const daily = data?.ok ? data.daily ?? [] : [];
  const peak = Math.max(0, ...daily.map((d) => d.revenue));
  const activeDay = hoverIdx !== null ? daily[hoverIdx] : null;

  return (
    <NataAdminShell
      activeNav="pnl-report"
      title="Laporan Untung & Omzet (P&L)"
      subtitle="Rincian omzet, harga modal Digiflazz, refund, tren harian, dan laba bersih riil per game."
      actions={
        <div
          role="group"
          aria-label="Pilih periode laporan"
          className="inline-flex rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-0.5"
        >
          {([7, 30, 90] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days === d}
              onClick={() => {
                setDays(d);
                setHoverIdx(null);
              }}
              className={`min-h-10 rounded-lg px-3 py-1.5 text-xs font-bold ${
                days === d
                  ? "bg-[var(--nata-surface)] text-[var(--nata-text)] shadow-sm"
                  : "text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
              }`}
            >
              {d} Hari
            </button>
          ))}
        </div>
      }
    >
      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Menghitung laporan laba rugi..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat laporan P&L"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <>
          <NataAdminMetricStrip
            items={[
              { label: "Omzet Lunas", value: formatIdr(data?.reconcile?.qrisInflow ?? 0) },
              { label: "Total Modal Supplier", value: formatIdr(data?.reconcile?.totalDigiflazzCost ?? 0) },
              {
                label: "Total Refund",
                value: formatIdr(data?.reconcile?.totalRefunded ?? 0),
                tone: (data?.reconcile?.totalRefunded ?? 0) > 0 ? "bad" : "neutral",
              },
              {
                label: "Laba Bersih Riil",
                value: formatIdr(data?.reconcile?.recordedProfit ?? 0),
                tone: "good",
              },
            ]}
          />

          <section className="nata-card space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <h2 className="text-sm font-extrabold">Tren Pembayaran Harian ({days} Hari)</h2>
              <span className="nata-num text-[var(--nata-muted)]">
                {activeDay
                  ? `${shortDateFmt.format(new Date(activeDay.date))} · ${activeDay.count} lunas · ${formatIdr(activeDay.revenue)} (Laba ${formatIdr(activeDay.profit)})`
                  : peak > 0
                    ? `Puncak harian ${formatIdr(peak)}`
                    : "Belum ada pembayaran lunas pada periode ini"}
              </span>
            </div>
            {peak > 0 ? (
              <>
                <div
                  className="flex h-32 items-end gap-1 border-b border-[var(--nata-border)] pt-2"
                  onPointerLeave={() => setHoverIdx(null)}
                >
                  {daily.map((d, idx) => (
                    <div
                      key={d.date}
                      aria-hidden="true"
                      onPointerEnter={() => setHoverIdx(idx)}
                      className="flex h-full flex-1 items-end"
                    >
                      <span
                        className="block w-full rounded-t bg-[var(--nata-accent)]/80 transition-colors hover:bg-[var(--nata-accent)]"
                        style={{ height: `${Math.max(d.revenue > 0 ? 4 : 0, (100 * d.revenue) / peak)}%` }}
                      />
                    </div>
                  ))}
                </div>
                <details className="text-xs">
                  <summary className="cursor-pointer font-semibold text-[var(--nata-muted)]">
                    Lihat rincian angka harian
                  </summary>
                  <div
                    tabIndex={0}
                    role="region"
                    aria-label="Tabel tren pembayaran harian"
                    className="nata-table-wrap mt-2 max-h-60"
                  >
                    <table className="nata-table">
                      <thead>
                        <tr>
                          <th>Tanggal</th>
                          <th>Transaksi</th>
                          <th>Omzet</th>
                          <th>Laba</th>
                        </tr>
                      </thead>
                      <tbody>
                        {daily.map((d) => (
                          <tr key={d.date}>
                            <td>{shortDateFmt.format(new Date(d.date))}</td>
                            <td className="nata-num">{d.count}</td>
                            <td className="nata-num">{formatIdr(d.revenue)}</td>
                            <td className="nata-num na-ink-good">{formatIdr(d.profit)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            ) : null}
          </section>

          <div
            tabIndex={0}
            role="region"
            aria-label="Rincian omzet dan laba per game"
            className="nata-table-wrap"
          >
            <table className="nata-table nata-table-stackable">
              <thead>
                <tr>
                  <th>Game / Layanan</th>
                  <th>Transaksi</th>
                  <th>Omzet</th>
                  <th>Modal</th>
                  <th>Laba Bersih</th>
                </tr>
              </thead>
              <tbody>
                {(data?.byGame ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-[var(--nata-muted)]">
                      Belum ada penjualan lunas dalam {days} hari terakhir.
                    </td>
                  </tr>
                ) : (
                  (data?.byGame ?? []).map((g: any) => (
                    <tr key={g.game}>
                      <td data-label="Game" className="text-xs font-bold">
                        {g.game}
                      </td>
                      <td data-label="Transaksi" className="nata-num text-xs">
                        {g.orders}
                      </td>
                      <td data-label="Omzet" className="nata-num text-xs font-bold">
                        {formatIdr(g.revenue)}
                      </td>
                      <td data-label="Modal" className="nata-num text-xs">
                        {formatIdr(g.cost)}
                      </td>
                      <td data-label="Laba" className="nata-num text-xs font-bold na-ink-good">
                        +{formatIdr(g.profit)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </NataAdminShell>
  );
}

/* ── Modul #18: Cocokkan Uang Masuk & Modal (Rekonsiliasi Kas) ── */
export function NataCashReconcileModuleView() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-finance-suite", 30],
    queryFn: () => getNataFinanceSuite({ data: { days: 30 } }),
    staleTime: 20_000,
  });
  const r = data?.ok ? data.reconcile : null;

  return (
    <NataAdminShell
      activeNav="cash-reconcile"
      title="Cocokkan Uang Masuk & Modal (30 Hari)"
      subtitle="Bandingkan arus dana masuk di Shopee Partner dengan saldo modal Digiflazz yang terpakai."
    >
      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Menghitung rekonsiliasi kas..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat rekonsiliasi kas"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <div className="nata-card space-y-3 p-5 text-sm">
          <div className="flex flex-wrap justify-between gap-2 border-b border-[var(--nata-border)] py-2.5">
            <span>1. Total Dana Masuk QRIS Shopee (termasuk kode unik & biaya admin)</span>
            <strong className="nata-num na-ink-good">+{formatIdr(r?.qrisInflow ?? 0)}</strong>
          </div>
          <div className="flex flex-wrap justify-between gap-2 border-b border-[var(--nata-border)] py-2.5">
            <span>2. Total Saldo Modal Digiflazz Terpakai</span>
            <strong className="nata-num na-ink-bad">-{formatIdr(r?.totalDigiflazzCost ?? 0)}</strong>
          </div>
          <div className="flex flex-wrap justify-between gap-2 border-b border-[var(--nata-border)] py-2.5">
            <span>3. Total Refund Dikembalikan ke Pembeli</span>
            <strong className="nata-num na-ink-bad">-{formatIdr(r?.totalRefunded ?? 0)}</strong>
          </div>
          <div className="flex flex-wrap justify-between gap-2 pt-2 text-base font-extrabold">
            <span>Selisih Bersih Kas (Surplus Riil di Rekening)</span>
            <span className="nata-num text-[var(--nata-accent)]">
              {formatIdr(r?.netCashMargin ?? 0)}
            </span>
          </div>
        </div>
      )}
    </NataAdminShell>
  );
}

/* ── Modul #19: Aturan Biaya Admin Berjenjang ── */
export function NataFeeRulesModuleView() {
  const [label, setLabel] = useState("");
  const [minAmountIdr, setMin] = useState("1000");
  const [maxAmountIdr, setMax] = useState("50000");
  const [feeFlatIdr, setFlat] = useState("0");
  const [feePercent, setPct] = useState("0");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; label: string } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-finance-suite", 30],
    queryFn: () => getNataFinanceSuite({ data: { days: 30 } }),
    staleTime: 20_000,
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await upsertNataFeeTier({
        data: {
          label,
          minAmountIdr: Number(minAmountIdr) || 0,
          maxAmountIdr: Number(maxAmountIdr) || 1,
          feeFlatIdr: Number(feeFlatIdr) || 0,
          feePercent: Number(feePercent) || 0,
          isActive: true,
        },
      });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
      if (res.ok) {
        setLabel("");
        await qc.invalidateQueries({ queryKey: ["nata-finance-suite"] });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan tier biaya." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="fee-rules"
      title="Aturan Transaksi & Biaya Admin Berjenjang"
      subtitle="Tetapkan biaya admin flat atau persen berdasarkan rentang nominal transaksi QRIS pembeli."
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat aturan biaya admin..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat aturan biaya admin"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleAdd} className="nata-card space-y-3 p-5 lg:col-span-4">
            <h2 className="text-sm font-extrabold">Tambah Tier Biaya</h2>
            <NataAdminField label="Label Tier" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Nominal Kecil <= 50rb"
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <div className="grid grid-cols-2 gap-2">
              <NataAdminField label="Min Nominal (Rp)">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    value={minAmountIdr}
                    onChange={(e) => setMin(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Maks Nominal (Rp)">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    value={maxAmountIdr}
                    onChange={(e) => setMax(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <NataAdminField label="Fee Flat (Rp)">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    value={feeFlatIdr}
                    onChange={(e) => setFlat(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Fee (%)">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    step="0.1"
                    value={feePercent}
                    onChange={(e) => setPct(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
              Simpan Tier
            </button>
          </form>

          <div
            tabIndex={0}
            role="region"
            aria-label="Daftar tier biaya admin"
            className="nata-table-wrap lg:col-span-8"
          >
            <table className="nata-table nata-table-stackable">
              <thead>
                <tr>
                  <th>Label</th>
                  <th>Rentang Nominal</th>
                  <th>Biaya Admin</th>
                  <th>Hapus</th>
                </tr>
              </thead>
              <tbody>
                {(data?.feeTiers ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">
                      Belum ada tier khusus. Checkout saat ini memakai biaya admin default di halaman QRIS.
                    </td>
                  </tr>
                ) : (
                  (data?.feeTiers ?? []).map((t: any) => (
                    <tr key={t.id}>
                      <td data-label="Label" className="text-xs font-bold">
                        {t.label}
                      </td>
                      <td data-label="Rentang" className="nata-num text-xs">
                        {formatIdr(t.min_amount_idr)} - {formatIdr(t.max_amount_idr)}
                      </td>
                      <td data-label="Biaya" className="nata-num text-xs font-bold">
                        {formatIdr(t.fee_flat_idr)} + {t.fee_percent}%
                      </td>
                      <td data-label="Hapus">
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ id: t.id, label: t.label })}
                          aria-label={`Hapus tier ${t.label}`}
                          className="na-icon-btn na-icon-btn-danger"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <NataAdminConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Hapus Tier "${deleteTarget?.label ?? ""}"?`}
        description="Tier biaya ini akan dihapus dan nominal dalam rentangnya kembali memakai aturan biaya default QRIS."
        confirmLabel="Ya, Hapus Tier"
        busy={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setBusy(true);
          try {
            await deleteNataFeeTier({ data: { id: deleteTarget.id } });
            setMsg({ tone: "good", text: "Tier biaya dihapus." });
            await qc.invalidateQueries({ queryKey: ["nata-finance-suite"] });
          } catch {
            setMsg({ tone: "bad", text: "Gagal menghapus tier biaya." });
          } finally {
            setBusy(false);
            setDeleteTarget(null);
          }
        }}
      />
    </NataAdminShell>
  );
}

/* ── Modul #20: Unduh Rekap Pembukuan (Anti CSV Formula Injection) ── */
export function NataAccountingExportModuleView() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-finance-suite", days],
    queryFn: () => getNataFinanceSuite({ data: { days } }),
    staleTime: 20_000,
  });

  const downloadCsv = (filename: string, headers: string[], rows: unknown[][]) => {
    const lines = [
      headers.map(escapeCsvFormulaCell).join(","),
      ...rows.map((r) => r.map(escapeCsvFormulaCell).join(",")),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const paidOrders = data?.ok ? data.paidOrdersSample ?? [] : [];
  const byGame = data?.ok ? data.byGame ?? [] : [];
  const refundsList = data?.ok ? data.refundsSample ?? [] : [];

  return (
    <NataAdminShell
      activeNav="accounting-export"
      title="Unduh Rekap Pembukuan (CSV)"
      subtitle="Ekspor laporan pesanan lunas, laba per game, dan daftar refund siap Excel/Sheets dengan perlindungan CSV Formula Injection."
      actions={
        <div
          role="group"
          aria-label="Pilih periode ekspor"
          className="inline-flex rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-0.5"
        >
          {([7, 30, 90] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days === d}
              onClick={() => setDays(d)}
              className={`min-h-10 rounded-lg px-3 py-1.5 text-xs font-bold ${
                days === d
                  ? "bg-[var(--nata-surface)] text-[var(--nata-text)] shadow-sm"
                  : "text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
              }`}
            >
              {d} Hari
            </button>
          ))}
        </div>
      }
    >
      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Menyiapkan data ekspor..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat data pembukuan"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="nata-card flex flex-col justify-between space-y-4 p-5">
            <div className="space-y-1.5">
              <h2 className="text-sm font-extrabold">1. Rekap Pesanan Lunas ({paidOrders.length} baris)</h2>
              <p className="text-xs text-[var(--nata-muted)]">
                Berisi invoice, tanggal, game, produk, harga jual, diskon, kode unik, modal, dan laba bersih.
              </p>
            </div>
            <button
              type="button"
              disabled={paidOrders.length === 0}
              onClick={() =>
                downloadCsv(
                  `natagamestore-pesanan-lunas-${days}h.csv`,
                  ["Invoice", "Tanggal", "Game", "Produk", "Harga", "Diskon", "Kode Unik", "Total Bayar", "Modal", "Laba"],
                  paidOrders.map((o: any) => [
                    o.invoice_number,
                    o.created_at,
                    o.game_name,
                    o.product_name,
                    o.base_price_idr,
                    o.discount_idr,
                    o.unique_code,
                    o.payable_amount_idr,
                    o.actual_cost_idr ?? 0,
                    o.profit_idr ?? 0,
                  ]),
                )
              }
              className="nata-btn-primary w-full !text-xs"
            >
              <Download className="h-4 w-4" aria-hidden />
              Unduh CSV Pesanan Lunas
            </button>
          </div>

          <div className="nata-card flex flex-col justify-between space-y-4 p-5">
            <div className="space-y-1.5">
              <h2 className="text-sm font-extrabold">2. Rekap Laba Per Game ({byGame.length} game)</h2>
              <p className="text-xs text-[var(--nata-muted)]">
                Ringkasan jumlah transaksi, omzet, modal, dan keuntungan per judul game/PPOB.
              </p>
            </div>
            <button
              type="button"
              disabled={byGame.length === 0}
              onClick={() =>
                downloadCsv(
                  `natagamestore-rekap-game-${days}h.csv`,
                  ["Game", "Jumlah Transaksi", "Omzet", "Modal", "Laba Bersih"],
                  byGame.map((g: any) => [g.game, g.orders, g.revenue, g.cost, g.profit]),
                )
              }
              className="nata-btn-secondary w-full !text-xs"
            >
              <Download className="h-4 w-4" aria-hidden />
              Unduh CSV Rekap Game
            </button>
          </div>

          <div className="nata-card flex flex-col justify-between space-y-4 p-5">
            <div className="space-y-1.5">
              <h2 className="text-sm font-extrabold">3. Daftar Refund ({refundsList.length} baris)</h2>
              <p className="text-xs text-[var(--nata-muted)]">
                Arsip pengajuan dan penyelesaian pengembalian dana untuk audit pembukuan.
              </p>
            </div>
            <button
              type="button"
              disabled={refundsList.length === 0}
              onClick={() =>
                downloadCsv(
                  `natagamestore-refund-${days}h.csv`,
                  ["Tanggal", "Order ID", "Nominal", "Metode", "Status", "Bukti Ref", "Alasan"],
                  refundsList.map((r: any) => [
                    r.created_at,
                    r.order_id,
                    r.amount_idr,
                    r.method,
                    r.status,
                    r.proof_reference ?? "",
                    r.reason ?? "",
                  ]),
                )
              }
              className="nata-btn-secondary w-full !text-xs"
            >
              <Download className="h-4 w-4" aria-hidden />
              Unduh CSV Daftar Refund
            </button>
          </div>
        </div>
      )}
    </NataAdminShell>
  );
}

/* ── Modul #22: Pengaman Anti Rugi (Anti-Boncos & Anti Order Tanpa Saldo) ── */
export function NataAntiBoncosModuleView() {
  const [minProfitIdr, setMinProfit] = useState("200");
  const [maxAutoSkuCostIdr, setMaxCost] = useState("500000");
  const [enforceDepositGuard, setDepGuard] = useState(true);
  const [depositAlertThresholdIdr, setAlertThr] = useState("200000");
  const [depositCriticalFloorIdr, setCritFloor] = useState("50000");
  const [enforcePriceSpikeGuard, setSpikeGuard] = useState(true);
  const [priceSpikeThresholdPercent, setSpikePct] = useState("15");
  const [costBufferPercent, setBuffer] = useState("2");
  const [enforceNonMultiGuard, setNonMulti] = useState(true);
  const [autoSyncEnabled, setAutoSync] = useState(true);
  const [autoRepriceOnSync, setAutoReprice] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-digiflazz-anti-boncos"],
    queryFn: () => getNataDigiflazzAntiBoncos(),
    staleTime: 20_000,
  });

  useEffect(() => {
    if (!data?.ok) return;
    const c = data.config;
    setMinProfit(String(c.minProfitIdr));
    setMaxCost(String(c.maxAutoSkuCostIdr));
    setDepGuard(c.enforceDepositGuard);
    setAlertThr(String(c.depositAlertThresholdIdr));
    setCritFloor(String(c.depositCriticalFloorIdr));
    setSpikeGuard(c.enforcePriceSpikeGuard);
    setSpikePct(String(c.priceSpikeThresholdPercent));
    setBuffer(String(c.costBufferPercent));
    setNonMulti(c.enforceNonMultiGuard);
    setAutoSync(c.autoSyncEnabled);
    setAutoReprice(c.autoRepriceOnSync);
    setHydrated(true);
  }, [data]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hydrated) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await saveNataDigiflazzAntiBoncos({
        data: {
          minProfitIdr: Number(minProfitIdr) || 0,
          maxAutoSkuCostIdr: Number(maxAutoSkuCostIdr) || 0,
          enforceDepositGuard,
          depositAlertThresholdIdr: Number(depositAlertThresholdIdr) || 0,
          depositCriticalFloorIdr: Number(depositCriticalFloorIdr) || 0,
          enforcePriceSpikeGuard,
          priceSpikeThresholdPercent: Number(priceSpikeThresholdPercent) || 15,
          costBufferPercent: Number(costBufferPercent) || 2,
          enforceNonMultiGuard,
          autoSyncEnabled,
          autoRepriceOnSync,
        },
      });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
      if (res.ok) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["nata-digiflazz-anti-boncos"] }),
          qc.invalidateQueries({ queryKey: ["nata-admin-digiflazz"] }),
        ]);
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan pengaman anti rugi." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="anti-boncos"
      title="Pengaman Anti Rugi (Anti-Boncos)"
      subtitle="Hentikan transaksi otomatis sebelum saldo Digiflazz habis, tahan lonjakan harga modal, dan blokir duplikat non-multi."
    >
      <NataAdminSubNav
        items={DIGIFLAZZ_SUBNAV}
        activeKey="anti-boncos"
        ariaLabel="Sub-menu Integrasi Digiflazz"
      />

      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat konfigurasi pengaman anti rugi..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat konfigurasi pengaman"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock
          kind="forbidden"
          title="Akses terbatas"
          description="Halaman ini memerlukan izin domain Digiflazz atau akun Owner."
        />
      ) : (
        <form onSubmit={handleSave} className="nata-card space-y-5 p-5">
          <div className="flex items-center gap-2 text-sm font-extrabold">
            <ShieldCheck className="h-4 w-4 na-ink-good" aria-hidden />
            <span>Aturan Pengaman Database & Server (Anti Order Tanpa Saldo)</span>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <NataAdminField label="Minimal Untung per Transaksi (Rp)">
              {({ id }) => (
                <input
                  id={id}
                  type="number"
                  value={minProfitIdr}
                  onChange={(e) => setMinProfit(e.target.value)}
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Batas Maks Modal SKU Otomatis (Rp)">
              {({ id }) => (
                <input
                  id={id}
                  type="number"
                  value={maxAutoSkuCostIdr}
                  onChange={(e) => setMaxCost(e.target.value)}
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Buffer Kenaikan Modal (%)">
              {({ id }) => (
                <input
                  id={id}
                  type="number"
                  step="0.5"
                  value={costBufferPercent}
                  onChange={(e) => setBuffer(e.target.value)}
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Ambang Peringatan Deposit (Rp)">
              {({ id }) => (
                <input
                  id={id}
                  type="number"
                  value={depositAlertThresholdIdr}
                  onChange={(e) => setAlertThr(e.target.value)}
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Batas Kritis Blokir Checkout (Rp)">
              {({ id }) => (
                <input
                  id={id}
                  type="number"
                  value={depositCriticalFloorIdr}
                  onChange={(e) => setCritFloor(e.target.value)}
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Batas Lonjakan Harga Modal (%)">
              {({ id }) => (
                <input
                  id={id}
                  type="number"
                  value={priceSpikeThresholdPercent}
                  onChange={(e) => setSpikePct(e.target.value)}
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
          </div>

          <div className="grid gap-2.5 text-xs sm:grid-cols-2">
            {(
              [
                [enforceDepositGuard, setDepGuard, "Aktifkan Pre-Checkout & Dispatch Deposit Guard"],
                [enforcePriceSpikeGuard, setSpikeGuard, "Aktifkan Price Spike Hold (Tahan SKU Modal Melonjak)"],
                [enforceNonMultiGuard, setNonMulti, "Aktifkan Non-Multi Guard (Cegah Digiflazz RC 63 di Hari Sama)"],
                [autoSyncEnabled, setAutoSync, "Sinkronisasi Katalog Otomatis Berkala"],
                [autoRepriceOnSync, setAutoReprice, "Sesuaikan Harga Jual Otomatis Saat Modal Naik"],
              ] as const
            ).map(([val, setter, lbl]) => (
              <label key={lbl} className="na-choice-card font-semibold">
                <input
                  type="checkbox"
                  checked={val}
                  onChange={(e) => setter(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--nata-accent)]"
                />
                <span>{lbl}</span>
              </label>
            ))}
          </div>

          <button type="submit" disabled={busy || !hydrated} className="nata-btn-primary !text-xs">
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <CheckCircle2 className="h-4 w-4" aria-hidden />
            )}
            Simpan Pengaman Anti Rugi
          </button>
        </form>
      )}
    </NataAdminShell>
  );
}

/* ── Modul #23: Catatan Isi Saldo Modal (Deposit Ledger & Burn Rate) ── */
export function NataDepositLedgerModuleView() {
  const [amountIdr, setAmount] = useState("");
  const [balanceAfterIdr, setBal] = useState("");
  const [referenceNo, setRef] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-deposit-ledger"],
    queryFn: () => listNataDepositLedger(),
    staleTime: 20_000,
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await addNataDepositLedgerEntry({
        data: {
          entryType: "topup_manual",
          amountIdr: Number(amountIdr) || 0,
          balanceAfterIdr: Number(balanceAfterIdr) || 0,
          referenceNo,
          note,
        },
      });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
      if (res.ok) {
        setAmount("");
        setBal("");
        setRef("");
        setNote("");
        await qc.invalidateQueries({ queryKey: ["nata-deposit-ledger"] });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan catatan buku besar." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="deposit-ledger"
      title="Catatan Isi Saldo Modal Digiflazz"
      subtitle="Catat setiap pengisian saldo modal dan pantau estimasi umur deposit harian (burn rate)."
    >
      <NataAdminSubNav
        items={DIGIFLAZZ_SUBNAV}
        activeKey="deposit-ledger"
        ariaLabel="Sub-menu Integrasi Digiflazz"
      />

      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat buku besar saldo deposit..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat buku besar saldo"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <>
          <NataAdminMetricStrip
            items={[
              {
                label: "Saldo Deposit Terakhir",
                value: data?.currentDeposit != null ? formatIdr(data.currentDeposit) : "Belum dicek",
              },
              {
                label: "Rata-Rata Pemakaian / Hari",
                value: formatIdr(data?.dailyBurnRate ?? 0),
                hint: "Dihitung dari modal 7 hari terakhir",
              },
              {
                label: "Perkiraan Cukup Untuk",
                value: data?.estimatedDaysLeft != null ? `±${data.estimatedDaysLeft} hari` : "-",
                tone:
                  data?.estimatedDaysLeft != null && data.estimatedDaysLeft < 3
                    ? "warning"
                    : "good",
              },
            ]}
          />

          <div className="grid gap-6 lg:grid-cols-12">
            <form onSubmit={handleAdd} className="nata-card space-y-3 p-5 lg:col-span-4">
              <h2 className="text-sm font-extrabold">Catat Top-Up Deposit</h2>
              <NataAdminField label="Nominal Isi Saldo (Rp)" required>
                {({ id }) => (
                  <input
                    id={id}
                    required
                    type="number"
                    value={amountIdr}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="500000"
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Saldo Setelah Top-Up (Rp)" required>
                {({ id }) => (
                  <input
                    id={id}
                    required
                    type="number"
                    value={balanceAfterIdr}
                    onChange={(e) => setBal(e.target.value)}
                    placeholder="750000"
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Nomor Tiket / Ref Transfer">
                {({ id }) => (
                  <input
                    id={id}
                    value={referenceNo}
                    onChange={(e) => setRef(e.target.value)}
                    placeholder="DFZ-TIKET-..."
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Catatan">
                {({ id }) => (
                  <input
                    id={id}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="BCA ke Digiflazz"
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
              <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
                Simpan Catatan
              </button>
            </form>

            <div
              tabIndex={0}
              role="region"
              aria-label="Riwayat buku besar saldo deposit"
              className="nata-table-wrap lg:col-span-8"
            >
              <table className="nata-table nata-table-stackable">
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Jenis</th>
                    <th>Nominal</th>
                    <th>Saldo Akhir</th>
                    <th>Referensi & Catatan</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.entries ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-[var(--nata-muted)]">
                        Belum ada riwayat catatan isi saldo deposit.
                      </td>
                    </tr>
                  ) : (
                    (data?.entries ?? []).map((e: any) => (
                      <tr key={e.id}>
                        <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">
                          {new Date(e.created_at).toLocaleString("id-ID")}
                        </td>
                        <td data-label="Jenis">
                          <NataAdminStatusBadge
                            label={e.entry_type === "snapshot_api" ? "Cek API" : "Top-Up Manual"}
                            tone="neutral"
                          />
                        </td>
                        <td data-label="Nominal" className="nata-num text-xs font-bold na-ink-good">
                          {Number(e.amount_idr) > 0 ? `+${formatIdr(e.amount_idr)}` : formatIdr(e.amount_idr)}
                        </td>
                        <td data-label="Saldo Akhir" className="nata-num text-xs font-bold">
                          {formatIdr(e.balance_after_idr)}
                        </td>
                        <td data-label="Catatan" className="text-xs">
                          {e.reference_no || "-"} · {e.note || "-"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </NataAdminShell>
  );
}

/* ── Modul #24: Log Dispatch/Webhook Supplier & Simulasi RC Lokal ── */
export function NataSupplierLogsModuleView() {
  const [busyPreset, setBusyPreset] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-supplier-logs"],
    queryFn: () => listNataSupplierLogs(),
    staleTime: 15_000,
  });

  const runPreset = async (preset: "success" | "fail" | "pending_success" | "pending_fail") => {
    setBusyPreset(preset);
    setMsg(null);
    try {
      const res = await runNataDigiflazzSandbox({ data: { preset, skuCode: "xld10" } });
      setMsg({ tone: "good", text: `${res.refId}: [RC ${res.rc}] ${res.status} - ${res.msg}` });
      await qc.invalidateQueries({ queryKey: ["nata-supplier-logs"] });
    } catch {
      setMsg({ tone: "bad", text: "Gagal menjalankan simulasi sandbox." });
    } finally {
      setBusyPreset(null);
    }
  };

  return (
    <NataAdminShell
      activeNav="supplier-logs"
      title="Log Supplier Digiflazz & Simulasi RC"
      subtitle="Pantau log respons pengiriman nyata (dispatch & webhook) serta simulasikan preset kode RC lokal tanpa memotong saldo."
    >
      <NataAdminSubNav
        items={DIGIFLAZZ_SUBNAV}
        activeKey="supplier-logs"
        ariaLabel="Sub-menu Integrasi Digiflazz"
      />

      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat log supplier Digiflazz..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat log supplier"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <>
          <section className="nata-card space-y-3 p-5">
            <div>
              <h2 className="text-sm font-extrabold">
                Simulasi Respons RC Lokal (Tanpa Memotong Saldo Digiflazz)
              </h2>
              <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                Mencatat contoh payload kode RC (00, 02, 03) ke tabel log untuk menguji pemetaan status lokal.
              </p>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ["success", "Sukses Instan", "087800001230 (RC 00)"],
                  ["fail", "Gagal Permanen", "087800001232 (RC 02)"],
                  ["pending_success", "Pending -> Sukses", "087800001233 (RC 03)"],
                  ["pending_fail", "Pending -> Gagal", "087800001234 (RC 03)"],
                ] as const
              ).map(([key, title, desc]) => (
                <button
                  key={key}
                  type="button"
                  disabled={Boolean(busyPreset)}
                  onClick={() => void runPreset(key)}
                  className="nata-card-interactive min-h-14 p-3 text-left"
                >
                  <div className="text-xs font-extrabold">{title}</div>
                  <div className="nata-mono mt-0.5 text-[11px] text-[var(--nata-muted)]">{desc}</div>
                </button>
              ))}
            </div>
          </section>

          <div
            tabIndex={0}
            role="region"
            aria-label="Daftar log dispatch dan simulasi supplier"
            className="nata-table-wrap"
          >
            <table className="nata-table nata-table-stackable">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Jenis</th>
                  <th>Ref ID & SKU</th>
                  <th>RC & Pesan</th>
                </tr>
              </thead>
              <tbody>
                {(data?.logs ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">
                      Belum ada log pengiriman atau simulasi tercatat.
                    </td>
                  </tr>
                ) : (
                  (data?.logs ?? []).map((l: any) => (
                    <tr key={l.id}>
                      <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">
                        {new Date(l.created_at).toLocaleString("id-ID")}
                      </td>
                      <td data-label="Jenis">
                        <NataAdminStatusBadge
                          label={
                            l.log_kind === "dispatch"
                              ? "Produksi"
                              : l.log_kind === "sandbox"
                                ? "Simulasi"
                                : String(l.log_kind || "Log")
                          }
                          tone={l.log_kind === "dispatch" ? "good" : "neutral"}
                        />
                      </td>
                      <td data-label="Ref" className="nata-mono text-xs">
                        {l.ref_id} · {l.buyer_sku_code}
                      </td>
                      <td data-label="RC" className="text-xs">
                        <strong>
                          [RC {l.provider_rc || "-"}] {l.provider_status || "-"}
                        </strong>{" "}
                        {l.provider_message ? `- ${l.provider_message}` : ""}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </NataAdminShell>
  );
}
