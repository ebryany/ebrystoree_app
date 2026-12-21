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
  getNataQuickTopupConfig,
  listNataAffiliates,
  listNataPopups,
  listNataRewardsSuite,
  listNataTournamentRegistrations,
  quickUpdateNataLivescore,
  saveNataQuickTopupConfig,
  updateNataRedemptionStatus,
  upsertNataAffiliate,
  upsertNataPopup,
  upsertNataRewardItem,
} from "@/lib/natagamestore/admin-suite-system.functions";
import { listNataAdminExplore } from "@/lib/natagamestore/admin.functions";
import { formatIdr } from "@/lib/natagamestore/types";
import { NataNativeDialog } from "../../nata-shell";
import { NataAdminPromosView } from "../nata-admin-promos";
import { NataAdminShell } from "../nata-admin-shell";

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
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { data } = useQuery({
    queryKey: ["nata-quick-topup-cfg"],
    queryFn: () => getNataQuickTopupConfig(),
    staleTime: 20_000,
  });

  useEffect(() => {
    if (data?.ok) {
      setSelected(data.selectedSlugs);
      setMaxNominals(data.maxNominals);
    }
  }, [data]);

  const toggleSlug = (slug: string) => {
    setSelected((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : prev.length < 6 ? [...prev, slug] : prev,
    );
  };

  const handleSave = async () => {
    const res = await saveNataQuickTopupConfig({ data: { selectedSlugs: selected, maxNominals } });
    setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
  };

  return (
    <NataAdminShell
      activeNav="quick-topup"
      title="Atur Kotak Top Up Kilat"
      subtitle="Pilih maksimal 6 game unggulan yang muncul di widget TOP UP KILAT sisi kanan beranda."
    >
      {msg ? <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${msg.ok ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300" : "border border-rose-500/35 bg-rose-500/10 text-rose-300"}`}>{msg.text}</div> : null}

      <div className="nata-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-bold">Terpilih: {selected.length}/6 game</div>
          <label className="flex items-center gap-2 text-xs font-bold">
            <span>Nominal tampil:</span>
            <input type="number" min={3} max={8} value={maxNominals} onChange={(e) => setMaxNominals(Number(e.target.value))} className="nata-input nata-mono !w-20 !py-1 !text-xs" />
          </label>
        </div>

        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {(data?.games ?? []).map((g: any) => {
            const on = selected.includes(g.slug);
            return (
              <button
                key={g.slug}
                type="button"
                onClick={() => toggleSlug(g.slug)}
                className={`rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition-colors ${
                  on
                    ? "border-[var(--nata-accent)] bg-[var(--nata-accent)]/12 text-[var(--nata-accent)]"
                    : "border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-text)]"
                }`}
              >
                <div>{g.name}</div>
                <div className="nata-mono text-[10px] font-normal text-[var(--nata-muted)]">{g.slug}</div>
              </button>
            );
          })}
        </div>

        <button type="button" disabled={selected.length === 0} onClick={() => void handleSave()} className="nata-btn-primary !text-xs">
          <CheckCircle2 className="h-4 w-4" />
          Simpan Konfigurasi Top Up Kilat
        </button>
      </div>
    </NataAdminShell>
  );
}

/* ── Modul #29: Referral & Afiliasi Kreator (Payout Atomik) ── */
export function NataAffiliatesModuleView() {
  const [code, setCode] = useState("");
  const [partnerName, setPartnerName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [commissionPercent, setPct] = useState("1.5");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["nata-affiliates"],
    queryFn: () => listNataAffiliates(),
    staleTime: 20_000,
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await upsertNataAffiliate({
      data: { code: code.toUpperCase(), partnerName, whatsapp, commissionPercent: Number(commissionPercent) || 0, isActive: true },
    });
    setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
    if (res.ok) {
      setCode("");
      setPartnerName("");
      setWhatsapp("");
      await qc.invalidateQueries({ queryKey: ["nata-affiliates"] });
    }
  };

  return (
    <NataAdminShell
      activeNav="affiliates"
      title="Referral & Afiliasi Kreator"
      subtitle="Kelola kode referral streamer/reseller dan proses pencairan komisi secara atomik anti over-payout."
    >
      {msg ? <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${msg.ok ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300" : "border border-rose-500/35 bg-rose-500/10 text-rose-300"}`}>{msg.text}</div> : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleAdd} className="nata-card space-y-3 p-5 lg:col-span-4">
          <h2 className="text-sm font-extrabold">Tambah Mitra Afiliasi</h2>
          <input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="Kode Referral (mis. NATA_STREAM)" className="nata-input nata-mono uppercase !text-xs" />
          <input required value={partnerName} onChange={(e) => setPartnerName(e.target.value)} placeholder="Nama Kreator / Mitra" className="nata-input !text-xs" />
          <input value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="WhatsApp Mitra" className="nata-input nata-mono !text-xs" />
          <input type="number" step="0.1" min={0} max={30} value={commissionPercent} onChange={(e) => setPct(e.target.value)} placeholder="Komisi (%)" className="nata-input nata-mono !text-xs" />
          <button type="submit" className="nata-btn-primary w-full !text-xs"><Plus className="h-4 w-4" />Simpan Mitra</button>
        </form>

        <div className="lg:col-span-8 nata-table-wrap">
          <table className="nata-table nata-table-stackable">
            <thead><tr><th>Kode & Mitra</th><th>Komisi</th><th>Saldo Siap Cair</th><th>Aksi</th></tr></thead>
            <tbody>
              {(data?.affiliates ?? []).length === 0 ? (
                <tr><td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">Belum ada mitra referral. Buat kode pertama untuk streamer/reseller Anda.</td></tr>
              ) : (
                (data?.affiliates ?? []).map((a: any) => (
                  <tr key={a.id}>
                    <td data-label="Mitra">
                      <div className="nata-mono text-xs font-bold text-[var(--nata-accent)]">{a.code}</div>
                      <div className="text-xs font-semibold">{a.partner_name}</div>
                    </td>
                    <td data-label="Komisi" className="nata-num text-xs">{a.commission_percent}% ({a.total_orders} trx)</td>
                    <td data-label="Saldo" className="nata-num text-xs font-bold text-emerald-300">{formatIdr(a.commission_balance_idr)}</td>
                    <td data-label="Aksi">
                      <button
                        type="button"
                        disabled={Number(a.commission_balance_idr) < 1000}
                        onClick={async () => {
                          const res = await createNataAffiliatePayout({
                            data: { affiliateId: a.id, amountIdr: Number(a.commission_balance_idr), destination: a.whatsapp || "Manual Owner", note: "Payout penuh" },
                          });
                          setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
                          await qc.invalidateQueries({ queryKey: ["nata-affiliates"] });
                        }}
                        className="nata-btn-secondary !py-1 !px-2.5 !text-[11px]"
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
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["nata-popups"],
    queryFn: () => listNataPopups(),
    staleTime: 20_000,
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await upsertNataPopup({ data: { title, body, badge: "Info", ctaLabel, ctaUrl, placement, isActive: true } });
    setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
    if (res.ok) {
      setTitle("");
      setBody("");
      await qc.invalidateQueries({ queryKey: ["nata-popups"] });
    }
  };

  return (
    <NataAdminShell activeNav="announcements" title="Pengumuman & Pop-Up Promo" subtitle="Atur bar informasi atas, pemberitahuan checkout, dan pop-up event terbatas.">
      {msg ? <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${msg.ok ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300" : "border border-rose-500/35 bg-rose-500/10 text-rose-300"}`}>{msg.text}</div> : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleAdd} className="nata-card space-y-3 p-5 lg:col-span-4">
          <h2 className="text-sm font-extrabold">Buat Pengumuman Baru</h2>
          <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Judul pengumuman" className="nata-input !text-xs" />
          <textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Isi pesan singkat" className="nata-input !text-xs" />
          <select value={placement} onChange={(e) => setPlacement(e.target.value as any)} className="nata-input !text-xs">
            <option value="home_bar">Bar Pengumuman Beranda</option>
            <option value="checkout_notice">Info di Halaman Checkout</option>
            <option value="promo_popup">Pop-Up Promo Event</option>
          </select>
          <input value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} placeholder="Label tombol (opsional)" className="nata-input !text-xs" />
          <input value={ctaUrl} onChange={(e) => setCtaUrl(e.target.value)} placeholder="URL tujuan (/topup/mlbb)" className="nata-input nata-mono !text-xs" />
          <button type="submit" className="nata-btn-primary w-full !text-xs"><Plus className="h-4 w-4" />Terbitkan</button>
        </form>

        <div className="lg:col-span-8 space-y-2.5">
          {(data?.items ?? []).length === 0 ? (
            <div className="nata-card p-8 text-center text-xs text-[var(--nata-muted)]">Belum ada pengumuman terjadwal.</div>
          ) : (
            (data?.items ?? []).map((p: any) => (
              <div key={p.id} className="nata-card flex items-start justify-between gap-3 p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold">{p.title}</span>
                    <span className="rounded bg-[var(--nata-surface-2)] px-2 py-0.5 text-[10px] font-bold">{p.placement}</span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--nata-muted)]">{p.body}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteNataPopup({ data: { id: p.id } });
                    await qc.invalidateQueries({ queryKey: ["nata-popups"] });
                  }}
                  className="text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </NataAdminShell>
  );
}

/* ── Modul #31: HALAMAN PENGGUNA TERSENDIRI (5 SEGMENTASI: ALL / AKTIF / PEMBELI / GUEST / REGISTER) ── */
export function NataMembersUsersModuleView() {
  const [segment, setSegment] = useState<"all" | "active" | "buyers" | "guest" | "registered">("all");
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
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

  const { data, isLoading } = useQuery({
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

  const adjustMember = async (memberId: string, action: "toggle_active" | "adjust_points", extra: { isActive?: boolean; pointsDelta?: number }) => {
    const res = await manageNataMemberAction({
      data: {
        memberId,
        action,
        ...extra,
        reason: action === "toggle_active" ? "Perubahan status oleh admin" : "Penyesuaian poin manual oleh admin",
      },
    });
    setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
    if (res.ok) await qc.invalidateQueries({ queryKey: ["nata-admin-users"] });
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
      setMsg({ ok: true, text: res.message });
      setBalanceTarget((prev) =>
        prev ? { ...prev, balanceIdr: res.balanceAfterIdr } : null,
      );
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
      subtitle="Kelola pengguna guest dan member terdaftar, pantau total saldo dompet, serta atur tambah atau kurangi saldo member secara teraudit."
    >
      {msg ? <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${msg.ok ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300" : "border border-rose-500/35 bg-rose-500/10 text-rose-300"}`}>{msg.text}</div> : null}

      {/* Ringkasan Total Saldo Dompet Member */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="nata-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--nata-muted)]">
              Total Saldo Dompet Member
            </span>
            <Wallet className="h-4 w-4 text-[var(--nata-gold-text)]" />
          </div>
          <p className="nata-num mt-1.5 text-xl font-extrabold text-[var(--nata-text)]">
            {formatIdr(totalMemberBalanceIdr)}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--nata-muted)]">
            Kewajiban saldo aktif pada {counts.registered} akun member terdaftar
          </p>
        </div>
        <div className="nata-card p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--nata-muted)]">
            Member Terdaftar
          </span>
          <p className="nata-num mt-1.5 text-xl font-extrabold text-[var(--nata-text)]">
            {counts.registered.toLocaleString("id-ID")}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--nata-muted)]">
            Dapat order instan 0% admin memakai Saldo
          </p>
        </div>
        <div className="nata-card p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--nata-muted)]">
            Pembeli Non-Register (Guest)
          </span>
          <p className="nata-num mt-1.5 text-xl font-extrabold text-[var(--nata-text)]">
            {counts.guest.toLocaleString("id-ID")}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--nata-muted)]">
            Transaksi QRIS langsung tanpa buat akun
          </p>
        </div>
      </div>

      {/* 5 Tab Segmentasi Persis Permintaan Pemilik */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", "Semua Pengguna", counts.all],
            ["active", "User Aktif", counts.active],
            ["buyers", "User yang Membeli", counts.buyers],
            ["guest", "Non-Register (Guest)", counts.guest],
            ["registered", "Sudah Register (Member)", counts.registered],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSegment(key)}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${
              segment === key
                ? "border-[var(--nata-accent)] bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
                : "border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
            }`}
          >
            <span>{label}</span>
            <span className="nata-mono rounded bg-black/15 px-1.5 py-0.5 text-[10px]">{count}</span>
          </button>
        ))}
      </div>

      <div className="nata-card p-3.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, nomor WhatsApp, atau email pengguna..."
            className="nata-input !pl-9 !text-xs"
          />
        </div>
      </div>

      <div className="nata-table-wrap">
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
            {isLoading ? (
              <tr><td colSpan={6} className="py-8 text-center text-xs text-[var(--nata-muted)]">Memuat data pengguna...</td></tr>
            ) : (data?.users ?? []).length === 0 ? (
              <tr><td colSpan={6} className="py-8 text-center text-xs text-[var(--nata-muted)]">Belum ada pengguna pada segmen ini.</td></tr>
            ) : (
              (data?.users ?? []).map((u) => (
                <tr key={u.key}>
                  <td data-label="Pengguna">
                    <div className="text-xs font-bold">{u.displayName}</div>
                    <div className="text-[11px] text-[var(--nata-muted)]">
                      Aktivitas: {new Date(u.lastActivityAt).toLocaleDateString("id-ID")}
                    </div>
                  </td>
                  <td data-label="Tipe">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        u.type === "registered"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {u.type === "registered" ? "Member Terdaftar" : "Non-Register (Guest)"}
                    </span>
                  </td>
                  <td data-label="Kontak" className="nata-mono text-xs">
                    <div>{u.whatsapp || "-"}</div>
                    {u.email ? <div className="text-[11px] text-[var(--nata-muted)]">{u.email}</div> : null}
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
                      <span className={u.isActive ? "text-emerald-400 font-semibold" : "text-rose-400 font-semibold"}>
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
                          className="nata-btn-primary !py-1 !px-2.5 !text-[11px]"
                        >
                          <Wallet className="h-3 w-3" />
                          Atur Saldo
                        </button>
                        <button
                          type="button"
                          onClick={() => void adjustMember(u.memberId!, "adjust_points", { pointsDelta: 100 })}
                          className="nata-btn-secondary !py-1 !px-2 !text-[11px]"
                        >
                          +100 Poin
                        </button>
                        <button
                          type="button"
                          onClick={() => void adjustMember(u.memberId!, "toggle_active", { isActive: !u.isActive })}
                          className="nata-btn-secondary !py-1 !px-2 !text-[11px] text-rose-300"
                        >
                          {u.isActive ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-[var(--nata-muted)]">Guest Checkout</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Dialog Kelola Saldo Member (Tambah / Kurangi + Riwayat Ledger Teraudit) */}
      <NataNativeDialog
        open={Boolean(balanceTarget)}
        onClose={() => setBalanceTarget(null)}
        title={`Atur Saldo · ${balanceTarget?.displayName ?? "Member"}`}
      >
        {balanceTarget ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-4 py-3">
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
                    previewAfter < 0 ? "text-rose-400" : "text-emerald-400"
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
                  onClick={() => {
                    setBalanceDir("credit");
                    setBalanceErr(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-bold ${
                    balanceDir === "credit"
                      ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                      : "border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)]"
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Saldo (+)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBalanceDir("debit");
                    setBalanceErr(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-bold ${
                    balanceDir === "debit"
                      ? "border-rose-500/60 bg-rose-500/15 text-rose-300"
                      : "border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)]"
                  }`}
                >
                  <Minus className="h-3.5 w-3.5" />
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
                    className="nata-num rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] py-1.5 text-[11px] font-bold text-[var(--nata-text)] hover:border-[var(--nata-border-strong)]"
                  >
                    {v / 1000}rb
                  </button>
                ))}
              </div>

              <div>
                <label htmlFor="nata-adm-bal-amt" className="block text-xs font-bold text-[var(--nata-text)]">
                  Nominal (Rp)
                </label>
                <input
                  id="nata-adm-bal-amt"
                  type="text"
                  inputMode="numeric"
                  required
                  value={balanceAmount}
                  onChange={(e) => {
                    setBalanceAmount(e.target.value.replace(/[^0-9]/g, ""));
                    setBalanceErr(null);
                  }}
                  className="nata-input nata-mono mt-1 !text-xs"
                />
              </div>

              <div>
                <label htmlFor="nata-adm-bal-reason" className="block text-xs font-bold text-[var(--nata-text)]">
                  Alasan Penyesuaian (Wajib untuk Audit Log)
                </label>
                <input
                  id="nata-adm-bal-reason"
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
                  className="nata-input mt-1 !text-xs"
                />
              </div>

              {balanceErr ? <p className="text-xs text-rose-400">{balanceErr}</p> : null}

              <button
                type="submit"
                disabled={balanceBusy || previewAfter < 0}
                className="nata-btn-primary w-full !py-2.5 !text-xs"
              >
                {balanceBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : balanceDir === "credit" ? (
                  "Simpan & Tambah Saldo"
                ) : (
                  "Simpan & Kurangi Saldo"
                )}
              </button>
            </form>

            {/* Riwayat Mutasi Saldo Member */}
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
                    <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[var(--nata-text)]">{item.note}</p>
                        <p className="text-[10.5px] text-[var(--nata-muted)]">
                          {item.entry_type} · {new Date(item.created_at).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={`nata-num font-bold ${item.amount_idr > 0 ? "text-emerald-400" : "text-rose-400"}`}>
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
    </NataAdminShell>
  );
}

/* ── Modul #32: Poin Reward & Penukaran Hadiah ── */
export function NataRewardsModuleView() {
  const [title, setTitle] = useState("");
  const [rewardType, setType] = useState<"voucher" | "diamond" | "merchandise">("diamond");
  const [pointsCost, setPoints] = useState("500");
  const [stock, setStock] = useState("20");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["nata-rewards-suite"],
    queryFn: () => listNataRewardsSuite(),
    staleTime: 20_000,
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await upsertNataRewardItem({
      data: { title, description: "", rewardType, pointsCost: Number(pointsCost) || 100, stockRemaining: Number(stock) || 0 },
    });
    setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
    if (res.ok) {
      setTitle("");
      await qc.invalidateQueries({ queryKey: ["nata-rewards-suite"] });
    }
  };

  return (
    <NataAdminShell activeNav="rewards" title="Poin Reward & Penukaran Hadiah" subtitle="Kelola katalog hadiah tukar poin member dan proses persetujuan klaim.">
      {msg ? <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${msg.ok ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300" : "border border-rose-500/35 bg-rose-500/10 text-rose-300"}`}>{msg.text}</div> : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleAdd} className="nata-card space-y-3 p-5 lg:col-span-4">
          <h2 className="text-sm font-extrabold">Tambah Hadiah Poin</h2>
          <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Contoh: 86 Diamond MLBB Gratis" className="nata-input !text-xs" />
          <select value={rewardType} onChange={(e) => setType(e.target.value as any)} className="nata-input !text-xs">
            <option value="diamond">Diamond / Top-Up</option>
            <option value="voucher">Voucher Diskon</option>
            <option value="merchandise">Merchandise</option>
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input type="number" min={10} value={pointsCost} onChange={(e) => setPoints(e.target.value)} placeholder="Harga Poin" className="nata-input nata-mono !text-xs" />
            <input type="number" min={0} value={stock} onChange={(e) => setStock(e.target.value)} placeholder="Stok" className="nata-input nata-mono !text-xs" />
          </div>
          <button type="submit" className="nata-btn-primary w-full !text-xs"><Plus className="h-4 w-4" />Tambah Hadiah</button>
        </form>

        <div className="lg:col-span-8 space-y-4">
          <div className="nata-table-wrap">
            <table className="nata-table nata-table-stackable">
              <thead><tr><th>Member</th><th>Hadiah</th><th>Poin</th><th>Status & Aksi</th></tr></thead>
              <tbody>
                {(data?.redemptions ?? []).length === 0 ? (
                  <tr><td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">Belum ada permintaan tukar poin dari member.</td></tr>
                ) : (
                  (data?.redemptions ?? []).map((r: any) => (
                    <tr key={r.id}>
                      <td data-label="Member" className="text-xs font-bold">{r.nata_members?.display_name || "-"}</td>
                      <td data-label="Hadiah" className="text-xs">{r.nata_reward_items?.title || "-"} · {r.target_note}</td>
                      <td data-label="Poin" className="nata-num text-xs">{r.points_spent}</td>
                      <td data-label="Aksi">
                        {r.status === "pending" ? (
                          <div className="flex gap-1.5">
                            <button type="button" onClick={async () => { await updateNataRedemptionStatus({ data: { id: r.id, status: "fulfilled", adminNote: "Dikirim" } }); await qc.invalidateQueries({ queryKey: ["nata-rewards-suite"] }); }} className="nata-btn-primary !py-1 !px-2 !text-[11px]">Selesai</button>
                            <button type="button" onClick={async () => { await updateNataRedemptionStatus({ data: { id: r.id, status: "rejected", adminNote: "Ditolak" } }); await qc.invalidateQueries({ queryKey: ["nata-rewards-suite"] }); }} className="nata-btn-secondary !py-1 !px-2 !text-[11px] text-rose-300">Tolak</button>
                          </div>
                        ) : (
                          <span className="text-xs font-bold">{r.status}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </NataAdminShell>
  );
}

/* ── Modul #34: Turnamen & Daftar Pendaftar Tim + Export CSV ── */
export function NataTournamentsModuleView() {
  const { data } = useQuery({
    queryKey: ["nata-tournament-registrations"],
    queryFn: () => listNataTournamentRegistrations(),
    staleTime: 20_000,
  });

  const regs = data?.registrations ?? [];

  const exportCsv = () => {
    const lines = [
      ["Turnamen", "Nama Tim", "Kapten", "WhatsApp", "Waktu Daftar"].map(escapeCsvFormulaCell).join(","),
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
      subtitle="Pantau seluruh tim peserta yang mendaftar dari halaman /turnamen dan ekspor CSV peserta."
      actions={
        <button type="button" disabled={regs.length === 0} onClick={exportCsv} className="nata-btn-secondary !text-xs">
          <Download className="h-3.5 w-3.5" />
          Export CSV Peserta
        </button>
      }
    >
      <div className="nata-table-wrap">
        <table className="nata-table nata-table-stackable">
          <thead><tr><th>Turnamen</th><th>Nama Tim</th><th>Kapten</th><th>WhatsApp</th><th>Waktu Daftar</th></tr></thead>
          <tbody>
            {regs.length === 0 ? (
              <tr><td colSpan={5} className="py-8 text-center text-xs text-[var(--nata-muted)]">Belum ada tim mendaftar turnamen. Tambah turnamen baru melalui menu Promo & Explore.</td></tr>
            ) : (
              regs.map((r: any) => (
                <tr key={r.id}>
                  <td data-label="Turnamen" className="text-xs font-bold">{r.nata_tournaments?.title || "-"}</td>
                  <td data-label="Tim" className="text-xs font-extrabold text-[var(--nata-accent)]">{r.team_name}</td>
                  <td data-label="Kapten" className="text-xs">{r.captain_name}</td>
                  <td data-label="WA" className="nata-mono text-xs">{r.whatsapp}</td>
                  <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">{new Date(r.created_at).toLocaleString("id-ID")}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </NataAdminShell>
  );
}

/* ── Modul #35: Livescore Cepat (+1 Skor 1 Klik) ── */
export function NataLivescoresModuleView() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["nata-admin-explore"],
    queryFn: () => listNataAdminExplore(),
    staleTime: 15_000,
  });

  const bump = async (m: any, scoreA: number, scoreB: number, status: "upcoming" | "live" | "finished") => {
    setBusyId(m.id);
    try {
      await quickUpdateNataLivescore({ data: { id: m.id, scoreA, scoreB, status } });
      await qc.invalidateQueries({ queryKey: ["nata-admin-explore"] });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <NataAdminShell activeNav="livescores" title="Livescore & Update Skor Cepat" subtitle="Perbarui skor pertandingan esports dan status LIVE dalam 1 klik langsung ke halaman beranda.">
      <div className="grid gap-3 sm:grid-cols-2">
        {(data?.livescores ?? []).map((m: any) => (
          <div key={m.id} className="nata-card space-y-3 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[var(--nata-muted)]">{m.league_name} · {m.game_name}</span>
              <span className="rounded bg-[var(--nata-surface-2)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--nata-accent)]">{m.status}</span>
            </div>
            <div className="flex items-center justify-between text-sm font-extrabold">
              <span>{m.team_a}</span>
              <span className="nata-mono text-lg text-[var(--nata-accent)]">{m.score_a} : {m.score_b}</span>
              <span>{m.team_b}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" disabled={busyId === m.id} onClick={() => void bump(m, Number(m.score_a) + 1, Number(m.score_b), "live")} className="nata-btn-secondary !py-1 !px-2.5 !text-[11px]">
                {busyId === m.id ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                +1 {m.team_a}
              </button>
              <button type="button" disabled={busyId === m.id} onClick={() => void bump(m, Number(m.score_a), Number(m.score_b) + 1, "live")} className="nata-btn-secondary !py-1 !px-2.5 !text-[11px]">
                +1 {m.team_b}
              </button>
              <button type="button" disabled={busyId === m.id} onClick={() => void bump(m, Number(m.score_a), Number(m.score_b), "finished")} className="nata-btn-primary !py-1 !px-2.5 !text-[11px]">
                Selesai
              </button>
            </div>
          </div>
        ))}
      </div>
    </NataAdminShell>
  );
}
