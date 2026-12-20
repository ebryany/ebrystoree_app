import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  Search,
} from "@/components/icons/lucide-compat";
import {
  adminActionNataOrder,
  listNataAdminOrders,
} from "@/lib/natagamestore/admin.functions";
import { escapeCsvFormulaCell } from "@/lib/natagamestore/admin-modules";
import { formatIdr } from "@/lib/natagamestore/types";
import { NataNativeDialog } from "../nata-shell";
import { NataAdminShell } from "./nata-admin-shell";

export function NataAdminOrdersView() {
  const [search, setSearch] = useState("");
  const [paymentStatus, setPaymentStatus] = useState<
    "all" | "waiting_payment" | "paid" | "expired" | "cancelled"
  >("all");
  const [fulfillmentStatus, setFulfillmentStatus] = useState<
    "all" | "queued" | "dispatching" | "pending" | "succeeded" | "failed" | "refunded" | "review"
  >("all");
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [manualSn, setManualSn] = useState("");
  const [note, setNote] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["nata-admin-orders", search, paymentStatus, fulfillmentStatus],
    queryFn: () =>
      listNataAdminOrders({
        data: { search, paymentStatus, fulfillmentStatus, limit: 100 },
      }),
    staleTime: 15_000,
  });

  const orders = data?.orders ?? [];

  const runAction = async (
    action:
      | "verify_qris"
      | "retry_dispatch"
      | "poll_digiflazz"
      | "mark_succeeded_manual"
      | "mark_refunded"
      | "cancel_order"
      | "update_note",
  ) => {
    if (!selectedOrder) return;
    setBusyAction(action);
    setFeedback(null);
    try {
      const res = await adminActionNataOrder({
        data: {
          orderId: selectedOrder.id,
          action,
          ...(manualSn.trim() ? { manualSn: manualSn.trim() } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      setFeedback({
        ok: Boolean(res.ok),
        text: (res.ok ? res.message : res.error) || "Tindakan selesai.",
      });
      await qc.invalidateQueries({ queryKey: ["nata-admin-orders"] });
      await qc.invalidateQueries({ queryKey: ["nata-admin-dashboard"] });
    } catch {
      setFeedback({ ok: false, text: "Gagal menjalankan tindakan." });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportCsv = () => {
    const header = [
      "Invoice",
      "Tanggal",
      "Game",
      "Produk",
      "Tujuan",
      "WhatsApp",
      "Harga",
      "Diskon",
      "Total Bayar",
      "Modal",
      "Laba",
      "Status Bayar",
      "Status Proses",
      "SN",
    ];
    const esc = (v: unknown) => escapeCsvFormulaCell(v);
    const lines = [
      header.join(","),
      ...orders.map((o: any) =>
        [
          o.invoice_number,
          o.created_at,
          o.game_name,
          o.product_name,
          o.target_combined,
          o.guest_whatsapp,
          o.base_price_idr,
          o.discount_idr,
          o.payable_amount_idr,
          o.actual_cost_idr ?? "",
          o.profit_idr ?? "",
          o.payment_status,
          o.fulfillment_status,
          o.provider_sn ?? "",
        ]
          .map(esc)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `natagamestore-pesanan-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <NataAdminShell
      activeNav="orders"
      title="Pesanan & Transaksi"
      subtitle="Verifikasi mutasi QRIS manual, kirim ulang ke Digiflazz, cek SN, dan ekspor laporan keuangan."
      actions={
        <>
          <button type="button" onClick={handleExportCsv} disabled={orders.length === 0} className="nata-btn-secondary">
            <Download className="h-4 w-4" />
            Export CSV
          </button>
          <button type="button" onClick={() => void refetch()} disabled={isFetching} className="nata-btn-secondary">
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Segarkan
          </button>
        </>
      }
    >
      <div className="nata-card grid gap-3 p-4 sm:grid-cols-12">
        <div className="relative sm:col-span-6">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari invoice, WA, User ID, atau nama produk..."
            className="nata-input !pl-9"
          />
        </div>
        <div className="sm:col-span-3">
          <select
            value={paymentStatus}
            onChange={(e) => setPaymentStatus(e.target.value as any)}
            aria-label="Filter status pembayaran"
            className="nata-input"
          >
            <option value="all">Semua Bayar</option>
            <option value="waiting_payment">Menunggu Bayar</option>
            <option value="paid">Lunas</option>
            <option value="expired">Kedaluwarsa</option>
            <option value="cancelled">Dibatalkan</option>
          </select>
        </div>
        <div className="sm:col-span-3">
          <select
            value={fulfillmentStatus}
            onChange={(e) => setFulfillmentStatus(e.target.value as any)}
            aria-label="Filter status proses"
            className="nata-input"
          >
            <option value="all">Semua Proses</option>
            <option value="queued">Antre</option>
            <option value="pending">Pending</option>
            <option value="succeeded">Sukses</option>
            <option value="failed">Gagal</option>
            <option value="review">Perlu Review</option>
            <option value="refunded">Refund</option>
          </select>
        </div>
      </div>

      <div tabIndex={0} role="region" aria-label="Daftar pesanan NataGamestore" className="nata-table-wrap">
        <table className="nata-table nata-table-stackable">
          <thead>
            <tr>
              <th>Invoice & Waktu</th>
              <th>Produk & Tujuan</th>
              <th>Nominal & Laba</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={5} className="text-center text-xs text-[var(--nata-muted)]">
                  Memuat pesanan...
                </td>
              </tr>
            ) : orders.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-center text-xs text-[var(--nata-muted)]">
                  Belum ada pesanan yang sesuai filter.
                </td>
              </tr>
            ) : (
              orders.map((o: any) => (
                <tr key={o.id}>
                  <td data-label="Invoice">
                    <div className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                      {o.invoice_number}
                    </div>
                    <div className="text-[11px] text-[var(--nata-muted)]">
                      {new Date(o.created_at).toLocaleString("id-ID", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </div>
                  </td>
                  <td data-label="Produk & Tujuan">
                    <div className="text-xs font-bold text-[var(--nata-text)]">
                      {o.game_name} · {o.product_name}
                    </div>
                    <div className="nata-mono text-[11px] text-[var(--nata-muted)]">
                      ID: {o.target_combined} · WA: {o.guest_whatsapp}
                    </div>
                  </td>
                  <td data-label="Nominal">
                    <div className="nata-num text-xs font-bold text-[var(--nata-text)]">
                      {formatIdr(o.payable_amount_idr)}
                    </div>
                    <div className="nata-num text-[11px] text-emerald-300">
                      Laba: {o.profit_idr != null ? formatIdr(o.profit_idr) : "-"}
                    </div>
                  </td>
                  <td data-label="Status">
                    <div className="flex flex-col gap-1">
                      <span className="inline-block w-fit rounded bg-[var(--nata-surface-2)] px-2 py-0.5 text-[11px] font-semibold">
                        Bayar: {o.payment_status}
                      </span>
                      <span className="inline-block w-fit rounded bg-[var(--nata-surface-2)] px-2 py-0.5 text-[11px] font-semibold text-[var(--nata-muted)]">
                        Proses: {o.fulfillment_status}
                      </span>
                    </div>
                  </td>
                  <td data-label="Aksi">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOrder(o);
                        setManualSn(o.provider_sn ?? "");
                        setNote(o.admin_note ?? "");
                        setFeedback(null);
                      }}
                      className="nata-btn-secondary !py-1.5 !px-3 !text-xs"
                    >
                      Kelola
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <NataNativeDialog
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={`Kelola Pesanan ${selectedOrder?.invoice_number ?? ""}`}
      >
        {selectedOrder ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-[var(--nata-border)] bg-[#0d121c] p-3 text-xs space-y-1">
              <div>
                Produk: <strong className="text-[var(--nata-text)]">{selectedOrder.game_name} · {selectedOrder.product_name}</strong> ({selectedOrder.buyer_sku_code})
              </div>
              <div>
                Tujuan: <span className="nata-mono text-[var(--nata-text)]">{selectedOrder.target_combined}</span> · WA:{" "}
                <span className="nata-mono text-[var(--nata-text)]">{selectedOrder.guest_whatsapp}</span>
              </div>
              <div>
                Tagihan: <strong className="text-[var(--nata-accent)]">{formatIdr(selectedOrder.payable_amount_idr)}</strong> (kode unik +{selectedOrder.unique_code})
              </div>
              {selectedOrder.provider_sn ? (
                <div className="nata-mono text-emerald-300">SN: {selectedOrder.provider_sn}</div>
              ) : null}
              {selectedOrder.provider_message ? (
                <div className="text-amber-300">
                  Digiflazz ({selectedOrder.provider_rc ?? "-"}): {selectedOrder.provider_message}
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={Boolean(busyAction) || selectedOrder.payment_status === "paid"}
                onClick={() => void runAction("verify_qris")}
                className="nata-btn-secondary !text-xs"
              >
                {busyAction === "verify_qris" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Cek Mutasi QRIS
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void runAction("poll_digiflazz")}
                className="nata-btn-secondary !text-xs"
              >
                {busyAction === "poll_digiflazz" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Cek Status Digiflazz
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction) || selectedOrder.payment_status !== "paid"}
                onClick={() => void runAction("retry_dispatch")}
                className="nata-btn-primary !text-xs"
              >
                {busyAction === "retry_dispatch" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Kirim Ulang Digiflazz
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction) || selectedOrder.payment_status === "paid"}
                onClick={() => void runAction("cancel_order")}
                className="nata-btn-secondary !text-xs text-rose-300"
              >
                Batalkan Order
              </button>
            </div>

            <div className="space-y-2 border-t border-[var(--nata-border)] pt-3">
              <label className="block text-xs font-bold text-[var(--nata-text)]">
                SN Manual / Catatan Internal (Owner)
              </label>
              <input
                type="text"
                value={manualSn}
                onChange={(e) => setManualSn(e.target.value)}
                placeholder="Nomor SN manual (bila selesaikan manual)"
                className="nata-input nata-mono !text-xs"
              />
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Catatan internal admin..."
                className="nata-input !text-xs"
              />
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => void runAction("update_note")}
                  className="nata-btn-secondary !py-1.5 !text-xs"
                >
                  Simpan Catatan
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => void runAction("mark_succeeded_manual")}
                  className="nata-btn-secondary !py-1.5 !text-xs text-emerald-300"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Tandai Sukses Manual
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => void runAction("mark_refunded")}
                  className="nata-btn-secondary !py-1.5 !text-xs text-amber-300"
                >
                  Tandai Refund
                </button>
              </div>
            </div>

            {feedback ? (
              <div
                className={`rounded-lg px-3 py-2 text-xs ${
                  feedback.ok
                    ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                    : "border border-rose-500/35 bg-rose-500/10 text-rose-200"
                }`}
              >
                {feedback.text}
              </div>
            ) : null}
          </div>
        ) : null}
      </NataNativeDialog>
    </NataAdminShell>
  );
}
