import { useMemo, useState } from "react";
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
import {useNataLive} from "../use-nata-live";
import {DeliveryChart,OrderTimeline} from "./nata-delivery-chart";
import {
  NataAdminBanner,
  NataAdminConfirmDialog,
  NataAdminField,
  NataAdminMetricStrip,
  NataAdminStateBlock,
  NataAdminStatusBadge,
} from "./nata-admin-ui";

type PaymentFilter = "all" | "waiting_payment" | "paid" | "expired" | "cancelled";
type FulfillmentFilter =
  | "all"
  | "queued"
  | "dispatching"
  | "pending"
  | "succeeded"
  | "failed"
  | "refunded"
  | "review";
type QuickPreset = "all" | "attention" | "waiting" | "done" | "closed";

type OrderActionType =
  | "verify_qris"
  | "retry_dispatch"
  | "poll_digiflazz"
  | "mark_succeeded_manual"
  | "mark_refunded"
  | "refund_to_member_balance"
  | "cancel_order"
  | "update_note";

interface PendingConfirmState {
  action: OrderActionType;
  forceNewRef?: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger: boolean;
}

export function NataAdminOrdersView({initialSearch=""}:{initialSearch?:string}={}) {
  const [search, setSearch] = useState(initialSearch);
  const [days,setDays]=useState<"all"|"1"|"7"|"30">("all");
  const [product,setProduct]=useState("");
  const [paymentStatus, setPaymentStatus] = useState<PaymentFilter>("all");
  const [fulfillmentStatus, setFulfillmentStatus] = useState<FulfillmentFilter>("all");
  const [preset, setPreset] = useState<QuickPreset>("all");
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [manualSn, setManualSn] = useState("");
  const [note, setNote] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "good" | "bad" | "warning"; text: string } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmState | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["nata-admin-orders", search, paymentStatus, fulfillmentStatus,days,product],
    queryFn: () =>
      listNataAdminOrders({
        data: { search, paymentStatus, fulfillmentStatus, limit: 100,days,product:product||undefined },
      }),
    staleTime: 15_000,
    refetchInterval:30000,
  });
  useNataLive(data&&!data.unauthenticated?{type:"admin"}:null,()=>void refetch({cancelRefetch:false}));

  const rawOrders = data && !data.unauthenticated ? data.orders ?? [] : [];

  const orders = useMemo(() => {
    if (preset === "attention") {
      return rawOrders.filter(
        (o: any) =>
          o.fulfillment_status === "failed" ||
          o.fulfillment_status === "review" ||
          o.fulfillment_status === "pending" ||
          o.fulfillment_status === "dispatching",
      );
    }
    if (preset === "waiting") {
      return rawOrders.filter((o: any) => o.payment_status === "waiting_payment");
    }
    if (preset === "done") {
      return rawOrders.filter(
        (o: any) => o.payment_status === "paid" && o.fulfillment_status === "succeeded",
      );
    }
    if (preset === "closed") {
      return rawOrders.filter(
        (o: any) =>
          o.payment_status === "expired" ||
          o.payment_status === "cancelled" ||
          o.fulfillment_status === "refunded",
      );
    }
    return rawOrders;
  }, [rawOrders, preset]);

  const metrics = useMemo(() => {
    let paidCount = 0;
    let attentionCount = 0;
    let paidVolume = 0;
    for (const o of orders) {
      if (o.payment_status === "paid") {
        paidCount += 1;
        paidVolume += Number(o.payable_amount_idr ?? 0);
      }
      if (
        o.fulfillment_status === "failed" ||
        o.fulfillment_status === "review" ||
        o.fulfillment_status === "pending" ||
        o.fulfillment_status === "dispatching"
      ) {
        attentionCount += 1;
      }
    }
    return { total: orders.length, paidCount, attentionCount, paidVolume };
  }, [orders]);

  const applyPreset = (next: QuickPreset) => {
    setPreset(next);
    if (next === "all") {
      setPaymentStatus("all");
      setFulfillmentStatus("all");
    } else if (next === "waiting") {
      setPaymentStatus("waiting_payment");
      setFulfillmentStatus("all");
    } else if (next === "done") {
      setPaymentStatus("paid");
      setFulfillmentStatus("succeeded");
    } else {
      setPaymentStatus("all");
      setFulfillmentStatus("all");
    }
  };

  const executeAction = async (action: OrderActionType, opts?: { forceNewRef?: boolean }) => {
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
          ...(opts?.forceNewRef ? { forceNewRef: true } : {}),
        },
      });
      if ("needsForceConfirm" in res && res.needsForceConfirm) {
        setFeedback({ tone: "warning", text: res.error });
        setPendingConfirm({
          action: "retry_dispatch",
          forceNewRef: true,
          title: "Konfirmasi Kirim Ulang dengan Ref ID Baru",
          description: `${res.error} Lanjutkan hanya jika Anda sudah memastikan di dashboard Digiflazz bahwa transaksi sebelumnya benar-benar tidak masuk.`,
          confirmLabel: "Ya, Kirim Ulang Paksa",
          danger: true,
        });
        return;
      }
      setFeedback({
        tone: res.ok ? "good" : "bad",
        text: (res.ok ? res.message : res.error) || "Tindakan selesai.",
      });
      if (res.ok && "order" in res && res.order) {
        setSelectedOrder(res.order);
        setManualSn(res.order.provider_sn ?? "");
        setNote(res.order.admin_note ?? "");
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["nata-admin-orders"] }),
        qc.invalidateQueries({ queryKey: ["nata-executive-dashboard"] }),
        qc.invalidateQueries({ queryKey: ["nata-admin-alerts-summary"] }),
      ]);
    } catch {
      setFeedback({ tone: "bad", text: "Gagal menjalankan tindakan ke server. Coba lagi sebentar." });
    } finally {
      setBusyAction(null);
    }
  };

  const requestAction = (action: OrderActionType) => {
    if (!selectedOrder) return;
    if (action === "cancel_order") {
      setPendingConfirm({
        action,
        title: `Batalkan Pesanan ${selectedOrder.invoice_number}?`,
        description:
          "Tagihan QRIS yang belum dibayar akan dibatalkan dan reservasi kode unik dilepas. Tindakan ini tidak bisa dibatalkan.",
        confirmLabel: "Ya, Batalkan Pesanan",
        danger: true,
      });
      return;
    }
    if (action === "mark_succeeded_manual") {
      setPendingConfirm({
        action,
        title: `Tandai ${selectedOrder.invoice_number} Sukses Manual?`,
        description:
          "Status pengiriman akan ditandai selesai secara manual tanpa respons baru dari Digiflazz. Pastikan produk sudah benar-benar diterima pembeli.",
        confirmLabel: "Ya, Tandai Sukses",
        danger: false,
      });
      return;
    }
    if (action === "mark_refunded") {
      setPendingConfirm({
        action,
        title: `Tandai ${selectedOrder.invoice_number} Sudah Direfund?`,
        description:
          "Gunakan opsi ini jika dana sudah dikembalikan secara manual (transfer bank/e-wallet). Tidak menambah saldo dompet member.",
        confirmLabel: "Ya, Tandai Refund Manual",
        danger: true,
      });
      return;
    }
    if (action === "refund_to_member_balance") {
      if (!selectedOrder.member_id) {
        setPendingConfirm({
          action,
          title: "Buka klaim refund tamu?",
          description: "Pastikan dana belum dikembalikan di luar sistem. Setelah klaim dibuka, pesanan tidak bisa dikirim ulang. Saldo masuk setelah verifikasi WhatsApp.",
          confirmLabel: "Buka klaim di invoice",
          danger: true,
        });
        return;
      }
      setPendingConfirm({
        action,
        title: `Refund ${formatIdr(selectedOrder.payable_amount_idr)} ke Saldo Member?`,
        description:
          "Saldo dompet member akan dikreditkan secara atomik dan status pengiriman pesanan ini berubah menjadi Dana Kembali.",
        confirmLabel: "Ya, Refund ke Saldo Member",
        danger: true,
      });
      return;
    }
    void executeAction(action);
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
      subtitle="Verifikasi mutasi QRIS, kirim ulang ke Digiflazz, cek SN, proses refund saldo member, dan ekspor laporan."
      actions={
        <>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={orders.length === 0}
            className="nata-btn-secondary"
          >
            <Download className="h-4 w-4" aria-hidden />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="nata-btn-secondary"
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} aria-hidden />
            Segarkan
          </button>
        </>
      }
    >
      <NataAdminMetricStrip
        items={[
          { label: "Pesanan Ditampilkan", value: String(metrics.total), hint: "Maks. 100 transaksi terbaru" },
          { label: "Sudah Lunas", value: String(metrics.paidCount), tone: "good" },
          {
            label: "Perlu Tindakan",
            value: String(metrics.attentionCount),
            hint: "Gagal, review, atau pending",
            tone: metrics.attentionCount > 0 ? "warning" : "good",
          },
          { label: "Volume Lunas", value: formatIdr(metrics.paidVolume) },
        ]}
      />

      <div className="nata-card space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Periode pesanan
            <select className="nata-input" value={days} onChange={e=>setDays(e.target.value as typeof days)}>
              <option value="all">Semua waktu</option><option value="1">24 jam terakhir</option>
              <option value="7">7 hari terakhir</option><option value="30">30 hari terakhir</option>
            </select>
          </label>
          <label>Produk
            <select className="nata-input" value={product} onChange={e=>setProduct(e.target.value)}>
              <option value="">Semua produk</option>
              {product&&!rawOrders.some((o:any)=>o.buyer_sku_code===product)&&<option value={product}>{product}</option>}
              {Array.from(new Map<string,string>(rawOrders.map((o:any)=>[o.buyer_sku_code,`${o.game_name} · ${o.product_name}`]))).map(([code,name])=><option key={code} value={code}>{name}</option>)}
            </select>
          </label>
        </div>
        <div className="na-chip-row" role="group" aria-label="Filter cepat pesanan">
          {(
            [
              ["all", "Semua Pesanan"],
              ["attention", "Perlu Tindakan"],
              ["waiting", "Menunggu Bayar"],
              ["done", "Lunas & Terkirim"],
              ["closed", "Kedaluwarsa / Batal / Refund"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={preset === key}
              onClick={() => applyPreset(key)}
              className="na-chip"
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-12">
          <div className="relative sm:col-span-6">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]"
            />
            <input
              type="search"
              aria-label="Cari pesanan berdasarkan invoice, WhatsApp, User ID, atau produk"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari invoice, WA, User ID, atau nama produk..."
              className="nata-input !pl-9"
            />
          </div>
          <div className="sm:col-span-3">
            <select
              value={paymentStatus}
              onChange={(e) => {
                setPreset("all");
                setPaymentStatus(e.target.value as PaymentFilter);
              }}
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
              onChange={(e) => {
                setPreset("all");
                setFulfillmentStatus(e.target.value as FulfillmentFilter);
              }}
              aria-label="Filter status pengiriman"
              className="nata-input"
            >
              <option value="all">Semua Pengiriman</option>
              <option value="queued">Dalam Antrean</option>
              <option value="dispatching">Sedang Dikirim</option>
              <option value="pending">Menunggu Supplier</option>
              <option value="succeeded">Terkirim</option>
              <option value="failed">Gagal</option>
              <option value="review">Perlu Ditinjau</option>
              <option value="refunded">Dana Kembali</option>
            </select>
          </div>
        </div>
      </div>

      {!isLoading&&!isError&&orders.length>0&&<DeliveryChart orders={orders} product={product} onProduct={setProduct}/>}
      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat daftar pesanan..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat pesanan"
          description="Periksa koneksi jaringan lalu muat ulang daftar pesanan."
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Coba Lagi
            </button>
          }
        />
      ) : data?.unauthenticated ? (
        <NataAdminStateBlock
          kind="forbidden"
          title="Akses terbatas atau sesi berakhir"
          description="Pastikan Anda memiliki izin domain Pesanan atau masuk kembali sebagai admin."
        />
      ) : orders.length === 0 ? (
        <NataAdminStateBlock
          kind="empty"
          title="Belum ada pesanan yang sesuai filter"
          description="Ubah kata kunci pencarian atau pilih filter cepat lain untuk melihat transaksi."
        />
      ) : (
        <div tabIndex={0} role="region" aria-label="Daftar pesanan NataGamestore" className="nata-table-wrap">
          <table className="nata-table nata-table-stackable">
            <thead>
              <tr>
                <th>Invoice & Waktu</th>
                <th>Produk & Tujuan</th>
                <th>Nominal & Laba</th>
                <th>Pembayaran</th>
                <th>Pengiriman</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o: any) => (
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
                    <div
                      className={`nata-num text-[11px] font-semibold ${
                        Number(o.profit_idr ?? 0) < 0 ? "na-ink-bad" : "na-ink-good"
                      }`}
                    >
                      Laba: {o.profit_idr != null ? formatIdr(o.profit_idr) : "-"}
                    </div>
                  </td>
                  <td data-label="Pembayaran">
                    <NataAdminStatusBadge value={o.payment_status} />
                  </td>
                  <td data-label="Pengiriman">
                    <NataAdminStatusBadge value={o.fulfillment_status} />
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
                      className="nata-btn-secondary !min-h-10 !py-1.5 !px-3 !text-xs"
                    >
                      Kelola
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <NataNativeDialog
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={`Kelola Pesanan ${selectedOrder?.invoice_number ?? ""}`}
        wide
      >
        {selectedOrder ? (
          <div className="space-y-4">
            <OrderTimeline order={selectedOrder}/>
            <div className="space-y-2 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <NataAdminStatusBadge value={selectedOrder.payment_status} />
                <NataAdminStatusBadge value={selectedOrder.fulfillment_status} />
                {selectedOrder.wallet_refund_state === "claimable" && (
                  <NataAdminStatusBadge label="Menunggu klaim WhatsApp" tone="neutral" />
                )}
                {selectedOrder.member_id ? (
                  <NataAdminStatusBadge label="Member Terdaftar" tone="good" />
                ) : (
                  <NataAdminStatusBadge label="Guest Checkout" tone="neutral" />
                )}
              </div>
              <div>
                Produk:{" "}
                <strong className="text-[var(--nata-text)]">
                  {selectedOrder.game_name} · {selectedOrder.product_name}
                </strong>{" "}
                <span className="nata-mono text-[var(--nata-muted)]">
                  ({selectedOrder.buyer_sku_code})
                </span>
              </div>
              <div>
                Tujuan:{" "}
                <span className="nata-mono font-semibold text-[var(--nata-text)]">
                  {selectedOrder.target_combined}
                </span>{" "}
                · WA:{" "}
                <span className="nata-mono font-semibold text-[var(--nata-text)]">
                  {selectedOrder.guest_whatsapp}
                </span>
              </div>
              <div>
                Tagihan:{" "}
                <strong className="nata-num text-[var(--nata-accent)]">
                  {formatIdr(selectedOrder.payable_amount_idr)}
                </strong>{" "}
                <span className="text-[var(--nata-muted)]">
                  (kode unik +{selectedOrder.unique_code ?? 0})
                </span>
              </div>
              {selectedOrder.provider_sn ? (
                <div className="nata-mono font-bold na-ink-good">
                  SN: {selectedOrder.provider_sn}
                </div>
              ) : null}
              {selectedOrder.provider_message ? (
                <div className="font-semibold na-ink-warn">
                  Digiflazz (RC {selectedOrder.provider_rc ?? "-"}): {selectedOrder.provider_message}
                </div>
              ) : null}
            </div>

            {feedback ? (
              <NataAdminBanner tone={feedback.tone} onDismiss={() => setFeedback(null)}>
                {feedback.text}
              </NataAdminBanner>
            ) : null}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={Boolean(busyAction) || selectedOrder.payment_status === "paid"}
                onClick={() => requestAction("verify_qris")}
                className="nata-btn-secondary !text-xs"
              >
                {busyAction === "verify_qris" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : null}
                Cek Mutasi QRIS
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction) || selectedOrder.payment_status !== "paid"}
                onClick={() => requestAction("poll_digiflazz")}
                className="nata-btn-secondary !text-xs"
              >
                {busyAction === "poll_digiflazz" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : null}
                Cek Status Digiflazz
              </button>
              <button
                type="button"
                disabled={
                  Boolean(busyAction) ||
                  selectedOrder.payment_status !== "paid" ||
                  selectedOrder.fulfillment_status === "succeeded"
                }
                onClick={() => requestAction("retry_dispatch")}
                className="nata-btn-primary !text-xs"
              >
                {busyAction === "retry_dispatch" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : null}
                Kirim Ulang Digiflazz
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction) || selectedOrder.payment_status === "paid"}
                onClick={() => requestAction("cancel_order")}
                className="nata-btn-danger !text-xs"
              >
                Batalkan Pesanan
              </button>
            </div>

            <div className="space-y-3 border-t border-[var(--nata-border)] pt-3">
              <NataAdminField label="Nomor SN Manual (Owner)">
                {({ id }) => (
                  <input
                    id={id}
                    type="text"
                    value={manualSn}
                    onChange={(e) => setManualSn(e.target.value)}
                    placeholder="Isi nomor SN / voucher jika menyelesaikan manual"
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Catatan Internal Admin">
                {({ id }) => (
                  <input
                    id={id}
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Catatan penanganan pesanan..."
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => requestAction("update_note")}
                  className="nata-btn-secondary !text-xs"
                >
                  Simpan Catatan
                </button>
                <button
                  type="button"
                  disabled={
                    Boolean(busyAction) ||
                    selectedOrder.payment_status !== "paid" ||
                    selectedOrder.fulfillment_status === "succeeded"
                  }
                  onClick={() => requestAction("mark_succeeded_manual")}
                  className="nata-btn-secondary !text-xs"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 na-ink-good" aria-hidden />
                  Tandai Sukses Manual
                </button>
                {(selectedOrder.member_id || selectedOrder.payment_provider === "nata_shopeepay_qris") &&
                selectedOrder.payment_status === "paid" &&
                !selectedOrder.wallet_refund_state && selectedOrder.fulfillment_status === "failed" ? (
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => requestAction("refund_to_member_balance")}
                    className="nata-btn-danger !text-xs"
                  >
                    {selectedOrder.member_id ? "Refund ke Saldo Member" : "Buka klaim refund tamu"}
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={
                    Boolean(busyAction) ||
                    selectedOrder.payment_status !== "paid" ||
                    selectedOrder.fulfillment_status === "refunded"
                  }
                  onClick={() => requestAction("mark_refunded")}
                  className="nata-btn-secondary !text-xs"
                >
                  Tandai Refund Manual
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </NataNativeDialog>

      <NataAdminConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? "Konfirmasi Tindakan"}
        description={pendingConfirm?.description ?? ""}
        confirmLabel={pendingConfirm?.confirmLabel ?? "Ya, Lanjutkan"}
        danger={pendingConfirm?.danger ?? true}
        busy={Boolean(busyAction)}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={async () => {
          if (!pendingConfirm) return;
          const act = pendingConfirm;
          setPendingConfirm(null);
          await executeAction(act.action, { forceNewRef: act.forceNewRef });
        }}
      />
    </NataAdminShell>
  );
}
