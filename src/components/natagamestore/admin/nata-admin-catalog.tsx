import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, RefreshCw, Trash2 } from "@/components/icons/lucide-compat";
import {
  bulkRepriceNataSkus,
  deleteNataAdminGame,
  listNataAdminCatalog,
  triggerNataDigiflazzAction,
  upsertNataAdminGame,
  upsertNataSkuOverride,
} from "@/lib/natagamestore/admin.functions";
import { formatIdr, NATA_CATEGORY_LABEL, type NataGameCategory, type NataInputMode } from "@/lib/natagamestore/types";
import { NataNativeDialog } from "../nata-shell";
import { NataAdminShell } from "./nata-admin-shell";

const EMPTY_GAME = {
  id: undefined as string | undefined,
  slug: "",
  name: "",
  publisher: "",
  category: "game" as NataGameCategory,
  brandsCsv: "",
  catsCsv: "Games",
  coverUrl: "",
  bannerUrl: "",
  accentHex: "#E11D48",
  inputMode: "user_id_only" as NataInputMode,
  userIdLabel: "User ID",
  userIdPlaceholder: "Masukkan User ID",
  zoneIdLabel: "Zone ID",
  zoneIdPlaceholder: "",
  idGuide: "",
  description: "",
  isPopular: false,
  isActive: true,
  sortOrder: 100,
};

export function NataAdminCatalogView() {
  const [tab, setTab] = useState<"games" | "skus">("games");
  const [gameModalOpen, setGameModalOpen] = useState(false);
  const [gameForm, setGameForm] = useState(EMPTY_GAME);
  const [skuSearch, setSkuSearch] = useState("");
  const [bulkBrand, setBulkBrand] = useState("");
  const [bulkMode, setBulkMode] = useState<"fixed" | "percent">("percent");
  const [bulkVal, setBulkVal] = useState("4");
  const [bulkRound, setBulkRound] = useState<1 | 100 | 500 | 1000>(100);
  const [editingSku, setEditingSku] = useState<any | null>(null);
  const [skuPrice, setSkuPrice] = useState("");
  const [skuStrike, setSkuStrike] = useState("");
  const [skuBadge, setSkuBadge] = useState("");
  const [skuSubGroup, setSkuSubGroup] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["nata-admin-catalog"],
    queryFn: () => listNataAdminCatalog(),
    staleTime: 20_000,
  });

  const games = data?.games ?? [];
  const skus = (data?.skus ?? []).filter((s: any) => {
    const q = skuSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      String(s.display_name).toLowerCase().includes(q) ||
      String(s.brand).toLowerCase().includes(q) ||
      String(s.buyer_sku_code).toLowerCase().includes(q)
    );
  });

  const handleSaveGame = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await upsertNataAdminGame({
        data: {
          ...(gameForm.id ? { id: gameForm.id } : {}),
          slug: gameForm.slug.trim().toLowerCase(),
          name: gameForm.name.trim(),
          publisher: gameForm.publisher.trim(),
          category: gameForm.category,
          digiflazzBrands: gameForm.brandsCsv
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          digiflazzCategories: gameForm.catsCsv
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          coverUrl: gameForm.coverUrl.trim(),
          bannerUrl: gameForm.bannerUrl.trim(),
          accentHex: gameForm.accentHex,
          inputMode: gameForm.inputMode,
          userIdLabel: gameForm.userIdLabel.trim() || "User ID",
          userIdPlaceholder: gameForm.userIdPlaceholder.trim(),
          zoneIdLabel: gameForm.zoneIdLabel.trim(),
          zoneIdPlaceholder: gameForm.zoneIdPlaceholder.trim(),
          serverOptions: [],
          idGuide: gameForm.idGuide.trim(),
          description: gameForm.description.trim(),
          isPopular: gameForm.isPopular,
          isActive: gameForm.isActive,
          sortOrder: Number(gameForm.sortOrder) || 100,
        },
      });
      if (!res.ok) {
        setMsg({ ok: false, text: res.error });
        return;
      }
      setGameModalOpen(false);
      setMsg({ ok: true, text: "Data game berhasil disimpan." });
      await qc.invalidateQueries({ queryKey: ["nata-admin-catalog"] });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGame = async (id: string) => {
    if (!window.confirm("Hapus kartu game ini dari etalase NataGamestore?")) return;
    await deleteNataAdminGame({ data: { id } });
    await qc.invalidateQueries({ queryKey: ["nata-admin-catalog"] });
  };

  const handleSyncCatalog = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await triggerNataDigiflazzAction({ data: { action: "sync_catalog" } });
      if (res.ok && "syncedCount" in res) {
        setMsg({ ok: true, text: `Katalog tersinkronisasi (${res.syncedCount} SKU).` });
        await qc.invalidateQueries({ queryKey: ["nata-admin-catalog"] });
      } else if (!res.ok) {
        setMsg({ ok: false, text: res.error });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleBulkReprice = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await bulkRepriceNataSkus({
        data: {
          brandFilter: bulkBrand.trim(),
          marginMode: bulkMode,
          marginValue: Number(bulkVal) || 0,
          roundTo: bulkRound,
        },
      });
      if (res.ok) {
        setMsg({ ok: true, text: `Harga jual diperbarui untuk ${res.updatedCount} SKU.` });
        await qc.invalidateQueries({ queryKey: ["nata-admin-catalog"] });
      } else {
        setMsg({ ok: false, text: res.error });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSkuOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSku) return;
    setBusy(true);
    try {
      const res = await upsertNataSkuOverride({
        data: {
          buyerSkuCode: editingSku.buyer_sku_code,
          displayName: editingSku.display_name,
          subGroup: skuSubGroup.trim(),
          sellingPriceIdr: Number(skuPrice) > 0 ? Math.round(Number(skuPrice)) : null,
          strikePriceIdr: Number(skuStrike) > 0 ? Math.round(Number(skuStrike)) : null,
          badgeText: skuBadge.trim(),
          active: true,
          sortOrder: Number(editingSku.sort_order ?? 100),
        },
      });
      if (res.ok) {
        setEditingSku(null);
        setMsg({ ok: true, text: "Harga & tampilan SKU berhasil diperbarui." });
        await qc.invalidateQueries({ queryKey: ["nata-admin-catalog"] });
      } else {
        setMsg({ ok: false, text: res.error });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="catalog"
      title="Katalog Game & Harga SKU"
      subtitle="Atur etalase game, format input ID, sinkronisasi katalog Digiflazz, dan markup harga jual."
      actions={
        <>
          <button type="button" onClick={handleSyncCatalog} disabled={busy} className="nata-btn-secondary">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Sinkron Digiflazz
          </button>
          <button
            type="button"
            onClick={() => {
              setGameForm(EMPTY_GAME);
              setGameModalOpen(true);
            }}
            className="nata-btn-primary"
          >
            <Plus className="h-4 w-4" />
            Tambah Game
          </button>
        </>
      }
    >
      {msg ? (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold ${
            msg.ok
              ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
              : "border border-rose-500/35 bg-rose-500/10 text-rose-200"
          }`}
        >
          {msg.text}
        </div>
      ) : null}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab("games")}
          className={`rounded-lg px-4 py-2 text-xs font-bold ${
            tab === "games"
              ? "bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
              : "border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)]"
          }`}
        >
          Etalase Game & PPOB ({games.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("skus")}
          className={`rounded-lg px-4 py-2 text-xs font-bold ${
            tab === "skus"
              ? "bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
              : "border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)]"
          }`}
        >
          Daftar SKU & Markup Harga ({data?.skus?.length ?? 0})
        </button>
      </div>

      {tab === "games" ? (
        <div tabIndex={0} role="region" aria-label="Daftar game NataGamestore" className="nata-table-wrap">
          <table className="nata-table nata-table-stackable">
            <thead>
              <tr>
                <th>Game / Layanan</th>
                <th>Kategori & Input</th>
                <th>Brand Digiflazz</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="text-center text-xs text-[var(--nata-muted)]">
                    Memuat katalog game...
                  </td>
                </tr>
              ) : (
                games.map((g: any) => (
                  <tr key={g.id}>
                    <td data-label="Game">
                      <div className="text-xs font-bold text-[var(--nata-text)]">{g.name}</div>
                      <div className="nata-mono text-[11px] text-[var(--nata-muted)]">/topup/{g.slug}</div>
                    </td>
                    <td data-label="Kategori" className="text-xs text-[var(--nata-muted)]">
                      {NATA_CATEGORY_LABEL[g.category as NataGameCategory] ?? g.category} · {g.input_mode}
                    </td>
                    <td data-label="Brand" className="nata-mono text-[11px] text-[var(--nata-muted)]">
                      {(g.digiflazz_brands ?? []).join(", ") || "-"}
                    </td>
                    <td data-label="Status">
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                          g.is_active
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        {g.is_active ? (g.is_popular ? "Aktif · Populer" : "Aktif") : "Nonaktif"}
                      </span>
                    </td>
                    <td data-label="Aksi">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setGameForm({
                              id: g.id,
                              slug: g.slug,
                              name: g.name,
                              publisher: g.publisher || "",
                              category: g.category,
                              brandsCsv: (g.digiflazz_brands ?? []).join(", "),
                              catsCsv: (g.digiflazz_categories ?? []).join(", "),
                              coverUrl: g.cover_url || "",
                              bannerUrl: g.banner_url || "",
                              accentHex: g.accent_hex || "#E11D48",
                              inputMode: g.input_mode,
                              userIdLabel: g.user_id_label || "User ID",
                              userIdPlaceholder: g.user_id_placeholder || "",
                              zoneIdLabel: g.zone_id_label || "",
                              zoneIdPlaceholder: g.zone_id_placeholder || "",
                              idGuide: g.id_guide || "",
                              description: g.description || "",
                              isPopular: Boolean(g.is_popular),
                              isActive: Boolean(g.is_active),
                              sortOrder: Number(g.sort_order ?? 100),
                            });
                            setGameModalOpen(true);
                          }}
                          className="nata-btn-secondary !py-1 !px-2.5 !text-xs"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteGame(g.id)}
                          aria-label={`Hapus ${g.name}`}
                          className="nata-btn-secondary !py-1 !px-2 text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Kalkulator Markup Massal */}
          <form onSubmit={handleBulkReprice} className="nata-card grid gap-3 p-4 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-4">
              <label className="block text-xs font-bold text-[var(--nata-text)]">
                Filter Brand (kosong = semua)
              </label>
              <input
                type="text"
                value={bulkBrand}
                onChange={(e) => setBulkBrand(e.target.value)}
                placeholder="Mis: MOBILE LEGENDS"
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-[var(--nata-text)]">Mode</label>
              <select
                value={bulkMode}
                onChange={(e) => setBulkMode(e.target.value as any)}
                className="nata-input mt-1 !text-xs"
              >
                <option value="percent">Persen (%)</option>
                <option value="fixed">Tetap (Rp)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-[var(--nata-text)]">Nilai Margin</label>
              <input
                type="number"
                min={0}
                step="any"
                value={bulkVal}
                onChange={(e) => setBulkVal(e.target.value)}
                className="nata-input nata-mono mt-1 !text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-[var(--nata-text)]">Pembulatan</label>
              <select
                value={bulkRound}
                onChange={(e) => setBulkRound(Number(e.target.value) as any)}
                className="nata-input mt-1 !text-xs"
              >
                <option value={1}>Rp1</option>
                <option value={100}>Rp100</option>
                <option value={500}>Rp500</option>
                <option value={1000}>Rp1.000</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <button type="submit" disabled={busy} className="nata-btn-primary w-full !py-2 !text-xs">
                Terapkan Massal
              </button>
            </div>
          </form>

          <input
            type="search"
            value={skuSearch}
            onChange={(e) => setSkuSearch(e.target.value)}
            placeholder="Cari kode SKU, brand, atau nama nominal..."
            className="nata-input max-w-md"
          />

          <div tabIndex={0} role="region" aria-label="Daftar SKU dan harga jual" className="nata-table-wrap max-h-[60vh]">
            <table className="nata-table nata-table-stackable">
              <thead>
                <tr>
                  <th>SKU & Brand</th>
                  <th>Nama Tampilan</th>
                  <th>Harga Jual</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {skus.slice(0, 150).map((s: any) => (
                  <tr key={s.buyer_sku_code}>
                    <td data-label="SKU">
                      <div className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                        {s.buyer_sku_code}
                      </div>
                      <div className="text-[11px] text-[var(--nata-muted)]">{s.brand}</div>
                    </td>
                    <td data-label="Nama">
                      <div className="text-xs font-semibold text-[var(--nata-text)]">{s.display_name}</div>
                      <div className="text-[11px] text-[var(--nata-muted)]">{s.sub_group}</div>
                    </td>
                    <td data-label="Harga" className="nata-num text-xs font-bold text-[var(--nata-text)]">
                      {formatIdr(s.selling_price_idr)}
                    </td>
                    <td data-label="Status" className="text-xs text-[var(--nata-muted)]">
                      {s.availability}
                    </td>
                    <td data-label="Aksi">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSku(s);
                          setSkuPrice(String(s.selling_price_idr));
                          setSkuStrike(s.strike_price_idr ? String(s.strike_price_idr) : "");
                          setSkuBadge(s.badge_text || "");
                          setSkuSubGroup(s.sub_group || "");
                        }}
                        className="nata-btn-secondary !py-1 !px-2.5 !text-xs"
                      >
                        Ubah Harga
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Dialog Tambah/Edit Game */}
      <NataNativeDialog
        open={gameModalOpen}
        onClose={() => setGameModalOpen(false)}
        title={gameForm.id ? `Edit ${gameForm.name}` : "Tambah Game / Layanan Baru"}
      >
        <form onSubmit={handleSaveGame} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-[var(--nata-text)]">Nama Game *</label>
              <input
                required
                value={gameForm.name}
                onChange={(e) => setGameForm({ ...gameForm, name: e.target.value })}
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--nata-text)]">Slug URL *</label>
              <input
                required
                value={gameForm.slug}
                onChange={(e) => setGameForm({ ...gameForm, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
                placeholder="contoh: mlbb"
                className="nata-input nata-mono mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--nata-text)]">Penerbit</label>
              <input
                value={gameForm.publisher}
                onChange={(e) => setGameForm({ ...gameForm, publisher: e.target.value })}
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--nata-text)]">Kategori</label>
              <select
                value={gameForm.category}
                onChange={(e) => setGameForm({ ...gameForm, category: e.target.value as any })}
                className="nata-input mt-1 !text-xs"
              >
                <option value="game">Top-Up Game</option>
                <option value="voucher">Voucher Game</option>
                <option value="pulsa">Pulsa</option>
                <option value="data">Paket Data</option>
                <option value="pln">Token PLN</option>
                <option value="ewallet">E-Wallet</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--nata-text)]">Brand Digiflazz (pisah koma)</label>
              <input
                value={gameForm.brandsCsv}
                onChange={(e) => setGameForm({ ...gameForm, brandsCsv: e.target.value })}
                placeholder="MOBILE LEGENDS, MLBB"
                className="nata-input nata-mono mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--nata-text)]">Mode Input Tujuan</label>
              <select
                value={gameForm.inputMode}
                onChange={(e) => setGameForm({ ...gameForm, inputMode: e.target.value as any })}
                className="nata-input mt-1 !text-xs"
              >
                <option value="user_id_only">User ID Saja</option>
                <option value="user_id_and_zone">User ID + Zone ID</option>
                <option value="user_id_and_server">User ID + Pilih Server</option>
                <option value="phone_number">Nomor HP</option>
                <option value="pln_meter">Nomor Meter PLN</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--nata-text)]">URL Cover Gambar</label>
              <input
                value={gameForm.coverUrl}
                onChange={(e) => setGameForm({ ...gameForm, coverUrl: e.target.value })}
                placeholder="https://..."
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--nata-text)]">Urutan & Warna Aksen</label>
              <div className="mt-1 flex gap-2">
                <input
                  type="number"
                  value={gameForm.sortOrder}
                  onChange={(e) => setGameForm({ ...gameForm, sortOrder: Number(e.target.value) })}
                  className="nata-input !text-xs"
                />
                <input
                  type="color"
                  value={gameForm.accentHex}
                  onChange={(e) => setGameForm({ ...gameForm, accentHex: e.target.value })}
                  className="h-9 w-12 rounded border border-[var(--nata-border)] bg-transparent p-1"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[var(--nata-text)]">Panduan Cara Cek ID</label>
            <textarea
              rows={2}
              value={gameForm.idGuide}
              onChange={(e) => setGameForm({ ...gameForm, idGuide: e.target.value })}
              className="nata-input mt-1 !text-xs"
            />
          </div>

          <div className="flex items-center gap-5 pt-1 text-xs">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={gameForm.isPopular}
                onChange={(e) => setGameForm({ ...gameForm, isPopular: e.target.checked })}
              />
              Tampilkan di Game Populer
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={gameForm.isActive}
                onChange={(e) => setGameForm({ ...gameForm, isActive: e.target.checked })}
              />
              Aktif di Storefront
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setGameModalOpen(false)} className="nata-btn-secondary !text-xs">
              Batal
            </button>
            <button type="submit" disabled={busy} className="nata-btn-primary !text-xs">
              Simpan Game
            </button>
          </div>
        </form>
      </NataNativeDialog>

      {/* Dialog Edit Override SKU */}
      <NataNativeDialog
        open={Boolean(editingSku)}
        onClose={() => setEditingSku(null)}
        title={`Atur Harga SKU ${editingSku?.buyer_sku_code ?? ""}`}
      >
        <form onSubmit={handleSaveSkuOverride} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-[var(--nata-text)]">Harga Jual (Rp)</label>
            <input
              type="number"
              required
              min={500}
              value={skuPrice}
              onChange={(e) => setSkuPrice(e.target.value)}
              className="nata-input nata-mono mt-1"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[var(--nata-text)]">Harga Coret / Asli (Opsional)</label>
            <input
              type="number"
              min={0}
              value={skuStrike}
              onChange={(e) => setSkuStrike(e.target.value)}
              className="nata-input nata-mono mt-1"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-[var(--nata-text)]">Sub-Grup</label>
              <input
                value={skuSubGroup}
                onChange={(e) => setSkuSubGroup(e.target.value)}
                placeholder="Membership & Pass"
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--nata-text)]">Badge Label (Opsional)</label>
              <input
                value={skuBadge}
                onChange={(e) => setSkuBadge(e.target.value)}
                placeholder="Terlaris / Hemat"
                className="nata-input mt-1 !text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditingSku(null)} className="nata-btn-secondary !text-xs">
              Batal
            </button>
            <button type="submit" disabled={busy} className="nata-btn-primary !text-xs">
              Simpan Override
            </button>
          </div>
        </form>
      </NataNativeDialog>
    </NataAdminShell>
  );
}
