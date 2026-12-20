import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from "@/components/icons/lucide-compat";
import { getNataCatalogHealthAndCost } from "@/lib/natagamestore/admin-suite-ops.functions";
import {
  bulkRepriceNataSkus,
  listNataAdminCatalog,
  triggerNataDigiflazzAction,
} from "@/lib/natagamestore/admin.functions";
import { computeSellingPrice, formatIdr } from "@/lib/natagamestore/types";
import { NataAdminShell } from "../nata-admin-shell";
import { NataAdminSettingsView } from "../nata-admin-settings";

const GAME_ICON_FILES = [
  "mlbb", "free-fire", "pubg-mobile", "genshin-impact", "valorant", "honor-of-kings",
  "magic-chess-gogo", "call-of-duty-mobile", "roblox", "garena-shell", "steam-wallet", "google-play",
  "token-pln", "telkomsel", "indosat", "xl", "axis", "tri", "smartfren", "byu",
  "dana", "gopay", "ovo", "shopeepay", "linkaja",
];

const CURRENCY_ICON_FILES = [
  { file: "mlbb-diamond", label: "MLBB Diamond" },
  { file: "mlbb-pass", label: "MLBB Weekly Pass" },
  { file: "free-fire-diamond", label: "Free Fire Diamond" },
  { file: "garena-shell", label: "Garena Shell" },
  { file: "pubg-uc", label: "PUBG Mobile UC" },
  { file: "genshin-crystal", label: "Genshin Genesis Crystal" },
  { file: "genshin-welkin", label: "Genshin Welkin Moon" },
  { file: "valorant-vp", label: "Valorant Points (VP)" },
  { file: "hok-token", label: "Honor of Kings Token" },
  { file: "mcgg-diamond", label: "Magic Chess Go Go Diamond" },
  { file: "codm-cp", label: "COD Mobile CP" },
  { file: "roblox-robux", label: "Roblox Robux" },
];

/* ── Modul #9: Atur Harga Jual Produk (Filter Status & Overview SKU) ── */
export function NataSkuPricingModuleView() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "ready" | "cutoff" | "seller_off" | "low_margin">("all");
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["nata-sku-health-pricing"],
    queryFn: () => getNataCatalogHealthAndCost(),
    staleTime: 20_000,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.skus ?? []).filter((s: any) => {
      if (statusFilter !== "all" && s.health !== statusFilter) return false;
      if (!q) return true;
      return (
        String(s.display_name).toLowerCase().includes(q) ||
        String(s.brand).toLowerCase().includes(q) ||
        String(s.buyer_sku_code).toLowerCase().includes(q)
      );
    });
  }, [data, search, statusFilter]);

  return (
    <NataAdminShell
      activeNav="sku-pricing"
      title="Atur Harga Jual Produk (SKU)"
      subtitle="Pantau seluruh SKU Digiflazz, modal vs harga jual, estimasi laba bersih, dan status ketersediaan."
      actions={
        <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
          <RefreshCw className="h-3.5 w-3.5" />
          Segarkan
        </button>
      }
    >
      <div className="nata-card grid gap-3 p-4 sm:grid-cols-12">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama produk, brand, atau kode SKU..."
          className="nata-input sm:col-span-7 !text-xs"
        />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className="nata-input sm:col-span-5 !text-xs">
          <option value="all">Semua Status ({data?.summary.total ?? 0})</option>
          <option value="ready">Siap Dijual ({data?.summary.ready ?? 0})</option>
          <option value="cutoff">Jam Cut-Off WIB ({data?.summary.cutoff ?? 0})</option>
          <option value="seller_off">Gangguan Supplier ({data?.summary.gangguan ?? 0})</option>
          <option value="low_margin">Margin Minus / Tipis ({data?.summary.lowMargin ?? 0})</option>
        </select>
      </div>

      <div className="nata-table-wrap">
        <table className="nata-table nata-table-stackable">
          <thead>
            <tr><th>SKU & Brand</th><th>Modal</th><th>Harga Jual</th><th>Est. Laba</th><th>Status</th></tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr><td colSpan={5} className="text-center text-xs text-[var(--nata-muted)]">Memuat katalog SKU...</td></tr>
            ) : (
              filtered.slice(0, 120).map((s: any) => {
                const profit = Number(s.selling_price_idr ?? 0) - Number(s.cost_idr ?? 0);
                return (
                  <tr key={s.buyer_sku_code}>
                    <td data-label="SKU">
                      <div className="text-xs font-bold">{s.display_name}</div>
                      <div className="nata-mono text-[11px] text-[var(--nata-muted)]">{s.buyer_sku_code} · {s.brand}</div>
                    </td>
                    <td data-label="Modal" className="nata-num text-xs">{formatIdr(s.cost_idr)}</td>
                    <td data-label="Harga Jual" className="nata-num text-xs font-bold">{formatIdr(s.selling_price_idr)}</td>
                    <td data-label="Laba" className={`nata-num text-xs font-bold ${profit > 0 ? "text-emerald-300" : "text-rose-300"}`}>
                      {formatIdr(profit)}
                    </td>
                    <td data-label="Status">
                      <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${s.health === "ready" ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"}`}>
                        {s.health}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </NataAdminShell>
  );
}

/* ── Modul #10: Ubah Harga Massal & Simulasi Margin (Anti Salah Pencet) ── */
export function NataBulkRepriceModuleView() {
  const [brandFilter, setBrandFilter] = useState("");
  const [marginMode, setMarginMode] = useState<"percent" | "fixed">("percent");
  const [marginValue, setMarginValue] = useState("4");
  const [roundTo, setRoundTo] = useState<1 | 100 | 500 | 1000>(100);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["nata-admin-catalog"],
    queryFn: () => listNataAdminCatalog(),
    staleTime: 20_000,
  });

  // 3 Contoh Simulasi Nyata Sebelum Owner Klik Terapkan
  const samples = useMemo(() => {
    const q = brandFilter.trim().toLowerCase();
    const list = (data?.skus ?? []).filter((s: any) => !q || String(s.brand).toLowerCase().includes(q));
    return list.slice(0, 3).map((s: any) => {
      const cost = Number(s.cost_idr ?? 0);
      const nextSell = computeSellingPrice(cost, marginMode, Number(marginValue) || 0, roundTo);
      return {
        name: s.display_name,
        brand: s.brand,
        cost,
        currentSell: Number(s.selling_price_idr ?? 0),
        nextSell,
        nextProfit: nextSell - cost,
      };
    });
  }, [data, brandFilter, marginMode, marginValue, roundTo]);

  const applyNow = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await bulkRepriceNataSkus({
        data: { brandFilter: brandFilter.trim(), marginMode, marginValue: Number(marginValue) || 0, roundTo },
      });
      setMsg({ ok: res.ok, text: res.ok ? `Berhasil memperbarui harga jual untuk ${res.updatedCount} SKU.` : res.error });
      if (res.ok) await qc.invalidateQueries({ queryKey: ["nata-admin-catalog"] });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="bulk-reprice"
      title="Ubah Harga Massal (Margin)"
      subtitle="Simulasikan dulu keuntungan nyata pada 3 contoh produk sebelum menerapkan margin ke ratusan SKU sekaligus."
    >
      {msg ? <div className={`rounded-xl px-4 py-3 text-xs font-semibold ${msg.ok ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300" : "border border-rose-500/35 bg-rose-500/10 text-rose-300"}`}>{msg.text}</div> : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={applyNow} className="nata-card space-y-4 p-5 lg:col-span-5">
          <h2 className="text-sm font-extrabold">Aturan Markup Massal</h2>
          <div>
            <label className="block text-xs font-bold">Filter Brand (kosongkan = semua game & PPOB)</label>
            <input value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)} placeholder="Mis. MOBILE LEGENDS, FREE FIRE, TELKOMSEL" className="nata-input mt-1 !text-xs" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold">Mode Margin</label>
              <select value={marginMode} onChange={(e) => setMarginMode(e.target.value as any)} className="nata-input mt-1 !text-xs">
                <option value="percent">Persentase (%)</option>
                <option value="fixed">Tetap (Rp)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold">Nilai Margin</label>
              <input type="number" step="0.1" min={0} value={marginValue} onChange={(e) => setMarginValue(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold">Pembulatan Harga ke Atas</label>
            <select value={roundTo} onChange={(e) => setRoundTo(Number(e.target.value) as any)} className="nata-input mt-1 !text-xs">
              <option value={1}>Tanpa pembulatan (Rp1)</option>
              <option value={100}>Kelipatan Rp100 (disarankan)</option>
              <option value={500}>Kelipatan Rp500</option>
              <option value={1000}>Kelipatan Rp1.000</option>
            </select>
          </div>
          <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            Terapkan Harga Baru Sekarang
          </button>
        </form>

        <div className="nata-card space-y-3 p-5 lg:col-span-7">
          <h2 className="text-sm font-extrabold">Pratinjau Dampak Sebelum Simpan (3 Contoh Nyata)</h2>
          <p className="text-xs text-[var(--nata-muted)]">Cek angka untung di bawah sebelum Anda menekan tombol Terapkan.</p>
          {samples.length === 0 ? (
            <p className="py-6 text-xs text-[var(--nata-muted)]">Tidak ada SKU cocok dengan filter brand ini.</p>
          ) : (
            <div className="space-y-2.5">
              {samples.map((s) => (
                <div key={s.name} className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3.5 text-xs">
                  <div className="font-bold text-[var(--nata-text)]">{s.name} ({s.brand})</div>
                  <div className="mt-1.5 grid grid-cols-3 gap-2 nata-num">
                    <div><span className="text-[var(--nata-muted)] block text-[10px]">Modal</span><strong>{formatIdr(s.cost)}</strong></div>
                    <div><span className="text-[var(--nata-muted)] block text-[10px]">Harga Baru</span><strong className="text-[var(--nata-accent)]">{formatIdr(s.nextSell)}</strong></div>
                    <div><span className="text-[var(--nata-muted)] block text-[10px]">Untung Bersih</span><strong className="text-emerald-300">+{formatIdr(s.nextProfit)}</strong></div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </NataAdminShell>
  );
}

/* ── Modul #11: Produk Lagi Gangguan & Cut-Off WIB ── */
export function NataSkuHealthModuleView() {
  const [busy, setBusy] = useState(false);
  const { data, refetch } = useQuery({
    queryKey: ["nata-sku-health-pricing"],
    queryFn: () => getNataCatalogHealthAndCost(),
    staleTime: 20_000,
  });

  const troubled = (data?.skus ?? []).filter((s: any) => s.health !== "ready");

  return (
    <NataAdminShell
      activeNav="sku-health"
      title="Produk Lagi Gangguan & Cut-Off WIB"
      subtitle="Daftar khusus produk yang sedang mati di supplier, masuk jam cut-off WIB, atau marginnya tipis."
      actions={
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await triggerNataDigiflazzAction({ data: { action: "sync_catalog" } });
            await refetch();
            setBusy(false);
          }}
          className="nata-btn-primary !text-xs"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Sinkron Ulang Digiflazz
        </button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Siap Dijual</div><div className="nata-num mt-1 text-2xl font-extrabold text-emerald-300">{data?.summary.ready ?? 0}</div></div>
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Jam Cut-Off WIB</div><div className="nata-num mt-1 text-2xl font-extrabold text-amber-300">{data?.summary.cutoff ?? 0}</div></div>
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Gangguan Supplier</div><div className="nata-num mt-1 text-2xl font-extrabold text-rose-300">{data?.summary.gangguan ?? 0}</div></div>
        <div className="nata-card p-4"><div className="text-xs text-[var(--nata-muted)]">Margin Minus</div><div className="nata-num mt-1 text-2xl font-extrabold text-rose-300">{data?.summary.lowMargin ?? 0}</div></div>
      </div>

      <div className="nata-table-wrap">
        <table className="nata-table nata-table-stackable">
          <thead><tr><th>Produk</th><th>Brand</th><th>Jadwal Cut-Off WIB</th><th>Status</th></tr></thead>
          <tbody>
            {troubled.length === 0 ? (
              <tr><td colSpan={4} className="py-8 text-center text-xs font-semibold text-emerald-300">Seluruh SKU aktif dalam kondisi sehat!</td></tr>
            ) : (
              troubled.slice(0, 100).map((s: any) => (
                <tr key={s.buyer_sku_code}>
                  <td data-label="Produk" className="text-xs font-bold">{s.display_name}</td>
                  <td data-label="Brand" className="text-xs text-[var(--nata-muted)]">{s.brand}</td>
                  <td data-label="Cut-Off" className="nata-mono text-xs">{s.start_cut_off && s.end_cut_off ? `${s.start_cut_off} – ${s.end_cut_off} WIB` : "-"}</td>
                  <td data-label="Status">
                    <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-2 py-0.5 text-[11px] font-bold text-rose-300">
                      <AlertTriangle className="h-3 w-3" />
                      {s.health}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </NataAdminShell>
  );
}

/* ── Modul #12: Galeri Ikon Game & Mata Uang Self-Hosted ── */
export function NataAssetIconsModuleView() {
  return (
    <NataAdminShell
      activeNav="asset-icons"
      title="Ikon Game & Mata Uang (Self-Hosted)"
      subtitle="Seluruh 25 ikon game/PPOB dan 12 ikon diamond/UC/VP lokal WebP (bebas hotlink eksternal, lulus OWASP A03)."
    >
      <section className="nata-card space-y-3 p-5">
        <h2 className="text-sm font-extrabold">12 Ikon Mata Uang & Diamond Per Game (/images/nata-currencies/)</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {CURRENCY_ICON_FILES.map((item) => (
            <div key={item.file} className="flex flex-col items-center gap-2 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3 text-center">
              <img src={`/images/nata-currencies/${item.file}.webp`} alt={item.label} className="h-12 w-12 object-contain" />
              <div className="text-[11px] font-bold">{item.label}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="nata-card space-y-3 p-5">
        <h2 className="text-sm font-extrabold">25 Ikon Resmi Game & PPOB (/images/nata-games/)</h2>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-8">
          {GAME_ICON_FILES.map((slug) => (
            <div key={slug} className="flex flex-col items-center gap-1.5 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-2.5 text-center">
              <img src={`/images/nata-games/${slug}.webp`} alt={slug} className="h-12 w-12 rounded-xl object-cover" />
              <div className="nata-mono truncate w-full text-[10px] text-[var(--nata-muted)]">{slug}</div>
            </div>
          ))}
        </div>
      </section>
    </NataAdminShell>
  );
}

/* ── Modul #13: Tampilan Katalog & Storefront (Shortcut ke Tab Storefront) ── */
export function NataCatalogLayoutModuleView() {
  return <NataAdminSettingsView initialTab="storefront" />;
}

/* ── Modul #14: Riwayat Perubahan Harga Modal Supplier ── */
export function NataCostHistoryModuleView() {
  const { data } = useQuery({
    queryKey: ["nata-sku-health-pricing"],
    queryFn: () => getNataCatalogHealthAndCost(),
    staleTime: 20_000,
  });

  return (
    <NataAdminShell
      activeNav="cost-history"
      title="Perubahan Harga Modal Supplier"
      subtitle="Pantau kenaikan/penurunan harga modal dari Digiflazz agar harga jual toko Anda tidak pernah kalah modal."
    >
      <div className="nata-table-wrap">
        <table className="nata-table nata-table-stackable">
          <thead><tr><th>Waktu</th><th>Produk</th><th>Modal Lama</th><th>Modal Baru</th><th>Selisih</th></tr></thead>
          <tbody>
            {(data?.costHistory ?? []).length === 0 ? (
              <tr><td colSpan={5} className="py-8 text-center text-xs text-[var(--nata-muted)]">Belum ada catatan perubahan modal. Data otomatis terisi saat sinkronisasi katalog mendeteksi harga berubah.</td></tr>
            ) : (
              (data?.costHistory ?? []).map((h: any) => (
                <tr key={h.id}>
                  <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">{new Date(h.recorded_at).toLocaleString("id-ID")}</td>
                  <td data-label="Produk" className="text-xs font-bold">{h.product_name} ({h.buyer_sku_code})</td>
                  <td data-label="Lama" className="nata-num text-xs">{formatIdr(h.old_cost_idr)}</td>
                  <td data-label="Baru" className="nata-num text-xs font-bold">{formatIdr(h.new_cost_idr)}</td>
                  <td data-label="Selisih" className={`nata-mono text-xs font-bold ${Number(h.delta_percent) > 0 ? "text-rose-300" : "text-emerald-300"}`}>
                    {Number(h.delta_percent) > 0 ? "+" : ""}{h.delta_percent}%
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </NataAdminShell>
  );
}
