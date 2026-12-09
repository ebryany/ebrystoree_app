import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowLeft,
  Ban,
  Check,
  ExternalLink,
  Package,
  ReceiptText,
  ShieldCheck,
  Star,
  Store,
  User,
  Wallet,
  X,
} from "lucide-react";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  EmptyRow,
  ForbiddenState,
  useCan,
} from "@/components/admin/admin-ui";
import { DetailCard, Field, StatusBadge, formatDateTime } from "@/components/admin/tx-ui";
import { SellerNotificationCenter } from "@/components/admin/seller-notification-center";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import {
  decideSellerApplication,
  getStoreForAdmin,
  getStoreResellerStatus,
  listStoreLedgerForAdmin,
  listStoreOrdersForAdmin,
  setSellerSuspended,
  setStoreReseller,
} from "@/lib/admin-seller.functions";
import { formatRupiah } from "@/lib/format";
import { toSafeUiErrorMessage } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/seller/$id")({
  head: () => ({
    meta: [
      { title: "Detail Seller | Admin Ebrystore" },
      {
        name: "description",
        content: "Rincian satu seller: profil, produk, transaksi, dan saldo.",
      },
      { property: "og:title", content: "Detail Seller | Admin Ebrystore" },
      { property: "og:description", content: "Kelola satu seller Ebrystore." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminSellerDetail,
});

const SOURCE_LABEL: Record<string, string> = {
  sale: "Penjualan",
  refund: "Refund",
  adjustment: "Penyesuaian",
  reversal: "Koreksi",
  payout: "Penarikan",
};

function KpiCard({
  label,
  value,
  sub,
}: {
  icon?: typeof Store;
  label: string;
  value: string | number;
  sub?: string;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-card px-4 py-3.5">
      <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 truncate font-display text-xl font-bold tracking-tight tabular-nums leading-tight">
        {value}
      </p>
      {sub ? <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

function ApplicationDecisionPanel({ storeId, onDone }: { storeId: string; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const decide = useServerFn(decideSellerApplication);
  const canApprove = useCan("sellers.approve");

  const mutation = useMutation({
    mutationFn: (decision: "approve" | "reject") =>
      decide({ data: { storeId, decision, reason: reason.trim() } }),
    onSuccess: (res: any, decision: "approve" | "reject") => {
      if (!res?.ok) {
        toast.error(res?.error ?? "Keputusan gagal disimpan.");
        return;
      }
      toast.success(
        decision === "approve" ? "Toko disetujui dan diaktifkan." : "Pengajuan toko ditolak.",
      );
      setReason("");
      onDone();
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Keputusan gagal disimpan.")),
  });

  if (!canApprove) {
    return (
      <p className="text-xs text-muted-foreground">
        Anda tidak punya izin menyetujui seller (butuh sellers.approve).
      </p>
    );
  }

  const tooShort = reason.trim().length < 5;

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="decision-reason">Catatan keputusan (wajib, minimal 5 karakter)</Label>
        <Textarea
          id="decision-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="Contoh: data toko lengkap dan kontak aktif."
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          className="min-h-11"
          disabled={tooShort || mutation.isPending}
          onClick={() => mutation.mutate("approve")}
        >
          <Check className="size-4" aria-hidden="true" />
          Setujui toko
        </Button>
        <Button
          variant="destructive"
          className="min-h-11"
          disabled={tooShort || mutation.isPending}
          onClick={() => mutation.mutate("reject")}
        >
          <X className="size-4" aria-hidden="true" />
          Tolak pengajuan
        </Button>
      </div>
    </div>
  );
}

function SuspendPanel({
  storeId,
  currentStatus,
  onDone,
}: {
  storeId: string;
  currentStatus: string;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const canManage = useCan("sellers.manage");
  const suspend = useServerFn(setSellerSuspended);

  const mutation = useMutation({
    mutationFn: (nextSuspend: boolean) =>
      suspend({ data: { storeId, suspend: nextSuspend, reason: reason.trim() } }),
    onSuccess: (res: any, nextSuspend: boolean) => {
      if (!res?.ok) {
        toast.error(res?.error ?? "Perubahan status gagal.");
        return;
      }
      toast.success(nextSuspend ? "Toko ditangguhkan." : "Toko diaktifkan kembali.");
      setReason("");
      onDone();
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Perubahan status gagal.")),
  });

  if (!canManage) {
    return (
      <p className="text-xs text-muted-foreground">
        Anda tidak punya izin mengubah status seller (butuh sellers.manage).
      </p>
    );
  }

  const tooShort = reason.trim().length < 5;
  const isSuspended = currentStatus === "suspended";

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="suspend-reason">Alasan (wajib, minimal 5 karakter)</Label>
        <Textarea
          id="suspend-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder={
            isSuspended
              ? "Contoh: masalah telah diselesaikan seller."
              : "Contoh: produk melanggar ketentuan platform."
          }
        />
      </div>
      <div className="flex flex-wrap gap-2">
        {currentStatus === "active" ? (
          <Button
            variant="destructive"
            className="min-h-11"
            disabled={tooShort || mutation.isPending}
            onClick={() => mutation.mutate(true)}
          >
            <Ban className="size-4" aria-hidden="true" />
            Tangguhkan toko
          </Button>
        ) : (
          <Button
            className="min-h-11"
            disabled={tooShort || mutation.isPending}
            onClick={() => mutation.mutate(false)}
          >
            <Check className="size-4" aria-hidden="true" />
            Aktifkan kembali
          </Button>
        )}
      </div>
    </div>
  );
}

function ResellerAccessPanel({ storeId, storeStatus }: { storeId: string; storeStatus: string }) {
  const qc = useQueryClient();
  const canManage = useCan("sellers.manage");
  const fetchStatus = useServerFn(getStoreResellerStatus);
  const setReseller = useServerFn(setStoreReseller);
  const [reason, setReason] = useState("");

  const statusQ = useQuery({
    queryKey: ["admin-store-reseller", storeId],
    queryFn: () => fetchStatus({ data: { storeId } }),
  });
  const status: any = statusQ.data;

  const mutation = useMutation({
    mutationFn: (enabled: boolean) =>
      setReseller({ data: { storeId, enabled, reason: reason.trim() } }),
    onSuccess: async (res: any, enabled: boolean) => {
      if (res?.forbidden) return toast.error(`Butuh izin ${res.permission}.`);
      if (!res?.ok) return toast.error(res?.error ?? "Izin reseller gagal diubah.");
      toast.success(enabled ? "Toko diizinkan menjual produk reseller." : "Izin reseller dicabut.");
      setReason("");
      await qc.invalidateQueries({ queryKey: ["admin-store-reseller", storeId] });
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Izin reseller gagal diubah.")),
  });

  if (statusQ.isPending) return <AdminLoading label="Memuat status reseller..." />;
  if (status?.forbidden) return null;
  if (statusQ.error || status?.error) {
    return (
      <AdminError
        message={
          status?.error ?? toSafeUiErrorMessage(statusQ.error, "Status reseller tidak dapat dimuat.")
        }
      />
    );
  }
  if (!status?.supported) {
    return (
      <p className="text-xs text-muted-foreground">
        Fitur reseller otomatis belum aktif di database. Hubungi admin teknis untuk mengaktifkan
        skema reseller.
      </p>
    );
  }

  const enabled = Boolean(status.enabled);
  const tooShort = reason.trim().length < 5;

  return (
    <div className="space-y-3">
      <dl className="grid gap-4 sm:grid-cols-3">
        <Field label="Status">{enabled ? "Diizinkan" : "Belum diizinkan"}</Field>
        <Field label="Sejak">{enabled ? formatDateTime(status.enabledAt) : "-"}</Field>
        <Field label="Produk reseller aktif">{status.products ?? 0}</Field>
      </dl>
      {canManage ? (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="reseller-reason">Alasan (wajib, minimal 5 karakter)</Label>
            <Textarea
              id="reseller-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder={
                enabled
                  ? "Contoh: reseller melanggar ketentuan harga."
                  : "Contoh: seller terpilih untuk program reseller."
              }
            />
          </div>
          <Button
            className="min-h-11"
            variant={enabled ? "outline" : "default"}
            disabled={tooShort || mutation.isPending || (!enabled && storeStatus !== "active")}
            onClick={() => mutation.mutate(!enabled)}
          >
            {enabled ? "Cabut izin reseller" : "Izinkan jadi reseller"}
          </Button>
          {!enabled && storeStatus !== "active" ? (
            <p className="text-xs text-muted-foreground">Toko harus aktif terlebih dahulu.</p>
          ) : null}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">
          Anda tidak punya izin mengubah akses reseller (butuh sellers.manage).
        </p>
      )}
    </div>
  );
}

function AdminSellerDetail() {
  const { id } = Route.useParams();
  const canView = useCan("sellers.view");
  const qc = useQueryClient();

  const fetchSummary = useServerFn(getStoreForAdmin);
  const fetchOrders = useServerFn(listStoreOrdersForAdmin);
  const fetchLedger = useServerFn(listStoreLedgerForAdmin);

  const summaryQ = useQuery({
    queryKey: ["admin-store", id],
    queryFn: () => fetchSummary({ data: { storeId: id } }),
    refetchOnWindowFocus: "always",
    enabled: canView,
  });
  const ordersQ = useQuery({
    queryKey: ["admin-store-orders", id],
    queryFn: () => fetchOrders({ data: { storeId: id, limit: 20 } }),
    enabled: canView,
  });
  const ledgerQ = useQuery({
    queryKey: ["admin-store-ledger", id],
    queryFn: () => fetchLedger({ data: { storeId: id, limit: 20 } }),
    enabled: canView,
  });

  useRealtimeRefresh({
    channel: `admin-store-${id}`,
    tables: ["stores", "seller_ledger", "order_items"],
    keys: [
      ["admin-store", id],
      ["admin-store-orders", id],
      ["admin-store-ledger", id],
    ],
    enabled: canView,
  });

  const invalidateAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["admin-store", id] }),
      qc.invalidateQueries({ queryKey: ["admin-stores"] }),
      qc.invalidateQueries({ queryKey: ["admin-sidebar-badges"] }),
      qc.invalidateQueries({ queryKey: ["admin-overview"] }),
    ]);
  };

  if (!canView) return <ForbiddenState permission="sellers.view" />;

  const res: any = summaryQ.data;
  if ((res as any)?.forbidden) return <ForbiddenState permission={(res as any).permission} />;
  if (summaryQ.isPending) return <AdminLoading label="Memuat detail seller…" />;
  if (summaryQ.error || res?.error) return <AdminError message={res?.error ?? undefined} />;

  const s = res?.summary;
  if (!s) return <AdminError message="Data seller tidak ditemukan." />;

  const store = s.store;
  const products = s.products ?? {};
  const orders = s.orders ?? {};
  const rating = s.rating ?? {};
  const orderItems: any[] = (ordersQ.data as any)?.items ?? [];
  const ledgerItems: any[] = (ledgerQ.data as any)?.items ?? [];

  const isPending = store.status === "pending";
  const ratingDisplay = Number(rating.total ?? 0) > 0 ? `${rating.average} / 5` : "-";
  const ratingSub = Number(rating.total ?? 0) > 0 ? `${rating.total} ulasan` : "Belum ada ulasan";

  return (
    <div className="space-y-5">
      {/* Header */}
      <AdminPageHeader
        title={store.name}
        crumbs={[
          { label: "Seller", to: "/admin/seller" },
          { label: store.name },
        ]}
        description={`/toko/${store.slug} · diajukan ${formatDateTime(store.created_at)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SellerNotificationCenter />
            {store.status === "active" ? (
              <Button asChild variant="outline" size="sm" className="min-h-11">
                <a
                  href={getPublicWebsiteHref(`/toko/${encodeURIComponent(store.slug)}`)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  Lihat toko
                </a>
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

      {/* Status strip */}
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge value={store.status} kind="raw" />
        {store.is_platform ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent/5 px-2.5 py-0.5 text-[11px] font-medium text-accent">
            <ShieldCheck className="size-3" aria-hidden="true" />
            Toko platform
          </span>
        ) : null}
      </div>

      {/* Pending application banner */}
      {isPending ? (
        <Alert className="border-warning/50 bg-warning/10">
          <Store className="size-4 text-warning-foreground dark:text-warning" />
          <AlertDescription className="text-sm">
            <span className="font-semibold">Pengajuan menunggu verifikasi.</span> Tinjau profil toko
            dan pemilik di bawah, lalu setujui atau tolak.
          </AlertDescription>
        </Alert>
      ) : null}

      {/* Suspended banner */}
      {store.status === "suspended" && store.suspended_reason ? (
        <Alert variant="destructive">
          <Ban className="size-4" />
          <AlertDescription className="text-sm">
            <span className="font-semibold">Toko ditangguhkan.</span> Alasan:{" "}
            {store.suspended_reason}
          </AlertDescription>
        </Alert>
      ) : null}

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          icon={Package}
          label="Produk"
          value={products.total ?? 0}
          sub={`${products.published ?? 0} tayang · ${products.pending ?? 0} moderasi`}
        />
        <KpiCard
          icon={ReceiptText}
          label="Pesanan"
          value={orders.total ?? 0}
          sub={`${orders.paid ?? 0} dibayar`}
        />
        <KpiCard
          icon={Wallet}
          label="Saldo tersedia"
          value={formatRupiah(Number(s.balance ?? 0))}
          sub={`Penjualan ${formatRupiah(Number(orders.gross ?? 0))}`}
        />
        <KpiCard icon={Star} label="Rating" value={ratingDisplay} sub={ratingSub} />
      </div>

      {/* Decision panel for pending stores */}
      {isPending && !store.is_platform ? (
        <DetailCard title="Keputusan verifikasi">
          <ApplicationDecisionPanel storeId={id} onDone={invalidateAll} />
        </DetailCard>
      ) : null}

      {/* Tabbed content */}
      <Tabs defaultValue="profil" className="space-y-4">
        <TabsList className="w-full justify-start">
          <TabsTrigger value="profil" className="min-h-9 gap-1.5">
            <Store className="size-3.5" aria-hidden="true" />
            Profil
          </TabsTrigger>
          <TabsTrigger value="pesanan" className="min-h-9 gap-1.5">
            <ReceiptText className="size-3.5" aria-hidden="true" />
            Pesanan
          </TabsTrigger>
          <TabsTrigger value="saldo" className="min-h-9 gap-1.5">
            <Wallet className="size-3.5" aria-hidden="true" />
            Saldo
          </TabsTrigger>
        </TabsList>

        {/* ── Tab: Profil ── */}
        <TabsContent value="profil" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <DetailCard title="Profil toko">
              <dl className="grid gap-4 sm:grid-cols-2">
                <Field label="Nama toko">{store.name}</Field>
                <Field label="Slug">/toko/{store.slug}</Field>
                <div className="sm:col-span-2">
                  <Field label="Deskripsi">{store.description || "-"}</Field>
                </div>
                <Field label="Telepon">{store.contact_phone || "-"}</Field>
                <Field label="Email">{store.contact_email || "-"}</Field>
                <Field label="Diajukan">{formatDateTime(store.created_at)}</Field>
                <Field label="Ditinjau">{formatDateTime(store.reviewed_at)}</Field>
                {store.verification_note ? (
                  <div className="sm:col-span-2">
                    <Field label="Catatan verifikasi">{store.verification_note}</Field>
                  </div>
                ) : null}
              </dl>
            </DetailCard>

            <div className="space-y-4">
              <DetailCard title="Pemilik">
                <dl className="grid gap-4 sm:grid-cols-2">
                  <Field label="Nama lengkap">{s.owner?.full_name ?? "-"}</Field>
                  <Field label="Telepon">{s.owner?.phone ?? "-"}</Field>
                  <div className="sm:col-span-2">
                    <Field label="ID pengguna">
                      <span className="font-mono text-xs">{s.owner?.id ?? "-"}</span>
                    </Field>
                  </div>
                </dl>
              </DetailCard>

              <DetailCard title="Statistik produk">
                <dl className="grid grid-cols-2 gap-4">
                  <Field label="Total produk">{products.total ?? 0}</Field>
                  <Field label="Tayang">{products.published ?? 0}</Field>
                  <Field label="Menunggu moderasi">{products.pending ?? 0}</Field>
                  <Field label="Ditolak">{products.rejected ?? 0}</Field>
                  <div className="col-span-2">
                    <Separator />
                  </div>
                  <Field label="Total terjual">{products.sold ?? 0}</Field>
                  <Field label="Nilai penjualan">{formatRupiah(Number(orders.gross ?? 0))}</Field>
                </dl>
              </DetailCard>
            </div>
          </div>

          {/* Suspend / reactivate control */}
          {!store.is_platform && !isPending ? (
            <DetailCard
              title="Reseller otomatis"
              description="Toko yang diizinkan bisa menambahkan produk dari katalog reseller. Kode dikirim otomatis, modal reseller ditahan platform, dan seller menerima selisihnya."
            >
              <ResellerAccessPanel storeId={id} storeStatus={store.status} />
            </DetailCard>
          ) : null}

          {!store.is_platform && (store.status === "active" || store.status === "suspended") ? (
            <DetailCard
              title="Kontrol status toko"
              description="Menangguhkan toko menghentikan tampilnya toko di marketplace, tanpa menghapus data atau pesanan yang sudah ada."
            >
              <SuspendPanel storeId={id} currentStatus={store.status} onDone={invalidateAll} />
            </DetailCard>
          ) : null}
        </TabsContent>

        {/* ── Tab: Pesanan ── */}
        <TabsContent value="pesanan" className="space-y-4">
          <DetailCard title="Pesanan terbaru" description="20 pesanan terakhir dari toko ini.">
            {ordersQ.isPending ? (
              <AdminLoading label="Memuat pesanan…" />
            ) : ordersQ.error || (ordersQ.data as any)?.error ? (
              <AdminError
                message={
                  (ordersQ.data as any)?.error ??
                  toSafeUiErrorMessage(ordersQ.error, "Daftar pesanan toko gagal dimuat.")
                }
              />
            ) : orderItems.length === 0 ? (
              <EmptyRow message="Belum ada pesanan untuk toko ini." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Produk</TableHead>
                    <TableHead>No. Order</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Tanggal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orderItems.map((o: any) => (
                    <TableRow key={o.item_id}>
                      <TableCell className="max-w-[200px] truncate font-medium">
                        {o.item_name}
                      </TableCell>
                      <TableCell>
                        {o.order_id ? (
                          <Link
                            to="/admin/orders/$id"
                            params={{ id: o.order_id }}
                            className="font-mono text-xs text-primary hover:underline"
                          >
                            {o.order_number}
                          </Link>
                        ) : (
                          <span className="font-mono text-xs text-muted-foreground">
                            {o.order_number}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <StatusBadge value={o.order_status} kind="order" />
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatRupiah(Number(o.total))}
                      </TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground">
                        {formatDateTime(o.created_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </DetailCard>
        </TabsContent>

        {/* ── Tab: Saldo ── */}
        <TabsContent value="saldo" className="space-y-4">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-card px-4 py-3">
              <dt className="text-xs text-muted-foreground">Dana menunggu penerimaan pembeli</dt>
              <dd className="mt-0.5 font-display text-lg font-bold tabular-nums">
                {formatRupiah(Number(s.finances?.held_receipt ?? s.finances?.held ?? 0))}
              </dd>
            </div>
            <div className="rounded-xl border border-border bg-card px-4 py-3">
              <dt className="text-xs text-muted-foreground">Cadangan refund tertahan</dt>
              <dd className="mt-0.5 font-display text-lg font-bold tabular-nums">
                {formatRupiah(Number(s.finances?.refund_reserved ?? s.finances?.reserved ?? 0))}
              </dd>
            </div>
          </dl>

          <DetailCard title="Riwayat mutasi saldo" description="20 mutasi terakhir.">
            {ledgerQ.isPending ? (
              <AdminLoading label="Memuat riwayat…" />
            ) : ledgerQ.error || (ledgerQ.data as any)?.error ? (
              <AdminError
                message={
                  (ledgerQ.data as any)?.error ??
                  toSafeUiErrorMessage(ledgerQ.error, "Riwayat mutasi saldo gagal dimuat.")
                }
              />
            ) : ledgerItems.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                Belum ada mutasi saldo.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Jenis</TableHead>
                    <TableHead>Catatan</TableHead>
                    <TableHead className="text-right">Jumlah</TableHead>
                    <TableHead className="text-right">Tanggal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ledgerItems.map((l: any) => {
                    const credit = l.direction === "credit";
                    return (
                      <TableRow key={l.id}>
                        <TableCell className="font-medium">
                          {SOURCE_LABEL[l.source_type] ?? l.source_type}
                        </TableCell>
                        <TableCell className="max-w-[240px] truncate text-muted-foreground">
                          {l.note || "-"}
                        </TableCell>
                        <TableCell
                          className={`text-right font-mono font-semibold tabular-nums ${
                            credit ? "text-success" : "text-destructive"
                          }`}
                        >
                          {credit ? "+" : "-"}
                          {formatRupiah(Number(l.amount))}
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                          {formatDateTime(l.created_at)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </DetailCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}
