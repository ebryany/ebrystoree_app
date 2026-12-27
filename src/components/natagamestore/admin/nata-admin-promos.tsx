import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Trash2 } from "@/components/icons/lucide-compat";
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
import {
  NataAdminBanner,
  NataAdminConfirmDialog,
  NataAdminField,
  NataAdminStateBlock,
  NataAdminStatusBadge,
  NataAdminTabs,
} from "./nata-admin-ui";

type PromoAdminTab = "banners" | "vouchers" | "flash" | "articles" | "tournaments" | "livescores";

interface DeleteTarget {
  kind: PromoAdminTab;
  id: string;
  label: string;
}

export function NataAdminPromosView({
  initialTab = "banners",
  activeNavKey = "promo",
}: {
  initialTab?: PromoAdminTab;
  activeNavKey?: string;
} = {}) {
  const [tab, setTab] = useState<PromoAdminTab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const qc = useQueryClient();

  // Banner form (dukung tambah & edit)
  const [bId, setBId] = useState<string | undefined>(undefined);
  const [bTitle, setBTitle] = useState("");
  const [bSub, setBSub] = useState("");
  const [bTarget, setBTarget] = useState("/topup/mlbb");
  const [bImage, setBImage] = useState("");

  // Voucher form
  const [vId, setVId] = useState<string | undefined>(undefined);
  const [vCode, setVCode] = useState("");
  const [vType, setVType] = useState<"fixed" | "percent">("fixed");
  const [vVal, setVVal] = useState("2000");
  const [vMaxDisc, setVMaxDisc] = useState("15000");
  const [vMin, setVMin] = useState("20000");
  const [vQuota, setVQuota] = useState("100");
  const [vGame, setVGame] = useState("");
  const [vEnds, setVEnds] = useState("");

  // Flash Sale form
  const [fId, setFId] = useState<string | undefined>(undefined);
  const [fSku, setFSku] = useState("");
  const [fGame, setFGame] = useState("mlbb");
  const [fTitle, setFTitle] = useState("");
  const [fPromo, setFPromo] = useState("");
  const [fOrig, setFOrig] = useState("");
  const [fQuota, setFQuota] = useState("30");
  const [fEnds, setFEnds] = useState(() =>
    new Date(Date.now() + 24 * 3600_000).toISOString().slice(0, 16),
  );

  // Artikel form
  const [aId, setAId] = useState<string | undefined>(undefined);
  const [aSlug, setASlug] = useState("");
  const [aTitle, setATitle] = useState("");
  const [aExcerpt, setAExcerpt] = useState("");
  const [aContent, setAContent] = useState("");
  const [aCat, setACat] = useState("Panduan");
  const [aGame, setAGame] = useState("Mobile Legends");
  const [aCover, setACover] = useState("");

  // Turnamen form
  const [tId, setTId] = useState<string | undefined>(undefined);
  const [tSlug, setTSlug] = useState("");
  const [tTitle, setTTitle] = useState("");
  const [tGameName, setTGameName] = useState("Mobile Legends");
  const [tGameSlug, setTGameSlug] = useState("mlbb");
  const [tPrize, setTPrize] = useState("Rp1.500.000 + Diamond");
  const [tMaxTeams, setTMaxTeams] = useState("16");
  const [tSchedule, setTSchedule] = useState("Sabtu 19.30 WIB");
  const [tStatus, setTStatus] = useState<"open" | "ongoing" | "closed">("open");

  // Livescore form
  const [lId, setLId] = useState<string | undefined>(undefined);
  const [lLeague, setLLeague] = useState("Nata Esports Cup");
  const [lGame, setLGame] = useState("MLBB");
  const [lTeamA, setLTeamA] = useState("");
  const [lTeamB, setLTeamB] = useState("");
  const [lScoreA, setLScoreA] = useState("0");
  const [lScoreB, setLScoreB] = useState("0");
  const [lStatus, setLStatus] = useState<"live" | "upcoming" | "finished">("live");
  const [lTime, setLTime] = useState("Hari ini · BO3");

  const promosQuery = useQuery({
    queryKey: ["nata-admin-promos"],
    queryFn: () => listNataAdminPromos(),
    staleTime: 20_000,
  });

  const exploreQuery = useQuery({
    queryKey: ["nata-admin-explore"],
    queryFn: () => listNataAdminExplore(),
    staleTime: 20_000,
  });

  const data = promosQuery.data;
  const exploreData = exploreQuery.data;

  const isLoading = promosQuery.isLoading || exploreQuery.isLoading;
  const isError = promosQuery.isError && exploreQuery.isError;

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await upsertNataBanner({
        data: {
          ...(bId ? { id: bId } : {}),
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
        setBId(undefined);
        setBTitle("");
        setBSub("");
        setBImage("");
        setFeedback({ tone: "good", text: bId ? "Banner diperbarui." : "Banner baru berhasil ditambahkan." });
        await qc.invalidateQueries({ queryKey: ["nata-admin-promos"] });
      } else {
        setFeedback({ tone: "bad", text: res.error });
      }
    } catch {
      setFeedback({ tone: "bad", text: "Gagal menyimpan banner." });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await upsertNataVoucher({
        data: {
          ...(vId ? { id: vId } : {}),
          code: vCode.toUpperCase(),
          title: `Promo ${vCode.toUpperCase()}`,
          discountType: vType,
          discountValue: Number(vVal),
          maxDiscountIdr: vType === "percent" ? Math.max(0, Number(vMaxDisc) || 0) : 0,
          minOrderIdr: Number(vMin) || 0,
          quotaTotal: Number(vQuota) || 100,
          gameSlug: vGame.trim(),
          endsAt: vEnds ? new Date(vEnds).toISOString() : "",
          isActive: true,
        },
      });
      if (res.ok) {
        setVId(undefined);
        setVCode("");
        setVEnds("");
        setFeedback({ tone: "good", text: "Voucher diskon berhasil disimpan." });
        await qc.invalidateQueries({ queryKey: ["nata-admin-promos"] });
      } else {
        setFeedback({ tone: "bad", text: res.error });
      }
    } catch {
      setFeedback({ tone: "bad", text: "Gagal menyimpan voucher." });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveFlash = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await upsertNataFlashSale({
        data: {
          ...(fId ? { id: fId } : {}),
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
        setFId(undefined);
        setFSku("");
        setFTitle("");
        setFPromo("");
        setFOrig("");
        setFeedback({ tone: "good", text: "Flash Sale berhasil dijadwalkan." });
        await qc.invalidateQueries({ queryKey: ["nata-admin-promos"] });
      } else {
        setFeedback({ tone: "bad", text: res.error });
      }
    } catch {
      setFeedback({ tone: "bad", text: "Gagal menyimpan Flash Sale." });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await upsertNataArticle({
        data: {
          ...(aId ? { id: aId } : {}),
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
        setAId(undefined);
        setASlug("");
        setATitle("");
        setAExcerpt("");
        setAContent("");
        setACover("");
        setFeedback({ tone: "good", text: "Artikel Explore berhasil disimpan." });
        await qc.invalidateQueries({ queryKey: ["nata-admin-explore"] });
      } else {
        setFeedback({ tone: "bad", text: res.error });
      }
    } catch {
      setFeedback({ tone: "bad", text: "Gagal menyimpan artikel." });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await upsertNataTournament({
        data: {
          ...(tId ? { id: tId } : {}),
          slug: tSlug.trim().toLowerCase(),
          title: tTitle.trim(),
          gameName: tGameName.trim(),
          gameSlug: tGameSlug.trim().toLowerCase() || "mlbb",
          prizePool: tPrize.trim(),
          maxTeams: Number(tMaxTeams) || 16,
          scheduleLabel: tSchedule.trim(),
          status: tStatus,
        },
      });
      if (res.ok) {
        setTId(undefined);
        setTSlug("");
        setTTitle("");
        setFeedback({ tone: "good", text: "Turnamen komunitas berhasil disimpan." });
        await qc.invalidateQueries({ queryKey: ["nata-admin-explore"] });
      } else {
        setFeedback({ tone: "bad", text: res.error });
      }
    } catch {
      setFeedback({ tone: "bad", text: "Gagal menyimpan turnamen." });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLivescore = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await upsertNataLivescore({
        data: {
          ...(lId ? { id: lId } : {}),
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
        setLId(undefined);
        setLTeamA("");
        setLTeamB("");
        setFeedback({ tone: "good", text: "Livescore pertandingan berhasil disimpan." });
        await qc.invalidateQueries({ queryKey: ["nata-admin-explore"] });
      } else {
        setFeedback({ tone: "bad", text: res.error });
      }
    } catch {
      setFeedback({ tone: "bad", text: "Gagal menyimpan livescore." });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      let res: { ok: boolean; error?: string };
      if (deleteTarget.kind === "banners") res = await deleteNataBanner({ data: { id: deleteTarget.id } });
      else if (deleteTarget.kind === "vouchers") res = await deleteNataVoucher({ data: { id: deleteTarget.id } });
      else if (deleteTarget.kind === "flash") res = await deleteNataFlashSale({ data: { id: deleteTarget.id } });
      else if (deleteTarget.kind === "articles") res = await deleteNataArticle({ data: { id: deleteTarget.id } });
      else if (deleteTarget.kind === "tournaments") res = await deleteNataTournament({ data: { id: deleteTarget.id } });
      else res = await deleteNataLivescore({ data: { id: deleteTarget.id } });

      if (res.ok) {
        setFeedback({ tone: "good", text: `"${deleteTarget.label}" berhasil dihapus.` });
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["nata-admin-promos"] }),
          qc.invalidateQueries({ queryKey: ["nata-admin-explore"] }),
        ]);
      } else {
        setFeedback({ tone: "bad", text: res.error || "Gagal menghapus item." });
      }
    } catch {
      setFeedback({ tone: "bad", text: "Gagal menghapus item." });
    } finally {
      setBusy(false);
      setDeleteTarget(null);
    }
  };

  const banners = data?.banners ?? [];
  const vouchers = data?.vouchers ?? [];
  const flashSales = data?.flashSales ?? [];
  const articles = exploreData?.articles ?? [];
  const tournaments = exploreData?.tournaments ?? [];
  const livescores = exploreData?.livescores ?? [];

  return (
    <NataAdminShell
      activeNav={activeNavKey}
      title="Promo, Banner & Konten Explore"
      subtitle="Kelola banner beranda, voucher diskon, Flash Sale, artikel gaming, turnamen komunitas, dan livescore."
    >
      {feedback ? (
        <NataAdminBanner tone={feedback.tone} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </NataAdminBanner>
      ) : null}

      <NataAdminTabs
        ariaLabel="Menu Promo dan Explore"
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: "banners", label: "Banner", count: banners.length },
          { key: "vouchers", label: "Voucher", count: vouchers.length },
          { key: "flash", label: "Flash Sale", count: flashSales.length },
          { key: "articles", label: "Artikel", count: articles.length },
          { key: "tournaments", label: "Turnamen", count: tournaments.length },
          { key: "livescores", label: "Livescore", count: livescores.length },
        ]}
      />

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat konten promo dan explore..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat data promo"
          action={
            <button
              type="button"
              onClick={() => {
                void promosQuery.refetch();
                void exploreQuery.refetch();
              }}
              className="nata-btn-secondary !text-xs"
            >
              Muat Ulang
            </button>
          }
        />
      ) : tab === "banners" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleSaveBanner} className="nata-card space-y-3 p-5 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--nata-text)]">
                {bId ? "Edit Banner Beranda" : "Tambah Banner Beranda"}
              </h2>
              {bId ? (
                <button
                  type="button"
                  onClick={() => {
                    setBId(undefined);
                    setBTitle("");
                    setBSub("");
                    setBTarget("/topup/mlbb");
                    setBImage("");
                  }}
                  className="text-xs font-semibold text-[var(--nata-muted)] hover:underline"
                >
                  Batal Edit
                </button>
              ) : null}
            </div>
            <NataAdminField label="Judul Banner" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={bTitle}
                  onChange={(e) => setBTitle(e.target.value)}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Subjudul">
              {({ id }) => (
                <textarea
                  id={id}
                  rows={2}
                  value={bSub}
                  onChange={(e) => setBSub(e.target.value)}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Link Tujuan">
              {({ id }) => (
                <input
                  id={id}
                  value={bTarget}
                  onChange={(e) => setBTarget(e.target.value)}
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="URL Gambar Banner (Opsional)">
              {({ id }) => (
                <input
                  id={id}
                  value={bImage}
                  onChange={(e) => setBImage(e.target.value)}
                  placeholder="https://... atau /images/..."
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
              {bId ? "Simpan Perubahan Banner" : "Simpan Banner"}
            </button>
          </form>

          <div className="space-y-3 lg:col-span-7">
            {banners.length === 0 ? (
              <NataAdminStateBlock kind="empty" title="Belum ada banner aktif" />
            ) : (
              banners.map((b: any) => (
                <div key={b.id} className="nata-card flex items-start justify-between gap-4 p-4">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[var(--nata-text)]">{b.title}</div>
                    <p className="mt-1 text-xs text-[var(--nata-muted)]">{b.subtitle}</p>
                    <div className="nata-mono mt-1 text-[11px] font-semibold text-[var(--nata-gold-text)]">
                      {b.target_url}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setBId(b.id);
                        setBTitle(b.title || "");
                        setBSub(b.subtitle || "");
                        setBTarget(b.target_url || "/topup/mlbb");
                        setBImage(b.image_url || "");
                      }}
                      className="nata-btn-secondary !min-h-10 !px-3 !py-1.5 !text-xs"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ kind: "banners", id: b.id, label: b.title })}
                      aria-label={`Hapus banner ${b.title}`}
                      className="na-icon-btn na-icon-btn-danger"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : tab === "vouchers" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleSaveVoucher} className="nata-card space-y-3 p-5 lg:col-span-5">
            <h2 className="text-sm font-bold text-[var(--nata-text)]">
              {vId ? "Edit Kode Voucher" : "Buat Kode Voucher"}
            </h2>
            <NataAdminField label="Kode Voucher" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={vCode}
                  onChange={(e) => setVCode(e.target.value.toUpperCase())}
                  placeholder="NATAHEMAT"
                  className="nata-input nata-mono !text-xs uppercase"
                />
              )}
            </NataAdminField>
            <div className="grid grid-cols-2 gap-3">
              <NataAdminField label="Tipe">
                {({ id }) => (
                  <select
                    id={id}
                    value={vType}
                    onChange={(e) => setVType(e.target.value as any)}
                    className="nata-input !text-xs"
                  >
                    <option value="fixed">Nominal (Rp)</option>
                    <option value="percent">Persen (%)</option>
                  </select>
                )}
              </NataAdminField>
              <NataAdminField label="Nilai Diskon" required>
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    required
                    min={1}
                    value={vVal}
                    onChange={(e) => setVVal(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            {vType === "percent" ? (
              <NataAdminField label="Maksimal Potongan (Rp)">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    min={0}
                    value={vMaxDisc}
                    onChange={(e) => setVMaxDisc(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <NataAdminField label="Min Belanja (Rp)">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    min={0}
                    value={vMin}
                    onChange={(e) => setVMin(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Kuota">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    min={1}
                    value={vQuota}
                    onChange={(e) => setVQuota(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <NataAdminField label="Khusus Game Slug (opsional)">
                {({ id }) => (
                  <input
                    id={id}
                    value={vGame}
                    onChange={(e) => setVGame(e.target.value)}
                    placeholder="mlbb"
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Berakhir Pada (opsional)">
                {({ id }) => (
                  <input
                    id={id}
                    type="datetime-local"
                    value={vEnds}
                    onChange={(e) => setVEnds(e.target.value)}
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              Simpan Voucher
            </button>
          </form>

          <div className="space-y-2.5 lg:col-span-7">
            {vouchers.length === 0 ? (
              <NataAdminStateBlock kind="empty" title="Belum ada voucher promo" />
            ) : (
              vouchers.map((v: any) => (
                <div key={v.id} className="nata-card flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="nata-mono text-sm font-extrabold text-[var(--nata-gold-text)]">
                      {v.code}
                    </div>
                    <div className="text-xs text-[var(--nata-muted)]">
                      Diskon{" "}
                      {v.discount_type === "percent"
                        ? `${v.discount_value}% (maks ${formatIdr(v.max_discount_idr || 0)})`
                        : formatIdr(v.discount_value)}{" "}
                      · Min {formatIdr(v.min_order_idr)} · Terpakai {v.quota_used}/{v.quota_total}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget({ kind: "vouchers", id: v.id, label: v.code })}
                    aria-label={`Hapus voucher ${v.code}`}
                    className="na-icon-btn na-icon-btn-danger"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      ) : tab === "flash" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleSaveFlash} className="nata-card space-y-3 p-5 lg:col-span-5">
            <h2 className="text-sm font-bold text-[var(--nata-text)]">Jadwalkan Flash Sale</h2>
            <div className="grid grid-cols-2 gap-3">
              <NataAdminField label="Kode SKU Digiflazz" required>
                {({ id }) => (
                  <input
                    id={id}
                    required
                    value={fSku}
                    onChange={(e) => setFSku(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Slug Game" required>
                {({ id }) => (
                  <input
                    id={id}
                    required
                    value={fGame}
                    onChange={(e) => setFGame(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <NataAdminField label="Judul Promo" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={fTitle}
                  onChange={(e) => setFTitle(e.target.value)}
                  placeholder="Weekly Diamond Pass Promo"
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <div className="grid grid-cols-2 gap-3">
              <NataAdminField label="Harga Promo (Rp)" required>
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    required
                    value={fPromo}
                    onChange={(e) => setFPromo(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Harga Coret (Rp)" required>
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    required
                    value={fOrig}
                    onChange={(e) => setFOrig(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <NataAdminField label="Kuota">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    min={1}
                    value={fQuota}
                    onChange={(e) => setFQuota(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Berakhir Pada" required>
                {({ id }) => (
                  <input
                    id={id}
                    type="datetime-local"
                    required
                    value={fEnds}
                    onChange={(e) => setFEnds(e.target.value)}
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              Aktifkan Flash Sale
            </button>
          </form>

          <div className="space-y-2.5 lg:col-span-7">
            {flashSales.length === 0 ? (
              <NataAdminStateBlock kind="empty" title="Belum ada jadwal Flash Sale" />
            ) : (
              flashSales.map((fs: any) => (
                <div key={fs.id} className="nata-card flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="text-sm font-bold text-[var(--nata-text)]">{fs.title}</div>
                    <div className="nata-mono text-xs text-[var(--nata-gold-text)]">
                      {formatIdr(fs.promo_price_idr)}{" "}
                      <span className="text-[var(--nata-subtle)] line-through">
                        {formatIdr(fs.original_price_idr)}
                      </span>
                      {" · "}SKU: {fs.buyer_sku_code} · Terjual {fs.quota_used}/{fs.quota_total}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget({ kind: "flash", id: fs.id, label: fs.title })}
                    aria-label={`Hapus flash sale ${fs.title}`}
                    className="na-icon-btn na-icon-btn-danger"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      ) : tab === "articles" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleSaveArticle} className="nata-card space-y-3 p-5 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--nata-text)]">
                {aId ? "Edit Artikel Gaming" : "Terbitkan Artikel Gaming"}
              </h2>
              {aId ? (
                <button
                  type="button"
                  onClick={() => {
                    setAId(undefined);
                    setASlug("");
                    setATitle("");
                    setAExcerpt("");
                    setAContent("");
                    setACover("");
                  }}
                  className="text-xs font-semibold text-[var(--nata-muted)] hover:underline"
                >
                  Batal Edit
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <NataAdminField label="Slug URL" required>
                {({ id }) => (
                  <input
                    id={id}
                    required
                    value={aSlug}
                    onChange={(e) => setASlug(e.target.value.toLowerCase())}
                    placeholder="tips-push-rank-mlbb"
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Game" required>
                {({ id }) => (
                  <input
                    id={id}
                    required
                    value={aGame}
                    onChange={(e) => setAGame(e.target.value)}
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <NataAdminField label="Judul Artikel" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={aTitle}
                  onChange={(e) => setATitle(e.target.value)}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <div className="grid grid-cols-2 gap-3">
              <NataAdminField label="Kategori">
                {({ id }) => (
                  <input
                    id={id}
                    value={aCat}
                    onChange={(e) => setACat(e.target.value)}
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="URL Cover (Opsional)">
                {({ id }) => (
                  <input
                    id={id}
                    value={aCover}
                    onChange={(e) => setACover(e.target.value)}
                    placeholder="https://..."
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <NataAdminField label="Ringkasan">
              {({ id }) => (
                <input
                  id={id}
                  value={aExcerpt}
                  onChange={(e) => setAExcerpt(e.target.value)}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Isi Artikel" required>
              {({ id }) => (
                <textarea
                  id={id}
                  rows={4}
                  required
                  minLength={10}
                  value={aContent}
                  onChange={(e) => setAContent(e.target.value)}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              <Plus className="h-4 w-4" aria-hidden />
              {aId ? "Simpan Perubahan Artikel" : "Simpan Artikel"}
            </button>
          </form>

          <div className="space-y-2.5 lg:col-span-7">
            {articles.length === 0 ? (
              <NataAdminStateBlock kind="empty" title="Belum ada artikel Explore" />
            ) : (
              articles.map((art: any) => (
                <div key={art.id} className="nata-card flex items-start justify-between gap-4 p-4">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[var(--nata-text)]">{art.title}</div>
                    <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                      {art.category} · {art.game_name} · /{art.slug}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAId(art.id);
                        setASlug(art.slug || "");
                        setATitle(art.title || "");
                        setAExcerpt(art.excerpt || "");
                        setAContent(art.content || "");
                        setACat(art.category || "Panduan");
                        setAGame(art.game_name || "Gaming");
                        setACover(art.cover_url || "");
                      }}
                      className="nata-btn-secondary !min-h-10 !px-3 !py-1.5 !text-xs"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ kind: "articles", id: art.id, label: art.title })}
                      aria-label={`Hapus artikel ${art.title}`}
                      className="na-icon-btn na-icon-btn-danger"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : tab === "tournaments" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleSaveTournament} className="nata-card space-y-3 p-5 lg:col-span-5">
            <h2 className="text-sm font-bold text-[var(--nata-text)]">
              {tId ? "Edit Turnamen Komunitas" : "Buat Turnamen Komunitas"}
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <NataAdminField label="Slug" required>
                {({ id }) => (
                  <input
                    id={id}
                    required
                    value={tSlug}
                    onChange={(e) => setTSlug(e.target.value.toLowerCase())}
                    placeholder="nata-cup-s2"
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Slug Game">
                {({ id }) => (
                  <input
                    id={id}
                    required
                    value={tGameSlug}
                    onChange={(e) => setTGameSlug(e.target.value.toLowerCase())}
                    placeholder="mlbb"
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <NataAdminField label="Nama Turnamen" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={tTitle}
                  onChange={(e) => setTTitle(e.target.value)}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <div className="grid grid-cols-3 gap-3">
              <NataAdminField label="Nama Game">
                {({ id }) => (
                  <input
                    id={id}
                    required
                    value={tGameName}
                    onChange={(e) => setTGameName(e.target.value)}
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Maks Tim">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    min={2}
                    max={512}
                    value={tMaxTeams}
                    onChange={(e) => setTMaxTeams(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Status">
                {({ id }) => (
                  <select
                    id={id}
                    value={tStatus}
                    onChange={(e) => setTStatus(e.target.value as any)}
                    className="nata-input !text-xs"
                  >
                    <option value="open">Dibuka</option>
                    <option value="ongoing">Berlangsung</option>
                    <option value="closed">Ditutup</option>
                  </select>
                )}
              </NataAdminField>
            </div>
            <NataAdminField label="Total Hadiah">
              {({ id }) => (
                <input
                  id={id}
                  value={tPrize}
                  onChange={(e) => setTPrize(e.target.value)}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Jadwal">
              {({ id }) => (
                <input
                  id={id}
                  value={tSchedule}
                  onChange={(e) => setTSchedule(e.target.value)}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              <Plus className="h-4 w-4" aria-hidden />
              Simpan Turnamen
            </button>
          </form>

          <div className="space-y-2.5 lg:col-span-7">
            {tournaments.length === 0 ? (
              <NataAdminStateBlock kind="empty" title="Belum ada turnamen komunitas" />
            ) : (
              tournaments.map((t: any) => (
                <div key={t.id} className="nata-card flex items-start justify-between gap-4 p-4">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[var(--nata-text)]">{t.title}</span>
                      <NataAdminStatusBadge value={t.status} />
                    </div>
                    <p className="text-xs text-[var(--nata-muted)]">
                      {t.game_name} · {t.prize_pool} · {t.registered_teams}/{t.max_teams} Tim · {t.schedule_label}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTId(t.id);
                        setTSlug(t.slug || "");
                        setTTitle(t.title || "");
                        setTGameName(t.game_name || "Mobile Legends");
                        setTGameSlug(t.game_slug || "mlbb");
                        setTPrize(t.prize_pool || "");
                        setTMaxTeams(String(t.max_teams ?? 16));
                        setTSchedule(t.schedule_label || "");
                        setTStatus(t.status || "open");
                      }}
                      className="nata-btn-secondary !min-h-10 !px-3 !py-1.5 !text-xs"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ kind: "tournaments", id: t.id, label: t.title })}
                      aria-label={`Hapus turnamen ${t.title}`}
                      className="na-icon-btn na-icon-btn-danger"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleSaveLivescore} className="nata-card space-y-3 p-5 lg:col-span-5">
            <h2 className="text-sm font-bold text-[var(--nata-text)]">
              {lId ? "Edit Skor Pertandingan" : "Tambah Skor Pertandingan"}
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <NataAdminField label="Liga / Turnamen" required>
                {({ id }) => (
                  <input
                    id={id}
                    required
                    value={lLeague}
                    onChange={(e) => setLLeague(e.target.value)}
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Game" required>
                {({ id }) => (
                  <input
                    id={id}
                    required
                    value={lGame}
                    onChange={(e) => setLGame(e.target.value)}
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <NataAdminField label="Tim A" required>
                {({ id }) => (
                  <input
                    id={id}
                    required
                    value={lTeamA}
                    onChange={(e) => setLTeamA(e.target.value)}
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Tim B" required>
                {({ id }) => (
                  <input
                    id={id}
                    required
                    value={lTeamB}
                    onChange={(e) => setLTeamB(e.target.value)}
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <NataAdminField label="Skor A">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    min={0}
                    value={lScoreA}
                    onChange={(e) => setLScoreA(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Skor B">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    min={0}
                    value={lScoreB}
                    onChange={(e) => setLScoreB(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Status">
                {({ id }) => (
                  <select
                    id={id}
                    value={lStatus}
                    onChange={(e) => setLStatus(e.target.value as any)}
                    className="nata-input !text-xs"
                  >
                    <option value="live">LIVE</option>
                    <option value="upcoming">Mendatang</option>
                    <option value="finished">Selesai</option>
                  </select>
                )}
              </NataAdminField>
            </div>
            <NataAdminField label="Waktu Pertandingan">
              {({ id }) => (
                <input
                  id={id}
                  value={lTime}
                  onChange={(e) => setLTime(e.target.value)}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              <Plus className="h-4 w-4" aria-hidden />
              Simpan Livescore
            </button>
          </form>

          <div className="space-y-2.5 lg:col-span-7">
            {livescores.length === 0 ? (
              <NataAdminStateBlock kind="empty" title="Belum ada jadwal livescore" />
            ) : (
              livescores.map((m: any) => (
                <div key={m.id} className="nata-card flex items-center justify-between gap-4 p-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[var(--nata-text)]">
                        {m.team_a} ({m.score_a} - {m.score_b}) {m.team_b}
                      </span>
                      <NataAdminStatusBadge value={m.status} />
                    </div>
                    <div className="text-xs text-[var(--nata-muted)]">
                      {m.league_name} · {m.game_name} · {m.match_time_label}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteTarget({
                        kind: "livescores",
                        id: m.id,
                        label: `${m.team_a} vs ${m.team_b}`,
                      })
                    }
                    aria-label={`Hapus livescore ${m.team_a} vs ${m.team_b}`}
                    className="na-icon-btn na-icon-btn-danger"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <NataAdminConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Hapus "${deleteTarget?.label ?? ""}"?`}
        description="Item yang dihapus akan langsung hilang dari storefront NataGamestore."
        confirmLabel="Ya, Hapus"
        busy={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </NataAdminShell>
  );
}
