import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, Loader2, Plus, ShieldCheck, Trash2 } from "@/components/icons/lucide-compat";
import { escapeCsvFormulaCell } from "@/lib/natagamestore/admin-modules";
import {
  addNataDepositLedgerEntry,
  deleteNataFeeTier,
  getNataFinanceSuite,
  listNataDepositLedger,
  listNataSupplierLogs,
  runNataDigiflazzSandbox,
  saveNataDigiflazzAntiBoncos,
  upsertNataFeeTier,
} from "@/lib/natagamestore/admin-suite-ops.functions";
import { formatIdr } from "@/lib/natagamestore/types";
import { NataAdminShell } from "../nata-admin-shell";

/* ── Modul #16: Cek Uang Masuk & Pool Kode Unik QRIS ── */
export function NataQrisPoolModuleView() {
  const { data } = useQuery({
    queryKey: ["nata-finance-suite", 30],
    queryFn: () => getNataFinanceSuite({ data: { days: 30 } }),
    staleTime: 20_000,
  });
  const rows = data?.qrisReservations ?? [];

  return (
    <NataAdminShell
      activeNav="qris-pool"
      title="Cek Uang Masuk & Pool Kode Unik QRIS"
      subtitle="Audit reservasi kode unik (+1..+999) dan status pencocokan dana masuk ke Shopee Partner owner."
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Total Masuk QRIS (30H)</div><div className="nata-num mt-1 text-2xl font-extrabold">{formatIdr(data?.reconcile.qrisInflow ?? 0)}</div></div>
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Akumulasi Kode Unik (30H)</div><div className="nata-num mt-1 text-2xl font-extrabold text-emerald-300">+{formatIdr(data?.reconcile.totalUniqueCodes ?? 0)}</div></div>
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Reservasi Aktif Saat Ini</div><div className="nata-num mt-1 text-2xl font-extrabold">{rows.filter((r: any) => r.status === "pending").length}</div></div>
      </div>

      <div className="nata-table-wrap">
        <table className="nata-table nata-table-stackable">
          <thead><tr><th>Waktu</th><th>Tagihan Dasar</th><th>Kode Unik</th><th>Total Pas</th><th>Status</th></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={5} className="py-8 text-center text-xs text-[var(--nata-muted)]">Belum ada riwayat tagihan QRIS.</td></tr>
            ) : (
              rows.map((r: any) => (
                <tr key={r.id}>
                  <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">{new Date(r.created_at).toLocaleString("id-ID")}</td>
                  <td data-label="Dasar" className="nata-num text-xs">{formatIdr(r.base_amount)}</td>
                  <td data-label="Kode" className="nata-mono text-xs font-bold text-[var(--nata-accent)]">+{r.unique_code}</td>
                  <td data-label="Total Pas" className="nata-num text-xs font-bold">{formatIdr(r.payable_amount)}</td>
                  <td data-label="Status"><span className="rounded bg-[var(--nata-surface-2)] px-2 py-0.5 text-[11px] font-bold">{r.status}</span></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </NataAdminShell>
  );
}

/* ── Modul #17: Laporan Untung & Omzet (P&L) ── */
export function NataPnlReportModuleView() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const { data } = useQuery({
    queryKey: ["nata-finance-suite", days],
    queryFn: () => getNataFinanceSuite({ data: { days } }),
    staleTime: 20_000,
  });

  return (
    <NataAdminShell
      activeNav="pnl-report"
      title="Laporan Untung & Omzet (P&L)"
      subtitle="Rincian omzet, harga modal Digiflazz, refund, dan laba bersih riil per game."
      actions={
        <div className="inline-flex rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-0.5">
          {([7, 30, 90] as const).map((d) => (
            <button key={d} type="button" onClick={() => setDays(d)} className={`rounded-md px-3 py-1 text-xs font-bold ${days === d ? "bg-[var(--nata-surface)] text-[var(--nata-text)]" : "text-[var(--nata-muted)]"}`}>
              {d} Hari
            </button>
          ))}
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Omzet Lunas</div><div className="nata-num mt-1 text-xl font-extrabold">{formatIdr(data?.reconcile.qrisInflow ?? 0)}</div></div>
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Total Modal Supplier</div><div className="nata-num mt-1 text-xl font-extrabold">{formatIdr(data?.reconcile.totalDigiflazzCost ?? 0)}</div></div>
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Total Refund</div><div className="nata-num mt-1 text-xl font-extrabold text-rose-300">{formatIdr(data?.reconcile.totalRefunded ?? 0)}</div></div>
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Laba Bersih Riil</div><div className="nata-num mt-1 text-xl font-extrabold text-emerald-300">{formatIdr(data?.reconcile.recordedProfit ?? 0)}</div></div>
      </div>

      <div className="nata-table-wrap">
        <table className="nata-table nata-table-stackable">
          <thead><tr><th>Game / Layanan</th><th>Transaksi</th><th>Omzet</th><th>Modal</th><th>Laba Bersih</th></tr></thead>
          <tbody>
            {(data?.byGame ?? []).length === 0 ? (
              <tr><td colSpan={5} className="py-8 text-center text-xs text-[var(--nata-muted)]">Belum ada penjualan lunas dalam {days} hari terakhir.</td></tr>
            ) : (
              (data?.byGame ?? []).map((g: any) => (
                <tr key={g.game}>
                  <td data-label="Game" className="text-xs font-bold">{g.game}</td>
                  <td data-label="Transaksi" className="nata-num text-xs">{g.orders}</td>
                  <td data-label="Omzet" className="nata-num text-xs font-bold">{formatIdr(g.revenue)}</td>
                  <td data-label="Modal" className="nata-num text-xs">{formatIdr(g.cost)}</td>
                  <td data-label="Laba" className="nata-num text-xs font-bold text-emerald-300">+{formatIdr(g.profit)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </NataAdminShell>
  );
}

/* ── Modul #18: Cocokkan Uang Masuk & Modal (Rekonsiliasi Kas) ── */
export function NataCashReconcileModuleView() {
  const { data } = useQuery({
    queryKey: ["nata-finance-suite", 30],
    queryFn: () => getNataFinanceSuite({ data: { days: 30 } }),
    staleTime: 20_000,
  });
  const r = data?.reconcile;

  return (
    <NataAdminShell
      activeNav="cash-reconcile"
      title="Cocokkan Uang Masuk & Modal (30 Hari)"
      subtitle="Bandingkan arus dana masuk di Shopee Partner dengan saldo modal Digiflazz yang terpakai."
    >
      <div className="nata-card space-y-3 p-5 text-sm">
        <div className="flex justify-between border-b border-[var(--nata-border)] py-2">
          <span>1. Total Dana Masuk QRIS Shopee (termasuk kode unik & biaya admin)</span>
          <strong className="nata-num text-emerald-300">+{formatIdr(r?.qrisInflow ?? 0)}</strong>
        </div>
        <div className="flex justify-between border-b border-[var(--nata-border)] py-2">
          <span>2. Total Saldo Modal Digiflazz Terpakai</span>
          <strong className="nata-num text-rose-300">-{formatIdr(r?.totalDigiflazzCost ?? 0)}</strong>
        </div>
        <div className="flex justify-between border-b border-[var(--nata-border)] py-2">
          <span>3. Total Refund Dikembalikan ke Pembeli</span>
          <strong className="nata-num text-rose-300">-{formatIdr(r?.totalRefunded ?? 0)}</strong>
        </div>
        <div className="flex justify-between pt-2 text-base font-extrabold">
          <span>Selisih Bersih Kas (Surplus Riil di Rekening)</span>
          <span className="nata-num text-[var(--nata-accent)]">{formatIdr(r?.netCashMargin ?? 0)}</span>
        </div>
      </div>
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
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["nata-finance-suite", 30],
    queryFn: () => getNataFinanceSuite({ data: { days: 30 } }),
    staleTime: 20_000,
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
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
    setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
    if (res.ok) {
      setLabel("");
      await qc.invalidateQueries({ queryKey: ["nata-finance-suite"] });
    }
  };

  return (
    <NataAdminShell
      activeNav="fee-rules"
      title="Aturan Transaksi & Biaya Admin Berjenjang"
      subtitle="Tetapkan biaya admin flat atau persen berdasarkan rentang nominal transaksi pembeli."
    >
      {msg ? <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${msg.ok ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300" : "border border-rose-500/35 bg-rose-500/10 text-rose-300"}`}>{msg.text}</div> : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleAdd} className="nata-card space-y-3 p-5 lg:col-span-4">
          <h2 className="text-sm font-extrabold">Tambah Tier Biaya</h2>
          <input required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label (mis. Nominal Kecil <= 50rb)" className="nata-input !text-xs" />
          <div className="grid grid-cols-2 gap-2">
            <input type="number" value={minAmountIdr} onChange={(e) => setMin(e.target.value)} placeholder="Min Rp" className="nata-input nata-mono !text-xs" />
            <input type="number" value={maxAmountIdr} onChange={(e) => setMax(e.target.value)} placeholder="Maks Rp" className="nata-input nata-mono !text-xs" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input type="number" value={feeFlatIdr} onChange={(e) => setFlat(e.target.value)} placeholder="Fee Flat Rp" className="nata-input nata-mono !text-xs" />
            <input type="number" step="0.1" value={feePercent} onChange={(e) => setPct(e.target.value)} placeholder="Fee %" className="nata-input nata-mono !text-xs" />
          </div>
          <button type="submit" className="nata-btn-primary w-full !text-xs"><Plus className="h-4 w-4" />Simpan Tier</button>
        </form>

        <div className="lg:col-span-8 nata-table-wrap">
          <table className="nata-table nata-table-stackable">
            <thead><tr><th>Label</th><th>Rentang Nominal</th><th>Biaya Admin</th><th>Hapus</th></tr></thead>
            <tbody>
              {(data?.feeTiers ?? []).length === 0 ? (
                <tr><td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">Belum ada tier khusus. Saat ini memakai biaya admin default di halaman QRIS.</td></tr>
              ) : (
                (data?.feeTiers ?? []).map((t: any) => (
                  <tr key={t.id}>
                    <td data-label="Label" className="text-xs font-bold">{t.label}</td>
                    <td data-label="Rentang" className="nata-num text-xs">{formatIdr(t.min_amount_idr)} – {formatIdr(t.max_amount_idr)}</td>
                    <td data-label="Biaya" className="nata-num text-xs font-bold">{formatIdr(t.fee_flat_idr)} + {t.fee_percent}%</td>
                    <td data-label="Hapus">
                      <button type="button" onClick={async () => { await deleteNataFeeTier({ data: { id: t.id } }); await qc.invalidateQueries({ queryKey: ["nata-finance-suite"] }); }} className="text-rose-300">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </NataAdminShell>
  );
}

/* ── Modul #20: Unduh Rekap Pembukuan (Anti CSV Formula Injection) ── */
export function NataAccountingExportModuleView() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const { data } = useQuery({
    queryKey: ["nata-finance-suite", days],
    queryFn: () => getNataFinanceSuite({ data: { days } }),
    staleTime: 20_000,
  });

  const downloadCsv = (filename: string, headers: string[], rows: unknown[][]) => {
    const lines = [headers.map(escapeCsvFormulaCell).join(","), ...rows.map((r) => r.map(escapeCsvFormulaCell).join(","))];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <NataAdminShell
      activeNav="accounting-export"
      title="Unduh Rekap Pembukuan (CSV)"
      subtitle="Ekspor laporan siap Excel/Google Sheets dengan perlindungan otomatis terhadap CSV Formula Injection."
    >
      <div className="flex gap-2">
        {([7, 30, 90] as const).map((d) => (
          <button key={d} type="button" onClick={() => setDays(d)} className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${days === d ? "border-[var(--nata-accent)] bg-[var(--nata-accent)] text-white" : "border-[var(--nata-border)] bg-[var(--nata-surface)]"}`}>
            Periode {d} Hari
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="nata-card space-y-3 p-5">
          <h2 className="text-sm font-extrabold">1. Rekap Pesanan Lunas ({data?.paidOrdersSample?.length ?? 0} baris)</h2>
          <p className="text-xs text-[var(--nata-muted)]">Berisi invoice, tanggal, game, produk, harga jual, diskon, kode unik, modal, dan laba bersih.</p>
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `natagamestore-pesanan-lunas-${days}h.csv`,
                ["Invoice", "Tanggal", "Game", "Produk", "Harga", "Diskon", "Kode Unik", "Total Bayar", "Modal", "Laba"],
                (data?.paidOrdersSample ?? []).map((o: any) => [
                  o.invoice_number, o.created_at, o.game_name, o.product_name, o.base_price_idr, o.discount_idr, o.unique_code, o.payable_amount_idr, o.actual_cost_idr ?? 0, o.profit_idr ?? 0,
                ]),
              )
            }
            className="nata-btn-primary !text-xs"
          >
            <Download className="h-4 w-4" />
            Unduh CSV Pesanan Lunas
          </button>
        </div>

        <div className="nata-card space-y-3 p-5">
          <h2 className="text-sm font-extrabold">2. Rekap Laba Per Game ({data?.byGame?.length ?? 0} game)</h2>
          <p className="text-xs text-[var(--nata-muted)]">Ringkasan total transaksi, omzet, modal, dan keuntungan per judul game/PPOB.</p>
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `natagamestore-rekap-game-${days}h.csv`,
                ["Game", "Jumlah Transaksi", "Omzet", "Modal", "Laba Bersih"],
                (data?.byGame ?? []).map((g: any) => [g.game, g.orders, g.revenue, g.cost, g.profit]),
              )
            }
            className="nata-btn-secondary !text-xs"
          >
            <Download className="h-4 w-4" />
            Unduh CSV Rekap Game
          </button>
        </div>
      </div>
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
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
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
      setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="anti-boncos"
      title="Pengaman Anti Rugi (Anti-Boncos)"
      subtitle="Hentikan transaksi otomatis sebelum saldo Digiflazz habis, tahan lonjakan harga modal, dan jaga batas minimal untung."
    >
      {msg ? <div className={`rounded-xl px-4 py-3 text-xs font-semibold ${msg.ok ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300" : "border border-rose-500/35 bg-rose-500/10 text-rose-300"}`}>{msg.text}</div> : null}

      <form onSubmit={handleSave} className="nata-card space-y-5 p-5">
        <div className="flex items-center gap-2 text-sm font-extrabold">
          <ShieldCheck className="h-4 w-4 text-emerald-300" />
          <span>Aturan Pengaman Database & Server (OWASP Anti Order Tanpa Saldo)</span>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div><label className="block text-xs font-bold">Minimal Untung per Transaksi (Rp)</label><input type="number" value={minProfitIdr} onChange={(e) => setMinProfit(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" /></div>
          <div><label className="block text-xs font-bold">Batas Maks Modal SKU Otomatis (Rp)</label><input type="number" value={maxAutoSkuCostIdr} onChange={(e) => setMaxCost(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" /></div>
          <div><label className="block text-xs font-bold">Buffer Kenaikan Modal (%)</label><input type="number" step="0.5" value={costBufferPercent} onChange={(e) => setBuffer(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" /></div>
          <div><label className="block text-xs font-bold">Ambang Peringatan Deposit (Rp)</label><input type="number" value={depositAlertThresholdIdr} onChange={(e) => setAlertThr(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" /></div>
          <div><label className="block text-xs font-bold">Batas Kritis Blokir Checkout (Rp)</label><input type="number" value={depositCriticalFloorIdr} onChange={(e) => setCritFloor(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" /></div>
          <div><label className="block text-xs font-bold">Batas Lonjakan Harga Modal (%)</label><input type="number" value={priceSpikeThresholdPercent} onChange={(e) => setSpikePct(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" /></div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
          <label className="flex items-center gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2.5 font-semibold"><input type="checkbox" checked={enforceDepositGuard} onChange={(e) => setDepGuard(e.target.checked)} />Aktifkan Pre-Checkout & Dispatch Deposit Guard</label>
          <label className="flex items-center gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2.5 font-semibold"><input type="checkbox" checked={enforcePriceSpikeGuard} onChange={(e) => setSpikeGuard(e.target.checked)} />Aktifkan Price Spike Hold (Tahan SKU Modal Melonjak)</label>
          <label className="flex items-center gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2.5 font-semibold"><input type="checkbox" checked={enforceNonMultiGuard} onChange={(e) => setNonMulti(e.target.checked)} />Aktifkan Non-Multi Guard (Cegah Double-Order ke Nomor Sama)</label>
          <label className="flex items-center gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2.5 font-semibold"><input type="checkbox" checked={autoSyncEnabled} onChange={(e) => setAutoSync(e.target.checked)} />Sinkronisasi Katalog Otomatis Berkala</label>
          <label className="flex items-center gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2.5 font-semibold"><input type="checkbox" checked={autoRepriceOnSync} onChange={(e) => setAutoReprice(e.target.checked)} />Sesuaikan Harga Jual Otomatis Saat Modal Naik</label>
        </div>

        <button type="submit" disabled={busy} className="nata-btn-primary !text-xs">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          Simpan Pengaman Anti Rugi
        </button>
      </form>
    </NataAdminShell>
  );
}

/* ── Modul #23: Catatan Isi Saldo Modal (Deposit Ledger & Burn Rate) ── */
export function NataDepositLedgerModuleView() {
  const [amountIdr, setAmount] = useState("");
  const [balanceAfterIdr, setBal] = useState("");
  const [referenceNo, setRef] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["nata-deposit-ledger"],
    queryFn: () => listNataDepositLedger(),
    staleTime: 20_000,
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await addNataDepositLedgerEntry({
      data: {
        entryType: "topup_manual",
        amountIdr: Number(amountIdr) || 0,
        balanceAfterIdr: Number(balanceAfterIdr) || 0,
        referenceNo,
        note,
      },
    });
    setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
    if (res.ok) {
      setAmount("");
      setBal("");
      setRef("");
      setNote("");
      await qc.invalidateQueries({ queryKey: ["nata-deposit-ledger"] });
    }
  };

  return (
    <NataAdminShell
      activeNav="deposit-ledger"
      title="Catatan Isi Saldo Modal Digiflazz"
      subtitle="Catat setiap pengisian saldo modal dan pantau estimasi umur deposit harian (burn rate)."
    >
      {msg ? <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${msg.ok ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300" : "border border-rose-500/35 bg-rose-500/10 text-rose-300"}`}>{msg.text}</div> : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Saldo Deposit Terakhir</div><div className="nata-num mt-1 text-2xl font-extrabold">{data?.currentDeposit != null ? formatIdr(data.currentDeposit) : "Belum dicek"}</div></div>
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Rata-Rata Pemakaian / Hari</div><div className="nata-num mt-1 text-2xl font-extrabold">{formatIdr(data?.dailyBurnRate ?? 0)}</div></div>
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Perkiraan Cukup Untuk</div><div className="nata-num mt-1 text-2xl font-extrabold text-emerald-300">{data?.estimatedDaysLeft != null ? `±${data.estimatedDaysLeft} hari` : "-"}</div></div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleAdd} className="nata-card space-y-3 p-5 lg:col-span-4">
          <h2 className="text-sm font-extrabold">Catat Top-Up Deposit</h2>
          <input required type="number" value={amountIdr} onChange={(e) => setAmount(e.target.value)} placeholder="Nominal Isi Saldo (Rp)" className="nata-input nata-mono !text-xs" />
          <input required type="number" value={balanceAfterIdr} onChange={(e) => setBal(e.target.value)} placeholder="Saldo Setelah Top-Up (Rp)" className="nata-input nata-mono !text-xs" />
          <input value={referenceNo} onChange={(e) => setRef(e.target.value)} placeholder="Nomor Tiket / Ref Transfer" className="nata-input nata-mono !text-xs" />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan (mis. BCA ke Digiflazz)" className="nata-input !text-xs" />
          <button type="submit" className="nata-btn-primary w-full !text-xs"><Plus className="h-4 w-4" />Simpan Catatan</button>
        </form>

        <div className="lg:col-span-8 nata-table-wrap">
          <table className="nata-table nata-table-stackable">
            <thead><tr><th>Waktu</th><th>Nominal</th><th>Saldo Akhir</th><th>Referensi & Catatan</th></tr></thead>
            <tbody>
              {(data?.entries ?? []).length === 0 ? (
                <tr><td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">Belum ada riwayat catatan isi saldo deposit.</td></tr>
              ) : (
                (data?.entries ?? []).map((e: any) => (
                  <tr key={e.id}>
                    <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">{new Date(e.created_at).toLocaleString("id-ID")}</td>
                    <td data-label="Nominal" className="nata-num text-xs font-bold text-emerald-300">+{formatIdr(e.amount_idr)}</td>
                    <td data-label="Saldo Akhir" className="nata-num text-xs font-bold">{formatIdr(e.balance_after_idr)}</td>
                    <td data-label="Catatan" className="text-xs">{e.reference_no || "-"} · {e.note || "-"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </NataAdminShell>
  );
}

/* ── Modul #24: Uji Sandbox 4 Preset & Log Webhook Digiflazz ── */
export function NataSupplierLogsModuleView() {
  const [busyPreset, setBusyPreset] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["nata-supplier-logs"],
    queryFn: () => listNataSupplierLogs(),
    staleTime: 15_000,
  });

  const runPreset = async (preset: "success" | "fail" | "pending_success" | "pending_fail") => {
    setBusyPreset(preset);
    try {
      const res = await runNataDigiflazzSandbox({ data: { preset, skuCode: "xld10" } });
      setResult(`${res.refId}: [${res.rc}] ${res.status} - ${res.msg}`);
      await qc.invalidateQueries({ queryKey: ["nata-supplier-logs"] });
    } finally {
      setBusyPreset(null);
    }
  };

  return (
    <NataAdminShell
      activeNav="supplier-logs"
      title="Uji Sandbox & Log Webhook Supplier"
      subtitle="Simulasikan 4 skenario uji resmi Digiflazz tanpa memotong saldo dan pantau log respons kode RC."
    >
      <section className="nata-card space-y-3 p-5">
        <h2 className="text-sm font-extrabold">Sandbox Tester (4 Nomor Dummy Resmi Digiflazz)</h2>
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
              className="nata-card-interactive p-3 text-left"
            >
              <div className="text-xs font-extrabold">{title}</div>
              <div className="nata-mono mt-0.5 text-[11px] text-[var(--nata-muted)]">{desc}</div>
            </button>
          ))}
        </div>
        {result ? <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300">{result}</div> : null}
      </section>

      <div className="nata-table-wrap">
        <table className="nata-table nata-table-stackable">
          <thead><tr><th>Waktu</th><th>Jenis</th><th>Ref ID & SKU</th><th>RC & Pesan</th></tr></thead>
          <tbody>
            {(data?.logs ?? []).length === 0 ? (
              <tr><td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">Belum ada log webhook/sandbox tercatat.</td></tr>
            ) : (
              (data?.logs ?? []).map((l: any) => (
                <tr key={l.id}>
                  <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">{new Date(l.created_at).toLocaleString("id-ID")}</td>
                  <td data-label="Jenis"><span className="rounded bg-[var(--nata-surface-2)] px-2 py-0.5 text-[10px] font-bold uppercase">{l.log_kind}</span></td>
                  <td data-label="Ref" className="nata-mono text-xs">{l.ref_id} · {l.buyer_sku_code}</td>
                  <td data-label="RC" className="text-xs"><strong>[{l.provider_rc}] {l.provider_status}</strong> - {l.provider_message}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </NataAdminShell>
  );
}
