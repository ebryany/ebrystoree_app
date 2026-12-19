import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Check,
  ExternalLink,
  FileText,
  RefreshCw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from "@/components/icons/lucide-compat";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  EmptyRow,
  ForbiddenState,
  SearchField,
  StatStrip,
  StatusTabs,
  useCan,
} from "@/components/admin/admin-ui";
import { StatusBadge, formatDateTime } from "@/components/admin/tx-ui";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { formatRupiah } from "@/lib/format";
import {
  getManualTopupProofUrl,
  listManualTopups,
  reviewManualTopup,
} from "@/lib/topup-manual.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/topups")({
  head: () => ({ meta: [{ title: "Top Up Saldo | Admin Ebrystore" }] }),
  component: AdminTopups,
});

type Filter = "review" | "no_proof" | "paid" | "closed" | "all";

function bucket(t: any): Exclude<Filter, "all"> {
  if (t.status === "waiting_payment") return t.proof_submitted_at ? "review" : "no_proof";
  if (t.status === "paid") return "paid";
  return "closed";
}

function AdminTopups() {
  const canView = useCan("payments.view");
  const canVerify = useCan("payments.verify");
  const canReject = useCan("payments.reject");
  const qc = useQueryClient();
  const fetchList = useServerFn(listManualTopups);
  const fetchProofUrl = useServerFn(getManualTopupProofUrl);
  const review = useServerFn(reviewManualTopup);
  const [filter, setFilter] = useState<Filter>("review");
  const [search, setSearch] = useState("");
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [confirmApprove, setConfirmApprove] = useState<any | null>(null);
  const [proofViewer, setProofViewer] = useState<{
    topup: any;
    url: string | null;
    loading: boolean;
    error: string | null;
  } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  const openProof = async (topup: any) => {
    setZoom(1);
    setRotation(0);
    setProofViewer({ topup, url: null, loading: true, error: null });
    try {
      const res: any = await fetchProofUrl({ data: { topupId: topup.id } });
      if (res?.forbidden) {
        setProofViewer({ topup, url: null, loading: false, error: `Butuh izin ${res.permission}.` });
        return;
      }
      if (!res?.ok || !res.url) {
        setProofViewer({
          topup,
          url: null,
          loading: false,
          error: res?.error ?? "Gagal membuka bukti transfer.",
        });
        return;
      }
      setProofViewer({ topup, url: res.url, loading: false, error: null });
    } catch {
      setProofViewer({ topup, url: null, loading: false, error: "Gagal membuka bukti transfer." });
    }
  };

  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: ["admin-manual-topups"],
    queryFn: () => fetchList(),
    enabled: canView,
    refetchInterval: 60_000,
  });
  useRealtimeRefresh({
    channel: "admin-topups",
    tables: ["credit_topups"],
    keys: [["admin-manual-topups"]],
    enabled: canView,
  });

  const mutation = useMutation({
    mutationFn: (input: { topupId: string; decision: "approve" | "reject"; reason?: string }) =>
      review({ data: input }),
    onSuccess: (res: any, input) => {
      if (res?.forbidden) return toast.error(`Butuh izin ${res.permission}.`);
      if (!res?.ok) return toast.error(res?.error ?? "Gagal memproses.");
      toast.success(input.decision === "approve" ? "Saldo dikreditkan." : "Isi saldo ditolak.");
      setRejecting(null);
      setConfirmApprove(null);
      if (proofViewer?.topup?.id === input.topupId) setProofViewer(null);
      void qc.invalidateQueries({ queryKey: ["admin-manual-topups"] });
    },
    onError: () => toast.error("Gagal memproses. Coba lagi."),
  });

  const all = useMemo<any[]>(() => (data as any)?.items ?? [], [data]);
  const counts = useMemo(() => {
    const c = { review: 0, no_proof: 0, paid: 0, closed: 0 };
    for (const t of all) c[bucket(t)]++;
    return c;
  }, [all]);
  const reviewTotal = useMemo(
    () => all.filter((t) => bucket(t) === "review").reduce((s, t) => s + Number(t.amount), 0),
    [all],
  );

  if (!canView) return <ForbiddenState permission="payments.view" />;
  if (isPending) return <AdminLoading />;
  if ((data as any)?.forbidden) return <ForbiddenState permission={(data as any).permission} />;
  if (error) return <AdminError />;

  const q = search.trim().toLowerCase();
  const items = all.filter(
    (t) =>
      (filter === "all" || bucket(t) === filter) &&
      (!q ||
        String(t.topup_number).toLowerCase().includes(q) ||
        String(t.proof_sender_name ?? "")
          .toLowerCase()
          .includes(q)),
  );

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Top Up Saldo"
        crumb="Top up saldo"
        description="Verifikasi isi saldo lewat transfer bank atau e-wallet manual."
        actions={
          <Button
            variant="outline"
            size="sm"
            className="min-h-11"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            <RefreshCw
              className={cn("size-4", isFetching && "animate-spin motion-reduce:animate-none")}
              aria-hidden="true"
            />
            <span className="sr-only sm:not-sr-only">Muat ulang</span>
          </Button>
        }
      />

      <StatStrip
        items={[
          {
            label: "Perlu ditinjau",
            value: counts.review,
            tone: counts.review ? "warning" : "neutral",
            hint: counts.review ? formatRupiah(reviewTotal) : undefined,
          },
          { label: "Menunggu bukti", value: counts.no_proof },
          { label: "Berhasil", value: counts.paid, tone: "success" },
          { label: "Ditolak / kedaluwarsa", value: counts.closed },
        ]}
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <StatusTabs
          label="Filter top up"
          value={filter}
          onChange={(v) => setFilter(v as Filter)}
          options={[
            { value: "review", label: "Perlu ditinjau", count: counts.review },
            { value: "no_proof", label: "Menunggu bukti", count: counts.no_proof },
            { value: "paid", label: "Berhasil" },
            { value: "closed", label: "Ditolak" },
            { value: "all", label: "Semua" },
          ]}
        />
        <SearchField
          id="topup-search"
          label="Cari top up"
          value={search}
          onChange={setSearch}
          placeholder="Nomor atau nama pengirim"
          className="lg:w-72"
        />
      </div>

      {items.length === 0 ? (
        <EmptyRow
          message={
            filter === "review" && !q
              ? "Tidak ada bukti transfer yang menunggu ditinjau."
              : "Tidak ada top up pada filter ini."
          }
        />
      ) : (
        <>
          {/* Mobile Cards */}
          <ul className="space-y-2 md:hidden" aria-label="Daftar top up">
            {items.map((t) => {
              const kind = bucket(t);
              const busy = mutation.isPending && mutation.variables?.topupId === t.id;
              const isRejecting = rejecting === t.id;
              const method = t.method_snapshot ?? {};
              return (
                <li
                  key={t.id}
                  className={cn(
                    "rounded-xl border bg-card p-4",
                    kind === "review" ? "border-warning/50" : "border-border",
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-all font-mono text-xs font-semibold">{t.topup_number}</p>
                      <p className="mt-0.5 font-display text-lg font-bold tabular-nums">
                        {formatRupiah(Number(t.amount))}
                      </p>
                    </div>
                    <StatusBadge
                      value={t.status}
                      kind="raw"
                      label={kind === "review" ? "Perlu ditinjau" : undefined}
                    />
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <dt className="text-muted-foreground">Tujuan</dt>
                      <dd className="truncate font-medium">{method.name ?? "-"}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Pengirim</dt>
                      <dd className="truncate font-medium">
                        {t.proof_sender_name ?? "Belum kirim bukti"}
                      </dd>
                    </div>
                  </dl>

                  {t.review_note ? (
                    <p className="mt-2.5 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                      Catatan: {t.review_note}
                    </p>
                  ) : null}

                  <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
                    {t.has_proof || t.proof_url ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-11 w-full"
                        onClick={() => void openProof(t)}
                      >
                        <FileText className="size-4" aria-hidden="true" />
                        Periksa bukti transfer
                      </Button>
                    ) : null}
                    {kind === "review" && !isRejecting ? (
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          className="min-h-11 flex-1"
                          disabled={!canReject || busy}
                          onClick={() => setRejecting(t.id)}
                        >
                          <X className="size-4" aria-hidden="true" />
                          Tolak
                        </Button>
                        <Button
                          className="min-h-11 flex-1"
                          disabled={!canVerify || busy}
                          onClick={() => setConfirmApprove(t)}
                        >
                          <Check className="size-4" aria-hidden="true" />
                          Setujui
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  {isRejecting ? (
                    <div className="mt-3 space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                      <label htmlFor={`reason-m-${t.id}`} className="text-xs font-medium">
                        Alasan penolakan (opsional)
                      </label>
                      <Input
                        id={`reason-m-${t.id}`}
                        autoFocus
                        maxLength={300}
                        placeholder="Contoh: nominal tidak sesuai"
                        className="min-h-11 bg-card"
                        value={reasons[t.id] ?? ""}
                        onChange={(e) => setReasons((r) => ({ ...r, [t.id]: e.target.value }))}
                      />
                      <div className="flex gap-2">
                        <Button
                          variant="ghost"
                          className="min-h-11 flex-1"
                          disabled={busy}
                          onClick={() => setRejecting(null)}
                        >
                          Batal
                        </Button>
                        <Button
                          variant="destructive"
                          className="min-h-11 flex-1"
                          disabled={busy}
                          onClick={() =>
                            mutation.mutate({
                              topupId: t.id,
                              decision: "reject",
                              reason: reasons[t.id]?.trim() || undefined,
                            })
                          }
                        >
                          {busy ? "Memproses…" : "Tolak top up"}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>

          {/* Desktop High-Density Table */}
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Nomor</TableHead>
                  <TableHead>Pengirim &amp; Tujuan</TableHead>
                  <TableHead className="text-right">Nominal</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Waktu</TableHead>
                  <TableHead className="text-right">Tindakan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((t) => {
                  const kind = bucket(t);
                  const busy = mutation.isPending && mutation.variables?.topupId === t.id;
                  const isRejecting = rejecting === t.id;
                  const method = t.method_snapshot ?? {};
                  return (
                    <TableRow
                      key={t.id}
                      className={cn(kind === "review" && "bg-warning/5 hover:bg-warning/10")}
                    >
                      <TableCell className="align-top font-mono text-xs font-semibold">
                        {t.topup_number}
                      </TableCell>
                      <TableCell className="align-top text-xs">
                        <p className="font-medium text-foreground">
                          {t.proof_sender_name ?? (
                            <span className="font-normal text-muted-foreground">Belum kirim bukti</span>
                          )}
                        </p>
                        <p className="mt-0.5 text-muted-foreground">
                          {method.name ?? "-"}{" "}
                          {method.account_number ? (
                            <span className="font-mono">{method.account_number}</span>
                          ) : null}
                        </p>
                        {t.review_note ? (
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            Catatan: {t.review_note}
                          </p>
                        ) : null}
                        {isRejecting ? (
                          <div className="mt-2 flex items-center gap-2">
                            <Input
                              aria-label="Alasan penolakan"
                              autoFocus
                              maxLength={300}
                              placeholder="Alasan penolakan (opsional)…"
                              className="h-9 max-w-xs bg-card text-xs"
                              value={reasons[t.id] ?? ""}
                              onChange={(e) => setReasons((r) => ({ ...r, [t.id]: e.target.value }))}
                            />
                            <Button
                              size="sm"
                              variant="destructive"
                              className="h-9"
                              disabled={busy}
                              onClick={() =>
                                mutation.mutate({
                                  topupId: t.id,
                                  decision: "reject",
                                  reason: reasons[t.id]?.trim() || undefined,
                                })
                              }
                            >
                              {busy ? "…" : "Konfirmasi tolak"}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-9"
                              disabled={busy}
                              onClick={() => setRejecting(null)}
                            >
                              Batal
                            </Button>
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="align-top text-right font-mono text-sm font-bold tabular-nums">
                        {formatRupiah(Number(t.amount))}
                      </TableCell>
                      <TableCell className="align-top">
                        <StatusBadge
                          value={t.status}
                          kind="raw"
                          label={kind === "review" ? "Perlu ditinjau" : undefined}
                        />
                      </TableCell>
                      <TableCell className="align-top text-xs text-muted-foreground tabular-nums">
                        <p>{formatDateTime(t.created_at)}</p>
                        {t.proof_submitted_at ? (
                          <p className="mt-0.5 text-[11px]">
                            Bukti: {formatDateTime(t.proof_submitted_at)}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="align-top text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {t.has_proof || t.proof_url ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="min-h-9"
                              onClick={() => void openProof(t)}
                            >
                              <FileText className="size-3.5" aria-hidden="true" />
                              Bukti
                            </Button>
                          ) : null}
                          {kind === "review" && !isRejecting ? (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                className="min-h-9"
                                disabled={!canReject || busy}
                                onClick={() => setRejecting(t.id)}
                              >
                                Tolak
                              </Button>
                              <Button
                                size="sm"
                                className="min-h-9"
                                disabled={!canVerify || busy}
                                onClick={() => setConfirmApprove(t)}
                              >
                                <Check className="size-3.5" aria-hidden="true" />
                                Setujui
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}
      <p className="text-xs text-muted-foreground">Menampilkan 50 top up manual terbaru.</p>

      {/* Inline Proof Viewer Drawer berdampingan */}
      <Sheet open={proofViewer !== null} onOpenChange={(o) => (!o ? setProofViewer(null) : null)}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
          <SheetHeader className="border-b border-border px-5 py-4 text-left">
            <SheetTitle className="font-mono text-sm font-bold">
              Bukti Transfer {proofViewer?.topup?.topup_number}
            </SheetTitle>
            <SheetDescription className="text-xs">
              Cocokkan nominal dan nama pengirim sebelum mengkreditkan saldo.
            </SheetDescription>
          </SheetHeader>

          {proofViewer ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5">
              <dl className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface p-3.5 text-xs">
                <div>
                  <dt className="text-muted-foreground">Nominal tagihan</dt>
                  <dd className="mt-0.5 font-display text-base font-bold tabular-nums text-foreground">
                    {formatRupiah(Number(proofViewer.topup.amount))}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Nama pengirim</dt>
                  <dd className="mt-0.5 font-semibold text-foreground">
                    {proofViewer.topup.proof_sender_name ?? "-"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Tujuan rekening</dt>
                  <dd className="mt-0.5 font-medium">
                    {proofViewer.topup.method_snapshot?.name ?? "-"}{" "}
                    <span className="font-mono text-muted-foreground">
                      {proofViewer.topup.method_snapshot?.account_number ?? ""}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Waktu kirim bukti</dt>
                  <dd className="mt-0.5 tabular-nums">
                    {proofViewer.topup.proof_submitted_at
                      ? formatDateTime(proofViewer.topup.proof_submitted_at)
                      : "-"}
                  </dd>
                </div>
              </dl>

              <div className="mt-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="min-h-10 min-w-10"
                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                    aria-label="Perkecil gambar"
                  >
                    <ZoomOut className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="min-h-10 min-w-10"
                    onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                    aria-label="Perbesar gambar"
                  >
                    <ZoomIn className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="min-h-10 min-w-10"
                    onClick={() => setRotation((r) => (r + 90) % 360)}
                    aria-label="Putar gambar 90 derajat"
                  >
                    <RotateCw className="size-4" aria-hidden="true" />
                  </Button>
                </div>
                {proofViewer.url ? (
                  <Button asChild variant="outline" size="sm" className="min-h-10">
                    <a href={proofViewer.url} target="_blank" rel="noopener noreferrer">
                      Buka berkas asli
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                    </a>
                  </Button>
                ) : null}
              </div>

              <div className="mt-3 flex min-h-72 flex-1 items-center justify-center overflow-auto rounded-xl border border-border bg-muted/40 p-3">
                {proofViewer.loading ? (
                  <AdminLoading label="Memuat gambar bukti transfer…" />
                ) : proofViewer.error ? (
                  <AdminError message={proofViewer.error} />
                ) : proofViewer.url ? (
                  String(proofViewer.topup?.proof_path ?? "").toLowerCase().endsWith(".pdf") ? (
                    <iframe
                      src={proofViewer.url}
                      title={`Bukti transfer PDF ${proofViewer.topup.topup_number}`}
                      className="h-[460px] w-full rounded-lg border border-border bg-background"
                    />
                  ) : (
                    <img
                      src={proofViewer.url}
                      alt={`Bukti transfer ${proofViewer.topup.topup_number}`}
                      style={{ transform: `scale(${zoom}) rotate(${rotation}deg)` }}
                      className="max-h-[460px] w-auto rounded-lg object-contain transition-transform"
                    />
                  )
                ) : null}
              </div>

              {bucket(proofViewer.topup) === "review" ? (
                <div className="mt-4 flex gap-2 border-t border-border pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 flex-1"
                    disabled={!canReject || mutation.isPending}
                    onClick={() => {
                      const targetId = proofViewer.topup.id;
                      setProofViewer(null);
                      setRejecting(targetId);
                    }}
                  >
                    Tolak
                  </Button>
                  <Button
                    type="button"
                    className="min-h-11 flex-1"
                    disabled={!canVerify || mutation.isPending}
                    onClick={() => setConfirmApprove(proofViewer.topup)}
                  >
                    <Check className="size-4" aria-hidden="true" />
                    Setujui {formatRupiah(Number(proofViewer.topup.amount))}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      {/* Safety AlertDialog wajib sebelum mengkreditkan saldo nyata */}
      <AlertDialog
        open={confirmApprove !== null}
        onOpenChange={(o) => (!o ? setConfirmApprove(null) : null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Konfirmasi kredit saldo top up</AlertDialogTitle>
            <AlertDialogDescription>
              Pastikan mutasi rekening sudah masuk sesuai nominal berikut. Saldo yang sudah
              dikreditkan langsung dapat dipakai bertransaksi.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {confirmApprove ? (
            <dl className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-surface p-3.5 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Nomor Top Up</dt>
                <dd className="font-mono text-xs font-semibold">{confirmApprove.topup_number}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Nominal Dikreditkan</dt>
                <dd className="font-display font-bold tabular-nums text-foreground">
                  {formatRupiah(Number(confirmApprove.amount))}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Pengirim</dt>
                <dd className="text-xs font-medium">{confirmApprove.proof_sender_name ?? "-"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Tujuan</dt>
                <dd className="text-xs font-medium">
                  {confirmApprove.method_snapshot?.name ?? "-"}
                </dd>
              </div>
            </dl>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11" disabled={mutation.isPending}>
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11"
              disabled={mutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (!confirmApprove) return;
                mutation.mutate({ topupId: confirmApprove.id, decision: "approve" });
              }}
            >
              {mutation.isPending ? "Memproses…" : "Ya, kreditkan saldo"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
