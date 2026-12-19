import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Circle,
  Clock,
  ExternalLink,
  Landmark,
  Mail,
  MessageSquare,
  Phone,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  User,
  Users,
} from "@/components/icons/lucide-compat";

import { AdminPageHeader, Initial, StatStrip, type StatTone } from "@/components/admin/admin-ui";
import { DetailCard, Field, StatusBadge, formatDateTime } from "@/components/admin/tx-ui";
import { SellerNotificationCenter } from "@/components/admin/seller-notification-center";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { StoreWorkbenchDTO } from "@/lib/admin-seller.functions";
import { ROLE_LABELS } from "@/lib/admin-nav";
import { formatRupiah } from "@/lib/format";
import { isRenderableImageUrl } from "@/lib/utils";
import {
  CopyInlineControl,
  formatAuditAction,
  formatRelativePresence,
  type SellerTabKey,
} from "./shared";

type SellerHeaderProps = {
  store: any;
  publicStoreUrl: string;
  workbench: StoreWorkbenchDTO | null;
  pendingProductsCount: number;
  onJumpTab: (tab: SellerTabKey) => void;
};

export function SellerCommandHeader({
  store,
  publicStoreUrl,
  workbench,
  pendingProductsCount,
  onJumpTab,
}: SellerHeaderProps) {
  const logoSrc = workbench?.branding.logoUrl ?? store.logo_url ?? null;
  const hasValidLogo = isRenderableImageUrl(logoSrc);
  const presence = workbench?.presence ?? { online: false, lastSeenAt: null };
  const openComplaints = workbench?.serviceStats.openComplaints ?? 0;
  const pendingServices = workbench?.serviceStats.inReview ?? 0;
  const totalModeration = pendingProductsCount + pendingServices;

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title={store.name}
        crumbs={[
          { label: "Seller", to: "/admin/seller" },
          { label: store.name },
        ]}
        description={`ID Toko ${String(store.id).slice(0, 8)} · diajukan ${formatDateTime(store.created_at)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SellerNotificationCenter />
            {store.status === "active" ? (
              <Button asChild variant="outline" size="sm" className="min-h-11">
                <a href={publicStoreUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  Lihat toko
                </a>
              </Button>
            ) : null}
            {!store.is_platform && (store.status === "active" || store.status === "suspended") ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11"
                onClick={() => onJumpTab("kelola")}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                Kelola toko
              </Button>
            ) : null}
            <Button asChild variant="ghost" size="sm" className="min-h-11">
              <Link to="/admin/seller">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Kembali
              </Link>
            </Button>
          </div>
        }
      />

      {/* Identity Strip: avatar/logo, status badges, slug copy, presence, followers */}
      <section
        aria-label="Ringkasan identitas toko"
        className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex min-w-0 items-start gap-3.5 sm:items-center">
          {hasValidLogo && logoSrc ? (
            <img
              src={logoSrc}
              alt={`Logo ${store.name}`}
              className="size-12 shrink-0 rounded-xl border border-border object-cover sm:size-14"
            />
          ) : (
            <Initial name={store.name} className="size-12 rounded-xl text-base sm:size-14" />
          )}

          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge value={store.status} kind="raw" />
              {store.is_platform ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                  <ShieldCheck className="size-3" aria-hidden="true" />
                  Toko platform
                </span>
              ) : null}
              {workbench?.branding.resellerEnabled ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent/10 px-2.5 py-0.5 text-[11px] font-medium text-accent">
                  Reseller aktif
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-[11px] text-muted-foreground">
                <span
                  aria-hidden="true"
                  className={
                    presence.online
                      ? "size-1.5 rounded-full bg-success"
                      : "size-1.5 rounded-full bg-muted-foreground/50"
                  }
                />
                {formatRelativePresence(presence.online, presence.lastSeenAt)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <span className="truncate font-mono text-foreground">/toko/{store.slug}</span>
                <CopyInlineControl value={publicStoreUrl} label="Salin tautan toko" />
              </span>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Users className="size-3.5" aria-hidden="true" />
                {workbench?.followersCount ?? 0} pengikut
              </span>
              {store.reviewed_at ? (
                <>
                  <span aria-hidden="true" className="hidden sm:inline">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3.5" aria-hidden="true" />
                    Di-ACC {formatDateTime(store.reviewed_at)}
                  </span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        {/* Contextual quick status signals on right */}
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {openComplaints > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="min-h-11"
              onClick={() => onJumpTab("pesanan")}
            >
              <AlertTriangle className="size-3.5" aria-hidden="true" />
              {openComplaints} komplain aktif
            </Button>
          ) : null}
          {totalModeration > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 border-warning/50 text-warning-foreground dark:text-warning"
              onClick={() => onJumpTab("katalog")}
            >
              {totalModeration} menunggu moderasi
            </Button>
          ) : null}
        </div>
      </section>

      {/* Contextual banners */}
      {store.status === "pending" ? (
        <Alert className="border-warning/50 bg-warning/10">
          <Store className="size-4 text-warning-foreground dark:text-warning" />
          <AlertDescription className="text-sm">
            <span className="font-semibold">Pengajuan menunggu verifikasi.</span> Tinjau profil
            toko dan pemilik di bawah, lalu setujui atau tolak.
          </AlertDescription>
        </Alert>
      ) : null}

      {store.status === "suspended" && store.suspended_reason ? (
        <Alert variant="destructive">
          <Ban className="size-4" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              <span className="font-semibold">Toko ditangguhkan.</span> Alasan:{" "}
              {store.suspended_reason}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-9 shrink-0"
              onClick={() => onJumpTab("kelola")}
            >
              Buka kontrol status
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {store.status === "rejected" ? (
        <Alert className="border-destructive/40 bg-destructive/5">
          <Ban className="size-4 text-destructive" />
          <AlertDescription className="text-sm">
            <span className="font-semibold">Pengajuan toko ditolak.</span>{" "}
            {store.verification_note
              ? `Catatan: ${store.verification_note}`
              : "Pemilik dapat mengajukan ulang sesuai ketentuan."}
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}

export function SellerKpiStrip({
  summary,
  workbench,
}: {
  summary: any;
  workbench: StoreWorkbenchDTO | null;
}) {
  const products = summary.products ?? {};
  const orders = summary.orders ?? {};
  const prodRating = summary.rating ?? { average: 0, total: 0 };
  const svcRating = workbench?.serviceRating ?? { average: 0, total: 0 };
  const finances = summary.finances ?? {};

  const heldTotal = Number(finances.held ?? finances.held_receipt ?? 0);
  const available = Number(finances.available ?? summary.balance ?? 0);
  const refundReserved = Number(finances.reserved ?? finances.refund_reserved ?? 0);

  const publishedProducts = Number(products.published ?? 0);
  const approvedServices = workbench?.serviceStats.approved ?? 0;
  const activeCatalog = publishedProducts + approvedServices;
  const moderationCount =
    Number(products.pending ?? 0) + (workbench?.serviceStats.inReview ?? 0);

  const openComplaints = workbench?.serviceStats.openComplaints ?? 0;
  const combinedTotalReviews = Number(prodRating.total ?? 0) + svcRating.total;
  const combinedAvg =
    combinedTotalReviews > 0
      ? (
          (Number(prodRating.average ?? 0) * Number(prodRating.total ?? 0) +
            svcRating.average * svcRating.total) /
          combinedTotalReviews
        ).toFixed(2)
      : null;

  const healthTone: StatTone =
    openComplaints > 0 ? "danger" : refundReserved > 0 ? "warning" : "success";

  return (
    <StatStrip
      items={[
        {
          label: "GMV dibayar",
          value: formatRupiah(Number(orders.gross ?? 0)),
          hint: `${orders.paid ?? 0} dibayar dari ${orders.total ?? 0} item`,
          tone: "neutral",
        },
        {
          label: "Saldo tersedia",
          value: formatRupiah(available),
          hint:
            heldTotal > 0
              ? `Tertahan rekber ${formatRupiah(heldTotal)}`
              : "Tidak ada dana tertahan",
          tone: available > 0 ? "accent" : "neutral",
        },
        {
          label: "Katalog aktif",
          value: `${activeCatalog} tayang`,
          hint:
            moderationCount > 0
              ? `${publishedProducts} produk · ${approvedServices} jasa · ${moderationCount} moderasi`
              : `${publishedProducts} produk · ${approvedServices} jasa`,
          tone: moderationCount > 0 ? "warning" : "neutral",
        },
        {
          label: "Sengketa & refund",
          value: openComplaints > 0 ? `${openComplaints} komplain` : "Bersih",
          hint:
            refundReserved > 0
              ? `Cadangan refund ${formatRupiah(refundReserved)}`
              : "Tidak ada komplain aktif",
          tone: healthTone,
        },
        {
          label: "Reputasi & pengikut",
          value: combinedAvg ? `${combinedAvg} / 5` : "Belum ada",
          hint: `${combinedTotalReviews} ulasan · ${workbench?.followersCount ?? 0} pengikut`,
          tone: "neutral",
        },
      ]}
    />
  );
}

export function SellerOverviewTab({
  summary,
  workbench,
  onJumpTab,
}: {
  summary: any;
  workbench: StoreWorkbenchDTO | null;
  onJumpTab: (tab: SellerTabKey) => void;
}) {
  const store = summary.store;
  const owner = summary.owner ?? {};
  const products = summary.products ?? {};
  const orders = summary.orders ?? {};
  const finances = summary.finances ?? {};

  const hasProfileDesc = Boolean(store.description && String(store.description).trim().length > 0);
  const hasBranding = Boolean(
    isRenderableImageUrl(workbench?.branding.logoUrl ?? store.logo_url) ||
      isRenderableImageUrl(workbench?.branding.bannerUrl),
  );
  const hasBank = Boolean(workbench?.bankAccount.configured);
  const hasCatalog =
    Number(products.published ?? 0) + (workbench?.serviceStats.approved ?? 0) > 0;
  const hasPaidSale = Number(orders.paid ?? 0) > 0;

  const readinessItems = [
    {
      label: "Profil & deskripsi toko terisi",
      done: hasProfileDesc,
      detail: hasProfileDesc ? "Lengkap" : "Belum ada deskripsi",
    },
    {
      label: "Logo atau banner toko terpasang",
      done: hasBranding,
      detail: hasBranding ? "Sudah diunggah" : "Masih inisial default",
    },
    {
      label: "Rekening bank pencairan terdaftar",
      done: hasBank,
      detail: hasBank
        ? `${workbench?.bankAccount.bankName ?? "Bank"} (${workbench?.bankAccount.maskedNumber ?? "****"})`
        : "Belum diatur seller",
    },
    {
      label: "Minimal 1 produk digital atau jasa tayang",
      done: hasCatalog,
      detail: hasCatalog
        ? `${products.published ?? 0} produk · ${workbench?.serviceStats.approved ?? 0} jasa`
        : "Belum ada listing tayang",
    },
    {
      label: "Transaksi dibayar pertama",
      done: hasPaidSale,
      detail: hasPaidSale ? `${orders.paid} pesanan dibayar` : "Belum ada penjualan",
    },
  ];
  const readyDoneCount = readinessItems.filter((item) => item.done).length;
  const readyPct = Math.round((readyDoneCount / readinessItems.length) * 100);

  const ownerRoles = workbench?.ownerMeta.roles ?? [];
  const recentAudits = workbench?.recentAudits ?? [];

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Kolom Kiri (7/12): Kesiapan Toko, Arus Kas, & Aktivitas Terbaru */}
      <div className="min-w-0 space-y-4 lg:col-span-7">
        {/* Store Readiness Checklist */}
        <DetailCard
          title="Kesiapan operasional toko"
          description="Indikator nyata kelengkapan toko setelah disetujui agar admin langsung melihat apa yang sudah siap atau belum dilengkapi seller."
          actions={
            <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-xs font-semibold tabular-nums">
              {readyDoneCount}/{readinessItems.length} ({readyPct}%)
            </span>
          }
        >
          <div className="space-y-3">
            <div
              role="progressbar"
              aria-label="Persentase kesiapan toko"
              aria-valuenow={readyPct}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-200"
                style={{ width: `${readyPct}%` }}
              />
            </div>

            <ul className="divide-y divide-border/70">
              {readinessItems.map((item) => (
                <li
                  key={item.label}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm first:pt-1 last:pb-0"
                >
                  <span className="inline-flex min-w-0 items-center gap-2">
                    {item.done ? (
                      <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
                    ) : (
                      <Circle className="size-4 shrink-0 text-muted-foreground/50" aria-hidden="true" />
                    )}
                    <span className={item.done ? "text-foreground" : "text-muted-foreground"}>
                      {item.label}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">{item.detail}</span>
                </li>
              ))}
            </ul>
          </div>
        </DetailCard>

        {/* Cashflow Snapshot */}
        <DetailCard
          title="Ringkasan arus kas toko"
          description="Rekonsiliasi saldo dari ledger penjualan, escrow tertahan, cadangan refund, dan total pencairan."
          actions={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-9 text-xs"
              onClick={() => onJumpTab("keuangan")}
            >
              Detail keuangan
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Button>
          }
        >
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="min-w-0 rounded-lg border border-border/70 bg-muted/20 p-3">
              <dt className="truncate text-[11px] font-medium text-muted-foreground">
                Total dilepas
              </dt>
              <dd className="mt-1 truncate font-display text-sm font-bold tabular-nums">
                {formatRupiah(Number(finances.released_total ?? 0))}
              </dd>
            </div>
            <div className="min-w-0 rounded-lg border border-border/70 bg-muted/20 p-3">
              <dt className="truncate text-[11px] font-medium text-muted-foreground">
                Total dicairkan
              </dt>
              <dd className="mt-1 truncate font-display text-sm font-bold tabular-nums">
                {formatRupiah(Number(finances.payout_total ?? 0))}
              </dd>
            </div>
            <div className="min-w-0 rounded-lg border border-border/70 bg-muted/20 p-3">
              <dt className="truncate text-[11px] font-medium text-muted-foreground">
                Escrow tertahan
              </dt>
              <dd className="mt-1 truncate font-display text-sm font-bold tabular-nums">
                {formatRupiah(Number(finances.held ?? 0))}
              </dd>
            </div>
            <div className="min-w-0 rounded-lg border border-border/70 bg-muted/20 p-3">
              <dt className="truncate text-[11px] font-medium text-muted-foreground">
                Total refund
              </dt>
              <dd className="mt-1 truncate font-display text-sm font-bold tabular-nums">
                {formatRupiah(Number(finances.refund_total ?? 0))}
              </dd>
            </div>
          </dl>

          <Separator className="my-3.5" />

          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div>
              <p className="text-muted-foreground">Produk digital</p>
              <p className="mt-0.5 font-semibold tabular-nums">
                {products.published ?? 0} tayang / {products.total ?? 0} total
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Jasa marketplace</p>
              <p className="mt-0.5 font-semibold tabular-nums">
                {workbench?.serviceStats.approved ?? 0} tayang /{" "}
                {workbench?.serviceStats.total ?? 0} total
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Unit terjual</p>
              <p className="mt-0.5 font-semibold tabular-nums">{products.sold ?? 0} unit</p>
            </div>
            <div>
              <p className="text-muted-foreground">Chat pembeli</p>
              <p className="mt-0.5 font-semibold tabular-nums">
                {workbench?.inquiries.total ?? 0} thread
                {(workbench?.inquiries.unreadBySeller ?? 0) > 0
                  ? ` (${workbench?.inquiries.unreadBySeller} blm dibaca)`
                  : ""}
              </p>
            </div>
          </div>
        </DetailCard>

        {/* Recent Audit Activity */}
        <DetailCard
          title="Aktivitas & jejak keputusan terbaru"
          description="Catatan audit resmi terhadap status toko, verifikasi, izin reseller, dan peringatan admin."
          actions={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-9 text-xs"
              onClick={() => onJumpTab("kelola")}
            >
              Semua audit ({workbench?.auditsCount ?? recentAudits.length})
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Button>
          }
        >
          {!workbench?.canViewAudits ? (
            <p className="text-sm text-muted-foreground">
              Riwayat audit memerlukan izin <span className="font-mono text-xs">audit_logs.view</span>{" "}
              atau <span className="font-mono text-xs">sellers.manage</span>.
            </p>
          ) : recentAudits.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Belum ada catatan audit tercatat untuk toko ini.
            </p>
          ) : (
            <ol className="divide-y divide-border/70">
              {recentAudits.map((entry) => (
                <li key={entry.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-medium text-foreground">
                      {formatAuditAction(entry.action)}
                    </p>
                    <time className="text-xs text-muted-foreground tabular-nums">
                      {formatDateTime(entry.createdAt)}
                    </time>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Oleh {entry.actorName ?? "Sistem"}
                    {entry.actorRole
                      ? ` (${ROLE_LABELS[entry.actorRole] ?? entry.actorRole})`
                      : ""}
                    {entry.reason ? ` · "${entry.reason}"` : ""}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </DetailCard>
      </div>

      {/* Kolom Kanan (5/12): Profil Toko, Akun Pemilik, & Rekening Pencairan */}
      <div className="min-w-0 space-y-4 lg:col-span-5">
        <DetailCard title="Profil & kontak toko">
          <dl className="grid gap-3.5 sm:grid-cols-2">
            <Field label="Nama toko">{store.name}</Field>
            <Field label="Slug">
              <span className="font-mono text-xs">/toko/{store.slug}</span>
            </Field>
            <div className="sm:col-span-2">
              <Field label="Deskripsi toko">{store.description || "-"}</Field>
            </div>
            <Field label="Email toko">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <Mail className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">{store.contact_email || "-"}</span>
              </span>
            </Field>
            <Field label="Telepon toko">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <Phone className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate tabular-nums">{store.contact_phone || "-"}</span>
              </span>
            </Field>
            <Field label="Diajukan">{formatDateTime(store.created_at)}</Field>
            <Field label="Ditinjau">{formatDateTime(store.reviewed_at)}</Field>
            {store.verification_note ? (
              <div className="sm:col-span-2">
                <Field label="Catatan verifikasi">{store.verification_note}</Field>
              </div>
            ) : null}
          </dl>
        </DetailCard>

        <DetailCard
          title="Akun pemilik"
          actions={
            owner.full_name || workbench?.ownerMeta.email ? (
              <Button asChild variant="ghost" size="sm" className="min-h-9 text-xs">
                <Link
                  to="/admin/pengguna"
                  search={{
                    q: workbench?.ownerMeta.email || owner.full_name || undefined,
                  }}
                >
                  <User className="size-3.5" aria-hidden="true" />
                  Buka pengguna
                </Link>
              </Button>
            ) : null
          }
        >
          <dl className="grid gap-3.5 sm:grid-cols-2">
            <Field label="Nama lengkap">{owner.full_name ?? "-"}</Field>
            <Field label="Telepon akun">
              <span className="tabular-nums">{owner.phone ?? "-"}</span>
            </Field>
            <div className="sm:col-span-2">
              <Field label="Email akun">{workbench?.ownerMeta.email ?? "-"}</Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="ID pengguna">
                <span className="inline-flex max-w-full flex-wrap items-center gap-1.5">
                  <span className="break-all font-mono text-xs">{owner.id ?? "-"}</span>
                  {owner.id ? (
                    <CopyInlineControl value={String(owner.id)} label="Salin ID pemilik" />
                  ) : null}
                </span>
              </Field>
            </div>
            {ownerRoles.length > 0 ? (
              <div className="sm:col-span-2">
                <Field label="Peran akun">
                  <span className="flex flex-wrap gap-1.5 pt-0.5">
                    {ownerRoles.map((role) => (
                      <span
                        key={role}
                        className="rounded-full border border-border bg-muted/50 px-2 py-0.5 text-xs font-medium"
                      >
                        {ROLE_LABELS[role] ?? role}
                      </span>
                    ))}
                  </span>
                </Field>
              </div>
            ) : null}
          </dl>
        </DetailCard>

        <DetailCard
          title="Rekening pencairan"
          description="Nomor rekening disamarkan otomatis untuk keamanan data sensitif seller."
          actions={
            workbench?.canViewPayouts ? (
              <Button asChild variant="ghost" size="sm" className="min-h-9 text-xs">
                <Link to="/admin/payouts">
                  <Landmark className="size-3.5" aria-hidden="true" />
                  Antrean payout
                </Link>
              </Button>
            ) : null
          }
        >
          {workbench?.bankAccount.configured ? (
            <dl className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Bank / e-wallet">{workbench.bankAccount.bankName ?? "-"}</Field>
              <Field label="No. rekening">
                <span className="font-mono text-xs tabular-nums">
                  {workbench.bankAccount.maskedNumber ?? "****"}
                </span>
              </Field>
              <div className="sm:col-span-2">
                <Field label="Atas nama">{workbench.bankAccount.holderName ?? "-"}</Field>
              </div>
              {workbench.bankAccount.updatedAt ? (
                <div className="sm:col-span-2">
                  <Field label="Terakhir diperbarui">
                    {formatDateTime(workbench.bankAccount.updatedAt)}
                  </Field>
                </div>
              ) : null}
            </dl>
          ) : (
            <div className="rounded-lg border border-dashed border-border bg-muted/20 p-3.5 text-xs text-muted-foreground">
              Seller belum mendaftarkan rekening bank pencairan. Pencairan saldo baru bisa diajukan
              setelah rekening diisi di dashboard seller.
            </div>
          )}
        </DetailCard>

        {(workbench?.inquiries.total ?? 0) > 0 ? (
          <DetailCard
            title="Interaksi chat terbaru"
            actions={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-9 text-xs"
                onClick={() => onJumpTab("ulasan")}
              >
                <MessageSquare className="size-3.5" aria-hidden="true" />
                Lihat semua
              </Button>
            }
          >
            <p className="text-xs text-muted-foreground">
              Tercatat <strong className="text-foreground">{workbench?.inquiries.total}</strong>{" "}
              percakapan pembeli, dengan{" "}
              <strong className="text-foreground">
                {workbench?.inquiries.unreadBySeller ?? 0}
              </strong>{" "}
              belum dibaca seller.
            </p>
          </DetailCard>
        ) : null}
      </div>
    </div>
  );
}
