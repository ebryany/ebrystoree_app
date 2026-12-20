import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "@/components/icons/lucide-compat";
import {
  deleteNataBanner,
  deleteNataFlashSale,
  deleteNataVoucher,
  listNataAdminPromos,
  upsertNataBanner,
  upsertNataFlashSale,
  upsertNataVoucher,
} from "@/lib/natagamestore/admin.functions";
import { formatIdr } from "@/lib/natagamestore/types";
import { NataAdminShell } from "./nata-admin-shell";

export function NataAdminPromosView() {
  const [tab, setTab] = useState<"banners" | "vouchers" | "flash">("banners");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const qc = useQueryClient();

  // Form states
  const [bTitle, setBTitle] = useState("");
  const [bSub, setBSub] = useState("");
  const [bTarget, setBTarget] = useState("/topup/mlbb");
  const [bImage, setBImage] = useState("");

  const [vCode, setVCode] = useState("");
  const [vType, setVType] = useState<"fixed" | "percent">("fixed");
  const [vVal, setVVal] = useState("2000");
  const [vMin, setVMin] = useState("20000");
  const [vQuota, setVQuota] = useState("100");
  const [vGame, setVGame] = useState("");

  const [fSku, setFSku] = useState("");
  const [fGame, setFGame] = useState("mlbb");
  const [fTitle, setFTitle] = useState("");
  const [fPromo, setFPromo] = useState("");
  const [fOrig, setFOrig] = useState("");
  const [fQuota, setFQuota] = useState("30");
  const [fEnds, setFEnds] = useState(() => new Date(Date.now() + 24 * 3600_000).toISOString().slice(0, 16));

  const { data } = useQuery({
    queryKey: ["nata-admin-promos"],
    queryFn: () => listNataAdminPromos(),
    staleTime: 20_000,
  });

  const handleAddBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const res = await upsertNataBanner({
        data: {
          title: bTitle,
          subtitle: bSub,
          badge: "Promo",
          ctaLabel: "Top-Up Sekarang",
          targetUrl: bTarget || "/topup/mlbb",
          imageUrl: bImage,
          accentHex: "#38BDF8",
          isActive: true,
          sortOrder: 10,
        },
      });
      if (res.ok) {
        setBTitle("");
        setBSub("");
        setBImage("");
        setNotice("Banner baru berhasil ditambahkan.");
        await qc.invalidateQueries({ queryKey: ["nata-admin-promos"] });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const res = await upsertNataVoucher({
        data: {
          code: vCode.toUpperCase(),
          title: `Promo ${vCode.toUpperCase()}`,
          discountType: vType,
          discountValue: Number(vVal),
          maxDiscountIdr: vType === "percent" ? 15_000 : 0,
          minOrderIdr: Number(vMin) || 0,
          quotaTotal: Number(vQuota) || 100,
          gameSlug: vGame.trim(),
          endsAt: "",
          isActive: true,
        },
      });
      if (res.ok) {
        setVCode("");
        setNotice("Voucher diskon berhasil disimpan.");
        await qc.invalidateQueries({ queryKey: ["nata-admin-promos"] });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddFlash = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const res = await upsertNataFlashSale({
        data: {
          buyerSkuCode: fSku.trim(),
          gameSlug: fGame.trim(),
          title: fTitle.trim(),
          promoPriceIdr: Number(fPromo),
          originalPriceIdr: Number(fOrig),
          quotaTotal: Number(fQuota) || 30,
          endsAt: fEnds,
          isActive: true,
        },
      });
      if (res.ok) {
        setFSku("");
        setFTitle("");
        setFPromo("");
        setFOrig("");
        setNotice("Flash Sale berhasil dijadwalkan.");
        await qc.invalidateQueries({ queryKey: ["nata-admin-promos"] });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="promo"
      title="Banner, Voucher & Flash Sale"
      subtitle="Kelola banner beranda, kode diskon pembeli, dan penawaran Flash Sale berjadwal."
    >
      {notice ? (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-200">
          {notice}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {[
          { k: "banners", label: `Banner Slider (${data?.banners?.length ?? 0})` },
          { k: "vouchers", label: `Voucher Promo (${data?.vouchers?.length ?? 0})` },
          { k: "flash", label: `Flash Sale (${data?.flashSales?.length ?? 0})` },
        ].map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => setTab(t.k as any)}
            className={`rounded-lg px-4 py-2 text-xs font-bold ${
              tab === t.k
                ? "bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
                : "border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "banners" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleAddBanner} className="nata-card space-y-3 p-5 lg:col-span-5">
            <h2 className="text-sm font-bold text-[var(--nata-text)]">Tambah Banner Beranda</h2>
            <div>
              <label className="block text-xs font-bold">Judul Banner *</label>
              <input required value={bTitle} onChange={(e) => setBTitle(e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Subjudul</label>
              <textarea rows={2} value={bSub} onChange={(e) => setBSub(e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Link Tujuan</label>
              <input value={bTarget} onChange={(e) => setBTarget(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">URL Gambar Banner (Opsional)</label>
              <input value={bImage} onChange={(e) => setBImage(e.target.value)} placeholder="https://..." className="nata-input mt-1 !text-xs" />
            </div>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              <Plus className="h-4 w-4" />
              Simpan Banner
            </button>
          </form>

          <div className="space-y-3 lg:col-span-7">
            {(data?.banners ?? []).map((b: any) => (
              <div key={b.id} className="nata-card flex items-start justify-between gap-4 p-4">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[var(--nata-text)]">{b.title}</div>
                  <p className="mt-1 text-xs text-[var(--nata-muted)]">{b.subtitle}</p>
                  <div className="nata-mono mt-1 text-[11px] text-[var(--nata-accent)]">{b.target_url}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteNataBanner({ data: { id: b.id } });
                    await qc.invalidateQueries({ queryKey: ["nata-admin-promos"] });
                  }}
                  aria-label="Hapus banner"
                  className="nata-btn-secondary !p-2 text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : tab === "vouchers" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleAddVoucher} className="nata-card space-y-3 p-5 lg:col-span-5">
            <h2 className="text-sm font-bold text-[var(--nata-text)]">Buat Kode Voucher</h2>
            <div>
              <label className="block text-xs font-bold">Kode Voucher *</label>
              <input required value={vCode} onChange={(e) => setVCode(e.target.value.toUpperCase())} placeholder="NATAHEMAT" className="nata-input nata-mono mt-1 !text-xs uppercase" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold">Tipe</label>
                <select value={vType} onChange={(e) => setVType(e.target.value as any)} className="nata-input mt-1 !text-xs">
                  <option value="fixed">Nominal (Rp)</option>
                  <option value="percent">Persen (%)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold">Nilai Diskon</label>
                <input type="number" required min={1} value={vVal} onChange={(e) => setVVal(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold">Min Belanja (Rp)</label>
                <input type="number" min={0} value={vMin} onChange={(e) => setVMin(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Kuota</label>
                <input type="number" min={1} value={vQuota} onChange={(e) => setVQuota(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold">Khusus Game Slug (kosong = semua)</label>
              <input value={vGame} onChange={(e) => setVGame(e.target.value)} placeholder="mlbb" className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              Simpan Voucher
            </button>
          </form>

          <div className="space-y-2.5 lg:col-span-7">
            {(data?.vouchers ?? []).map((v: any) => (
              <div key={v.id} className="nata-card flex items-center justify-between gap-4 p-4">
                <div>
                  <div className="nata-mono text-sm font-extrabold text-[var(--nata-accent)]">{v.code}</div>
                  <div className="text-xs text-[var(--nata-muted)]">
                    Diskon {v.discount_type === "percent" ? `${v.discount_value}%` : formatIdr(v.discount_value)} · Min {formatIdr(v.min_order_idr)} · Terpakai {v.quota_used}/{v.quota_total}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteNataVoucher({ data: { id: v.id } });
                    await qc.invalidateQueries({ queryKey: ["nata-admin-promos"] });
                  }}
                  aria-label="Hapus voucher"
                  className="nata-btn-secondary !p-2 text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleAddFlash} className="nata-card space-y-3 p-5 lg:col-span-5">
            <h2 className="text-sm font-bold text-[var(--nata-text)]">Jadwalkan Flash Sale</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold">Kode SKU Digiflazz *</label>
                <input required value={fSku} onChange={(e) => setFSku(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Slug Game *</label>
                <input required value={fGame} onChange={(e) => setFGame(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold">Judul Promo *</label>
              <input required value={fTitle} onChange={(e) => setFTitle(e.target.value)} placeholder="Weekly Diamond Pass Promo" className="nata-input mt-1 !text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold">Harga Promo (Rp) *</label>
                <input type="number" required value={fPromo} onChange={(e) => setFPromo(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Harga Coret (Rp) *</label>
                <input type="number" required value={fOrig} onChange={(e) => setFOrig(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold">Kuota</label>
                <input type="number" min={1} value={fQuota} onChange={(e) => setFQuota(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Berakhir Pada</label>
                <input type="datetime-local" required value={fEnds} onChange={(e) => setFEnds(e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
            </div>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              Aktifkan Flash Sale
            </button>
          </form>

          <div className="space-y-2.5 lg:col-span-7">
            {(data?.flashSales ?? []).map((fs: any) => (
              <div key={fs.id} className="nata-card flex items-center justify-between gap-4 p-4">
                <div>
                  <div className="text-sm font-bold text-[var(--nata-text)]">{fs.title}</div>
                  <div className="nata-mono text-xs text-[var(--nata-gold)]">
                    {formatIdr(fs.promo_price_idr)}{" "}
                    <span className="text-[var(--nata-subtle)] line-through">{formatIdr(fs.original_price_idr)}</span>
                    {" · "}SKU: {fs.buyer_sku_code} · Terjual {fs.quota_used}/{fs.quota_total}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteNataFlashSale({ data: { id: fs.id } });
                    await qc.invalidateQueries({ queryKey: ["nata-admin-promos"] });
                  }}
                  aria-label="Hapus flash sale"
                  className="nata-btn-secondary !p-2 text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </NataAdminShell>
  );
}
