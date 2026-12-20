import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "@/components/icons/lucide-compat";
import {
  deleteNataArticle,
  deleteNataBanner,
  deleteNataFlashSale,
  deleteNataLivescore,
  deleteNataTournament,
  deleteNataVoucher,
  listNataAdminExplore,
  listNataAdminPromos,
  upsertNataArticle,
  upsertNataBanner,
  upsertNataFlashSale,
  upsertNataLivescore,
  upsertNataTournament,
  upsertNataVoucher,
} from "@/lib/natagamestore/admin.functions";
import { formatIdr } from "@/lib/natagamestore/types";
import { NataAdminShell } from "./nata-admin-shell";

type PromoAdminTab = "banners" | "vouchers" | "flash" | "articles" | "tournaments" | "livescores";

export function NataAdminPromosView({
  initialTab = "banners",
  activeNavKey = "promo",
}: {
  initialTab?: PromoAdminTab;
  activeNavKey?: string;
} = {}) {
  const [tab, setTab] = useState<PromoAdminTab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const qc = useQueryClient();

  // Banner form
  const [bTitle, setBTitle] = useState("");
  const [bSub, setBSub] = useState("");
  const [bTarget, setBTarget] = useState("/topup/mlbb");
  const [bImage, setBImage] = useState("");

  // Voucher form
  const [vCode, setVCode] = useState("");
  const [vType, setVType] = useState<"fixed" | "percent">("fixed");
  const [vVal, setVVal] = useState("2000");
  const [vMin, setVMin] = useState("20000");
  const [vQuota, setVQuota] = useState("100");
  const [vGame, setVGame] = useState("");

  // Flash Sale form
  const [fSku, setFSku] = useState("");
  const [fGame, setFGame] = useState("mlbb");
  const [fTitle, setFTitle] = useState("");
  const [fPromo, setFPromo] = useState("");
  const [fOrig, setFOrig] = useState("");
  const [fQuota, setFQuota] = useState("30");
  const [fEnds, setFEnds] = useState(() => new Date(Date.now() + 24 * 3600_000).toISOString().slice(0, 16));

  // Artikel form
  const [aSlug, setASlug] = useState("");
  const [aTitle, setATitle] = useState("");
  const [aExcerpt, setAExcerpt] = useState("");
  const [aContent, setAContent] = useState("");
  const [aCat, setACat] = useState("Panduan");
  const [aGame, setAGame] = useState("Mobile Legends");
  const [aCover, setACover] = useState("");

  // Turnamen form
  const [tSlug, setTSlug] = useState("");
  const [tTitle, setTTitle] = useState("");
  const [tGameName, setTGameName] = useState("Mobile Legends");
  const [tGameSlug, setTGameSlug] = useState("mlbb");
  const [tPrize, setTPrize] = useState("Rp1.500.000 + Diamond");
  const [tMaxTeams, setTMaxTeams] = useState("16");
  const [tSchedule, setTSchedule] = useState("Sabtu 19.30 WIB");

  // Livescore form
  const [lLeague, setLLeague] = useState("Nata Esports Cup");
  const [lGame, setLGame] = useState("MLBB");
  const [lTeamA, setLTeamA] = useState("");
  const [lTeamB, setLTeamB] = useState("");
  const [lScoreA, setLScoreA] = useState("0");
  const [lScoreB, setLScoreB] = useState("0");
  const [lStatus, setLStatus] = useState<"live" | "upcoming" | "finished">("live");
  const [lTime, setLTime] = useState("Hari ini · BO3");

  const { data } = useQuery({
    queryKey: ["nata-admin-promos"],
    queryFn: () => listNataAdminPromos(),
    staleTime: 20_000,
  });

  const { data: exploreData } = useQuery({
    queryKey: ["nata-admin-explore"],
    queryFn: () => listNataAdminExplore(),
    staleTime: 20_000,
  });

  const handleAddBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    setErrMsg(null);
    try {
      const res = await upsertNataBanner({
        data: {
          title: bTitle,
          subtitle: bSub,
          badge: "Promo",
          ctaLabel: "Top-Up Sekarang",
          targetUrl: bTarget || "/topup/mlbb",
          imageUrl: bImage,
          accentHex: "#E11D48",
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
      } else {
        setErrMsg(res.error);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    setErrMsg(null);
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
      } else {
        setErrMsg(res.error);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddFlash = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    setErrMsg(null);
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
      } else {
        setErrMsg(res.error);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    setErrMsg(null);
    try {
      const res = await upsertNataArticle({
        data: {
          slug: aSlug.trim().toLowerCase(),
          title: aTitle.trim(),
          excerpt: aExcerpt.trim(),
          content: aContent.trim(),
          category: aCat.trim() || "Panduan",
          gameName: aGame.trim() || "Gaming",
          coverUrl: aCover.trim(),
        },
      });
      if (res.ok) {
        setASlug("");
        setATitle("");
        setAExcerpt("");
        setAContent("");
        setACover("");
        setNotice("Artikel Explore berhasil diterbitkan.");
        await qc.invalidateQueries({ queryKey: ["nata-admin-explore"] });
      } else {
        setErrMsg(res.error);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    setErrMsg(null);
    try {
      const res = await upsertNataTournament({
        data: {
          slug: tSlug.trim().toLowerCase(),
          title: tTitle.trim(),
          gameName: tGameName.trim(),
          gameSlug: tGameSlug.trim().toLowerCase() || "mlbb",
          prizePool: tPrize.trim(),
          maxTeams: Number(tMaxTeams) || 16,
          scheduleLabel: tSchedule.trim(),
          status: "open",
        },
      });
      if (res.ok) {
        setTSlug("");
        setTTitle("");
        setNotice("Turnamen komunitas berhasil disimpan.");
        await qc.invalidateQueries({ queryKey: ["nata-admin-explore"] });
      } else {
        setErrMsg(res.error);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddLivescore = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    setErrMsg(null);
    try {
      const res = await upsertNataLivescore({
        data: {
          leagueName: lLeague.trim(),
          gameName: lGame.trim(),
          teamA: lTeamA.trim(),
          teamB: lTeamB.trim(),
          scoreA: Number(lScoreA) || 0,
          scoreB: Number(lScoreB) || 0,
          status: lStatus,
          matchTimeLabel: lTime.trim(),
        },
      });
      if (res.ok) {
        setLTeamA("");
        setLTeamB("");
        setNotice("Livescore pertandingan berhasil ditambahkan.");
        await qc.invalidateQueries({ queryKey: ["nata-admin-explore"] });
      } else {
        setErrMsg(res.error);
      }
    } finally {
      setBusy(false);
    }
  };

  const tabItems: Array<{ k: PromoAdminTab; label: string }> = [
    { k: "banners", label: `Banner (${data?.banners?.length ?? 0})` },
    { k: "vouchers", label: `Voucher (${data?.vouchers?.length ?? 0})` },
    { k: "flash", label: `Flash Sale (${data?.flashSales?.length ?? 0})` },
    { k: "articles", label: `Artikel (${exploreData?.articles?.length ?? 0})` },
    { k: "tournaments", label: `Turnamen (${exploreData?.tournaments?.length ?? 0})` },
    { k: "livescores", label: `Livescore (${exploreData?.livescores?.length ?? 0})` },
  ];

  return (
    <NataAdminShell
      activeNav={activeNavKey}
      title="Promo, Banner & Konten Explore"
      subtitle="Kelola banner beranda, voucher diskon, Flash Sale, artikel gaming, turnamen komunitas, dan livescore."
    >
      {notice ? (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-200">
          {notice}
        </div>
      ) : null}
      {errMsg ? (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-200">
          {errMsg}
        </div>
      ) : null}

      <div className="nata-tablist" role="tablist" aria-label="Menu Promo dan Explore">
        {tabItems.map((t) => (
          <button
            key={t.k}
            type="button"
            role="tab"
            aria-selected={tab === t.k}
            onClick={() => setTab(t.k)}
            className="nata-tab-btn"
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
                  <div className="nata-mono mt-1 text-[11px] text-[var(--nata-gold-text)]">{b.target_url}</div>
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
                  <div className="nata-mono text-sm font-extrabold text-[var(--nata-gold-text)]">{v.code}</div>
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
      ) : tab === "flash" ? (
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
                  <div className="nata-mono text-xs text-[var(--nata-gold-text)]">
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
      ) : tab === "articles" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleAddArticle} className="nata-card space-y-3 p-5 lg:col-span-5">
            <h2 className="text-sm font-bold text-[var(--nata-text)]">Terbitkan Artikel Gaming</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold">Slug URL *</label>
                <input required value={aSlug} onChange={(e) => setASlug(e.target.value.toLowerCase())} placeholder="tips-push-rank-mlbb" className="nata-input nata-mono mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Game</label>
                <input required value={aGame} onChange={(e) => setAGame(e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold">Judul Artikel *</label>
              <input required value={aTitle} onChange={(e) => setATitle(e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold">Kategori</label>
                <input value={aCat} onChange={(e) => setACat(e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">URL Cover (Opsional)</label>
                <input value={aCover} onChange={(e) => setACover(e.target.value)} placeholder="https://..." className="nata-input mt-1 !text-xs" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold">Ringkasan</label>
              <input value={aExcerpt} onChange={(e) => setAExcerpt(e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Isi Artikel *</label>
              <textarea rows={4} required minLength={10} value={aContent} onChange={(e) => setAContent(e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              <Plus className="h-4 w-4" />
              Simpan Artikel
            </button>
          </form>

          <div className="space-y-2.5 lg:col-span-7">
            {(exploreData?.articles ?? []).map((art: any) => (
              <div key={art.id} className="nata-card flex items-start justify-between gap-4 p-4">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white">{art.title}</div>
                  <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                    {art.category} · {art.game_name} · /{art.slug}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteNataArticle({ data: { id: art.id } });
                    await qc.invalidateQueries({ queryKey: ["nata-admin-explore"] });
                  }}
                  aria-label="Hapus artikel"
                  className="nata-btn-secondary !p-2 text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : tab === "tournaments" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleAddTournament} className="nata-card space-y-3 p-5 lg:col-span-5">
            <h2 className="text-sm font-bold text-[var(--nata-text)]">Buat Turnamen Komunitas</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold">Slug *</label>
                <input required value={tSlug} onChange={(e) => setTSlug(e.target.value.toLowerCase())} placeholder="nata-cup-s2" className="nata-input nata-mono mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Slug Game</label>
                <input required value={tGameSlug} onChange={(e) => setTGameSlug(e.target.value.toLowerCase())} placeholder="mlbb" className="nata-input nata-mono mt-1 !text-xs" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold">Nama Turnamen *</label>
              <input required value={tTitle} onChange={(e) => setTTitle(e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold">Nama Game</label>
                <input required value={tGameName} onChange={(e) => setTGameName(e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Maks Tim</label>
                <input type="number" min={2} max={512} value={tMaxTeams} onChange={(e) => setTMaxTeams(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold">Total Hadiah</label>
              <input value={tPrize} onChange={(e) => setTPrize(e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Jadwal</label>
              <input value={tSchedule} onChange={(e) => setTSchedule(e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              <Plus className="h-4 w-4" />
              Simpan Turnamen
            </button>
          </form>

          <div className="space-y-2.5 lg:col-span-7">
            {(exploreData?.tournaments ?? []).map((t: any) => (
              <div key={t.id} className="nata-card flex items-start justify-between gap-4 p-4">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white">{t.title}</div>
                  <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                    {t.game_name} · {t.prize_pool} · {t.registered_teams}/{t.max_teams} Tim · {t.schedule_label}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteNataTournament({ data: { id: t.id } });
                    await qc.invalidateQueries({ queryKey: ["nata-admin-explore"] });
                  }}
                  aria-label="Hapus turnamen"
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
          <form onSubmit={handleAddLivescore} className="nata-card space-y-3 p-5 lg:col-span-5">
            <h2 className="text-sm font-bold text-[var(--nata-text)]">Tambah Skor Pertandingan</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold">Liga / Turnamen *</label>
                <input required value={lLeague} onChange={(e) => setLLeague(e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Game *</label>
                <input required value={lGame} onChange={(e) => setLGame(e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold">Tim A *</label>
                <input required value={lTeamA} onChange={(e) => setLTeamA(e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Tim B *</label>
                <input required value={lTeamB} onChange={(e) => setLTeamB(e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold">Skor A</label>
                <input type="number" min={0} value={lScoreA} onChange={(e) => setLScoreA(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Skor B</label>
                <input type="number" min={0} value={lScoreB} onChange={(e) => setLScoreB(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Status</label>
                <select value={lStatus} onChange={(e) => setLStatus(e.target.value as any)} className="nata-input mt-1 !text-xs">
                  <option value="live">LIVE</option>
                  <option value="upcoming">Mendatang</option>
                  <option value="finished">Selesai</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold">Waktu Pertandingan</label>
              <input value={lTime} onChange={(e) => setLTime(e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              <Plus className="h-4 w-4" />
              Simpan Livescore
            </button>
          </form>

          <div className="space-y-2.5 lg:col-span-7">
            {(exploreData?.livescores ?? []).map((m: any) => (
              <div key={m.id} className="nata-card flex items-center justify-between gap-4 p-4">
                <div>
                  <div className="text-sm font-bold text-white">
                    {m.team_a} ({m.score_a} - {m.score_b}) {m.team_b}
                  </div>
                  <div className="text-xs text-[var(--nata-muted)]">
                    {m.league_name} · {m.game_name} · {m.status.toUpperCase()} · {m.match_time_label}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteNataLivescore({ data: { id: m.id } });
                    await qc.invalidateQueries({ queryKey: ["nata-admin-explore"] });
                  }}
                  aria-label="Hapus livescore"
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
