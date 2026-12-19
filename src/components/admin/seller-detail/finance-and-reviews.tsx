import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Landmark, MessageSquare, ShieldCheck, Star } from "@/components/icons/lucide-compat";

import {
  AdminError,
  AdminLoading,
  AdminTableEmptyRow,
  EmptyRow,
  SearchField,
  StatusTabs,
} from "@/components/admin/admin-ui";
import { DetailCard, StatusBadge, formatDateTime } from "@/components/admin/tx-ui";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  StoreReviewDTO,
  StoreWithdrawalDTO,
  StoreWorkbenchDTO,
} from "@/lib/admin-seller.functions";
import { formatRupiah } from "@/lib/format";
import { ResponsiveTableWrap, SOURCE_LABEL } from "./shared";

export function SellerFinanceTab({
  summary,
  ledgerPending,
  ledgerError,
  ledgerItems,
  financeOpsPending,
  withdrawals,
  canViewPayouts,
}: {
  summary: any;
  ledgerPending: boolean;
  ledgerError: string | null;
  ledgerItems: any[];
  financeOpsPending: boolean;
  withdrawals: StoreWithdrawalDTO[];
  canViewPayouts: boolean;
}) {
  const [sourceFilter, setSourceFilter] = useState("all");
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();

  const finances = summary.finances ?? {};
  const available = Number(finances.available ?? summary.balance ?? 0);
  const heldDigital = Number(finances.held_digital ?? 0);
  const heldService = Number(finances.held_service ?? 0);
  const reserved = Number(finances.reserved ?? finances.refund_reserved ?? 0);
  const releasedTotal = Number(finances.released_total ?? 0);
  const payoutTotal = Number(finances.payout_total ?? 0);

  const filteredLedger = useMemo(() => {
    return ledgerItems.filter((l: any) => {
      if (sourceFilter !== "all" && l.source_type !== sourceFilter) return false;
      if (!q) return true;
      return (
        String(l.note ?? "")
          .toLowerCase()
          .includes(q) ||
        String(l.reference ?? "")
          .toLowerCase()
          .includes(q) ||
        String(SOURCE_LABEL[l.source_type] ?? l.source_type)
          .toLowerCase()
          .includes(q)
      );
    });
  }, [ledgerItems, sourceFilter, q]);

  return (
    <div className="space-y-4">
      {/* 6-metric full financial breakdown */}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="min-w-0 rounded-xl border border-border bg-card px-3.5 py-3">
          <dt className="truncate text-[11px] font-medium text-muted-foreground">Saldo tersedia</dt>
          <dd className="mt-1 truncate font-display text-base font-bold text-primary tabular-nums">
            {formatRupiah(available)}
          </dd>
        </div>
        <div className="min-w-0 rounded-xl border border-border bg-card px-3.5 py-3">
          <dt className="truncate text-[11px] font-medium text-muted-foreground">Rekber produk</dt>
          <dd className="mt-1 truncate font-display text-base font-bold tabular-nums">
            {formatRupiah(heldDigital)}
          </dd>
        </div>
        <div className="min-w-0 rounded-xl border border-border bg-card px-3.5 py-3">
          <dt className="truncate text-[11px] font-medium text-muted-foreground">Rekber jasa</dt>
          <dd className="mt-1 truncate font-display text-base font-bold tabular-nums">
            {formatRupiah(heldService)}
          </dd>
        </div>
        <div className="min-w-0 rounded-xl border border-border bg-card px-3.5 py-3">
          <dt className="truncate text-[11px] font-medium text-muted-foreground">
            Cadangan refund
          </dt>
          <dd className="mt-1 truncate font-display text-base font-bold tabular-nums">
            {formatRupiah(reserved)}
          </dd>
        </div>
        <div className="min-w-0 rounded-xl border border-border bg-card px-3.5 py-3">
          <dt className="truncate text-[11px] font-medium text-muted-foreground">Total dilepas</dt>
          <dd className="mt-1 truncate font-display text-base font-bold text-success tabular-nums">
            {formatRupiah(releasedTotal)}
          </dd>
        </div>
        <div className="min-w-0 rounded-xl border border-border bg-card px-3.5 py-3">
          <dt className="truncate text-[11px] font-medium text-muted-foreground">
            Total dicairkan
          </dt>
          <dd className="mt-1 truncate font-display text-base font-bold tabular-nums">
            {formatRupiah(payoutTotal)}
          </dd>
        </div>
      </dl>

      {/* Withdrawals history (RBAC-gated by payouts.view) */}
      <DetailCard
        title="Riwayat penarikan dana (payout)"
        description="Daftar pengajuan dan pencairan dana milik toko ini. Nomor rekening disamarkan otomatis."
        actions={
          canViewPayouts ? (
            <Button asChild variant="outline" size="sm" className="min-h-9">
              <Link to="/admin/payouts">
                <Landmark className="size-3.5" aria-hidden="true" />
                Semua payout
              </Link>
            </Button>
          ) : null
        }
      >
        {!canViewPayouts ? (
          <p className="text-sm text-muted-foreground">
            Riwayat penarikan dana hanya tersedia untuk staf dengan izin{" "}
            <span className="font-mono text-xs">payouts.view</span>.
          </p>
        ) : financeOpsPending ? (
          <AdminLoading label="Memuat riwayat penarikan..." />
        ) : withdrawals.length === 0 ? (
          <EmptyRow message="Belum ada pengajuan penarikan dana dari toko ini." />
        ) : (
          <ResponsiveTableWrap label="Tabel riwayat penarikan dana toko">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>No. Penarikan</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Tujuan rekening</TableHead>
                  <TableHead className="text-right">Bruto</TableHead>
                  <TableHead className="text-right">Neto diterima</TableHead>
                  <TableHead className="text-right">Tanggal</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {withdrawals.map((w) => (
                  <TableRow key={w.id}>
                    <TableCell>
                      <Link
                        to="/admin/payouts/$id"
                        params={{ id: w.id }}
                        className="font-mono text-xs text-primary hover:underline"
                      >
                        {w.withdrawalNumber}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <StatusBadge value={w.status} kind="raw" />
                    </TableCell>
                    <TableCell className="text-xs">
                      <span className="font-medium text-foreground">{w.bankName}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {w.bankAccountHolder} ·{" "}
                        <span className="font-mono tabular-nums">{w.maskedAccount ?? "****"}</span>
                      </span>
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                      {formatRupiah(w.grossAmount)}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatRupiah(w.netAmount)}
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                      {formatDateTime(w.createdAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ResponsiveTableWrap>
        )}
      </DetailCard>

      {/* Seller Ledger */}
      <DetailCard
        title="Riwayat mutasi saldo (ledger)"
        description="Hingga 50 mutasi terakhir di buku besar saldo seller."
      >
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <StatusTabs
            label="Filter jenis mutasi saldo"
            value={sourceFilter}
            onChange={setSourceFilter}
            options={[
              { value: "all", label: "Semua", count: ledgerItems.length },
              { value: "sale", label: "Penjualan" },
              { value: "payout", label: "Penarikan" },
              { value: "refund", label: "Refund" },
              { value: "adjustment", label: "Penyesuaian" },
            ]}
          />
          <SearchField
            id="seller-ledger-search"
            value={search}
            onChange={setSearch}
            placeholder="Cari catatan atau referensi..."
            label="Cari mutasi saldo"
            className="w-full sm:w-64"
          />
        </div>

        {ledgerPending ? (
          <AdminLoading label="Memuat riwayat mutasi..." />
        ) : ledgerError ? (
          <AdminError message={ledgerError} />
        ) : ledgerItems.length === 0 ? (
          <EmptyRow message="Belum ada mutasi saldo tercatat untuk toko ini." />
        ) : (
          <ResponsiveTableWrap label="Tabel riwayat mutasi saldo seller">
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
                {filteredLedger.length === 0 ? (
                  <AdminTableEmptyRow
                    colSpan={4}
                    message="Tidak ada mutasi saldo yang cocok dengan filter."
                  />
                ) : (
                  filteredLedger.map((l: any) => {
                    const credit = l.direction === "credit";
                    return (
                      <TableRow key={l.id}>
                        <TableCell className="font-medium">
                          {SOURCE_LABEL[l.source_type] ?? l.source_type}
                        </TableCell>
                        <TableCell className="max-w-[260px] truncate text-muted-foreground">
                          {l.note || l.reference || "-"}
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
                  })
                )}
              </TableBody>
            </Table>
          </ResponsiveTableWrap>
        )}
      </DetailCard>
    </div>
  );
}

export function SellerReviewsTab({
  isPending,
  error,
  reviews,
  workbench,
}: {
  isPending: boolean;
  error: string | null;
  reviews: StoreReviewDTO[];
  workbench: StoreWorkbenchDTO | null;
}) {
  const [kindFilter, setKindFilter] = useState("all");

  const productCount = useMemo(
    () => reviews.filter((r) => r.kind === "product").length,
    [reviews],
  );
  const serviceCount = useMemo(
    () => reviews.filter((r) => r.kind === "service").length,
    [reviews],
  );
  const filteredReviews = useMemo(() => {
    if (kindFilter === "all") return reviews;
    return reviews.filter((r) => r.kind === kindFilter);
  }, [reviews, kindFilter]);

  const inquiries = workbench?.inquiries ?? { total: 0, unreadBySeller: 0, recent: [] };

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Left 8 cols: Combined product + service reviews */}
      <div className="min-w-0 space-y-4 lg:col-span-8">
        <DetailCard
          title="Ulasan pembeli (produk & jasa)"
          description="Gabungan ulasan produk digital dan jasa marketplace milik toko ini."
        >
          <div className="mb-4">
            <StatusTabs
              label="Filter jenis ulasan"
              value={kindFilter}
              onChange={setKindFilter}
              options={[
                { value: "all", label: "Semua", count: reviews.length },
                { value: "product", label: "Produk", count: productCount },
                { value: "service", label: "Jasa", count: serviceCount },
              ]}
            />
          </div>

          {isPending ? (
            <AdminLoading label="Memuat ulasan toko..." />
          ) : error ? (
            <AdminError message={error} />
          ) : filteredReviews.length === 0 ? (
            <EmptyRow message="Belum ada ulasan pembeli untuk toko ini." />
          ) : (
            <ul className="divide-y divide-border/70">
              {filteredReviews.map((rev) => (
                <li key={rev.id} className="space-y-1.5 py-3.5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 px-2 py-0.5 text-xs font-semibold tabular-nums">
                        <Star
                          className="size-3 fill-warning text-warning-foreground dark:text-warning"
                          aria-hidden="true"
                        />
                        {rev.rating} / 5
                      </span>
                      <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {rev.kind === "product" ? "Produk" : "Jasa"}
                      </span>
                      {rev.isVerified ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success">
                          <ShieldCheck className="size-3" aria-hidden="true" />
                          Terverifikasi
                        </span>
                      ) : null}
                      {!rev.isVisible ? (
                        <span className="rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">
                          Disembunyikan
                        </span>
                      ) : null}
                    </div>
                    <time className="text-xs text-muted-foreground tabular-nums">
                      {formatDateTime(rev.createdAt)}
                    </time>
                  </div>

                  <p className="text-xs font-medium text-foreground">
                    {rev.targetName}
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      · oleh {rev.reviewerName}
                    </span>
                  </p>
                  {rev.title ? <p className="text-sm font-semibold">{rev.title}</p> : null}
                  {rev.body ? (
                    <p className="text-sm leading-relaxed text-muted-foreground">{rev.body}</p>
                  ) : null}

                  {rev.orderId ? (
                    <div className="pt-0.5">
                      <Link
                        to="/admin/orders/$id"
                        params={{ id: rev.orderId }}
                        className="text-xs font-medium text-primary hover:underline"
                      >
                        Lihat detail pesanan
                      </Link>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </DetailCard>
      </div>

      {/* Right 4 cols: Customer inquiries / store chat summary */}
      <div className="min-w-0 space-y-4 lg:col-span-4">
        <DetailCard
          title="Chat & pertanyaan pembeli"
          description="Ringkasan percakapan pembeli yang ditujukan ke toko ini."
          actions={
            <Button asChild variant="outline" size="sm" className="min-h-9">
              <Link to="/admin/chat">
                <MessageSquare className="size-3.5" aria-hidden="true" />
                Buka chat
              </Link>
            </Button>
          }
        >
          <dl className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
              <dt className="text-[11px] text-muted-foreground">Total thread</dt>
              <dd className="mt-0.5 font-display text-lg font-bold tabular-nums">
                {inquiries.total}
              </dd>
            </div>
            <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
              <dt className="text-[11px] text-muted-foreground">Belum dibaca seller</dt>
              <dd
                className={`mt-0.5 font-display text-lg font-bold tabular-nums ${
                  inquiries.unreadBySeller > 0
                    ? "text-warning-foreground dark:text-warning"
                    : "text-foreground"
                }`}
              >
                {inquiries.unreadBySeller}
              </dd>
            </div>
          </dl>

          <div className="mt-4">
            {inquiries.recent.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Belum ada percakapan pembeli pada toko ini.
              </p>
            ) : (
              <ul className="divide-y divide-border/70">
                {inquiries.recent.map((q) => (
                  <li key={q.id} className="py-2.5 first:pt-0 last:pb-0">
                    <p className="truncate text-xs font-medium text-foreground">
                      {q.subject || "Pertanyaan pembeli"}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Status: {q.status}
                      {q.lastMessageAt ? ` · ${formatDateTime(q.lastMessageAt)}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DetailCard>
      </div>
    </div>
  );
}
