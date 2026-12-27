import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
} from "@/components/icons/lucide-compat";
import {
  createNataRefund,
  deleteNataTargetRule,
  getNataOrderQueue,
  getNataReconcileMonitor,
  listNataRefunds,
  listNataTargetRules,
  searchNataSnReceipts,
  sendNataSnReceiptViaWa,
  triggerNataManualReconcile,
  updateNataRefundStatus,
  upsertNataTargetRule,
} from "@/lib/natagamestore/admin-suite-ops.functions";
import { adminActionNataOrder } from "@/lib/natagamestore/admin.functions";
import { formatIdr, resolveNataHref } from "@/lib/natagamestore/types";
import { NataNativeDialog } from "../../nata-shell";
import { NataAdminShell } from "../nata-admin-shell";
import {
  NataAdminBanner,
  NataAdminConfirmDialog,
  NataAdminField,
  NataAdminMetricStrip,
  NataAdminStateBlock,
  NataAdminStatusBadge,
} from "../nata-admin-ui";

function buildSafeWaMeUrl(phone: string, text: string): string | null {
  const digits = String(phone || "").replace(/[^0-9]/g, "");
  if (digits.length < 9) return null;
  const intl = digits.startsWith("0") ? `62${digits.slice(1)}` : digits.startsWith("62") ? digits : `62${digits}`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

/* ── Modul #3: Pesanan Butuh Tindakan (Antrean Gagal, Pending & Review) ── */
export function NataOrderQueueModuleView() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad" | "warning"; text: string } | null>(null);
  const [forceTarget, setForceTarget] = useState<{ orderId: string; invoice: string; reason: string } | null>(null);
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-order-queue"],
    queryFn: () => getNataOrderQueue(),
    staleTime: 15_000,
  });

  const runQuick = async (
    orderId: string,
    invoice: string,
    action: "poll_digiflazz" | "retry_dispatch",
    forceNewRef = false,
  ) => {
    setBusyId(orderId);
    setMsg(null);
    try {
      const res = await adminActionNataOrder({
        data: { orderId, action, ...(forceNewRef ? { forceNewRef: true } : {}) },
      });
      if ("needsForceConfirm" in res && res.needsForceConfirm) {
        setForceTarget({ orderId, invoice, reason: res.error });
        setMsg({ tone: "warning", text: res.error });
        return;
      }
      setMsg({
        tone: res.ok ? "good" : "bad",
        text: (res.ok ? res.message : res.error) || "Selesai.",
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["nata-order-queue"] }),
        qc.invalidateQueries({ queryKey: ["nata-admin-alerts-summary"] }),
        qc.invalidateQueries({ queryKey: ["nata-executive-dashboard"] }),
      ]);
    } catch {
      setMsg({ tone: "bad", text: "Gagal menjalankan tindakan ke server." });
    } finally {
      setBusyId(null);
    }
  };

  const items = data?.ok ? data.items ?? [] : [];

  return (
    <NataAdminShell
      activeNav="order-queue"
      title="Pesanan Butuh Tindakan"
      subtitle="Fokus bereskan pesanan gagal kirim, pending supplier, atau butuh review manual."
      actions={
        <>
          <a href={resolveNataHref("/admin/pesanan")} className="nata-btn-secondary !text-xs">
            Semua Pesanan
          </a>
          <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            Segarkan
          </button>
        </>
      }
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat antrean pesanan..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat antrean pesanan"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : items.length === 0 ? (
        <NataAdminStateBlock
          kind="empty"
          title="Tidak ada antrean gagal atau macet"
          description="Seluruh pesanan yang terpantau dalam kondisi lancar."
        />
      ) : (
        <div tabIndex={0} role="region" aria-label="Antrean pesanan butuh tindakan" className="nata-table-wrap">
          <table className="nata-table nata-table-stackable">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Produk & Tujuan</th>
                <th>Status & Pesan Supplier</th>
                <th>Aksi Cepat</th>
              </tr>
            </thead>
            <tbody>
              {items.map((o: any) => (
                <tr key={o.id}>
                  <td data-label="Invoice" className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                    {o.invoice_number}
                  </td>
                  <td data-label="Produk">
                    <div className="text-xs font-bold text-[var(--nata-text)]">
                      {o.game_name} · {o.product_name}
                    </div>
                    <div className="nata-mono text-[11px] text-[var(--nata-muted)]">
                      {o.target_combined} · {o.guest_whatsapp}
                    </div>
                  </td>
                  <td data-label="Status">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <NataAdminStatusBadge value={o.fulfillment_status} />
                      <span className="nata-mono text-[11px] text-[var(--nata-muted)]">
                        RC {o.provider_rc || "-"}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--nata-muted)]">
                      {o.provider_message || "Menunggu respons supplier"}
                    </div>
                  </td>
                  <td data-label="Aksi">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === o.id}
                        onClick={() => void runQuick(o.id, o.invoice_number, "poll_digiflazz")}
                        className="nata-btn-secondary !min-h-10 !px-3 !py-1.5 !text-xs"
                      >
                        {busyId === o.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                        Cek Status
                      </button>
                      {o.payment_status === "paid" ? (
                        <button
                          type="button"
                          disabled={busyId === o.id}
                          onClick={() => void runQuick(o.id, o.invoice_number, "retry_dispatch")}
                          className="nata-btn-primary !min-h-10 !px-3 !py-1.5 !text-xs"
                        >
                          Kirim Ulang
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <NataAdminConfirmDialog
        open={Boolean(forceTarget)}
        title={`Kirim Ulang Paksa ${forceTarget?.invoice ?? ""}?`}
        description={`${forceTarget?.reason ?? ""} Lanjutkan hanya jika Anda sudah memastikan di dashboard Digiflazz bahwa transaksi sebelumnya gagal/tidak masuk.`}
        confirmLabel="Ya, Kirim Ulang Paksa"
        busy={Boolean(busyId)}
        onCancel={() => setForceTarget(null)}
        onConfirm={async () => {
          if (!forceTarget) return;
          const t = forceTarget;
          setForceTarget(null);
          await runQuick(t.orderId, t.invoice, "retry_dispatch", true);
        }}
      />
    </NataAdminShell>
  );
}

/* ── Modul #4: Pusat Refund & Sengketa (Terkunci RPC Anti Over-Refund) ── */
export function NataRefundsModuleView() {
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [amountIdr, setAmountIdr] = useState("");
  const [method, setMethod] = useState<"transfer_bank" | "ewallet" | "qris_manual" | "poin_member">("ewallet");
  const [destination, setDestination] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  // Dialog penyelesaian refund oleh owner (bisa isi bukti transfer & catatan nyata)
  const [resolveTarget, setResolveTarget] = useState<{
    id: string;
    invoice: string;
    amountIdr: number;
    status: "completed" | "rejected";
  } | null>(null);
  const [proofRef, setProofRef] = useState("");
  const [adminNote, setAdminNote] = useState("");

  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-refunds"],
    queryFn: () => listNataRefunds(),
    staleTime: 15_000,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await createNataRefund({
        data: { invoiceNumber, amountIdr: Number(amountIdr) || 0, method, destination, reason },
      });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
      if (res.ok) {
        setInvoiceNumber("");
        setAmountIdr("");
        setDestination("");
        setReason("");
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["nata-refunds"] }),
          qc.invalidateQueries({ queryKey: ["nata-admin-alerts-summary"] }),
        ]);
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal mencatat pengajuan refund." });
    } finally {
      setBusy(false);
    }
  };

  const handleResolveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveTarget) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await updateNataRefundStatus({
        data: {
          refundId: resolveTarget.id,
          status: resolveTarget.status,
          proofReference: proofRef.trim(),
          adminNote: adminNote.trim(),
        },
      });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
      if (res.ok) {
        setResolveTarget(null);
        setProofRef("");
        setAdminNote("");
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["nata-refunds"] }),
          qc.invalidateQueries({ queryKey: ["nata-admin-alerts-summary"] }),
        ]);
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal memperbarui status refund." });
    } finally {
      setBusy(false);
    }
  };

  const isOwner = data?.ok && data.currentRole === "owner";

  return (
    <NataAdminShell
      activeNav="refunds"
      title="Pusat Refund & Sengketa"
      subtitle="Proses pengembalian dana secara aman (terkunci RPC anti refund tanpa bayar & anti over-refund)."
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat daftar refund..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat data refund"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleSubmit} className="nata-card space-y-3 p-5 lg:col-span-4">
            <h2 className="text-sm font-extrabold">Catat Pengajuan Refund</h2>
            <NataAdminField label="Nomor Invoice" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="NATA-..."
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Nominal Refund (Rp)" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  type="number"
                  min={1}
                  value={amountIdr}
                  onChange={(e) => setAmountIdr(e.target.value)}
                  placeholder="25000"
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Metode Pengembalian">
              {({ id }) => (
                <select
                  id={id}
                  value={method}
                  onChange={(e) => setMethod(e.target.value as any)}
                  className="nata-input !text-xs"
                >
                  <option value="ewallet">E-Wallet (DANA / GoPay / OVO / ShopeePay)</option>
                  <option value="transfer_bank">Transfer Bank</option>
                  <option value="qris_manual">QRIS Manual</option>
                  <option value="poin_member">Poin Member</option>
                </select>
              )}
            </NataAdminField>
            <NataAdminField label="Nomor / Rekening Tujuan" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="08... atau nomor rekening"
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Alasan Refund" required>
              {({ id }) => (
                <textarea
                  id={id}
                  required
                  minLength={3}
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Jelaskan kendala transaksi..."
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
              Buat Pengajuan Refund
            </button>
          </form>

          <div className="lg:col-span-8">
            <div tabIndex={0} role="region" aria-label="Daftar pengajuan refund" className="nata-table-wrap">
              <table className="nata-table nata-table-stackable">
                <thead>
                  <tr>
                    <th>Invoice & Alasan</th>
                    <th>Nominal & Tujuan</th>
                    <th>Status</th>
                    <th>Aksi Owner</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.items ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">
                        Belum ada riwayat refund.
                      </td>
                    </tr>
                  ) : (
                    (data?.items ?? []).map((r: any) => (
                      <tr key={r.id}>
                        <td data-label="Invoice">
                          <div className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                            {r.invoice_number}
                          </div>
                          <div className="text-[11px] text-[var(--nata-muted)]">{r.reason}</div>
                        </td>
                        <td data-label="Nominal">
                          <div className="nata-num text-xs font-bold">{formatIdr(r.amount_idr)}</div>
                          <div className="nata-mono text-[11px] text-[var(--nata-muted)]">
                            {r.method} · {r.destination_masked}
                          </div>
                        </td>
                        <td data-label="Status">
                          <NataAdminStatusBadge value={r.status} />
                          {r.proof_reference ? (
                            <div className="nata-mono mt-1 text-[10px] text-[var(--nata-muted)]">
                              Ref: {r.proof_reference}
                            </div>
                          ) : null}
                        </td>
                        <td data-label="Aksi">
                          {r.status === "requested" || r.status === "approved" ? (
                            isOwner ? (
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResolveTarget({
                                      id: r.id,
                                      invoice: r.invoice_number,
                                      amountIdr: Number(r.amount_idr),
                                      status: "completed",
                                    });
                                    setProofRef("");
                                    setAdminNote("");
                                  }}
                                  className="nata-btn-primary !min-h-10 !px-3 !py-1.5 !text-xs"
                                >
                                  Selesai
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResolveTarget({
                                      id: r.id,
                                      invoice: r.invoice_number,
                                      amountIdr: Number(r.amount_idr),
                                      status: "rejected",
                                    });
                                    setProofRef("");
                                    setAdminNote("");
                                  }}
                                  className="nata-btn-danger !min-h-10 !px-3 !py-1.5 !text-xs"
                                >
                                  Tolak
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-[var(--nata-muted)]">Menunggu Owner</span>
                            )
                          ) : (
                            <span className="text-xs text-[var(--nata-muted)]">Tuntas</span>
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
      )}

      <NataNativeDialog
        open={Boolean(resolveTarget)}
        onClose={() => setResolveTarget(null)}
        title={
          resolveTarget?.status === "completed"
            ? `Selesaikan Refund ${resolveTarget.invoice}`
            : `Tolak Refund ${resolveTarget?.invoice ?? ""}`
        }
      >
        <form onSubmit={handleResolveSubmit} className="space-y-3">
          <p className="text-xs text-[var(--nata-muted)]">
            Nominal:{" "}
            <strong className="text-[var(--nata-text)]">
              {formatIdr(resolveTarget?.amountIdr ?? 0)}
            </strong>
          </p>
          {resolveTarget?.status === "completed" ? (
            <NataAdminField label="Nomor Bukti / Referensi Transfer" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={proofRef}
                  onChange={(e) => setProofRef(e.target.value)}
                  placeholder="Contoh: TRF-BCA-20261226-01"
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
          ) : null}
          <NataAdminField label="Catatan Admin">
            {({ id }) => (
              <input
                id={id}
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder={
                  resolveTarget?.status === "completed"
                    ? "Dana telah ditransfer kembali ke pembeli"
                    : "Alasan penolakan pengajuan refund"
                }
                className="nata-input !text-xs"
              />
            )}
          </NataAdminField>
          <div className="flex justify-end gap-2 border-t border-[var(--nata-border)] pt-3">
            <button
              type="button"
              onClick={() => setResolveTarget(null)}
              className="nata-btn-secondary !text-xs"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className={
                resolveTarget?.status === "completed"
                  ? "nata-btn-primary !text-xs"
                  : "nata-btn-danger !text-xs"
              }
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              {resolveTarget?.status === "completed" ? "Konfirmasi Selesai" : "Konfirmasi Tolak"}
            </button>
          </div>
        </form>
      </NataNativeDialog>
    </NataAdminShell>
  );
}

/* ── Modul #5: Cari Bukti SN & Kirim Struk WA ── */
export function NataSnLookupModuleView() {
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-sn-lookup", query],
    queryFn: () => searchNataSnReceipts({ data: { query } }),
    staleTime: 15_000,
  });

  const formatReceiptText = (o: any) =>
    [
      `*Struk Resmi NataGamestore*`,
      `Invoice: ${o.invoice_number}`,
      `Produk: ${o.game_name} - ${o.product_name}`,
      `Tujuan: ${o.target_combined}`,
      `Total: ${formatIdr(o.payable_amount_idr)}`,
      `SN / Token: ${o.provider_sn || "-"}`,
      `Status: SUKSES`,
    ].join("\n");

  const copyWaReceipt = async (o: any) => {
    try {
      await navigator.clipboard.writeText(formatReceiptText(o));
      setCopiedId(o.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setMsg({ tone: "bad", text: "Browser memblokir akses clipboard. Salin manual dari kolom SN." });
    }
  };

  const sendDirectWa = async (o: any) => {
    setSendingId(o.id);
    setMsg(null);
    try {
      const res = await sendNataSnReceiptViaWa({ data: { orderId: o.id } });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
    } catch {
      setMsg({ tone: "bad", text: "Gagal mengirim struk ke WhatsApp Gateway." });
    } finally {
      setSendingId(null);
    }
  };

  return (
    <NataAdminShell
      activeNav="sn-lookup"
      title="Cari Bukti SN & Kirim Struk WA"
      subtitle="Cari nomor SN/Token PLN berdasarkan invoice, nomor WA, atau User ID lalu kirim langsung via OpenWA atau salin ke WhatsApp."
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      <div className="nata-card p-4">
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]"
          />
          <input
            type="search"
            aria-label="Cari invoice, nomor WA pembeli, User ID, atau potongan SN"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ketik nomor invoice, nomor WA pembeli, User ID, atau potongan SN..."
            className="nata-input !pl-9"
          />
        </div>
      </div>

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Mencari bukti SN..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal mencari bukti SN"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Coba Lagi
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (data?.items ?? []).length === 0 ? (
        <NataAdminStateBlock kind="empty" title="Tidak ada struk sukses yang cocok" />
      ) : (
        <div tabIndex={0} role="region" aria-label="Hasil pencarian SN dan struk" className="nata-table-wrap">
          <table className="nata-table nata-table-stackable">
            <thead>
              <tr>
                <th>Invoice & Produk</th>
                <th>Tujuan & WA</th>
                <th>Serial Number / Token</th>
                <th>Kirim Struk</th>
              </tr>
            </thead>
            <tbody>
              {(data?.items ?? []).map((o: any) => {
                const waUrl = buildSafeWaMeUrl(o.guest_whatsapp, formatReceiptText(o));
                return (
                  <tr key={o.id}>
                    <td data-label="Invoice">
                      <div className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                        {o.invoice_number}
                      </div>
                      <div className="text-xs font-semibold">
                        {o.game_name} · {o.product_name}
                      </div>
                    </td>
                    <td data-label="Tujuan" className="nata-mono text-xs">
                      <div>{o.target_combined}</div>
                      <div className="text-[11px] text-[var(--nata-muted)]">{o.guest_whatsapp}</div>
                    </td>
                    <td data-label="SN" className="nata-mono break-all text-xs font-bold na-ink-good">
                      {o.provider_sn || "-"}
                    </td>
                    <td data-label="Aksi">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={sendingId === o.id}
                          onClick={() => void sendDirectWa(o)}
                          className="nata-btn-primary !min-h-10 !px-3 !py-1.5 !text-xs"
                        >
                          {sendingId === o.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                          ) : (
                            <Send className="h-3.5 w-3.5" aria-hidden />
                          )}
                          Kirim WA
                        </button>
                        <button
                          type="button"
                          onClick={() => void copyWaReceipt(o)}
                          className="nata-btn-secondary !min-h-10 !px-3 !py-1.5 !text-xs"
                        >
                          {copiedId === o.id ? (
                            <CheckCircle2 className="h-3.5 w-3.5 na-ink-good" aria-hidden />
                          ) : (
                            <Copy className="h-3.5 w-3.5" aria-hidden />
                          )}
                          {copiedId === o.id ? "Tersalin" : "Salin"}
                        </button>
                        {waUrl ? (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="nata-btn-secondary !min-h-10 !px-3 !py-1.5 !text-xs"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                            wa.me
                          </a>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </NataAdminShell>
  );
}

/* ── Modul #6: Blokir Akun / Nomor Spam (Blacklist & Whitelist) ── */
export function NataTargetRulesModuleView() {
  const [ruleType, setRuleType] = useState<"blacklist" | "whitelist">("blacklist");
  const [targetKind, setTargetKind] = useState<"whatsapp" | "user_id" | "ip">("whatsapp");
  const [targetValue, setTargetValue] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; value: string } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-target-rules"],
    queryFn: () => listNataTargetRules(),
    staleTime: 15_000,
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await upsertNataTargetRule({ data: { ruleType, targetKind, targetValue, reason } });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
      if (res.ok) {
        setTargetValue("");
        setReason("");
        await qc.invalidateQueries({ queryKey: ["nata-target-rules"] });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan aturan target." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="target-rules"
      title="Blokir Akun / Nomor Spam"
      subtitle="Cegah nomor WhatsApp, User ID game, atau alamat IP spammer sebelum mereka membuat tagihan QRIS."
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat aturan blokir target..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat aturan target"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleAdd} className="nata-card space-y-3 p-5 lg:col-span-4">
            <h2 className="text-sm font-extrabold">Tambah Aturan Baru</h2>
            <NataAdminField label="Jenis Aturan">
              {({ id }) => (
                <select
                  id={id}
                  value={ruleType}
                  onChange={(e) => setRuleType(e.target.value as any)}
                  className="nata-input !text-xs"
                >
                  <option value="blacklist">Blacklist (Blokir Otomatis di Checkout)</option>
                  <option value="whitelist">Whitelist (Tandai Pelanggan VIP)</option>
                </select>
              )}
            </NataAdminField>
            <NataAdminField label="Jenis Target">
              {({ id }) => (
                <select
                  id={id}
                  value={targetKind}
                  onChange={(e) => setTargetKind(e.target.value as any)}
                  className="nata-input !text-xs"
                >
                  <option value="whatsapp">Nomor WhatsApp</option>
                  <option value="user_id">User ID Game</option>
                  <option value="ip">Alamat IP</option>
                </select>
              )}
            </NataAdminField>
            <NataAdminField label="Nilai Target" required>
              {({ id }) => (
                <input
                  id={id}
                  required
                  value={targetValue}
                  onChange={(e) => setTargetValue(e.target.value)}
                  placeholder="Contoh: 081234567890"
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
            <NataAdminField label="Alasan">
              {({ id }) => (
                <input
                  id={id}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Mis. spam tagihan palsu"
                  className="nata-input !text-xs"
                />
              )}
            </NataAdminField>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              Simpan Aturan
            </button>
          </form>

          <div
            tabIndex={0}
            role="region"
            aria-label="Daftar nomor dan ID terblokir"
            className="nata-table-wrap lg:col-span-8"
          >
            <table className="nata-table nata-table-stackable">
              <thead>
                <tr>
                  <th>Jenis</th>
                  <th>Target</th>
                  <th>Alasan</th>
                  <th>Hapus</th>
                </tr>
              </thead>
              <tbody>
                {(data?.items ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">
                      Belum ada nomor atau ID yang diblokir.
                    </td>
                  </tr>
                ) : (
                  (data?.items ?? []).map((r: any) => (
                    <tr key={r.id}>
                      <td data-label="Jenis">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <NataAdminStatusBadge value={r.rule_type} />
                          <span className="nata-mono text-[11px] text-[var(--nata-muted)]">
                            {r.target_kind}
                          </span>
                        </div>
                      </td>
                      <td data-label="Target" className="nata-mono text-xs font-bold">
                        {r.target_value}
                      </td>
                      <td data-label="Alasan" className="text-xs text-[var(--nata-muted)]">
                        {r.reason || "-"}
                      </td>
                      <td data-label="Hapus">
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ id: r.id, value: r.target_value })}
                          aria-label={`Hapus aturan untuk ${r.target_value}`}
                          className="na-icon-btn na-icon-btn-danger"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <NataAdminConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Hapus Aturan untuk ${deleteTarget?.value ?? ""}?`}
        description="Target ini tidak lagi diblokir atau ditandai VIP pada transaksi berikutnya."
        confirmLabel="Ya, Hapus Aturan"
        busy={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setBusy(true);
          try {
            await deleteNataTargetRule({ data: { id: deleteTarget.id } });
            setMsg({ tone: "good", text: "Aturan target berhasil dihapus." });
            await qc.invalidateQueries({ queryKey: ["nata-target-rules"] });
          } catch {
            setMsg({ tone: "bad", text: "Gagal menghapus aturan target." });
          } finally {
            setBusy(false);
            setDeleteTarget(null);
          }
        }}
      />
    </NataAdminShell>
  );
}

/* ── Modul #7: Cek Sinkron Otomatis (Monitor Rekonsiliasi) ── */
export function NataReconcileMonitorModuleView() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-reconcile-monitor"],
    queryFn: () => getNataReconcileMonitor(),
    staleTime: 15_000,
  });

  const runNow = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await triggerNataManualReconcile();
      setMsg({ tone: "good", text: res.message });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["nata-reconcile-monitor"] }),
        qc.invalidateQueries({ queryKey: ["nata-admin-alerts-summary"] }),
        qc.invalidateQueries({ queryKey: ["nata-executive-dashboard"] }),
      ]);
    } catch {
      setMsg({ tone: "bad", text: "Gagal menjalankan rekonsiliasi manual." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="reconcile-monitor"
      title="Cek Sinkron Otomatis"
      subtitle="Pantau pengecekan otomatis mutasi QRIS, top-up saldo member, dan pengiriman Digiflazz, atau picu manual sekarang."
      actions={
        <button
          type="button"
          disabled={busy || (data && !data.ok)}
          onClick={() => void runNow()}
          className="nata-btn-primary !text-xs"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          )}
          Jalankan Sinkron Sekarang
        </button>
      }
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat riwayat sinkronisasi..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat monitor rekonsiliasi"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />
      ) : (
        <>
          <NataAdminMetricStrip
            items={[
              {
                label: "Tagihan Menunggu QRIS",
                value: String(data?.waitingPaymentCount ?? 0),
                hint: "Dicek ulang setiap menit (:37)",
              },
              {
                label: "Lunas Diproses Supplier",
                value: String(data?.pendingFulfillmentCount ?? 0),
                hint: "Termasuk pemulihan antrean dispatching macet",
                tone: (data?.pendingFulfillmentCount ?? 0) > 0 ? "warning" : "good",
              },
            ]}
          />

          <div
            tabIndex={0}
            role="region"
            aria-label="Riwayat eksekusi rekonsiliasi"
            className="nata-table-wrap"
          >
            <table className="nata-table nata-table-stackable">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Pemicu</th>
                  <th>Ringkasan</th>
                  <th>Durasi</th>
                </tr>
              </thead>
              <tbody>
                {(data?.runs ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">
                      Belum ada riwayat rekonsiliasi tercatat. Cron otomatis berjalan pada detik :37 setiap menit.
                    </td>
                  </tr>
                ) : (
                  (data?.runs ?? []).map((r: any) => (
                    <tr key={r.id}>
                      <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">
                        {new Date(r.created_at).toLocaleString("id-ID")}
                      </td>
                      <td data-label="Pemicu">
                        <NataAdminStatusBadge
                          label={r.trigger_source === "manual_admin" ? "Manual Admin" : "Cron Otomatis"}
                          tone={r.trigger_source === "manual_admin" ? "warning" : "neutral"}
                        />
                      </td>
                      <td data-label="Ringkasan" className="text-xs">
                        {r.summary}
                      </td>
                      <td data-label="Durasi" className="nata-mono text-xs">
                        {r.duration_ms} ms
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </NataAdminShell>
  );
}
