import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AdminLoading, AdminPageHeader, ForbiddenState, useCan } from "@/components/admin/admin-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loadLhieAdmin, updateLhieAdmin, type LhieAdminCommand } from "@/lib/lhie-admin.functions";

export const Route = createFileRoute("/_authenticated/admin/settings/supplier")({
  head: () => ({ meta: [{ title: "Supplier Lhie Store | Admin Ebrystore" }] }),
  component: SupplierSettings,
});

const rupiah = (value: string) => `Rp${BigInt(value).toLocaleString("id-ID")}`;
const jobLabel = {
  awaiting_approval: "Menunggu persetujuan",
  approved: "Disetujui, menunggu worker",
  processing: "Sudah dibeli, menunggu hasil",
  review: "Perlu diperiksa",
};
const reasonLabels: Record<string, string> = {
  price_changed: "Lhie menolak harga sebelumnya. Periksa nominal baru.",
  local_access_hold: "Pembayaran, refund, atau hak akses pesanan menahan pengiriman.",
  supplier_lifecycle_hold: "Status pesanan di Lhie memerlukan pemeriksaan.",
  delivery_pending: "Lhie belum menyerahkan hasil.",
  insufficient_funds: "Saldo reseller IDR tidak mencukupi.",
  stock_conflict: "Stok Lhie berubah sebelum pembelian diterima.",
  transport: "Sambungan terputus. Hasil debit belum pasti.",
  quote_expired: "Kutipan tidak lagi berlaku. Cek nominal baru.",
  credential_changed: "Konfigurasi akses Lhie berubah. Periksa pesanan sebelum melanjutkan.",
  replay_window_elapsed: "Batas pengulangan otomatis tercapai. Rekonsiliasi debit di Lhie.",
};

function SupplierSettings() {
  const view = useServerFn(loadLhieAdmin);
  const update = useServerFn(updateLhieAdmin);
  const canManage = useCan("settings.manage");
  const canVerify = useCan("payments.verify");
  const allowed = canManage && canVerify;
  const dashboard = useQuery({
    queryKey: ["admin-lhie"],
    enabled: allowed,
    queryFn: () => view({}),
  });
  const [notice, setNotice] = useState<{ text: string; failed?: boolean }>();
  const [quote, setQuote] = useState<{ orderId: string; total: string }>();
  const [wallet, setWallet] = useState<string>();
  const command = useMutation({
    mutationFn: (data: LhieAdminCommand) => update({ data }),
    onMutate: (data) => {
      setNotice(undefined);
      if (data.action === "quote" || data.action === "pause") setQuote(undefined);
      if (data.action === "connection") setWallet(undefined);
    },
    onSuccess: async (result, input) => {
      if (!result.ok) {
        setNotice({ text: result.error, failed: true });
        if (input.action === "approve") setQuote(undefined);
        return;
      }
      if (result.action === "connection") {
        const { amount, available, frozen } = result.wallet;
        setWallet(
          `${amount === null ? "Saldo tidak tersedia" : rupiah(amount)}${frozen ? " · Dompet dibekukan" : !available && amount !== null ? " · Dompet tidak aktif" : ""}`,
        );
        setNotice({ text: "Koneksi Lhie berhasil. Saldo tidak berubah." });
      } else if (result.action === "quote") {
        setQuote(result);
        setNotice({ text: "Kutipan siap. Periksa nominal sebelum menyetujui debit." });
      } else {
        setQuote(undefined);
        setNotice({
          text:
            input.action === "approve"
              ? "Debit disetujui. Worker akan memproses pesanan."
              : "Pengaturan supplier disimpan.",
        });
        await dashboard.refetch();
      }
    },
    onError: () =>
      setNotice({
        text: "Hasil tindakan belum diketahui. Muat ulang antrean sebelum mencoba lagi.",
        failed: true,
      }),
  });

  function saveMapping(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    command.mutate({
      action: "mapping",
      slug: String(data.get("slug")),
      sku: String(data.get("sku")),
      cap: String(data.get("cap")),
    });
  }

  if (!allowed)
    return <ForbiddenState permission={canManage ? "payments.verify" : "settings.manage"} />;
  if (dashboard.isPending) return <AdminLoading />;
  const result = dashboard.data;
  if (!result?.ok)
    return (
      <div className="space-y-3">
        <p role="alert">{result?.error ?? "Pengaturan supplier tidak dapat dimuat."}</p>
        <Button variant="outline" className="min-h-12" onClick={() => void dashboard.refetch()}>
          Muat ulang
        </Button>
      </div>
    );
  const { mapping, jobs, paused } = result.state;
  const busy = command.isPending;

  return (
    <div className="min-w-0 space-y-6">
      <AdminPageHeader
        title="Lhie Store"
        crumb="Transaksi / Supplier"
        description="Setujui debit reseller per pesanan yang sudah lunas."
      />
      {notice ? (
        <p
          className={notice.failed ? "text-sm text-destructive" : "text-sm"}
          role={notice.failed ? "alert" : "status"}
        >
          {notice.text}
        </p>
      ) : null}
      <section
        aria-labelledby="lhie-queue"
        className="rounded-xl border border-border bg-card p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="lhie-queue" className="font-semibold">
              Antrean pesanan
            </h2>
            <p className="text-sm text-muted-foreground">
              Debit belum terjadi saat Anda memeriksa nominal.
            </p>
          </div>
          <Button
            variant="outline"
            className="min-h-12"
            disabled={busy || dashboard.isFetching}
            onClick={() => void dashboard.refetch()}
          >
            {dashboard.isFetching ? "Memuat…" : "Muat ulang antrean"}
          </Button>
        </div>
        {!jobs.length ? (
          <p className="mt-4 text-sm text-muted-foreground">
            Tidak ada pesanan yang menunggu tindakan supplier.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-border">
            {jobs.map((job) => (
              <li
                key={job.order_id}
                className="grid min-w-0 gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto]"
              >
                <div className="min-w-0 break-words">
                  <p className="font-medium">{job.name}</p>
                  <p className="text-sm tabular-nums text-muted-foreground">
                    {job.order_number} · {jobLabel[job.state]}
                  </p>
                  <p className="text-sm tabular-nums">
                    Batas modal {rupiah(job.max_cost_idr)}
                    {job.approved_amount ? ` · Disetujui ${rupiah(job.approved_amount)}` : ""}
                  </p>
                  {job.supplier_invoice ? (
                    <p className="text-sm break-all">Invoice Lhie: {job.supplier_invoice}</p>
                  ) : null}
                  {job.reason ? (
                    <p className="text-sm">
                      {reasonLabels[job.reason] ??
                        "Periksa status di Lhie sebelum mengambil tindakan."}
                    </p>
                  ) : null}
                  {job.state === "review" && job.dispatched_at && !job.supplier_invoice ? (
                    <p className="text-sm">
                      Permintaan pernah dikirim. Rekonsiliasi debit sebelum mencoba pembelian lain.
                    </p>
                  ) : null}
                </div>
                {job.state === "awaiting_approval" && !paused && result.configured ? (
                  quote?.orderId === job.order_id ? (
                    <div className="flex flex-wrap items-start gap-2">
                      <Button
                        className="min-h-12 whitespace-normal"
                        disabled={busy}
                        onClick={() =>
                          command.mutate({
                            action: "approve",
                            orderId: job.order_id,
                            total: quote.total,
                          })
                        }
                      >
                        Setujui debit {rupiah(quote.total)}
                      </Button>
                      <Button
                        className="min-h-12"
                        variant="outline"
                        disabled={busy}
                        onClick={() => setQuote(undefined)}
                      >
                        Batal
                      </Button>
                    </div>
                  ) : (
                    <Button
                      className="min-h-12 self-start"
                      variant="outline"
                      disabled={busy}
                      onClick={() => command.mutate({ action: "quote", orderId: job.order_id })}
                    >
                      Cek nominal debit
                    </Button>
                  )
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-labelledby="lhie-control"
        className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
      >
        <div>
          <h2 id="lhie-control" className="font-semibold">
            Koneksi dan pembelian
          </h2>
          <p className="text-sm text-muted-foreground">
            {result.configured
              ? "Cek saldo reseller IDR tanpa membuat pesanan."
              : "Koneksi belum dikonfigurasi di backend."}
          </p>
        </div>
        {wallet ? (
          <p className="text-xl font-semibold tabular-nums" role="status">
            {wallet}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            className="min-h-12"
            disabled={busy || !result.configured}
            onClick={() => command.mutate({ action: "connection" })}
          >
            Cek koneksi dan saldo
          </Button>
          <Button
            variant="outline"
            className="min-h-12"
            disabled={busy || (paused && (!result.configured || !mapping?.available))}
            onClick={() => command.mutate({ action: "pause", paused: !paused })}
          >
            {paused ? "Lanjutkan pembelian" : "Jeda pembelian"}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          {paused ? "Pembelian dijeda." : "Pembelian aktif."} Jeda menutup checkout baru. Permintaan
          debit yang sudah diizinkan dikirim mungkin tetap diterima Lhie; pengiriman yang sudah
          dibeli tetap diproses.
        </p>
      </section>

      <section
        aria-labelledby="lhie-mapping"
        className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
      >
        <div>
          <h2 id="lhie-mapping" className="font-semibold">
            Mapping produk pilot
          </h2>
          <p className="text-sm text-muted-foreground">
            Hubungkan satu produk kode milik platform. Perubahan mapping hanya berlaku untuk pesanan
            baru.
          </p>
        </div>
        {mapping ? (
          <p className="break-words text-sm">
            <Link
              to="/produk/$slug"
              params={{ slug: mapping.slug }}
              className="font-medium text-primary underline underline-offset-4"
            >
              {mapping.name}
            </Link>{" "}
            · {mapping.available ? "Tersedia saat dicek" : "Belum terverifikasi tersedia"}
            {mapping.checked_at ? ` · ${new Date(mapping.checked_at).toLocaleString("id-ID")}` : ""}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Belum ada produk yang dihubungkan.</p>
        )}
        {paused ? (
          <form
            key={`${mapping?.product_id}:${mapping?.lhie_product_id}:${mapping?.max_cost_idr}`}
            aria-labelledby="lhie-mapping"
            method="post"
            onSubmit={saveMapping}
            className="space-y-4"
          >
            <div className="grid gap-3 lg:grid-cols-3">
              <div className="min-w-0 space-y-1">
                <Label htmlFor="lhie-slug">Slug produk Ebrystore</Label>
                <Input
                  id="lhie-slug"
                  name="slug"
                  defaultValue={mapping?.slug}
                  readOnly={Boolean(mapping)}
                  required
                  maxLength={120}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="min-h-12"
                />
              </div>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="lhie-sku">ID produk Lhie</Label>
                <Input
                  id="lhie-sku"
                  name="sku"
                  defaultValue={mapping?.lhie_product_id}
                  required
                  inputMode="numeric"
                  pattern="[1-9][0-9]{0,39}"
                  maxLength={40}
                  className="min-h-12"
                />
              </div>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="lhie-cap">Batas modal per unit (Rp)</Label>
                <Input
                  id="lhie-cap"
                  name="cap"
                  defaultValue={mapping?.max_cost_idr}
                  required
                  inputMode="numeric"
                  pattern="[1-9][0-9]{0,15}"
                  maxLength={16}
                  className="min-h-12"
                />
              </div>
            </div>
            <Button type="submit" className="min-h-12" disabled={busy}>
              {busy && command.variables?.action === "mapping" ? "Menyimpan…" : "Simpan mapping"}
            </Button>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">Jeda pembelian untuk mengubah mapping.</p>
        )}
      </section>
    </div>
  );
}
