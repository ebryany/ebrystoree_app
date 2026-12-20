import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Copy, Loader2, Plus, RefreshCw, Search, Trash2 } from "@/components/icons/lucide-compat";
import {
  createNataRefund,
  deleteNataTargetRule,
  getNataOrderQueue,
  getNataReconcileMonitor,
  listNataRefunds,
  listNataTargetRules,
  searchNataSnReceipts,
  triggerNataManualReconcile,
  updateNataRefundStatus,
  upsertNataTargetRule,
} from "@/lib/natagamestore/admin-suite-ops.functions";
import { adminActionNataOrder } from "@/lib/natagamestore/admin.functions";
import { formatIdr } from "@/lib/natagamestore/types";
import { NataAdminShell } from "../nata-admin-shell";

/* ── Modul #3: Pesanan Butuh Tindakan (Antrean Gagal, Pending & Review) ── */
export function NataOrderQueueModuleView() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const qc = useQueryClient();
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["nata-order-queue"],
    queryFn: () => getNataOrderQueue(),
    staleTime: 15_000,
  });

  const runQuick = async (orderId: string, action: "poll_digiflazz" | "retry_dispatch") => {
    setBusyId(orderId);
    setMsg(null);
    try {
      const res = await adminActionNataOrder({ data: { orderId, action } });
      setMsg((res.ok ? res.message : res.error) || "Selesai.");
      await qc.invalidateQueries({ queryKey: ["nata-order-queue"] });
    } finally {
      setBusyId(null);
    }
  };

  const items = data?.items ?? [];

  return (
    <NataAdminShell
      activeNav="order-queue"
      title="Pesanan Butuh Tindakan"
      subtitle="Fokus bereskan pesanan gagal kirim, pending supplier, atau butuh review manual."
      actions={
        <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
          <RefreshCw className="h-3.5 w-3.5" />
          Segarkan
        </button>
      }
    >
      {msg ? <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-4 py-2.5 text-xs font-semibold">{msg}</div> : null}

      <div className="nata-table-wrap">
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
            {isLoading ? (
              <tr><td colSpan={4} className="text-center text-xs text-[var(--nata-muted)]">Memuat antrean...</td></tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-10 text-center text-xs text-emerald-300 font-semibold">
                  Semua pesanan lancar! Tidak ada antrean gagal atau macet saat ini.
                </td>
              </tr>
            ) : (
              items.map((o: any) => (
                <tr key={o.id}>
                  <td data-label="Invoice" className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                    {o.invoice_number}
                  </td>
                  <td data-label="Produk">
                    <div className="text-xs font-bold">{o.game_name} · {o.product_name}</div>
                    <div className="nata-mono text-[11px] text-[var(--nata-muted)]">{o.target_combined} · {o.guest_whatsapp}</div>
                  </td>
                  <td data-label="Status">
                    <div className="text-xs font-bold">{o.fulfillment_status} ({o.provider_rc || "-"})</div>
                    <div className="text-[11px] text-[var(--nata-muted)]">{o.provider_message || "Menunggu respons supplier"}</div>
                  </td>
                  <td data-label="Aksi">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === o.id}
                        onClick={() => void runQuick(o.id, "poll_digiflazz")}
                        className="nata-btn-secondary !py-1 !px-2.5 !text-[11px]"
                      >
                        Cek Status
                      </button>
                      {o.payment_status === "paid" ? (
                        <button
                          type="button"
                          disabled={busyId === o.id}
                          onClick={() => void runQuick(o.id, "retry_dispatch")}
                          className="nata-btn-primary !py-1 !px-2.5 !text-[11px]"
                        >
                          Kirim Ulang
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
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
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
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
      setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
      if (res.ok) {
        setInvoiceNumber("");
        setAmountIdr("");
        setDestination("");
        setReason("");
        await qc.invalidateQueries({ queryKey: ["nata-refunds"] });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="refunds"
      title="Pusat Refund & Sengketa"
      subtitle="Proses pengembalian dana secara aman (terkunci RPC anti refund tanpa bayar & anti over-refund)."
    >
      {msg ? (
        <div className={`rounded-xl px-4 py-3 text-xs font-semibold ${msg.ok ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300" : "border border-rose-500/35 bg-rose-500/10 text-rose-300"}`}>
          {msg.text}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleSubmit} className="nata-card space-y-3 p-5 lg:col-span-4">
          <h2 className="text-sm font-extrabold">Catat Pengajuan Refund</h2>
          <input required value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="Nomor Invoice (mis. NATA-...)" className="nata-input nata-mono !text-xs" />
          <input required type="number" min={1} value={amountIdr} onChange={(e) => setAmountIdr(e.target.value)} placeholder="Nominal Refund (Rp)" className="nata-input nata-mono !text-xs" />
          <select value={method} onChange={(e) => setMethod(e.target.value as any)} className="nata-input !text-xs">
            <option value="ewallet">E-Wallet (DANA / GoPay / OVO / ShopeePay)</option>
            <option value="transfer_bank">Transfer Bank</option>
            <option value="qris_manual">QRIS Manual</option>
            <option value="poin_member">Poin Member</option>
          </select>
          <input required value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Nomor tujuan transfer balik" className="nata-input !text-xs" />
          <textarea required rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Alasan refund (min. 3 karakter)" className="nata-input !text-xs" />
          <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Buat Pengajuan Refund
          </button>
        </form>

        <div className="lg:col-span-8">
          <div className="nata-table-wrap">
            <table className="nata-table nata-table-stackable">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Nominal & Tujuan</th>
                  <th>Status</th>
                  <th>Aksi Owner</th>
                </tr>
              </thead>
              <tbody>
                {(data?.items ?? []).length === 0 ? (
                  <tr><td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">Belum ada riwayat refund.</td></tr>
                ) : (
                  (data?.items ?? []).map((r: any) => (
                    <tr key={r.id}>
                      <td data-label="Invoice">
                        <div className="nata-mono text-xs font-bold text-[var(--nata-accent)]">{r.invoice_number}</div>
                        <div className="text-[11px] text-[var(--nata-muted)]">{r.reason}</div>
                      </td>
                      <td data-label="Nominal">
                        <div className="nata-num text-xs font-bold">{formatIdr(r.amount_idr)}</div>
                        <div className="nata-mono text-[11px] text-[var(--nata-muted)]">{r.method} · {r.destination_masked}</div>
                      </td>
                      <td data-label="Status">
                        <span className="rounded bg-[var(--nata-surface-2)] px-2 py-0.5 text-[11px] font-bold">{r.status}</span>
                      </td>
                      <td data-label="Aksi">
                        {r.status === "requested" || r.status === "approved" ? (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await updateNataRefundStatus({ data: { refundId: r.id, status: "completed", proofReference: "TRANSFER-OK", adminNote: "" } });
                                setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
                                await qc.invalidateQueries({ queryKey: ["nata-refunds"] });
                              }}
                              className="nata-btn-primary !py-1 !px-2.5 !text-[11px]"
                            >
                              Selesai
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await updateNataRefundStatus({ data: { refundId: r.id, status: "rejected", proofReference: "", adminNote: "Ditolak owner" } });
                                setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
                                await qc.invalidateQueries({ queryKey: ["nata-refunds"] });
                              }}
                              className="nata-btn-secondary !py-1 !px-2.5 !text-[11px] text-rose-300"
                            >
                              Tolak
                            </button>
                          </div>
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
    </NataAdminShell>
  );
}

/* ── Modul #5: Cari Bukti SN & Kirim Struk WA ── */
export function NataSnLookupModuleView() {
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ["nata-sn-lookup", query],
    queryFn: () => searchNataSnReceipts({ data: { query } }),
    staleTime: 15_000,
  });

  const copyWaReceipt = async (o: any) => {
    const text = [
      `*Struk Resmi NataGamestore*`,
      `Invoice: ${o.invoice_number}`,
      `Produk: ${o.game_name} - ${o.product_name}`,
      `Tujuan: ${o.target_combined}`,
      `Total: ${formatIdr(o.payable_amount_idr)}`,
      `SN / Token: ${o.provider_sn || "-"}`,
      `Status: SUKSES`,
    ].join("\n");
    await navigator.clipboard.writeText(text);
    setCopiedId(o.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <NataAdminShell
      activeNav="sn-lookup"
      title="Cari Bukti SN & Kirim Struk WA"
      subtitle="Cari nomor SN/Token PLN 20-digit berdasarkan invoice, nomor WA, atau User ID lalu salin pesan struk ke pembeli."
    >
      <div className="nata-card p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ketik nomor invoice, nomor WA pembeli, User ID, atau potongan SN..."
            className="nata-input !pl-9"
          />
        </div>
      </div>

      <div className="nata-table-wrap">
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
            {isLoading ? (
              <tr><td colSpan={4} className="text-center text-xs text-[var(--nata-muted)]">Mencari...</td></tr>
            ) : (data?.items ?? []).length === 0 ? (
              <tr><td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">Tidak ada struk sukses yang cocok.</td></tr>
            ) : (
              (data?.items ?? []).map((o: any) => (
                <tr key={o.id}>
                  <td data-label="Invoice">
                    <div className="nata-mono text-xs font-bold text-[var(--nata-accent)]">{o.invoice_number}</div>
                    <div className="text-xs font-semibold">{o.game_name} · {o.product_name}</div>
                  </td>
                  <td data-label="Tujuan" className="nata-mono text-xs">
                    <div>{o.target_combined}</div>
                    <div className="text-[11px] text-[var(--nata-muted)]">{o.guest_whatsapp}</div>
                  </td>
                  <td data-label="SN" className="nata-mono text-xs font-bold text-emerald-300 break-all">
                    {o.provider_sn || "-"}
                  </td>
                  <td data-label="Aksi">
                    <button type="button" onClick={() => void copyWaReceipt(o)} className="nata-btn-secondary !py-1.5 !px-3 !text-xs">
                      {copiedId === o.id ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedId === o.id ? "Tersalin!" : "Salin Pesan WA"}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </NataAdminShell>
  );
}

/* ── Modul #6: Blokir Akun / Nomor Spam (Blacklist & Whitelist) ── */
export function NataTargetRulesModuleView() {
  const [ruleType, setRuleType] = useState<"blacklist" | "whitelist">("blacklist");
  const [targetKind, setTargetKind] = useState<"whatsapp" | "user_id" | "ip">("whatsapp");
  const [targetValue, setTargetValue] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["nata-target-rules"],
    queryFn: () => listNataTargetRules(),
    staleTime: 15_000,
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await upsertNataTargetRule({ data: { ruleType, targetKind, targetValue, reason } });
    setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
    if (res.ok) {
      setTargetValue("");
      setReason("");
      await qc.invalidateQueries({ queryKey: ["nata-target-rules"] });
    }
  };

  return (
    <NataAdminShell
      activeNav="target-rules"
      title="Blokir Akun / Nomor Spam"
      subtitle="Cegah nomor WhatsApp, User ID game, atau alamat IP spammer sebelum mereka membuat tagihan QRIS."
    >
      {msg ? <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${msg.ok ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300" : "border border-rose-500/35 bg-rose-500/10 text-rose-300"}`}>{msg.text}</div> : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleAdd} className="nata-card space-y-3 p-5 lg:col-span-4">
          <h2 className="text-sm font-extrabold">Tambah Aturan Baru</h2>
          <select value={ruleType} onChange={(e) => setRuleType(e.target.value as any)} className="nata-input !text-xs">
            <option value="blacklist">Blacklist (Blokir Otomatis di Checkout)</option>
            <option value="whitelist">Whitelist (Tandai Pelanggan VIP)</option>
          </select>
          <select value={targetKind} onChange={(e) => setTargetKind(e.target.value as any)} className="nata-input !text-xs">
            <option value="whatsapp">Nomor WhatsApp</option>
            <option value="user_id">User ID Game</option>
            <option value="ip">Alamat IP</option>
          </select>
          <input required value={targetValue} onChange={(e) => setTargetValue(e.target.value)} placeholder="Contoh: 081234567890" className="nata-input nata-mono !text-xs" />
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Alasan (mis. spam tagihan palsu)" className="nata-input !text-xs" />
          <button type="submit" className="nata-btn-primary w-full !text-xs">Simpan Aturan</button>
        </form>

        <div className="lg:col-span-8 nata-table-wrap">
          <table className="nata-table nata-table-stackable">
            <thead>
              <tr><th>Jenis</th><th>Target</th><th>Alasan</th><th>Hapus</th></tr>
            </thead>
            <tbody>
              {(data?.items ?? []).length === 0 ? (
                <tr><td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">Belum ada nomor/ID yang diblokir.</td></tr>
              ) : (
                (data?.items ?? []).map((r: any) => (
                  <tr key={r.id}>
                    <td data-label="Jenis">
                      <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${r.rule_type === "blacklist" ? "bg-rose-500/15 text-rose-300" : "bg-emerald-500/15 text-emerald-300"}`}>
                        {r.rule_type} · {r.target_kind}
                      </span>
                    </td>
                    <td data-label="Target" className="nata-mono text-xs font-bold">{r.target_value}</td>
                    <td data-label="Alasan" className="text-xs text-[var(--nata-muted)]">{r.reason || "-"}</td>
                    <td data-label="Hapus">
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteNataTargetRule({ data: { id: r.id } });
                          await qc.invalidateQueries({ queryKey: ["nata-target-rules"] });
                        }}
                        className="text-rose-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </NataAdminShell>
  );
}

/* ── Modul #7: Cek Sinkron Otomatis (Monitor Rekonsiliasi) ── */
export function NataReconcileMonitorModuleView() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["nata-reconcile-monitor"],
    queryFn: () => getNataReconcileMonitor(),
    staleTime: 15_000,
  });

  const runNow = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await triggerNataManualReconcile();
      setMsg(res.message);
      await qc.invalidateQueries({ queryKey: ["nata-reconcile-monitor"] });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="reconcile-monitor"
      title="Cek Sinkron Otomatis"
      subtitle="Pantau pengecekan otomatis mutasi QRIS & pengiriman Digiflazz, atau picu pengecekan manual sekarang."
      actions={
        <button type="button" disabled={busy} onClick={() => void runNow()} className="nata-btn-primary !text-xs">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Jalankan Sinkron Sekarang
        </button>
      }
    >
      {msg ? <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">{msg}</div> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="nata-card p-4">
          <div className="text-xs text-[var(--nata-muted)]">Tagihan Menunggu Pembayaran QRIS</div>
          <div className="nata-num mt-1 text-2xl font-extrabold">{data?.waitingPaymentCount ?? 0}</div>
        </div>
        <div className="nata-card p-4">
          <div className="text-xs text-[var(--nata-muted)]">Pesanan Lunas Sedang Diproses Supplier</div>
          <div className="nata-num mt-1 text-2xl font-extrabold">{data?.pendingFulfillmentCount ?? 0}</div>
        </div>
      </div>

      <div className="nata-table-wrap">
        <table className="nata-table nata-table-stackable">
          <thead>
            <tr><th>Waktu</th><th>Pemicu</th><th>Ringkasan</th><th>Durasi</th></tr>
          </thead>
          <tbody>
            {(data?.runs ?? []).length === 0 ? (
              <tr><td colSpan={4} className="py-8 text-center text-xs text-[var(--nata-muted)]">Belum ada riwayat rekonsiliasi manual. Cron otomatis berjalan di detik :37 setiap menit.</td></tr>
            ) : (
              (data?.runs ?? []).map((r: any) => (
                <tr key={r.id}>
                  <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">{new Date(r.created_at).toLocaleString("id-ID")}</td>
                  <td data-label="Pemicu" className="text-xs font-bold">{r.trigger_source}</td>
                  <td data-label="Ringkasan" className="text-xs">{r.summary}</td>
                  <td data-label="Durasi" className="nata-mono text-xs">{r.duration_ms} ms</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </NataAdminShell>
  );
}
