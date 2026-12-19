import { useDeferredValue, useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, ChevronLeft, ChevronRight, Search, Store, X } from "@/components/icons/lucide-compat";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  EmptyRow,
  ForbiddenState,
  useCan,
} from "@/components/admin/admin-ui";
import { SellerNotificationCenter } from "@/components/admin/seller-notification-center";
import { StatusBadge, formatDateTime } from "@/components/admin/tx-ui";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  decideSellerApplication,
  listStoresForAdmin,
  type AdminStoreCounts,
} from "@/lib/admin-seller.functions";
import { formatRupiah } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/admin/seller/")({
  validateSearch: (search: Record<string, unknown>): { q?: string } =>
    typeof search.q === "string" && search.q.trim() ? { q: search.q } : {},
  head: () => ({
    meta: [
      { title: "Seller | Admin Ebrystore" },
      { name: "description", content: "Antrean verifikasi dan daftar seller Ebrystore." },
      { property: "og:title", content: "Seller | Admin Ebrystore" },
      { property: "og:description", content: "Kelola pengajuan dan status seller Ebrystore." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminSellerQueue,
});

const FILTERS = [
  { key: "pending", label: "Menunggu verifikasi" },
  { key: "active", label: "Aktif" },
  { key: "suspended", label: "Ditangguhkan" },
  { key: "rejected", label: "Ditolak" },
  { key: "all", label: "Semua" },
];

function DecisionPanel({ store, onDone }: { store: any; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const decide = useServerFn(decideSellerApplication);
  const canApprove = useCan("sellers.approve");

  const mutation = useMutation({
    mutationFn: (decision: "approve" | "reject") =>
      decide({ data: { storeId: store.id, decision, reason: reason.trim() } }),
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
    onError: () => toast.error("Keputusan gagal disimpan."),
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
    <div className="space-y-2.5">
      <div className="space-y-1.5">
        <Label htmlFor={`reason-${store.id}`}>Alasan (wajib, minimal 5 karakter)</Label>
        <Textarea
          id={`reason-${store.id}`}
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
          Tolak
        </Button>
      </div>
    </div>
  );
}

const PAGE_SIZE = 20;

function AdminSellerQueue() {
  const canView = useCan("sellers.view");
  const qc = useQueryClient();
  const routeSearch = Route.useSearch();
  const [status, setStatus] = useState(routeSearch.q ? "all" : "pending");
  const [search, setSearch] = useState(routeSearch.q ?? "");
  const deferredSearch = useDeferredValue(search);
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    if (!routeSearch.q) return;
    setSearch(routeSearch.q);
    setStatus("all");
    setPage(1);
  }, [routeSearch.q]);

  const fetchStores = useServerFn(listStoresForAdmin);
  const { data, isPending, error } = useQuery({
    queryKey: ["admin-stores", status, deferredSearch],
    queryFn: () => fetchStores({ data: { status, search: deferredSearch } }),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: "always",
    enabled: canView,
  });

  useRealtimeRefresh({
    channel: "admin-stores",
    tables: ["stores"],
    keys: [["admin-stores"]],
    enabled: canView,
  });

  if (!canView) return <ForbiddenState permission="sellers.view" />;
  if ((data as any)?.forbidden) return <ForbiddenState permission={(data as any).permission} />;

  const items: any[] = (data as any)?.items ?? [];
  const counts: AdminStoreCounts = (data as any)?.counts ?? {
    all: items.length,
    pending: status === "pending" ? items.length : 0,
    active: 0,
    suspended: 0,
    rejected: 0,
  };
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleItems = items.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const refresh = async () => {
    setOpenId(null);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["admin-stores"] }),
      qc.invalidateQueries({ queryKey: ["admin-sidebar-badges"] }),
      qc.invalidateQueries({ queryKey: ["admin-overview"] }),
    ]);
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Seller"
        crumb="Seller"
        description="Antrean pengajuan toko dan status seluruh seller."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {counts.pending > 0 ? (
              <span className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-warning/50 bg-warning/10 px-3 text-xs font-semibold text-warning-foreground dark:text-warning">
                <span className="size-2 rounded-full bg-warning" aria-hidden="true" />
                {counts.pending} menunggu verifikasi
              </span>
            ) : null}
            <SellerNotificationCenter />
          </div>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => {
            const count = counts[f.key as keyof AdminStoreCounts] ?? 0;
            const active = status === f.key;
            return (
              <Button
                key={f.key}
                size="sm"
                variant={active ? "default" : "outline"}
                className="min-h-11 gap-1.5"
                onClick={() => {
                  setStatus(f.key);
                  setPage(1);
                  setOpenId(null);
                }}
              >
                <span>{f.label}</span>
                <span
                  className={
                    active
                      ? "rounded-full bg-primary-foreground/20 px-1.5 py-0.5 text-[11px] font-bold tabular-nums"
                      : "rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground"
                  }
                >
                  {count}
                </span>
              </Button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari nama atau slug toko…"
            aria-label="Cari seller"
            autoComplete="off"
            className="min-h-11 bg-card pl-9"
          />
        </div>
      </div>

      {isPending ? (
        <AdminLoading label="Memuat seller…" />
      ) : error || (data as any)?.error ? (
        <AdminError message={(data as any)?.error ?? undefined} />
      ) : items.length === 0 ? (
        <EmptyRow
          message={
            deferredSearch
              ? `Tidak ada seller yang cocok dengan "${deferredSearch}".`
              : status === "pending"
                ? "Tidak ada pengajuan seller yang menunggu verifikasi."
                : "Tidak ada seller pada filter ini."
          }
        />
      ) : (
        <div className="space-y-4">
          {/* Mobile cards */}
          <div className="overflow-hidden rounded-xl border border-border bg-card md:hidden">
            <ul className="divide-y divide-border">
              {visibleItems.map((s: any) => (
                <li key={s.id} className="px-4 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Store className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <Link
                          to="/admin/seller/$id"
                          params={{ id: s.id }}
                          className="truncate font-semibold text-foreground underline-offset-4 hover:underline"
                        >
                          {s.name}
                        </Link>
                        <StatusBadge value={s.status} kind="raw" />
                      </div>
                      <p className="mt-1 truncate text-xs text-muted-foreground">/toko/{s.slug}</p>
                      <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                        {s.owner_name ?? "-"} · {s.product_total} produk ·{" "}
                        <span className="font-semibold text-foreground">
                          {formatRupiah(Number(s.balance))}
                        </span>
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <Button asChild variant="outline" size="sm" className="min-h-11 flex-1">
                      <Link to="/admin/seller/$id" params={{ id: s.id }}>
                        Lihat detail
                      </Link>
                    </Button>
                    {s.status === "pending" ? (
                      <Button
                        size="sm"
                        className="min-h-11 flex-1"
                        onClick={() => setOpenId(openId === s.id ? null : s.id)}
                      >
                        {openId === s.id ? "Tutup" : "Tinjau"}
                      </Button>
                    ) : null}
                  </div>
                  {openId === s.id ? (
                    <div className="mt-3 rounded-lg border border-border bg-background p-3.5">
                      <DecisionPanel store={s} onDone={refresh} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>

          {/* Desktop High-Density Table */}
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Toko</TableHead>
                  <TableHead>Pemilik</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Produk</TableHead>
                  <TableHead className="text-right">Saldo Tersedia</TableHead>
                  <TableHead className="text-right">Diajukan</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleItems.map((s: any) => (
                  <TableRow key={s.id}>
                    <TableCell className="py-2.5 align-top">
                      <div className="flex items-center gap-2">
                        <Link
                          to="/admin/seller/$id"
                          params={{ id: s.id }}
                          className="font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline"
                        >
                          {s.name}
                        </Link>
                        {s.is_platform ? (
                          <span className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
                            Platform
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        /toko/{s.slug}
                      </p>
                      {openId === s.id ? (
                        <div className="mt-3 max-w-md rounded-lg border border-border bg-background p-3">
                          <DecisionPanel store={s} onDone={refresh} />
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="py-2.5 align-top text-xs">
                      {s.owner_name ?? "-"}
                    </TableCell>
                    <TableCell className="py-2.5 align-top">
                      <StatusBadge value={s.status} kind="raw" />
                    </TableCell>
                    <TableCell className="py-2.5 align-top text-right text-xs tabular-nums">
                      {s.product_total}{" "}
                      <span className="text-muted-foreground">({s.product_published} tayang)</span>
                    </TableCell>
                    <TableCell className="py-2.5 align-top text-right font-mono text-xs font-semibold tabular-nums">
                      {formatRupiah(Number(s.balance))}
                    </TableCell>
                    <TableCell className="py-2.5 align-top text-right text-xs text-muted-foreground tabular-nums">
                      {formatDateTime(s.created_at)}
                    </TableCell>
                    <TableCell className="py-2.5 align-top text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button asChild variant="outline" size="sm" className="min-h-9">
                          <Link to="/admin/seller/$id" params={{ id: s.id }}>
                            Detail
                          </Link>
                        </Button>
                        {s.status === "pending" ? (
                          <Button
                            size="sm"
                            className="min-h-9"
                            onClick={() => setOpenId(openId === s.id ? null : s.id)}
                          >
                            {openId === s.id ? "Tutup" : "Tinjau"}
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {totalPages > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
              <p className="tabular-nums">
                Menampilkan {(safePage - 1) * PAGE_SIZE + 1}-
                {Math.min(safePage * PAGE_SIZE, items.length)} dari {items.length} seller
              </p>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                  Sebelumnya
                </Button>
                <span className="px-2 font-medium tabular-nums text-foreground">
                  {safePage} / {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Berikutnya
                  <ChevronRight className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
