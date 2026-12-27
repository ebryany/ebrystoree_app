import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, RefreshCw } from "@/components/icons/lucide-compat";
import { getNataCatalogHealthAndCost } from "@/lib/natagamestore/admin-suite-ops.functions";
import {
  bulkRepriceNataSkus,
  listNataAdminCatalog,
  triggerNataDigiflazzAction,
} from "@/lib/natagamestore/admin.functions";
import { computeSellingPrice, formatIdr } from "@/lib/natagamestore/types";
import { NataAdminSettingsView } from "../nata-admin-settings";
import { NataAdminShell } from "../nata-admin-shell";
import { NataSkuPricingStudio } from "../nata-sku-pricing-studio";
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

/* ── Modul #9: Studio Keuntungan & Harga Custom per Produk Digiflazz ── */
export function NataSkuPricingModuleView() {
  return (
    <NataAdminShell
      activeNav="sku-pricing"
      title="Studio Keuntungan & Harga Produk"
      subtitle="Atur untung custom (+Rp, +%, atau Harga Manual) untuk tiap produk Digiflazz maupun per brand, otomatis terjaga saat sinkronisasi API."
    >
      <NataSkuPricingStudio />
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
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-admin-catalog"],
    queryFn: () => listNataAdminCatalog(),
    staleTime: 20_000,
  });

  const matchingList = useMemo(() => {
    const q = brandFilter.trim().toLowerCase();
    const raw = data && !data.unauthenticated ? data.skus ?? [] : [];
    return raw.filter((s: any) => !q || String(s.brand).toLowerCase().includes(q));
  }, [data, brandFilter]);

  // 3 Contoh Simulasi Nyata memakai basis yang sama dengan backend (`cost_known ? cost_idr : base_catalog_price_idr`)
  const samples = useMemo(() => {
    return matchingList.slice(0, 3).map((s: any) => {
      const basePrice = s.cost_known
        ? Number(s.cost_idr ?? 0)
        : Number(s.base_catalog_price_idr ?? s.selling_price_idr ?? 0);
      const nextSell = computeSellingPrice(basePrice, marginMode, Number(marginValue) || 0, roundTo);
      return {
        skuCode: s.buyer_sku_code,
        name: s.display_name,
        brand: s.brand,
        costKnown: Boolean(s.cost_known),
        basePrice,
        currentSell: Number(s.selling_price_idr ?? 0),
        nextSell,
        delta: nextSell - basePrice,
      };
    });
  }, [matchingList, marginMode, marginValue, roundTo]);

  const applyConfirmed = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await bulkRepriceNataSkus({
        data: {
          brandFilter: brandFilter.trim(),
          marginMode,
          marginValue: Number(marginValue) || 0,
          roundTo,
        },
      });
      setMsg({
        tone: res.ok ? "good" : "bad",
        text: res.ok ? `Berhasil memperbarui harga jual untuk ${res.updatedCount} SKU.` : res.error,
      });
      if (res.ok) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["nata-admin-catalog"] }),
          qc.invalidateQueries({ queryKey: ["nata-sku-health-pricing"] }),
        ]);
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menerapkan harga massal." });
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="bulk-reprice"
      title="Ubah Harga Massal (Margin)"
      subtitle="Simulasikan dulu dampak harga pada 3 contoh produk nyata sebelum menerapkan margin ke ratusan SKU sekaligus."
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat katalog untuk simulasi..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat katalog"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data?.unauthenticated ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description="Izin katalog diperlukan." />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setConfirmOpen(true);
            }}
            className="nata-card space-y-4 p-5 lg:col-span-5"
          >
            <h2 className="text-sm font-extrabold">Aturan Markup Massal</h2>
            <NataAdminField label="Filter Brand (kosongkan = semua game & PPOB)">
              {({ id }) => (
                <input
                  id={id}
                  value={brandFilter}
                  onChange={(e) => setBrandFilter(e.target.value)}
                  placeholder="Mis. MOBILE LEGENDS, FREE FIRE, TELKOMSEL"
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <div className="grid grid-cols-2 gap-3">
              <NataAdminField label="Mode Margin">
                {({ id }) => (
                  <select
                    id={id}
                    value={marginMode}
                    onChange={(e) => setMarginMode(e.target.value as any)}
                    className="nata-input !text-xs"
                  >
                    <option value="percent">Persentase (%)</option>
                    <option value="fixed">Tetap (Rp)</option>
                  </select>
                )}
              </NataAdminField>
              <NataAdminField label="Nilai Margin">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    step="0.1"
                    min={0}
                    value={marginValue}
                    onChange={(e) => setMarginValue(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <NataAdminField label="Pembulatan Harga ke Atas">
              {({ id }) => (
                <select
                  id={id}
                  value={roundTo}
                  onChange={(e) => setRoundTo(Number(e.target.value) as any)}
                  className="nata-input !text-xs"
                >
                  <option value={1}>Tanpa pembulatan (Rp1)</option>
                  <option value={100}>Kelipatan Rp100 (disarankan)</option>
                  <option value={500}>Kelipatan Rp500</option>
                  <option value={1000}>Kelipatan Rp1.000</option>
                </select>
              )}
            </NataAdminField>
            <button
              type="submit"
              disabled={busy || matchingList.length === 0}
              className="nata-btn-primary w-full !text-xs"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <CheckCircle2 className="h-4 w-4" aria-hidden />
              )}
              Terapkan ke {matchingList.length} SKU
            </button>
          </form>

          <div className="nata-card space-y-3 p-5 lg:col-span-7">
            <h2 className="text-sm font-extrabold">Pratinjau Dampak Sebelum Simpan (3 Contoh Nyata)</h2>
            <p className="text-xs text-[var(--nata-muted)]">
              Perhitungan selalu berbasis harga dasar asli katalog (bukan menumpuk markup di atas markup lama).
            </p>
            {samples.length === 0 ? (
              <p className="py-6 text-xs text-[var(--nata-muted)]">
                Tidak ada SKU cocok dengan filter brand ini.
              </p>
            ) : (
              <div className="space-y-2.5">
                {samples.map((s) => (
                  <div
                    key={s.skuCode}
                    className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3.5 text-xs"
                  >
                    <div className="font-bold text-[var(--nata-text)]">
                      {s.name} ({s.brand})
                    </div>
                    <div className="nata-num mt-1.5 grid grid-cols-3 gap-2">
                      <div>
                        <span className="block text-[10px] text-[var(--nata-muted)]">
                          {s.costKnown ? "Modal Digiflazz" : "Harga Dasar Shared"}
                        </span>
                        <strong>{formatIdr(s.basePrice)}</strong>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[var(--nata-muted)]">Harga Baru</span>
                        <strong className="text-[var(--nata-accent)]">{formatIdr(s.nextSell)}</strong>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[var(--nata-muted)]">
                          {s.costKnown ? "Est. Laba" : "Markup Tambahan"}
                        </span>
                        <strong className="na-ink-good">+{formatIdr(s.delta)}</strong>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <NataAdminConfirmDialog
        open={confirmOpen}
        title={`Perbarui Harga ${matchingList.length} SKU Sekaligus?`}
        description={`Harga jual baru akan dihitung ulang dari harga dasar dengan margin ${marginValue}${marginMode === "percent" ? "%" : " Rp"} dan dibulatkan ke kelipatan Rp${roundTo}.`}
        confirmLabel="Ya, Terapkan Sekarang"
        danger={false}
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={applyConfirmed}
      />
    </NataAdminShell>
  );
}

/* ── Modul #11: Produk Lagi Gangguan & Cut-Off WIB ── */
export function NataSkuHealthModuleView() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-sku-health-pricing"],
    queryFn: () => getNataCatalogHealthAndCost(),
    staleTime: 20_000,
  });

  const troubled = (data?.ok ? data.skus ?? [] : []).filter((s: any) => s.health !== "ready");

  const handleSync = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await triggerNataDigiflazzAction({ data: { action: "sync_catalog" } });
      if (res.ok && "syncedCount" in res) {
        setMsg({ tone: "good", text: `Katalog disinkronkan (${res.syncedCount} SKU).` });
        await refetch();
      } else if (!res.ok) {
        setMsg({ tone: "bad", text: res.error });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyinkronkan katalog Digiflazz." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="sku-health"
      title="Produk Gangguan & Cut-Off WIB"
      subtitle="Daftar khusus produk yang sedang gangguan di supplier, masuk jam cut-off WIB, atau marginnya minus."
      actions={
        <button type="button" disabled={busy} onClick={() => void handleSync()} className="nata-btn-primary !text-xs">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
          Sinkron Ulang Digiflazz
        </button>
      }
    >
      <NataAdminSubNav
        items={DIGIFLAZZ_SUBNAV}
        activeKey="sku-health"
        ariaLabel="Sub-menu Integrasi Digiflazz"
      />

      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memeriksa kesehatan katalog SKU..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat status kesehatan SKU"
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
              { label: "Siap Dijual", value: String(data?.summary?.ready ?? 0), tone: "good" },
              {
                label: "Jam Cut-Off WIB",
                value: String(data?.summary?.cutoff ?? 0),
                tone: (data?.summary?.cutoff ?? 0) > 0 ? "warning" : "neutral",
              },
              {
                label: "Gangguan Supplier",
                value: String(data?.summary?.gangguan ?? 0),
                tone: (data?.summary?.gangguan ?? 0) > 0 ? "bad" : "good",
              },
              {
                label: "Margin Minus",
                value: String(data?.summary?.lowMargin ?? 0),
                tone: (data?.summary?.lowMargin ?? 0) > 0 ? "bad" : "good",
              },
            ]}
          />

          <div
            tabIndex={0}
            role="region"
            aria-label="Daftar SKU gangguan dan cut-off"
            className="nata-table-wrap"
          >
            <table className="nata-table nata-table-stackable">
              <thead>
                <tr>
                  <th>Produk</th>
                  <th>Brand</th>
                  <th>Jadwal Cut-Off WIB</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {troubled.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs font-semibold na-ink-good">
                      Seluruh SKU aktif dalam kondisi sehat.
                    </td>
                  </tr>
                ) : (
                  troubled.slice(0, 100).map((s: any) => (
                    <tr key={s.buyer_sku_code}>
                      <td data-label="Produk" className="text-xs font-bold">
                        {s.display_name}
                      </td>
                      <td data-label="Brand" className="text-xs text-[var(--nata-muted)]">
                        {s.brand}
                      </td>
                      <td data-label="Cut-Off" className="nata-mono text-xs">
                        {s.start_cut_off && s.end_cut_off
                          ? `${s.start_cut_off} - ${s.end_cut_off} WIB`
                          : "-"}
                      </td>
                      <td data-label="Status">
                        <NataAdminStatusBadge value={s.health} />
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

/* ── Modul #12: Galeri Ikon Game & Mata Uang Self-Hosted ── */
export function NataAssetIconsModuleView() {
  return (
    <NataAdminShell
      activeNav="asset-icons"
      title="Ikon Game & Mata Uang (Self-Hosted)"
      subtitle="Seluruh 25 ikon game/PPOB dan 12 ikon diamond/UC/VP lokal WebP (bebas hotlink eksternal, aman CSP)."
    >
      <section className="nata-card space-y-3 p-5">
        <h2 className="text-sm font-extrabold">
          12 Ikon Mata Uang & Diamond Per Game (/images/nata-currencies/)
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {CURRENCY_ICON_FILES.map((item) => (
            <div
              key={item.file}
              className="flex flex-col items-center gap-2 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3 text-center"
            >
              <img
                src={`/images/nata-currencies/${item.file}.webp`}
                alt={item.label}
                width={48}
                height={48}
                loading="lazy"
                className="h-12 w-12 object-contain"
              />
              <div className="text-[11px] font-bold">{item.label}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="nata-card space-y-3 p-5">
        <h2 className="text-sm font-extrabold">25 Ikon Resmi Game & PPOB (/images/nata-games/)</h2>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-8">
          {GAME_ICON_FILES.map((slug) => (
            <div
              key={slug}
              className="flex flex-col items-center gap-1.5 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-2.5 text-center"
            >
              <img
                src={`/images/nata-games/${slug}.webp`}
                alt={slug}
                width={48}
                height={48}
                loading="lazy"
                className="h-12 w-12 rounded-xl object-cover"
              />
              <div className="nata-mono w-full truncate text-[10px] text-[var(--nata-muted)]">
                {slug}
              </div>
            </div>
          ))}
        </div>
      </section>
    </NataAdminShell>
  );
}

/* ── Modul #13: Tampilan Katalog & Storefront (Shortcut ke Tab Storefront) ── */
export function NataCatalogLayoutModuleView() {
  return <NataAdminSettingsView initialTab="storefront" activeNavKey="catalog-layout" />;
}

/* ── Modul #14: Riwayat Perubahan Harga Modal Supplier ── */
export function NataCostHistoryModuleView() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-sku-health-pricing"],
    queryFn: () => getNataCatalogHealthAndCost(),
    staleTime: 20_000,
  });

  return (
    <NataAdminShell
      activeNav="cost-history"
      title="Perubahan Harga Modal Supplier"
      subtitle="Pantau kenaikan dan penurunan harga modal dari Digiflazz agar harga jual toko tidak pernah kalah modal."
    >
      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat riwayat perubahan modal..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat riwayat modal"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label="Riwayat perubahan harga modal supplier"
          className="nata-table-wrap"
        >
          <table className="nata-table nata-table-stackable">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Produk</th>
                <th>Modal Lama</th>
                <th>Modal Baru</th>
                <th>Selisih</th>
              </tr>
            </thead>
            <tbody>
              {(data?.costHistory ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-[var(--nata-muted)]">
                    Belum ada catatan perubahan modal. Data otomatis terisi saat sinkronisasi akun Digiflazz tersendiri mendeteksi perubahan harga.
                  </td>
                </tr>
              ) : (
                (data?.costHistory ?? []).map((h: any) => (
                  <tr key={h.id}>
                    <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">
                      {new Date(h.recorded_at).toLocaleString("id-ID")}
                    </td>
                    <td data-label="Produk" className="text-xs font-bold">
                      {h.product_name} ({h.buyer_sku_code})
                    </td>
                    <td data-label="Lama" className="nata-num text-xs">
                      {formatIdr(h.old_cost_idr)}
                    </td>
                    <td data-label="Baru" className="nata-num text-xs font-bold">
                      {formatIdr(h.new_cost_idr)}
                    </td>
                    <td
                      data-label="Selisih"
                      className={`nata-mono text-xs font-bold ${
                        Number(h.delta_percent) > 0 ? "na-ink-bad" : "na-ink-good"
                      }`}
                    >
                      {Number(h.delta_percent) > 0 ? "+" : ""}
                      {h.delta_percent}%
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </NataAdminShell>
  );
}
