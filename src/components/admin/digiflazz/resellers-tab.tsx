import { useEffect, useId, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  History,
  Loader2,
  Pencil,
  Power,
  RefreshCw,
  Search,
  UserPlus,
  Users,
  Wallet,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  AdminError,
  AdminLoading,
  AdminTableEmptyRow,
  SearchField,
  StatStrip,
  StatusTabs,
  useAccess,
} from "@/components/admin/admin-ui";
import {
  OwnerAdjustBalanceDialog,
  OwnerEditUserDialog,
  type EditableUserTarget,
} from "@/components/admin/users/user-edit-dialogs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ownerUpdateUser,
  searchUsersForDigiflazzReseller,
  type AdminUserEnrichment,
  type DigiflazzResellerCandidate,
} from "@/lib/admin-user-management.functions";
import {
  computeDigiflazzResellerPricePreview,
  DIGIFLAZZ_RESELLER_DISCOUNT_MODE_LABELS,
  DIGIFLAZZ_RESELLER_TIER_LABELS,
  DIGIFLAZZ_RESELLER_TIERS,
  type DigiflazzResellerTier,
} from "@/lib/digiflazz";
import {
  loadDigiflazzResellerDetail,
  loadDigiflazzResellers,
  type DigiflazzResellerItem,
} from "@/lib/digiflazz-admin.functions";
import { cn, toSafeUiErrorMessage } from "@/lib/utils";
import {
  CopyInlineControl,
  DIGIFLAZZ_SELECT_CLASS,
  formatDateTimeId,
  formatRupiah,
  JobStateBadge,
  parseIntSafe,
  ResponsiveTableWrap,
} from "./shared";

type StatusFilter = "all" | "active" | "inactive";
type DetailTab = "jobs" | "ledger";

function toEditableTarget(item: DigiflazzResellerItem): EditableUserTarget {
  const enrichment: AdminUserEnrichment = {
    user_id: item.user_id,
    balance_idr: item.balance_idr,
    store_id: item.store_id,
    store_name: item.store_name,
    store_status: item.store_status,
    store_reseller_enabled: item.digital_reseller_enabled && Boolean(item.store_id),
    digital_reseller_enabled: item.digital_reseller_enabled,
    digital_reseller_note: "",
    digital_reseller_enabled_at: null,
    digiflazz_reseller_enabled: item.enabled,
    digiflazz_tier: item.tier,
    digiflazz_discount_mode: item.discount_mode,
    digiflazz_discount_value: item.discount_value,
    digiflazz_daily_limit_idr: item.daily_limit_idr,
    digiflazz_note: item.note,
    digiflazz_enabled_at: item.enabled_at,
    ppob_orders_count: item.total_orders,
    ppob_succeeded_count: item.succeeded_orders,
    ppob_spend_idr: item.total_spend_idr,
  };
  return {
    userId: item.user_id,
    fullName: item.full_name,
    email: item.email,
    phone: item.phone,
    enrichment,
  };
}

function tierBadgeClass(tier: DigiflazzResellerTier): string {
  if (tier === "vip") return "border-foreground bg-foreground text-background";
  if (tier === "gold") return "border-warning/40 bg-warning/15 text-warning-foreground dark:text-warning";
  if (tier === "silver") return "border-info/35 bg-info/10 text-info";
  if (tier === "custom") return "border-accent/40 bg-accent/10 text-accent";
  return "border-border bg-muted text-foreground";
}

function formatDiscountSummary(item: DigiflazzResellerItem): string {
  const val = parseIntSafe(item.discount_value, 0);
  if (item.discount_mode === "percent") return `Diskon ${val}%`;
  if (item.discount_mode === "at_cost_plus") return `Modal + ${formatRupiah(val)}`;
  return `Potongan ${formatRupiah(val)}`;
}

export function DigiflazzResellersTab() {
  const { isSuperAdmin } = useAccess();
  const qc = useQueryClient();

  const fetchOverview = useServerFn(loadDigiflazzResellers);
  const fetchDetail = useServerFn(loadDigiflazzResellerDetail);
  const searchCandidates = useServerFn(searchUsersForDigiflazzReseller);
  const runToggle = useServerFn(ownerUpdateUser);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [tierFilter, setTierFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const [editTarget, setEditTarget] = useState<EditableUserTarget | null>(null);
  const [balanceTarget, setBalanceTarget] = useState<EditableUserTarget | null>(null);
  const [detailTarget, setDetailTarget] = useState<DigiflazzResellerItem | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>("jobs");

  const [toggleTarget, setToggleTarget] = useState<DigiflazzResellerItem | null>(null);
  const [toggleReason, setToggleReason] = useState("");

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [candidateQuery, setCandidateQuery] = useState("");
  const [debouncedCandidateQuery, setDebouncedCandidateQuery] = useState("");

  const tierFilterId = useId();
  const toggleReasonId = useId();
  const addSearchId = useId();

  useEffect(() => {
    const t = setTimeout(() => setDebouncedCandidateQuery(candidateQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [candidateQuery]);

  const overviewQ = useQuery({
    queryKey: ["admin-digiflazz-resellers"],
    queryFn: () => fetchOverview(),
  });

  const detailQ = useQuery({
    queryKey: ["admin-digiflazz-reseller-detail", detailTarget?.user_id],
    enabled: Boolean(detailTarget),
    queryFn: () => fetchDetail({ data: { userId: detailTarget!.user_id } }),
  });

  const candidatesQ = useQuery({
    queryKey: ["admin-digiflazz-reseller-candidates", debouncedCandidateQuery],
    enabled: addModalOpen && isSuperAdmin,
    queryFn: () => searchCandidates({ data: { query: debouncedCandidateQuery } }),
  });

  const toggleMutation = useMutation({
    mutationFn: () => {
      if (!toggleTarget) throw new Error("NO_TARGET");
      return runToggle({
        data: {
          targetUserId: toggleTarget.user_id,
          digiflazzResellerEnabled: !toggleTarget.enabled,
          digiflazzTier: toggleTarget.tier,
          digiflazzDiscountMode: toggleTarget.discount_mode,
          digiflazzDiscountValue: parseIntSafe(toggleTarget.discount_value, 0),
          digiflazzDailyLimitIdr: parseIntSafe(toggleTarget.daily_limit_idr, 0),
          digiflazzNote: toggleTarget.note,
          reason: toggleReason.trim(),
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        toggleTarget?.enabled
          ? "Status Reseller Digiflazz dinonaktifkan."
          : "Status Reseller Digiflazz diaktifkan kembali.",
      );
      setToggleTarget(null);
      setToggleReason("");
      void qc.invalidateQueries({ queryKey: ["admin-digiflazz-resellers"] });
      void qc.invalidateQueries({ queryKey: ["admin-users-enrichment"] });
      void qc.invalidateQueries({ queryKey: ["admin-audit"] });
    },
    onError: (err) => {
      toast.error(toSafeUiErrorMessage(err, "Gagal mengubah status reseller Digiflazz."));
    },
  });

  const overview = overviewQ.data?.ok && overviewQ.data.schemaReady ? overviewQ.data.overview : null;
  const items = overview?.items ?? [];
  const summary = overview?.summary ?? null;
  const sampleSku = summary?.sample_sku ?? null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter === "active" && !item.enabled) return false;
      if (statusFilter === "inactive" && item.enabled) return false;
      if (tierFilter !== "all" && item.tier !== tierFilter) return false;
      if (!q) return true;
      return (
        (item.full_name ?? "").toLowerCase().includes(q) ||
        (item.email ?? "").toLowerCase().includes(q) ||
        (item.phone ?? "").toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q) ||
        (item.store_name ?? "").toLowerCase().includes(q)
      );
    });
  }, [items, statusFilter, tierFilter, search]);

  const handlePickCandidate = (cand: DigiflazzResellerCandidate) => {
    const existing = items.find((i) => i.user_id === cand.userId);
    setAddModalOpen(false);
    setCandidateQuery("");
    if (existing) {
      setEditTarget(toEditableTarget(existing));
      return;
    }
    setEditTarget({
      userId: cand.userId,
      fullName: cand.fullName,
      email: cand.email,
      phone: cand.phone,
      enrichment: {
        user_id: cand.userId,
        balance_idr: cand.balanceIdr,
        store_id: null,
        store_name: null,
        store_status: null,
        store_reseller_enabled: false,
        digital_reseller_enabled: false,
        digital_reseller_note: "",
        digital_reseller_enabled_at: null,
        digiflazz_reseller_enabled: true,
        digiflazz_tier: "bronze",
        digiflazz_discount_mode: "fixed",
        digiflazz_discount_value: "200",
        digiflazz_daily_limit_idr: "2000000",
        digiflazz_note: "",
        digiflazz_enabled_at: null,
        ppob_orders_count: 0,
        ppob_succeeded_count: 0,
        ppob_spend_idr: "0",
      },
    });
  };

  if (overviewQ.isPending) {
    return <AdminLoading label="Memuat daftar reseller Digiflazz..." />;
  }

  if (overviewQ.isError || !overviewQ.data || !overviewQ.data.ok) {
    return (
      <AdminError
        message={
          overviewQ.data && !overviewQ.data.ok
            ? overviewQ.data.error
            : "Daftar reseller Digiflazz belum dapat dimuat."
        }
      />
    );
  }

  if (!overviewQ.data.schemaReady || !summary) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-warning/40 bg-warning/15 p-5 text-sm text-warning-foreground dark:text-warning"
      >
        <p className="flex items-center gap-2 font-semibold">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          Migrasi Database Reseller Digiflazz Belum Diterapkan
        </p>
        <p className="mt-1.5 text-xs">
          Terapkan file migrasi{" "}
          <code>20261210180000_admin_user_reseller_balance_and_digiflazz_resellers.sql</code> di
          Supabase untuk mengaktifkan tabel <code>digiflazz_private.resellers</code> dan harga
          khusus reseller di <code>/terasppob</code>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* KPI Ringkasan Reseller Digiflazz */}
      <StatStrip
        items={[
          {
            label: "Reseller Digiflazz Aktif",
            value: `${summary.active_resellers} / ${summary.total_resellers}`,
            tone: summary.active_resellers > 0 ? "success" : "neutral",
            hint: `${summary.inactive_resellers} dinonaktifkan`,
          },
          {
            label: "Total Saldo Gabungan Reseller",
            value: formatRupiah(summary.total_balance_idr),
            tone: "accent",
            hint: "Saldo Ebrystore milik reseller aktif",
          },
          {
            label: "Transaksi Reseller Sukses",
            value: String(summary.succeeded_orders),
            tone: "success",
            hint: `Hari ini: ${summary.today_orders} transaksi (${formatRupiah(summary.today_spend_idr)})`,
          },
          {
            label: "Total Omzet & Diskon Reseller",
            value: formatRupiah(summary.total_spend_idr),
            tone: "neutral",
            hint: `Total potongan harga: ${formatRupiah(summary.total_savings_idr)}`,
          },
        ]}
      />

      {/* Info Proteksi Margin + Aksi Cepat */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1 text-xs text-muted-foreground">
          <p className="font-semibold text-foreground">
            Aturan Harga &amp; Proteksi Anti-Rugi Reseller Digiflazz
          </p>
          <p>
            Pengguna berstatus <strong>Reseller Digiflazz Aktif</strong> otomatis melihat dan
            membayar harga khusus di <code>/terasppob</code>. Server selalu menahan harga minimal{" "}
            <code>&gt;= modal Digiflazz</code> dan menegakkan batas harian WIB bila diisi.
            {sampleSku ? (
              <>
                {" "}
                Patokan simulasi saat ini:{" "}
                <strong className="text-foreground">{sampleSku.display_name}</strong> (modal{" "}
                {formatRupiah(sampleSku.cost_idr)}, retail{" "}
                {formatRupiah(sampleSku.selling_price_idr)}).
              </>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-10 gap-1.5"
            disabled={overviewQ.isFetching}
            onClick={() => void overviewQ.refetch()}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Muat Ulang
          </Button>
          <Button asChild type="button" variant="outline" size="sm" className="min-h-10 gap-1.5">
            <Link to="/admin/pengguna">
              <Users className="size-4" aria-hidden="true" />
              Halaman Pengguna
            </Link>
          </Button>
          {isSuperAdmin ? (
            <Button
              type="button"
              size="sm"
              className="min-h-10 gap-1.5"
              onClick={() => setAddModalOpen(true)}
            >
              <UserPlus className="size-4" aria-hidden="true" />
              Tambah Reseller Digiflazz
            </Button>
          ) : null}
        </div>
      </div>

      {/* Filter Status, Tier & Pencarian */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <StatusTabs
            label="Filter status reseller Digiflazz"
            value={statusFilter}
            onChange={(v) => setStatusFilter(v as StatusFilter)}
            options={[
              { value: "all", label: "Semua", count: summary.total_resellers },
              { value: "active", label: "Aktif", count: summary.active_resellers },
              { value: "inactive", label: "Nonaktif", count: summary.inactive_resellers },
            ]}
          />

          <div className="flex items-center gap-1.5">
            <Label htmlFor={tierFilterId} className="sr-only">
              Filter tier reseller
            </Label>
            <select
              id={tierFilterId}
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value)}
              className={cn(DIGIFLAZZ_SELECT_CLASS, "h-10 w-36 text-xs")}
            >
              <option value="all">Semua Tier</option>
              {DIGIFLAZZ_RESELLER_TIERS.map((t) => (
                <option key={t} value={t}>
                  Tier {DIGIFLAZZ_RESELLER_TIER_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <SearchField
          id="df-reseller-search"
          label="Cari reseller Digiflazz"
          placeholder="Cari nama, email, HP, toko, atau catatan..."
          value={search}
          onChange={setSearch}
          className="w-full lg:w-80"
        />
      </div>

      {/* Tabel Lengkap Daftar Reseller Digiflazz */}
      <ResponsiveTableWrap label="Daftar lengkap user reseller produk Digiflazz">
        <table className="w-full min-w-[1040px] border-collapse text-left text-sm">
          <thead className="border-b border-border bg-muted/50 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-3">
                Reseller &amp; Kontak
              </th>
              <th scope="col" className="px-3 py-3">
                Status &amp; Tier
              </th>
              <th scope="col" className="px-3 py-3">
                Skema Harga Khusus
              </th>
              <th scope="col" className="px-3 py-3 text-right">
                Saldo Ebrystore
              </th>
              <th scope="col" className="px-3 py-3">
                Performa &amp; Limit Harian
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Tindakan
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {filtered.length === 0 ? (
              <AdminTableEmptyRow
                colSpan={6}
                message={
                  items.length === 0
                    ? "Belum ada user yang terdaftar sebagai Reseller Produk Digiflazz. Aktifkan lewat tombol Tambah Reseller Digiflazz atau halaman /admin/pengguna."
                    : "Tidak ada reseller yang cocok dengan filter pencarian."
                }
              />
            ) : (
              filtered.map((item) => {
                const limitNum = parseIntSafe(item.daily_limit_idr, 0);
                const todaySpendNum = parseIntSafe(item.today_spend_idr, 0);
                const limitPct =
                  limitNum > 0 ? Math.min(100, Math.round((todaySpendNum / limitNum) * 100)) : 0;

                const sim = sampleSku
                  ? computeDigiflazzResellerPricePreview({
                      retailPriceIdr: parseIntSafe(sampleSku.selling_price_idr, 0),
                      costIdr: parseIntSafe(sampleSku.cost_idr, 0),
                      discountMode: item.discount_mode,
                      discountValue: parseIntSafe(item.discount_value, 0),
                    })
                  : null;

                return (
                  <tr key={item.user_id} className="hover:bg-muted/25">
                    {/* Kolom 1: Reseller & Kontak */}
                    <td className="px-4 py-3 align-top">
                      <p className="font-semibold text-foreground">
                        {item.full_name ?? "(tanpa nama)"}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                        <span className="max-w-48 truncate">{item.email ?? item.user_id}</span>
                        {item.email ? (
                          <CopyInlineControl
                            value={item.email}
                            label={`Salin email ${item.email}`}
                          />
                        ) : null}
                      </div>
                      {item.phone ? (
                        <div className="mt-0.5 flex items-center gap-1 font-mono text-xs text-muted-foreground tabular-nums">
                          <span>{item.phone}</span>
                          <CopyInlineControl
                            value={item.phone}
                            label={`Salin nomor HP ${item.phone}`}
                          />
                        </div>
                      ) : null}
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {item.digital_reseller_enabled ? (
                          <Badge
                            variant="outline"
                            className="border-info/35 bg-info/10 text-[10px] font-medium text-info"
                          >
                            + Reseller Digital
                          </Badge>
                        ) : null}
                        {item.store_id && item.store_name ? (
                          <Link
                            to="/admin/seller/$id"
                            params={{ id: item.store_id }}
                            className="inline-flex items-center rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:border-primary/40 hover:text-primary"
                          >
                            Toko: {item.store_name}
                          </Link>
                        ) : null}
                      </div>
                    </td>

                    {/* Kolom 2: Status & Tier */}
                    <td className="px-3 py-3 align-top">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={
                            item.enabled
                              ? "border-success/35 bg-success/10 text-success"
                              : "border-border bg-muted text-muted-foreground"
                          }
                        >
                          {item.enabled ? "Aktif" : "Nonaktif"}
                        </Badge>
                        <Badge variant="outline" className={tierBadgeClass(item.tier)}>
                          {DIGIFLAZZ_RESELLER_TIER_LABELS[item.tier]}
                        </Badge>
                      </div>
                      {item.note ? (
                        <p className="mt-1.5 max-w-48 text-xs text-foreground">{item.note}</p>
                      ) : (
                        <p className="mt-1.5 text-xs text-muted-foreground">Tanpa catatan mitra</p>
                      )}
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Diperbarui: {formatDateTimeId(item.updated_at)}
                      </p>
                    </td>

                    {/* Kolom 3: Skema Harga Khusus */}
                    <td className="px-3 py-3 align-top text-xs">
                      <p className="font-semibold text-foreground">{formatDiscountSummary(item)}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {DIGIFLAZZ_RESELLER_DISCOUNT_MODE_LABELS[item.discount_mode]}
                      </p>
                      {sim && sampleSku ? (
                        <p className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                          Contoh {sampleSku.buyer_sku_code}:{" "}
                          <strong className="text-primary">
                            {formatRupiah(sim.resellerPriceIdr)}
                          </strong>{" "}
                          (laba {formatRupiah(sim.ownerProfitIdr)})
                        </p>
                      ) : null}
                    </td>

                    {/* Kolom 4: Saldo Ebrystore */}
                    <td className="px-3 py-3 text-right align-top">
                      <p className="font-mono text-sm font-bold tabular-nums text-foreground">
                        {formatRupiah(item.balance_idr)}
                      </p>
                      {isSuperAdmin ? (
                        <button
                          type="button"
                          onClick={() => setBalanceTarget(toEditableTarget(item))}
                          className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Wallet className="size-3" aria-hidden="true" />
                          Edit saldo
                        </button>
                      ) : null}
                    </td>

                    {/* Kolom 5: Performa & Limit Harian */}
                    <td className="px-3 py-3 align-top text-xs">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums">
                        <span className="font-semibold text-foreground">
                          {item.succeeded_orders}/{item.total_orders} sukses
                        </span>
                        {item.pending_orders > 0 ? (
                          <span className="text-warning-foreground dark:text-warning">
                            ({item.pending_orders} pending)
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 font-mono tabular-nums text-muted-foreground">
                        Omzet: <strong className="text-foreground">{formatRupiah(item.total_spend_idr)}</strong>{" "}
                        · Hemat: {formatRupiah(item.total_savings_idr)}
                      </p>
                      <div className="mt-1.5 space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                          <span>Hari ini: {formatRupiah(item.today_spend_idr)}</span>
                          <span>
                            {limitNum > 0 ? `Batas ${formatRupiah(limitNum)}` : "Tanpa batas"}
                          </span>
                        </div>
                        {limitNum > 0 ? (
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all",
                                limitPct >= 90 ? "bg-destructive" : "bg-primary",
                              )}
                              style={{ width: `${limitPct}%` }}
                            />
                          </div>
                        ) : null}
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Order terakhir: {item.last_order_at ? formatDateTimeId(item.last_order_at) : "Belum pernah"}
                      </p>
                    </td>

                    {/* Kolom 6: Tindakan */}
                    <td className="px-4 py-3 text-right align-top">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-9 gap-1"
                          onClick={() => {
                            setDetailTarget(item);
                            setDetailTab("jobs");
                          }}
                        >
                          <History className="size-3.5" aria-hidden="true" />
                          Riwayat
                        </Button>
                        {isSuperAdmin ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="min-h-9 gap-1"
                              onClick={() => setEditTarget(toEditableTarget(item))}
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                              Edit
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className={cn(
                                "min-h-9 gap-1",
                                item.enabled
                                  ? "text-destructive hover:text-destructive"
                                  : "text-success hover:text-success",
                              )}
                              onClick={() => {
                                setToggleTarget(item);
                                setToggleReason("");
                              }}
                            >
                              <Power className="size-3.5" aria-hidden="true" />
                              {item.enabled ? "Nonaktifkan" : "Aktifkan"}
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </ResponsiveTableWrap>

      {/* Dialog Edit Skema Reseller Digiflazz */}
      <OwnerEditUserDialog
        target={editTarget}
        sampleSku={sampleSku}
        focusSection="digiflazz"
        onClose={() => setEditTarget(null)}
      />

      {/* Dialog Edit Saldo Cepat */}
      <OwnerAdjustBalanceDialog
        target={balanceTarget}
        onClose={() => setBalanceTarget(null)}
      />

      {/* Dialog Tambah Reseller Digiflazz (Cari User Live) */}
      <Dialog open={addModalOpen} onOpenChange={setAddModalOpen}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto overscroll-contain">
          <DialogHeader>
            <DialogTitle>Tambah Reseller Produk Digiflazz</DialogTitle>
            <DialogDescription>
              Cari pengguna berdasarkan nama, email, atau nomor HP lalu atur tier &amp; skema harga
              khusus Digiflazz.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="relative">
              <Label htmlFor={addSearchId} className="sr-only">
                Cari pengguna
              </Label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id={addSearchId}
                type="search"
                value={candidateQuery}
                onChange={(e) => setCandidateQuery(e.target.value)}
                placeholder="Ketik nama, email, atau nomor HP..."
                className="min-h-11 pl-9"
              />
            </div>

            {candidatesQ.isPending ? (
              <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                Mencari pengguna...
              </div>
            ) : !candidatesQ.data?.ok ? (
              <p className="text-xs text-destructive">
                {candidatesQ.data?.error ?? "Gagal mencari pengguna."}
              </p>
            ) : candidatesQ.data.items.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Tidak ada pengguna yang cocok.
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-xl border border-border">
                {candidatesQ.data.items.map((cand) => (
                  <li
                    key={cand.userId}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {cand.fullName ?? "(tanpa nama)"}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {cand.email ?? cand.userId}
                        {cand.phone ? ` · ${cand.phone}` : ""}
                      </p>
                      <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        Saldo: {formatRupiah(cand.balanceIdr)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={cand.digiflazzResellerEnabled ? "outline" : "default"}
                      className="min-h-9 shrink-0"
                      onClick={() => handlePickCandidate(cand)}
                    >
                      {cand.digiflazzResellerEnabled ? "Edit Skema" : "Pilih"}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog Detail & Riwayat Transaksi + Mutasi Saldo Reseller */}
      <Dialog open={detailTarget !== null} onOpenChange={(open) => !open && setDetailTarget(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto overscroll-contain">
          <DialogHeader>
            <DialogTitle>
              Riwayat Reseller: {detailTarget?.full_name ?? detailTarget?.email ?? "-"}
            </DialogTitle>
            <DialogDescription>
              {detailTarget
                ? `Saldo aktif ${formatRupiah(detailTarget.balance_idr)} · Tier ${DIGIFLAZZ_RESELLER_TIER_LABELS[detailTarget.tier]} (${formatDiscountSummary(detailTarget)})`
                : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <StatusTabs
              label="Pilih jenis riwayat reseller"
              value={detailTab}
              onChange={(v) => setDetailTab(v as DetailTab)}
              options={[
                {
                  value: "jobs",
                  label: "Transaksi Digiflazz (15 Terakhir)",
                  count: detailQ.data?.ok ? detailQ.data.detail.jobs.length : undefined,
                },
                {
                  value: "ledger",
                  label: "Mutasi Saldo (15 Terakhir)",
                  count: detailQ.data?.ok ? detailQ.data.detail.ledger.length : undefined,
                },
              ]}
            />

            {detailQ.isPending ? (
              <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                Memuat riwayat reseller...
              </div>
            ) : !detailQ.data?.ok ? (
              <p className="text-xs text-destructive">
                {detailQ.data?.error ?? "Gagal memuat riwayat reseller."}
              </p>
            ) : detailTab === "jobs" ? (
              <ResponsiveTableWrap label="Riwayat transaksi PPOB reseller">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead className="border-b border-border bg-muted/50 text-[11px] font-semibold uppercase text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2.5">Ref ID &amp; Waktu</th>
                      <th scope="col" className="px-3 py-2.5">Produk &amp; Tujuan</th>
                      <th scope="col" className="px-3 py-2.5">Status</th>
                      <th scope="col" className="px-3 py-2.5">SN</th>
                      <th scope="col" className="px-3 py-2.5 text-right">Harga Reseller</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {detailQ.data.detail.jobs.length === 0 ? (
                      <AdminTableEmptyRow
                        colSpan={5}
                        message="Reseller ini belum pernah melakukan transaksi TerasPPOB."
                      />
                    ) : (
                      detailQ.data.detail.jobs.map((job) => (
                        <tr key={job.id}>
                          <td className="px-3 py-2.5 align-top">
                            <div className="flex items-center gap-1">
                              <code className="font-mono font-semibold">{job.ref_id}</code>
                              <CopyInlineControl
                                value={job.ref_id}
                                label={`Salin Ref ID ${job.ref_id}`}
                              />
                            </div>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {formatDateTimeId(job.created_at)}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <p className="font-medium text-foreground">{job.display_name}</p>
                            <p className="font-mono text-muted-foreground">{job.customer_no}</p>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <JobStateBadge state={job.state} />
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            {job.provider_sn ? (
                              <div className="flex items-center gap-1">
                                <code className="max-w-36 truncate rounded bg-muted px-1.5 py-0.5 font-mono">
                                  {job.provider_sn}
                                </code>
                                <CopyInlineControl
                                  value={job.provider_sn}
                                  label={`Salin SN ${job.ref_id}`}
                                />
                              </div>
                            ) : (
                              <span className="text-muted-foreground">-</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right align-top font-mono tabular-nums">
                            <p className="font-semibold text-foreground">
                              {formatRupiah(job.selling_price_idr)}
                            </p>
                            {job.reseller_discount_idr &&
                            parseIntSafe(job.reseller_discount_idr, 0) > 0 ? (
                              <p className="text-[11px] text-success">
                                Hemat {formatRupiah(job.reseller_discount_idr)}
                              </p>
                            ) : null}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </ResponsiveTableWrap>
            ) : (
              <ResponsiveTableWrap label="Riwayat mutasi saldo reseller">
                <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                  <thead className="border-b border-border bg-muted/50 text-[11px] font-semibold uppercase text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2.5">Waktu</th>
                      <th scope="col" className="px-3 py-2.5">Tipe &amp; Referensi</th>
                      <th scope="col" className="px-3 py-2.5">Catatan</th>
                      <th scope="col" className="px-3 py-2.5 text-right">Nominal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {detailQ.data.detail.ledger.length === 0 ? (
                      <AdminTableEmptyRow colSpan={4} message="Belum ada mutasi saldo tercatat." />
                    ) : (
                      detailQ.data.detail.ledger.map((row) => (
                        <tr key={row.id}>
                          <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                            {formatDateTimeId(row.created_at)}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="font-medium text-foreground">{row.source_type}</span>
                            {row.reference ? (
                              <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">
                                {row.reference}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-3 py-2.5 text-muted-foreground">{row.note ?? "-"}</td>
                          <td
                            className={cn(
                              "px-3 py-2.5 text-right font-mono font-semibold tabular-nums",
                              row.direction === "credit" ? "text-success" : "text-destructive",
                            )}
                          >
                            {row.direction === "credit" ? "+" : "-"}
                            {formatRupiah(row.amount)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </ResponsiveTableWrap>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Konfirmasi Aktifkan / Nonaktifkan Reseller Digiflazz */}
      <AlertDialog
        open={toggleTarget !== null}
        onOpenChange={(open) => !open && setToggleTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {toggleTarget?.enabled
                ? "Nonaktifkan status Reseller Digiflazz?"
                : "Aktifkan kembali Reseller Digiflazz?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {toggleTarget?.enabled
                ? `${toggleTarget.full_name ?? toggleTarget.email} akan kembali membayar harga retail normal di /terasppob sampai diaktifkan kembali.`
                : `${toggleTarget?.full_name ?? toggleTarget?.email} akan kembali mendapat harga khusus Tier ${toggleTarget ? DIGIFLAZZ_RESELLER_TIER_LABELS[toggleTarget.tier] : ""} di /terasppob.`}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-1.5 py-1">
            <Label htmlFor={toggleReasonId}>Alasan audit (minimal 5 karakter)</Label>
            <Input
              id={toggleReasonId}
              value={toggleReason}
              onChange={(e) => setToggleReason(e.target.value)}
              maxLength={300}
              placeholder="Contoh: Jeda sementara atas permintaan mitra"
              className="min-h-11"
            />
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel autoFocus className="min-h-11">
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={toggleMutation.isPending || toggleReason.trim().length < 5}
              className={cn(
                "min-h-11",
                toggleTarget?.enabled
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined,
              )}
              onClick={(e) => {
                e.preventDefault();
                toggleMutation.mutate();
              }}
            >
              {toggleMutation.isPending
                ? "Memproses..."
                : toggleTarget?.enabled
                  ? "Ya, Nonaktifkan"
                  : "Ya, Aktifkan"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
