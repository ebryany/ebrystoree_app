import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, Loader2, Minus, Plus, Search, Trash2, Wallet } from "@/components/icons/lucide-compat";
import { escapeCsvFormulaCell } from "@/lib/natagamestore/admin-modules";
import {
  adjustNataMemberBalanceFn,
  listNataAdminUsers,
  listNataMemberWalletActivityFn,
  manageNataMemberAction,
} from "@/lib/natagamestore/admin-suite-ops.functions";
import {
  createNataAffiliatePayout,
  deleteNataPopup,
  deleteNataRewardItem,
  getNataQuickTopupConfig,
  listNataAffiliates,
  listNataPopups,
  listNataRewardsSuite,
  listNataTournamentRegistrations,
  quickUpdateNataLivescore,
  saveNataQuickTopupConfig,
  toggleNataRewardItem,
  updateNataRedemptionStatus,
  upsertNataAffiliate,
  upsertNataPopup,
  upsertNataRewardItem,
} from "@/lib/natagamestore/admin-suite-system.functions";
import { listNataAdminExplore } from "@/lib/natagamestore/admin.functions";
import { formatIdr, resolveNataHref } from "@/lib/natagamestore/types";
import { NataNativeDialog } from "../../nata-shell";
import { NataAdminPromosView } from "../nata-admin-promos";
import { NataAdminShell } from "../nata-admin-shell";
import {
  NataAdminBanner,
  NataAdminConfirmDialog,
  NataAdminField,
  NataAdminMetricStrip,
  NataAdminStateBlock,
  NataAdminStatusBadge,
  NataAdminTabs,
} from "../nata-admin-ui";

/* ── Modul #26, #27, #33: Shortcut langsung ke tab aktif Promo / Explore eksisting ── */
export function NataVouchersModuleView() {
  return <NataAdminPromosView initialTab="vouchers" activeNavKey="vouchers" />;
}
export function NataFlashSalesModuleView() {
  return <NataAdminPromosView initialTab="flash" activeNavKey="flash-sales" />;
}
export function NataArticlesModuleView() {
  return <NataAdminPromosView initialTab="articles" activeNavKey="articles" />;
}

/* ── Modul #28: Atur Kotak TOP UP KILAT (Quick Checkout Widget) ── */
export function NataQuickTopupModuleView() {
  const [selected, setSelected] = useState<string[]>([]);
  const [maxNominals, setMaxNominals] = useState(5);
  const [hydrated, setHydrated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-quick-topup-cfg"],
    queryFn: () => getNataQuickTopupConfig(),
    staleTime: 20_000,
  });

  useEffect(() => {
    if (data?.ok) {
      setSelected(data.selectedSlugs);
      setMaxNominals(data.maxNominals);
      setHydrated(true);
    }
  }, [data]);

  const toggleSlug = (slug: string) => {
    setSelected((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : prev.length < 6 ? [...prev, slug] : prev,
    );
  };

  const handleSave = async () => {
    if (!hydrated) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await saveNataQuickTopupConfig({ data: { selectedSlugs: selected, maxNominals } });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan konfigurasi Top Up Kilat." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="quick-topup"
      title="Atur Kotak Top Up Kilat"
      subtitle="Pilih maksimal 6 game unggulan dan jumlah nominal yang muncul di widget TOP UP KILAT beranda storefront."
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat daftar game Top Up Kilat..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat konfigurasi Top Up Kilat"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <div className="nata-card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-bold">Terpilih: {selected.length}/6 game</div>
            <label className="flex items-center gap-2 text-xs font-bold">
              <span>Nominal tampil:</span>
              <input
                type="number"
                min={3}
                max={8}
                value={maxNominals}
                onChange={(e) => setMaxNominals(Number(e.target.value))}
                className="nata-input nata-mono !w-20 !text-xs"
              />
            </label>
          </div>

          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {(data?.games ?? []).map((g: any) => {
              const on = selected.includes(g.slug);
              return (
                <button
                  key={g.slug}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleSlug(g.slug)}
                  className={`min-h-14 rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition-colors ${
                    on
                      ? "border-[var(--nata-accent)] bg-[var(--na-bad-bg)] text-[var(--na-bad-ink)]"
                      : "border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-text)] hover:border-[var(--nata-border-strong)]"
                  }`}
                >
                  <div>{g.name}</div>
                  <div className="nata-mono text-[10px] font-normal text-[var(--nata-muted)]">
                    {g.slug}
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={busy || !hydrated || selected.length === 0}
            onClick={() => void handleSave()}
            className="nata-btn-primary !text-xs"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <CheckCircle2 className="h-4 w-4" aria-hidden />
            )}
            Simpan Konfigurasi Top Up Kilat
          </button>
        </div>
      )}
    </NataAdminShell>
  );
}

/* ── Modul #29: Referral & Afiliasi Kreator (Payout Atomik) ── */
export function NataAffiliatesModuleView() {
  const [code, setCode] = useState("");
  const [partnerName, setPartnerName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [commissionPercent, setPct] = useState("1.5");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [payoutTarget, setPayoutTarget] = useState<{
    id: string;
    partnerName: string;
    amountIdr: number;
    destination: string;
  } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-affiliates"],
    queryFn: () => listNataAffiliates(),
    staleTime: 20_000,
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await upsertNataAffiliate({
        data: {
          code: code.toUpperCase(),
          partnerName,
          whatsapp,
          commissionPercent: Number(commissionPercent) || 0,
          isActive: true,
        },
      });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
      if (res.ok) {
        setCode("");
        setPartnerName("");
        setWhatsapp("");
        await qc.invalidateQueries({ queryKey: ["nata-affiliates"] });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan mitra afiliasi." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="affiliates"
      title="Referral & Afiliasi Kreator"
      subtitle="Kelola kode referral streamer/reseller dan proses pencairan komisi secara atomik anti over-payout."
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat data mitra afiliasi..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat data afiliasi"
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
            <h2 className="text-sm font-extrabold">Tambah Mitra Afiliasi</h2>
            <NataAdminField label="Kode Referral" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="NATA_STREAM"
                  className="nata-input nata-mono !text-xs uppercase"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Nama Kreator / Mitra" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={partnerName}
                  onChange={(e) => setPartnerName(e.target.value)}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="WhatsApp Mitra">
              {({ id }) => (
                <input
                  id={id}
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="08..."
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Komisi (%)">
              {({ id }) => (
                <input
                  id={id}
                  type="number"
                  step="0.1"
                  min={0}
                  max={30}
                  value={commissionPercent}
                  onChange={(e) => setPct(e.target.value)}
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
              Simpan Mitra
            </button>
          </form>

          <div
            tabIndex={0}
            role="region"
            aria-label="Daftar mitra afiliasi"
            className="nata-table-wrap lg:col-span-8"
          >
            <table className="nata-table nata-table-stackable">
              <thead>
                <tr>
                  <th>Kode & Mitra</th>
                  <th>Komisi</th>
                  <th>Saldo Siap Cair</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {(data?.affiliates ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">
                      Belum ada mitra referral. Buat kode pertama untuk streamer atau reseller Anda.
                    </td>
                  </tr>
                ) : (
                  (data?.affiliates ?? []).map((a: any) => (
                    <tr key={a.id}>
                      <td data-label="Mitra">
                        <div className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                          {a.code}
                        </div>
                        <div className="text-xs font-semibold">{a.partner_name}</div>
                      </td>
                      <td data-label="Komisi" className="nata-num text-xs">
                        {a.commission_percent}% ({a.total_orders} trx)
                      </td>
                      <td data-label="Saldo" className="nata-num text-xs font-bold na-ink-good">
                        {formatIdr(a.commission_balance_idr)}
                      </td>
                      <td data-label="Aksi">
                        <button
                          type="button"
                          disabled={Number(a.commission_balance_idr) < 1000}
                          onClick={() =>
                            setPayoutTarget({
                              id: a.id,
                              partnerName: a.partner_name,
                              amountIdr: Number(a.commission_balance_idr),
                              destination: a.whatsapp || "Manual Owner",
                            })
                          }
                          className="nata-btn-secondary !min-h-10 !px-3 !py-1.5 !text-xs"
                        >
                          Cairkan Saldo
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
        open={Boolean(payoutTarget)}
        title={`Cairkan ${formatIdr(payoutTarget?.amountIdr ?? 0)} untuk ${payoutTarget?.partnerName ?? ""}?`}
        description="Saldo komisi mitra akan dipotong secara atomik dan dicatat di riwayat payout. Pastikan transfer telah dilakukan."
        confirmLabel="Ya, Catat Pencairan"
        danger={false}
        busy={busy}
        onCancel={() => setPayoutTarget(null)}
        onConfirm={async () => {
          if (!payoutTarget) return;
          setBusy(true);
          try {
            const res = await createNataAffiliatePayout({
              data: {
                affiliateId: payoutTarget.id,
                amountIdr: payoutTarget.amountIdr,
                destination: payoutTarget.destination,
                note: "Payout penuh oleh owner",
              },
            });
            setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
            await qc.invalidateQueries({ queryKey: ["nata-affiliates"] });
          } catch {
            setMsg({ tone: "bad", text: "Gagal memproses pencairan komisi." });
          } finally {
            setBusy(false);
            setPayoutTarget(null);
          }
        }}
      />
    </NataAdminShell>
  );
}

/* ── Modul #30: Pengumuman & Pop-Up Promo ── */
export function NataAnnouncementsModuleView() {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [placement, setPlacement] = useState<"home_bar" | "checkout_notice" | "promo_popup">("home_bar");
  const [ctaLabel, setCtaLabel] = useState("");
  const [ctaUrl, setCtaUrl] = useState("/topup/mlbb");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-popups"],
    queryFn: () => listNataPopups(),
    staleTime: 20_000,
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await upsertNataPopup({
        data: { title, body, badge: "Info", ctaLabel, ctaUrl, placement, isActive: true },
      });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
      if (res.ok) {
        setTitle("");
        setBody("");
        await qc.invalidateQueries({ queryKey: ["nata-popups"] });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan pengumuman." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="announcements"
      title="Pengumuman & Pop-Up Promo"
      subtitle="Atur bar informasi atas, pemberitahuan checkout, dan pop-up event terbatas."
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat pengumuman..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat pengumuman"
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
            <h2 className="text-sm font-extrabold">Buat Pengumuman Baru</h2>
            <NataAdminField label="Judul Pengumuman" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Isi Pesan Singkat">
              {({ id }) => (
                <textarea
                  id={id}
                  rows={2}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Penempatan">
              {({ id }) => (
                <select
                  id={id}
                  value={placement}
                  onChange={(e) => setPlacement(e.target.value as any)}
                  className="nata-input !text-xs"
                >
                  <option value="home_bar">Bar Pengumuman Beranda</option>
                  <option value="checkout_notice">Info di Halaman Checkout</option>
                  <option value="promo_popup">Pop-Up Promo Event</option>
                </select>
              )}
            </NataAdminField>
            <NataAdminField label="Label Tombol (Opsional)">
              {({ id }) => (
                <input
                  id={id}
                  value={ctaLabel}
                  onChange={(e) => setCtaLabel(e.target.value)}
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="URL Tujuan">
              {({ id }) => (
                <input
                  id={id}
                  value={ctaUrl}
                  onChange={(e) => setCtaUrl(e.target.value)}
                  placeholder="/topup/mlbb"
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
              Terbitkan
            </button>
          </form>

          <div className="space-y-2.5 lg:col-span-8">
            {(data?.items ?? []).length === 0 ? (
              <NataAdminStateBlock kind="empty" title="Belum ada pengumuman terjadwal" />
            ) : (
              (data?.items ?? []).map((p: any) => (
                <div key={p.id} className="nata-card flex items-start justify-between gap-3 p-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold">{p.title}</span>
                      <NataAdminStatusBadge label={p.placement} tone="neutral" />
                    </div>
                    <p className="text-xs text-[var(--nata-muted)]">{p.body}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget({ id: p.id, title: p.title })}
                    aria-label={`Hapus pengumuman ${p.title}`}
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
        title={`Hapus Pengumuman "${deleteTarget?.title ?? ""}"?`}
        description="Pengumuman ini tidak akan tampil lagi di storefront."
        confirmLabel="Ya, Hapus"
        busy={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setBusy(true);
          try {
            await deleteNataPopup({ data: { id: deleteTarget.id } });
            setMsg({ tone: "good", text: "Pengumuman dihapus." });
            await qc.invalidateQueries({ queryKey: ["nata-popups"] });
          } catch {
            setMsg({ tone: "bad", text: "Gagal menghapus pengumuman." });
          } finally {
            setBusy(false);
            setDeleteTarget(null);
          }
        }}
      />
    </NataAdminShell>
  );
}

/* ── Modul #31: HALAMAN PENGGUNA 5 SEGMENTASI + DOMPET SALDO ── */
export function NataMembersUsersModuleView() {
  const [segment, setSegment] = useState<"all" | "active" | "buyers" | "guest" | "registered">("all");
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [toggleMemberTarget, setToggleMemberTarget] = useState<{
    memberId: string;
    displayName: string;
    nextActive: boolean;
  } | null>(null);
  const [balanceTarget, setBalanceTarget] = useState<{
    memberId: string;
    displayName: string;
    whatsapp: string;
    balanceIdr: number;
  } | null>(null);
  const [balanceDir, setBalanceDir] = useState<"credit" | "debit">("credit");
  const [balanceAmount, setBalanceAmount] = useState("50000");
  const [balanceReason, setBalanceReason] = useState("");
  const [balanceBusy, setBalanceBusy] = useState(false);
  const [balanceErr, setBalanceErr] = useState<string | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-admin-users", segment, search],
    queryFn: () => listNataAdminUsers({ data: { segment, search } }),
    staleTime: 15_000,
  });

  const walletActivityQ = useQuery({
    queryKey: ["nata-admin-wallet-activity", balanceTarget?.memberId],
    queryFn: () =>
      listNataMemberWalletActivityFn({
        data: balanceTarget ? { memberId: balanceTarget.memberId } : {},
      }),
    enabled: Boolean(balanceTarget),
    staleTime: 10_000,
  });

  const counts = data?.counts ?? { all: 0, active: 0, buyers: 0, guest: 0, registered: 0 };
  const totalMemberBalanceIdr = data?.totalMemberBalanceIdr ?? 0;

  const adjustMember = async (
    memberId: string,
    action: "toggle_active" | "adjust_points",
    extra: { isActive?: boolean; pointsDelta?: number },
  ) => {
    try {
      const res = await manageNataMemberAction({
        data: {
          memberId,
          action,
          ...extra,
          reason:
            action === "toggle_active"
              ? "Perubahan status oleh admin"
              : "Penyesuaian poin manual oleh admin",
        },
      });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
      if (res.ok) await qc.invalidateQueries({ queryKey: ["nata-admin-users"] });
    } catch {
      setMsg({ tone: "bad", text: "Gagal memperbarui data member." });
    }
  };

  const handleBalanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!balanceTarget) return;
    const rawAmt = Number.parseInt(balanceAmount.replace(/[^0-9]/g, ""), 10) || 0;
    if (rawAmt <= 0 || rawAmt > 100_000_000) {
      setBalanceErr("Masukkan nominal antara Rp1 sampai Rp100.000.000.");
      return;
    }
    const cleanReason = balanceReason.trim();
    if (cleanReason.length < 3) {
      setBalanceErr("Alasan penyesuaian saldo wajib diisi (minimal 3 karakter).");
      return;
    }
    const deltaIdr = balanceDir === "credit" ? rawAmt : -rawAmt;
    if (balanceTarget.balanceIdr + deltaIdr < 0) {
      setBalanceErr("Nominal pengurangan melebihi saldo member saat ini.");
      return;
    }

    setBalanceBusy(true);
    setBalanceErr(null);
    try {
      const idemKey =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? `adm_bal_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`
          : `adm_bal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      const res = await adjustNataMemberBalanceFn({
        data: {
          memberId: balanceTarget.memberId,
          deltaIdr,
          reason: cleanReason,
          idempotencyKey: idemKey,
        },
      });
      if (!res.ok) {
        setBalanceErr(res.error);
        return;
      }
      setMsg({ tone: "good", text: res.message });
      setBalanceTarget((prev) => (prev ? { ...prev, balanceIdr: res.balanceAfterIdr } : null));
      setBalanceReason("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["nata-admin-users"] }),
        qc.invalidateQueries({ queryKey: ["nata-admin-wallet-activity"] }),
      ]);
    } catch {
      setBalanceErr("Gagal menghubungi server. Coba lagi.");
    } finally {
      setBalanceBusy(false);
    }
  };

  const previewDelta =
    (balanceDir === "credit" ? 1 : -1) *
    (Number.parseInt(balanceAmount.replace(/[^0-9]/g, ""), 10) || 0);
  const previewAfter = (balanceTarget?.balanceIdr ?? 0) + previewDelta;

  return (
    <NataAdminShell
      activeNav="members"
      title="Pengguna, Member & Dompet Saldo"
      subtitle="Kelola pengguna guest dan member terdaftar, pantau total saldo dompet, serta atur saldo member secara teraudit."
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <>
          <NataAdminMetricStrip
            items={[
              {
                label: "Total Saldo Dompet Member",
                value: formatIdr(totalMemberBalanceIdr),
                hint: `Pada ${counts.registered} akun member terdaftar`,
              },
              {
                label: "Member Terdaftar",
                value: counts.registered.toLocaleString("id-ID"),
                hint: "Order instan 0% admin pakai Saldo",
                tone: "good",
              },
              {
                label: "Pembeli Non-Register (Guest)",
                value: counts.guest.toLocaleString("id-ID"),
                hint: "Transaksi QRIS langsung tanpa akun",
              },
            ]}
          />

          <NataAdminTabs
            ariaLabel="Segmen pengguna NataGamestore"
            activeKey={segment}
            onChange={setSegment}
            items={[
              { key: "all", label: "Semua Pengguna", count: counts.all },
              { key: "active", label: "User Aktif", count: counts.active },
              { key: "buyers", label: "User Membeli", count: counts.buyers },
              { key: "guest", label: "Non-Register (Guest)", count: counts.guest },
              { key: "registered", label: "Member Terdaftar", count: counts.registered },
            ]}
          />

          <div className="nata-card p-3.5">
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]"
              />
              <input
                type="search"
                aria-label="Cari nama, WhatsApp, atau email pengguna"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, nomor WhatsApp, atau email pengguna..."
                className="nata-input !pl-9 !text-xs"
              />
            </div>
          </div>

          {isLoading ? (
            <NataAdminStateBlock kind="loading" title="Memuat daftar pengguna..." />
          ) : isError ? (
            <NataAdminStateBlock
              kind="error"
              title="Gagal memuat data pengguna"
              action={
                <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
                  Muat Ulang
                </button>
              }
            />
          ) : (data?.users ?? []).length === 0 ? (
            <NataAdminStateBlock kind="empty" title="Belum ada pengguna pada segmen ini" />
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="Daftar pengguna dan saldo member"
              className="nata-table-wrap"
            >
              <table className="nata-table nata-table-stackable">
                <thead>
                  <tr>
                    <th>Pengguna</th>
                    <th>Tipe Akun</th>
                    <th>Kontak</th>
                    <th>Transaksi & Belanja</th>
                    <th>Saldo Dompet & Poin</th>
                    <th>Kelola</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.users ?? []).map((u) => (
                    <tr key={u.key}>
                      <td data-label="Pengguna">
                        <div className="text-xs font-bold">{u.displayName}</div>
                        <div className="text-[11px] text-[var(--nata-muted)]">
                          Aktivitas: {new Date(u.lastActivityAt).toLocaleDateString("id-ID")}
                        </div>
                      </td>
                      <td data-label="Tipe">
                        <NataAdminStatusBadge
                          label={u.type === "registered" ? "Member" : "Guest"}
                          tone={u.type === "registered" ? "good" : "neutral"}
                        />
                      </td>
                      <td data-label="Kontak" className="nata-mono text-xs">
                        <div>{u.whatsapp || "-"}</div>
                        {u.email ? (
                          <div className="text-[11px] text-[var(--nata-muted)]">{u.email}</div>
                        ) : null}
                      </td>
                      <td data-label="Belanja">
                        <div className="nata-num text-xs font-bold">{formatIdr(u.totalSpent)}</div>
                        <div className="text-[11px] text-[var(--nata-muted)]">
                          {u.paidCount} lunas / {u.orderCount} total order
                        </div>
                      </td>
                      <td data-label="Saldo & Poin">
                        <div className="nata-num text-xs font-extrabold text-[var(--nata-gold-text)]">
                          {formatIdr(u.balanceIdr)}
                        </div>
                        <div className="nata-num text-[11px] text-[var(--nata-muted)]">
                          {u.points.toLocaleString("id-ID")} poin ·{" "}
                          <span className={u.isActive ? "font-semibold na-ink-good" : "font-semibold na-ink-bad"}>
                            {u.isActive ? "Aktif" : "Nonaktif"}
                          </span>
                        </div>
                      </td>
                      <td data-label="Kelola">
                        {u.memberId ? (
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setBalanceTarget({
                                  memberId: u.memberId!,
                                  displayName: u.displayName,
                                  whatsapp: u.whatsapp,
                                  balanceIdr: u.balanceIdr,
                                });
                                setBalanceDir("credit");
                                setBalanceAmount("50000");
                                setBalanceReason("");
                                setBalanceErr(null);
                              }}
                              className="nata-btn-primary !min-h-10 !px-3 !py-1.5 !text-xs"
                            >
                              <Wallet className="h-3.5 w-3.5" aria-hidden />
                              Atur Saldo
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void adjustMember(u.memberId!, "adjust_points", { pointsDelta: 100 })
                              }
                              className="nata-btn-secondary !min-h-10 !px-2.5 !py-1.5 !text-xs"
                            >
                              +100 Poin
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setToggleMemberTarget({
                                  memberId: u.memberId!,
                                  displayName: u.displayName,
                                  nextActive: !u.isActive,
                                })
                              }
                              className={
                                u.isActive
                                  ? "nata-btn-danger !min-h-10 !px-2.5 !py-1.5 !text-xs"
                                  : "nata-btn-secondary !min-h-10 !px-2.5 !py-1.5 !text-xs"
                              }
                            >
                              {u.isActive ? "Nonaktifkan" : "Aktifkan"}
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[var(--nata-muted)]">Guest Checkout</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* Dialog Kelola Saldo Member */}
      <NataNativeDialog
        open={Boolean(balanceTarget)}
        onClose={() => setBalanceTarget(null)}
        title={`Atur Saldo · ${balanceTarget?.displayName ?? "Member"}`}
        wide
      >
        {balanceTarget ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-4 py-3">
              <div>
                <p className="text-[11px] font-semibold text-[var(--nata-muted)]">
                  Saldo Saat Ini ({balanceTarget.whatsapp})
                </p>
                <p className="nata-num text-lg font-extrabold text-[var(--nata-text)]">
                  {formatIdr(balanceTarget.balanceIdr)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-[var(--nata-muted)]">Estimasi Setelah Aksi</p>
                <p
                  className={`nata-num text-sm font-bold ${
                    previewAfter < 0 ? "na-ink-bad" : "na-ink-good"
                  }`}
                >
                  {previewAfter < 0 ? "Tidak cukup" : formatIdr(previewAfter)}
                </p>
              </div>
            </div>

            <form onSubmit={handleBalanceSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={balanceDir === "credit"}
                  onClick={() => {
                    setBalanceDir("credit");
                    setBalanceErr(null);
                  }}
                  className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold ${
                    balanceDir === "credit"
                      ? "border-[var(--na-good-border)] bg-[var(--na-good-bg)] text-[var(--na-good-ink)]"
                      : "border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)]"
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                  Tambah Saldo (+)
                </button>
                <button
                  type="button"
                  aria-pressed={balanceDir === "debit"}
                  onClick={() => {
                    setBalanceDir("debit");
                    setBalanceErr(null);
                  }}
                  className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold ${
                    balanceDir === "debit"
                      ? "border-[var(--na-bad-border)] bg-[var(--na-bad-bg)] text-[var(--na-bad-ink)]"
                      : "border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)]"
                  }`}
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden />
                  Kurangi Saldo (-)
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {[10_000, 25_000, 50_000, 100_000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      setBalanceAmount(String(v));
                      setBalanceErr(null);
                    }}
                    className="nata-num min-h-10 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] py-1.5 text-xs font-bold text-[var(--nata-text)] hover:border-[var(--nata-border-strong)]"
                  >
                    {v / 1000}rb
                  </button>
                ))}
              </div>

              <NataAdminField label="Nominal (Rp)" required>
                {({ id }) => (
                  <input
                    id={id}
                    type="text"
                    inputMode="numeric"
                    required
                    value={balanceAmount}
                    onChange={(e) => {
                      setBalanceAmount(e.target.value.replace(/[^0-9]/g, ""));
                      setBalanceErr(null);
                    }}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>

              <NataAdminField label="Alasan Penyesuaian (Wajib untuk Audit Log)" required>
                {({ id }) => (
                  <input
                    id={id}
                    type="text"
                    required
                    minLength={3}
                    maxLength={240}
                    value={balanceReason}
                    onChange={(e) => {
                      setBalanceReason(e.target.value);
                      setBalanceErr(null);
                    }}
                    placeholder="Contoh: Deposit transfer manual BCA / Koreksi transaksi"
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>

              {balanceErr ? <NataAdminBanner tone="bad">{balanceErr}</NataAdminBanner> : null}

              <button
                type="submit"
                disabled={balanceBusy || previewAfter < 0}
                className="nata-btn-primary w-full !text-xs"
              >
                {balanceBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : balanceDir === "credit" ? (
                  "Simpan & Tambah Saldo"
                ) : (
                  "Simpan & Kurangi Saldo"
                )}
              </button>
            </form>

            <div className="border-t border-[var(--nata-border)] pt-3">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[var(--nata-muted)]">
                Riwayat Mutasi Saldo Terbaru
              </p>
              {walletActivityQ.isLoading ? (
                <p className="text-xs text-[var(--nata-muted)]">Memuat riwayat ledger...</p>
              ) : (walletActivityQ.data?.ledger ?? []).length === 0 ? (
                <p className="text-xs text-[var(--nata-muted)]">Belum ada mutasi saldo pada akun ini.</p>
              ) : (
                <ul className="max-h-44 divide-y divide-[var(--nata-border)] overflow-y-auto rounded-lg border border-[var(--nata-border)] bg-[var(--nata-bg)]">
                  {(walletActivityQ.data?.ledger ?? []).map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[var(--nata-text)]">{item.note}</p>
                        <p className="text-[10.5px] text-[var(--nata-muted)]">
                          {item.entry_type} ·{" "}
                          {new Date(item.created_at).toLocaleString("id-ID", {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p
                          className={`nata-num font-bold ${
                            item.amount_idr > 0 ? "na-ink-good" : "na-ink-bad"
                          }`}
                        >
                          {item.amount_idr > 0 ? "+" : "-"}
                          {formatIdr(Math.abs(item.amount_idr))}
                        </p>
                        <p className="nata-num text-[10px] text-[var(--nata-muted)]">
                          Sisa {formatIdr(item.balance_after_idr)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </NataNativeDialog>

      <NataAdminConfirmDialog
        open={Boolean(toggleMemberTarget)}
        title={
          toggleMemberTarget?.nextActive
            ? `Aktifkan Member ${toggleMemberTarget?.displayName ?? ""}?`
            : `Nonaktifkan Member ${toggleMemberTarget?.displayName ?? ""}?`
        }
        description={
          toggleMemberTarget?.nextActive
            ? "Akun member ini akan kembali dapat login dan menggunakan saldonya."
            : "Akun member ini tidak akan dapat login selama statusnya nonaktif."
        }
        confirmLabel={toggleMemberTarget?.nextActive ? "Ya, Aktifkan" : "Ya, Nonaktifkan"}
        danger={!toggleMemberTarget?.nextActive}
        onCancel={() => setToggleMemberTarget(null)}
        onConfirm={async () => {
          if (!toggleMemberTarget) return;
          const t = toggleMemberTarget;
          setToggleMemberTarget(null);
          await adjustMember(t.memberId, "toggle_active", { isActive: t.nextActive });
        }}
      />
    </NataAdminShell>
  );
}

/* ── Modul #32: Poin Reward & Penukaran Hadiah ── */
export function NataRewardsModuleView() {
  const [title, setTitle] = useState("");
  const [rewardType, setType] = useState<"voucher" | "diamond" | "merchandise">("diamond");
  const [pointsCost, setPoints] = useState("500");
  const [stock, setStock] = useState("20");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [deleteItemTarget, setDeleteItemTarget] = useState<{ id: string; title: string } | null>(null);
  const [redemptionTarget, setRedemptionTarget] = useState<{
    id: string;
    memberName: string;
    itemTitle: string;
    points: number;
    status: "fulfilled" | "rejected";
  } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-rewards-suite"],
    queryFn: () => listNataRewardsSuite(),
    staleTime: 20_000,
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await upsertNataRewardItem({
        data: {
          title,
          description: "",
          rewardType,
          pointsCost: Number(pointsCost) || 100,
          stockRemaining: Number(stock) || 0,
        },
      });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
      if (res.ok) {
        setTitle("");
        await qc.invalidateQueries({ queryKey: ["nata-rewards-suite"] });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menambahkan hadiah poin." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="rewards"
      title="Poin Reward & Penukaran Hadiah"
      subtitle="Kelola katalog hadiah tukar poin member (tambah, aktif/nonaktif, hapus) dan proses persetujuan klaim."
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat katalog hadiah & klaim..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat data reward"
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
          <form onSubmit={handleAdd} className="nata-card h-fit space-y-3 p-5 lg:col-span-4">
            <h2 className="text-sm font-extrabold">Tambah Hadiah Poin</h2>
            <NataAdminField label="Nama Hadiah" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="86 Diamond MLBB Gratis"
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Jenis Hadiah">
              {({ id }) => (
                <select
                  id={id}
                  value={rewardType}
                  onChange={(e) => setType(e.target.value as any)}
                  className="nata-input !text-xs"
                >
                  <option value="diamond">Diamond / Top-Up</option>
                  <option value="voucher">Voucher Diskon</option>
                  <option value="merchandise">Merchandise</option>
                </select>
              )}
            </NataAdminField>
            <div className="grid grid-cols-2 gap-2">
              <NataAdminField label="Harga Poin" required>
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    min={10}
                    value={pointsCost}
                    onChange={(e) => setPoints(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Stok">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    min={0}
                    value={stock}
                    onChange={(e) => setStock(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
            </div>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
              Tambah Hadiah
            </button>
          </form>

          <div className="space-y-5 lg:col-span-8">
            <section className="space-y-2.5">
              <h2 className="text-sm font-extrabold">
                Katalog Hadiah Poin ({(data?.items ?? []).length})
              </h2>
              <div
                tabIndex={0}
                role="region"
                aria-label="Katalog hadiah poin"
                className="nata-table-wrap"
              >
                <table className="nata-table nata-table-stackable">
                  <thead>
                    <tr>
                      <th>Hadiah</th>
                      <th>Poin</th>
                      <th>Stok</th>
                      <th>Status</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.items ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-xs text-[var(--nata-muted)]">
                          Belum ada item hadiah di katalog.
                        </td>
                      </tr>
                    ) : (
                      (data?.items ?? []).map((it: any) => (
                        <tr key={it.id}>
                          <td data-label="Hadiah">
                            <div className="text-xs font-bold">{it.title}</div>
                            <div className="text-[11px] uppercase text-[var(--nata-muted)]">
                              {it.reward_type}
                            </div>
                          </td>
                          <td data-label="Poin" className="nata-num text-xs font-bold">
                            {Number(it.points_cost ?? 0).toLocaleString("id-ID")}
                          </td>
                          <td data-label="Stok" className="nata-num text-xs">
                            {it.stock_remaining === null ? "Tak terbatas" : it.stock_remaining}
                          </td>
                          <td data-label="Status">
                            <NataAdminStatusBadge
                              label={it.is_active ? "Aktif" : "Nonaktif"}
                              tone={it.is_active ? "good" : "neutral"}
                            />
                          </td>
                          <td data-label="Aksi">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  try {
                                    const res = await toggleNataRewardItem({
                                      data: { id: it.id, isActive: !it.is_active },
                                    });
                                    setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
                                    await qc.invalidateQueries({ queryKey: ["nata-rewards-suite"] });
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="nata-btn-secondary !min-h-10 !px-2.5 !py-1.5 !text-xs"
                              >
                                {it.is_active ? "Nonaktifkan" : "Aktifkan"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteItemTarget({ id: it.id, title: it.title })}
                                aria-label={`Hapus hadiah ${it.title}`}
                                className="na-icon-btn na-icon-btn-danger"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-sm font-extrabold">
                Antrean Penukaran Poin Member ({(data?.redemptions ?? []).length})
              </h2>
              <div
                tabIndex={0}
                role="region"
                aria-label="Antrean klaim hadiah member"
                className="nata-table-wrap"
              >
                <table className="nata-table nata-table-stackable">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Hadiah</th>
                      <th>Poin</th>
                      <th>Status & Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.redemptions ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">
                          Belum ada permintaan tukar poin dari member.
                        </td>
                      </tr>
                    ) : (
                      (data?.redemptions ?? []).map((r: any) => (
                        <tr key={r.id}>
                          <td data-label="Member" className="text-xs font-bold">
                            {r.nata_members?.display_name || "-"}
                          </td>
                          <td data-label="Hadiah" className="text-xs">
                            {r.nata_reward_items?.title || "-"} {r.target_note ? `· ${r.target_note}` : ""}
                          </td>
                          <td data-label="Poin" className="nata-num text-xs">
                            {r.points_spent}
                          </td>
                          <td data-label="Aksi">
                            {r.status === "pending" ? (
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRedemptionTarget({
                                      id: r.id,
                                      memberName: r.nata_members?.display_name || "Member",
                                      itemTitle: r.nata_reward_items?.title || "Hadiah",
                                      points: Number(r.points_spent ?? 0),
                                      status: "fulfilled",
                                    })
                                  }
                                  className="nata-btn-primary !min-h-10 !px-2.5 !py-1.5 !text-xs"
                                >
                                  Selesai
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRedemptionTarget({
                                      id: r.id,
                                      memberName: r.nata_members?.display_name || "Member",
                                      itemTitle: r.nata_reward_items?.title || "Hadiah",
                                      points: Number(r.points_spent ?? 0),
                                      status: "rejected",
                                    })
                                  }
                                  className="nata-btn-danger !min-h-10 !px-2.5 !py-1.5 !text-xs"
                                >
                                  Tolak
                                </button>
                              </div>
                            ) : (
                              <NataAdminStatusBadge value={r.status} />
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}

      <NataAdminConfirmDialog
        open={Boolean(deleteItemTarget)}
        title={`Hapus Hadiah "${deleteItemTarget?.title ?? ""}"?`}
        description="Jika hadiah sudah pernah ditukar member, sistem akan menyarankan menonaktifkan agar riwayat tetap utuh."
        confirmLabel="Ya, Hapus Hadiah"
        busy={busy}
        onCancel={() => setDeleteItemTarget(null)}
        onConfirm={async () => {
          if (!deleteItemTarget) return;
          setBusy(true);
          try {
            const res = await deleteNataRewardItem({ data: { id: deleteItemTarget.id } });
            setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
            await qc.invalidateQueries({ queryKey: ["nata-rewards-suite"] });
          } finally {
            setBusy(false);
            setDeleteItemTarget(null);
          }
        }}
      />

      <NataAdminConfirmDialog
        open={Boolean(redemptionTarget)}
        title={
          redemptionTarget?.status === "fulfilled"
            ? `Selesaikan Klaim ${redemptionTarget.itemTitle}?`
            : `Tolak Klaim & Kembalikan ${redemptionTarget?.points ?? 0} Poin?`
        }
        description={
          redemptionTarget?.status === "fulfilled"
            ? `Pastikan hadiah "${redemptionTarget.itemTitle}" sudah dikirim ke ${redemptionTarget.memberName}.`
            : `Klaim akan ditolak, ${redemptionTarget?.points ?? 0} poin dikembalikan otomatis ke akun ${redemptionTarget?.memberName}, dan stok hadiah dipulihkan.`
        }
        confirmLabel={
          redemptionTarget?.status === "fulfilled" ? "Ya, Tandai Dikirim" : "Ya, Tolak & Kembalikan Poin"
        }
        danger={redemptionTarget?.status === "rejected"}
        busy={busy}
        onCancel={() => setRedemptionTarget(null)}
        onConfirm={async () => {
          if (!redemptionTarget) return;
          setBusy(true);
          try {
            const res = await updateNataRedemptionStatus({
              data: {
                id: redemptionTarget.id,
                status: redemptionTarget.status,
                adminNote: redemptionTarget.status === "fulfilled" ? "Dikirim" : "Ditolak & poin dikembalikan",
              },
            });
            setMsg({
              tone: res.ok ? "good" : "bad",
              text: res.ok ? res.message : res.error,
            });
            await qc.invalidateQueries({ queryKey: ["nata-rewards-suite"] });
          } finally {
            setBusy(false);
            setRedemptionTarget(null);
          }
        }}
      />
    </NataAdminShell>
  );
}

/* ── Modul #34: Turnamen & Daftar Pendaftar Tim + Export CSV ── */
export function NataTournamentsModuleView() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-tournament-registrations"],
    queryFn: () => listNataTournamentRegistrations(),
    staleTime: 20_000,
  });

  const regs = data?.ok ? data.registrations ?? [] : [];
  const tournaments = data?.ok ? data.tournaments ?? [] : [];

  const exportCsv = () => {
    const lines = [
      ["Turnamen", "Nama Tim", "Kapten", "WhatsApp", "Waktu Daftar"]
        .map(escapeCsvFormulaCell)
        .join(","),
      ...regs.map((r: any) =>
        [r.nata_tournaments?.title ?? "-", r.team_name, r.captain_name, r.whatsapp, r.created_at]
          .map(escapeCsvFormulaCell)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `natagamestore-pendaftar-turnamen.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <NataAdminShell
      activeNav="tournaments"
      title="Turnamen & Pendaftar Tim"
      subtitle="Pantau daftar turnamen aktif dan seluruh tim peserta yang mendaftar, lalu ekspor CSV peserta."
      actions={
        <>
          <a href={resolveNataHref("/admin/promo")} className="nata-btn-secondary !text-xs">
            Kelola Turnamen
          </a>
          <button
            type="button"
            disabled={regs.length === 0}
            onClick={exportCsv}
            className="nata-btn-secondary !text-xs"
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
            Export CSV Peserta
          </button>
        </>
      }
    >
      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat data turnamen dan pendaftar..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat data turnamen"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <div className="space-y-5">
          {tournaments.length > 0 ? (
            <section className="space-y-2.5">
              <h2 className="text-sm font-extrabold">Turnamen Terdaftar ({tournaments.length})</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {tournaments.map((t: any) => (
                  <div key={t.id} className="nata-card space-y-1.5 p-4 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-[var(--nata-text)]">{t.title}</span>
                      <NataAdminStatusBadge value={t.status} />
                    </div>
                    <div className="text-[var(--nata-muted)]">
                      {t.game_name} · {t.prize_pool}
                    </div>
                    <div className="nata-num font-semibold text-[var(--nata-muted)]">
                      {t.registered_teams}/{t.max_teams} Tim · {t.schedule_label}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section className="space-y-2.5">
            <h2 className="text-sm font-extrabold">Daftar Tim Pendaftar ({regs.length})</h2>
            <div
              tabIndex={0}
              role="region"
              aria-label="Daftar tim pendaftar turnamen"
              className="nata-table-wrap"
            >
              <table className="nata-table nata-table-stackable">
                <thead>
                  <tr>
                    <th>Turnamen</th>
                    <th>Nama Tim</th>
                    <th>Kapten</th>
                    <th>WhatsApp</th>
                    <th>Waktu Daftar</th>
                  </tr>
                </thead>
                <tbody>
                  {regs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-[var(--nata-muted)]">
                        Belum ada tim mendaftar turnamen. Buat atau buka turnamen baru di halaman Promo & Explore.
                      </td>
                    </tr>
                  ) : (
                    regs.map((r: any) => (
                      <tr key={r.id}>
                        <td data-label="Turnamen" className="text-xs font-bold">
                          {r.nata_tournaments?.title || "-"}
                        </td>
                        <td data-label="Tim" className="text-xs font-extrabold text-[var(--nata-accent)]">
                          {r.team_name}
                        </td>
                        <td data-label="Kapten" className="text-xs">
                          {r.captain_name}
                        </td>
                        <td data-label="WA" className="nata-mono text-xs">
                          {r.whatsapp}
                        </td>
                        <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">
                          {new Date(r.created_at).toLocaleString("id-ID")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </NataAdminShell>
  );
}

/* ── Modul #35: Livescore Cepat (+1 / -1 Skor & Status 1 Klik) ── */
export function NataLivescoresModuleView() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-admin-explore"],
    queryFn: () => listNataAdminExplore(),
    staleTime: 15_000,
  });

  const bump = async (
    m: any,
    scoreA: number,
    scoreB: number,
    status: "upcoming" | "live" | "finished",
  ) => {
    setBusyId(m.id);
    setMsg(null);
    try {
      await quickUpdateNataLivescore({
        data: {
          id: m.id,
          scoreA: Math.max(0, Math.min(99, scoreA)),
          scoreB: Math.max(0, Math.min(99, scoreB)),
          status,
        },
      });
      await qc.invalidateQueries({ queryKey: ["nata-admin-explore"] });
    } catch {
      setMsg({ tone: "bad", text: "Gagal memperbarui skor pertandingan." });
    } finally {
      setBusyId(null);
    }
  };

  const livescores = data?.livescores ?? [];

  return (
    <NataAdminShell
      activeNav="livescores"
      title="Livescore & Update Skor Cepat"
      subtitle="Perbarui skor (+1 / -1) dan status pertandingan esports dalam 1 klik langsung ke beranda."
      actions={
        <a href={resolveNataHref("/admin/promo")} className="nata-btn-secondary !text-xs">
          Tambah Pertandingan
        </a>
      }
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat papan livescore..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat livescore"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : livescores.length === 0 ? (
        <NataAdminStateBlock
          kind="empty"
          title="Belum ada jadwal livescore"
          description="Tambahkan pertandingan esports melalui halaman Promo & Explore tab Livescore."
          action={
            <a href={resolveNataHref("/admin/promo")} className="nata-btn-primary !text-xs">
              Buka Promo & Explore
            </a>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {livescores.map((m: any) => (
            <div key={m.id} className="nata-card space-y-3 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--nata-muted)]">
                  {m.league_name} · {m.game_name}
                </span>
                <NataAdminStatusBadge value={m.status} />
              </div>
              <div className="flex items-center justify-between text-sm font-extrabold">
                <span>{m.team_a}</span>
                <span className="nata-mono text-lg text-[var(--nata-accent)]">
                  {m.score_a} : {m.score_b}
                </span>
                <span>{m.team_b}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={busyId === m.id}
                  onClick={() => void bump(m, Number(m.score_a) + 1, Number(m.score_b), "live")}
                  className="nata-btn-secondary !min-h-10 !px-2.5 !py-1.5 !text-xs"
                >
                  {busyId === m.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                  +1 {m.team_a}
                </button>
                <button
                  type="button"
                  disabled={busyId === m.id || Number(m.score_a) <= 0}
                  onClick={() => void bump(m, Number(m.score_a) - 1, Number(m.score_b), m.status)}
                  aria-label={`Kurangi skor ${m.team_a}`}
                  className="nata-btn-secondary !min-h-10 !px-2.5 !py-1.5 !text-xs"
                >
                  -1
                </button>
                <button
                  type="button"
                  disabled={busyId === m.id}
                  onClick={() => void bump(m, Number(m.score_a), Number(m.score_b) + 1, "live")}
                  className="nata-btn-secondary !min-h-10 !px-2.5 !py-1.5 !text-xs"
                >
                  +1 {m.team_b}
                </button>
                <button
                  type="button"
                  disabled={busyId === m.id || Number(m.score_b) <= 0}
                  onClick={() => void bump(m, Number(m.score_a), Number(m.score_b) - 1, m.status)}
                  aria-label={`Kurangi skor ${m.team_b}`}
                  className="nata-btn-secondary !min-h-10 !px-2.5 !py-1.5 !text-xs"
                >
                  -1
                </button>
                <button
                  type="button"
                  disabled={busyId === m.id}
                  onClick={() => void bump(m, Number(m.score_a), Number(m.score_b), "upcoming")}
                  className="nata-btn-secondary !min-h-10 !px-2.5 !py-1.5 !text-xs"
                >
                  Mendatang
                </button>
                <button
                  type="button"
                  disabled={busyId === m.id}
                  onClick={() => void bump(m, Number(m.score_a), Number(m.score_b), "finished")}
                  className="nata-btn-primary !min-h-10 !px-3 !py-1.5 !text-xs"
                >
                  Selesai
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </NataAdminShell>
  );
}
