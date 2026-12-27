import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, RefreshCw, Trash2 } from "@/components/icons/lucide-compat";
import {
  deleteNataAdminGame,
  listNataAdminCatalog,
  triggerNataDigiflazzAction,
  upsertNataAdminGame,
} from "@/lib/natagamestore/admin.functions";
import {
  NATA_CATEGORY_LABEL,
  type NataGameCategory,
  type NataInputMode,
} from "@/lib/natagamestore/types";
import { NataNativeDialog } from "../nata-shell";
import { NataAdminShell } from "./nata-admin-shell";
import { NataSkuPricingStudio } from "./nata-sku-pricing-studio";
import {
  NataAdminBanner,
  NataAdminConfirmDialog,
  NataAdminField,
  NataAdminStateBlock,
  NataAdminStatusBadge,
  NataAdminTabs,
} from "./nata-admin-ui";

interface GameFormState {
  id?: string;
  slug: string;
  name: string;
  publisher: string;
  category: NataGameCategory;
  brandsCsv: string;
  catsCsv: string;
  coverUrl: string;
  bannerUrl: string;
  accentHex: string;
  inputMode: NataInputMode;
  userIdLabel: string;
  userIdPlaceholder: string;
  zoneIdLabel: string;
  zoneIdPlaceholder: string;
  serverOptionsText: string;
  idGuide: string;
  description: string;
  isPopular: boolean;
  isActive: boolean;
  sortOrder: number;
}

const EMPTY_GAME: GameFormState = {
  id: undefined,
  slug: "",
  name: "",
  publisher: "",
  category: "game",
  brandsCsv: "",
  catsCsv: "Games",
  coverUrl: "",
  bannerUrl: "",
  accentHex: "#E11D48",
  inputMode: "user_id_only",
  userIdLabel: "User ID",
  userIdPlaceholder: "Masukkan User ID",
  zoneIdLabel: "Zone ID",
  zoneIdPlaceholder: "",
  serverOptionsText: "",
  idGuide: "",
  description: "",
  isPopular: false,
  isActive: true,
  sortOrder: 100,
};

function serializeServerOptions(opts: unknown): string {
  if (!Array.isArray(opts)) return "";
  return opts
    .map((item: any) => {
      const value = String(item?.value ?? "").trim();
      const label = String(item?.label ?? value).trim();
      if (!value) return "";
      return value === label ? value : `${value}:${label}`;
    })
    .filter(Boolean)
    .join("\n");
}

function parseServerOptions(text: string): Array<{ value: string; label: string }> {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((line) => {
      const idx = line.indexOf(":");
      if (idx > 0) {
        const value = line.slice(0, idx).trim();
        const label = line.slice(idx + 1).trim() || value;
        return { value, label };
      }
      return { value: line, label: line };
    })
    .filter((o) => o.value.length > 0);
}

export function NataAdminCatalogView() {
  const [tab, setTab] = useState<"skus" | "games">("skus");
  const [gameModalOpen, setGameModalOpen] = useState(false);
  const [gameForm, setGameForm] = useState<GameFormState>(EMPTY_GAME);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [confirmDeleteGame, setConfirmDeleteGame] = useState<{ id: string; name: string } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-admin-catalog"],
    queryFn: () => listNataAdminCatalog(),
    staleTime: 20_000,
  });

  const games = data && !data.unauthenticated ? data.games ?? [] : [];
  const allSkus = data && !data.unauthenticated ? data.skus ?? [] : [];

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
          serverOptions: parseServerOptions(gameForm.serverOptionsText),
          idGuide: gameForm.idGuide.trim(),
          description: gameForm.description.trim(),
          isPopular: gameForm.isPopular,
          isActive: gameForm.isActive,
          sortOrder: Number(gameForm.sortOrder) || 100,
        },
      });
      if (!res.ok) {
        setMsg({ tone: "bad", text: res.error });
        return;
      }
      setGameModalOpen(false);
      setMsg({ tone: "good", text: "Data game berhasil disimpan." });
      await qc.invalidateQueries({ queryKey: ["nata-admin-catalog"] });
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan data game." });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGameConfirmed = async () => {
    if (!confirmDeleteGame) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await deleteNataAdminGame({ data: { id: confirmDeleteGame.id } });
      if (res.ok) {
        setMsg({ tone: "good", text: `Game "${confirmDeleteGame.name}" dihapus dari etalase.` });
        await qc.invalidateQueries({ queryKey: ["nata-admin-catalog"] });
      } else {
        setMsg({ tone: "bad", text: res.error });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menghapus game." });
    } finally {
      setBusy(false);
      setConfirmDeleteGame(null);
    }
  };

  const handleSyncCatalog = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await triggerNataDigiflazzAction({ data: { action: "sync_catalog" } });
      if (res.ok && "syncedCount" in res) {
        setMsg({
          tone: "good",
          text: `Katalog tersinkronisasi (${res.syncedCount} SKU). Aturan keuntungan custom Anda tetap diterapkan otomatis.`,
        });
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["nata-admin-catalog"] }),
          qc.invalidateQueries({ queryKey: ["nata-sku-health-pricing"] }),
        ]);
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
      activeNav="catalog"
      title="Katalog Game & Harga SKU"
      subtitle="Atur etalase game, format input ID & opsi server, sinkronisasi Digiflazz, serta markup harga jual."
      actions={
        <>
          <button type="button" onClick={handleSyncCatalog} disabled={busy} className="nata-btn-secondary">
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <RefreshCw className="h-4 w-4" aria-hidden />
            )}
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
            <Plus className="h-4 w-4" aria-hidden />
            Tambah Game
          </button>
        </>
      }
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      <NataAdminTabs
        ariaLabel="Bagian Katalog NataGamestore"
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: "skus", label: "Keuntungan & Harga Produk (SKU)", count: allSkus.length },
          { key: "games", label: "Etalase Kartu Game & PPOB", count: games.length },
        ]}
      />

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat katalog game dan SKU..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat katalog"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Coba Lagi
            </button>
          }
        />
      ) : data?.unauthenticated ? (
        <NataAdminStateBlock
          kind="forbidden"
          title="Akses terbatas"
          description="Halaman ini memerlukan izin domain Katalog."
        />
      ) : tab === "games" ? (
        games.length === 0 ? (
          <NataAdminStateBlock
            kind="empty"
            title="Belum ada game di etalase"
            description="Tambahkan kartu game atau layanan PPOB pertama menggunakan tombol Tambah Game."
          />
        ) : (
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
                {games.map((g: any) => (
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
                      <NataAdminStatusBadge
                        label={g.is_active ? (g.is_popular ? "Aktif · Populer" : "Aktif") : "Nonaktif"}
                        tone={g.is_active ? "good" : "bad"}
                      />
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
                              serverOptionsText: serializeServerOptions(g.server_options),
                              idGuide: g.id_guide || "",
                              description: g.description || "",
                              isPopular: Boolean(g.is_popular),
                              isActive: Boolean(g.is_active),
                              sortOrder: Number(g.sort_order ?? 100),
                            });
                            setGameModalOpen(true);
                          }}
                          className="nata-btn-secondary !min-h-10 !py-1.5 !px-3 !text-xs"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteGame({ id: g.id, name: g.name })}
                          aria-label={`Hapus ${g.name}`}
                          className="na-icon-btn na-icon-btn-danger"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <NataSkuPricingStudio />
      )}

      {/* Dialog Tambah/Edit Game */}
      <NataNativeDialog
        open={gameModalOpen}
        onClose={() => setGameModalOpen(false)}
        title={gameForm.id ? `Edit ${gameForm.name}` : "Tambah Game / Layanan Baru"}
        wide
      >
        <form onSubmit={handleSaveGame} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <NataAdminField label="Nama Game" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={gameForm.name}
                  onChange={(e) => setGameForm({ ...gameForm, name: e.target.value })}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Slug URL" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={gameForm.slug}
                  onChange={(e) =>
                    setGameForm({
                      ...gameForm,
                      slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""),
                    })
                  }
                  placeholder="contoh: mlbb"
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Penerbit">
              {({ id }) => (
                <input
                  id={id}
                  value={gameForm.publisher}
                  onChange={(e) => setGameForm({ ...gameForm, publisher: e.target.value })}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Kategori">
              {({ id }) => (
                <select
                  id={id}
                  value={gameForm.category}
                  onChange={(e) => setGameForm({ ...gameForm, category: e.target.value as any })}
                  className="nata-input !text-xs"
                >
                  <option value="game">Top-Up Game</option>
                  <option value="voucher">Voucher Game</option>
                  <option value="pulsa">Pulsa</option>
                  <option value="data">Paket Data</option>
                  <option value="pln">Token PLN</option>
                  <option value="ewallet">E-Wallet</option>
                </select>
              )}
            </NataAdminField>
            <NataAdminField label="Brand Digiflazz (pisah koma)">
              {({ id }) => (
                <input
                  id={id}
                  value={gameForm.brandsCsv}
                  onChange={(e) => setGameForm({ ...gameForm, brandsCsv: e.target.value })}
                  placeholder="MOBILE LEGENDS, MLBB"
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Mode Input Tujuan">
              {({ id }) => (
                <select
                  id={id}
                  value={gameForm.inputMode}
                  onChange={(e) => setGameForm({ ...gameForm, inputMode: e.target.value as any })}
                  className="nata-input !text-xs"
                >
                  <option value="user_id_only">User ID Saja</option>
                  <option value="user_id_and_zone">User ID + Zone ID</option>
                  <option value="user_id_and_server">User ID + Pilih Server</option>
                  <option value="phone_number">Nomor HP</option>
                  <option value="pln_meter">Nomor Meter PLN</option>
                </select>
              )}
            </NataAdminField>
            <NataAdminField label="URL Cover Gambar">
              {({ id }) => (
                <input
                  id={id}
                  value={gameForm.coverUrl}
                  onChange={(e) => setGameForm({ ...gameForm, coverUrl: e.target.value })}
                  placeholder="https://... atau /images/..."
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Urutan & Warna Aksen">
              {({ id }) => (
                <div className="flex gap-2">
                  <input
                    id={id}
                    type="number"
                    value={gameForm.sortOrder}
                    onChange={(e) => setGameForm({ ...gameForm, sortOrder: Number(e.target.value) })}
                    className="nata-input !text-xs"
                  />
                  <input
                    type="color"
                    aria-label="Warna aksen kartu game"
                    value={gameForm.accentHex}
                    onChange={(e) => setGameForm({ ...gameForm, accentHex: e.target.value })}
                    className="h-11 w-12 shrink-0 rounded-lg border border-[var(--nata-border)] bg-transparent p-1"
                  />
                </div>
              )}
            </NataAdminField>
          </div>

          {gameForm.inputMode === "user_id_and_server" || gameForm.serverOptionsText.trim() ? (
            <NataAdminField
              label="Opsi Pilihan Server (1 baris per server, format kode:Label)"
              hint="Contoh: os_asia:Asia atau os_usa:America. Data server yang sudah ada tetap terjaga."
            >
              {({ id, describedBy }) => (
                <textarea
                  id={id}
                  aria-describedby={describedBy}
                  rows={3}
                  value={gameForm.serverOptionsText}
                  onChange={(e) => setGameForm({ ...gameForm, serverOptionsText: e.target.value })}
                  placeholder={"os_asia:Asia\nos_usa:America\nos_euro:Europe"}
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
          ) : null}

          <NataAdminField label="Panduan Cara Cek ID">
            {({ id }) => (
              <textarea
                id={id}
                rows={2}
                value={gameForm.idGuide}
                onChange={(e) => setGameForm({ ...gameForm, idGuide: e.target.value })}
                className="nata-input !text-xs"
              />
            )}
          </NataAdminField>

          <div className="flex flex-wrap items-center gap-5 pt-1 text-xs">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={gameForm.isPopular}
                onChange={(e) => setGameForm({ ...gameForm, isPopular: e.target.checked })}
                className="h-4 w-4 accent-[var(--nata-accent)]"
              />
              Tampilkan di Game Populer
            </label>
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={gameForm.isActive}
                onChange={(e) => setGameForm({ ...gameForm, isActive: e.target.checked })}
                className="h-4 w-4 accent-[var(--nata-accent)]"
              />
              Aktif di Storefront
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--nata-border)] pt-3">
            <button
              type="button"
              onClick={() => setGameModalOpen(false)}
              className="nata-btn-secondary !text-xs"
            >
              Batal
            </button>
            <button type="submit" disabled={busy} className="nata-btn-primary !text-xs">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              Simpan Game
            </button>
          </div>
        </form>
      </NataNativeDialog>

      <NataAdminConfirmDialog
        open={Boolean(confirmDeleteGame)}
        title={`Hapus Game "${confirmDeleteGame?.name ?? ""}"?`}
        description="Kartu game ini akan dihapus dari etalase NataGamestore. Riwayat transaksi sebelumnya tetap aman di database."
        confirmLabel="Ya, Hapus Game"
        busy={busy}
        onCancel={() => setConfirmDeleteGame(null)}
        onConfirm={handleDeleteGameConfirmed}
      />
    </NataAdminShell>
  );
}
