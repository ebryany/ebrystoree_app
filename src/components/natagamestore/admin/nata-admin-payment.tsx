import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "@/components/icons/lucide-compat";
import type { NataCustomPaymentMethod } from "@/lib/natagamestore/admin-modules";
import {
  getNataCustomPaymentMethods,
  saveNataCustomPaymentMethods,
} from "@/lib/natagamestore/admin-suite-ops.functions";
import {
  checkNataQrisTokenAction,
  getNataPaymentAdminStatus,
  saveNataPaymentConfig,
  updateNataQrisTokenAction,
} from "@/lib/natagamestore/admin.functions";
import { formatIdr } from "@/lib/natagamestore/types";
import { NataAdminShell } from "./nata-admin-shell";

export function NataAdminPaymentView() {
  const [enabled, setEnabled] = useState(false);
  const [merchantLabel, setMerchantLabel] = useState("NataGamestore QRIS");
  const [baseUrl, setBaseUrl] = useState("http://127.0.0.1:3046");
  const [apiKey, setApiKey] = useState("");
  const [staticQris, setStaticQris] = useState("");
  const [minAmount, setMinAmount] = useState("1000");
  const [maxAmount, setMaxAmount] = useState("500000");
  const [expiryMin, setExpiryMin] = useState("15");
  const [feeFlat, setFeeFlat] = useState("0");
  const [feePct, setFeePct] = useState("0");

  const [newToken, setNewToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [customMethods, setCustomMethods] = useState<NataCustomPaymentMethod[]>([]);
  const [customBusy, setCustomBusy] = useState(false);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["nata-admin-payment"],
    queryFn: () => getNataPaymentAdminStatus(),
    staleTime: 15_000,
  });

  const { data: customData } = useQuery({
    queryKey: ["nata-custom-payment-methods"],
    queryFn: () => getNataCustomPaymentMethods(),
    staleTime: 20_000,
  });

  useEffect(() => {
    if (customData?.ok) setCustomMethods(customData.methods);
  }, [customData]);

  const d = data && !data.unauthenticated ? data : null;

  useEffect(() => {
    if (!d) return;
    setEnabled(d.enabled);
    setMerchantLabel(d.merchantLabel);
    setBaseUrl(d.baseUrl);
    setMinAmount(String(d.minAmountIdr));
    setMaxAmount(String(d.maxAmountIdr));
    setExpiryMin(String(d.expiryMinutes));
    setFeeFlat(String(d.adminFeeFlatIdr));
    setFeePct(String(d.adminFeePercent));
  }, [d]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await saveNataPaymentConfig({
        data: {
          enabled,
          merchantLabel: merchantLabel.trim(),
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim(),
          staticQris: staticQris.trim(),
          minAmountIdr: Number(minAmount) || 1000,
          maxAmountIdr: Number(maxAmount) || 500_000,
          expiryMinutes: Number(expiryMin) || 15,
          adminFeeFlatIdr: Number(feeFlat) || 0,
          adminFeePercent: Number(feePct) || 0,
        },
      });
      if (res.ok) {
        setApiKey("");
        setStaticQris("");
        setMsg({ ok: true, text: "Konfigurasi QRIS ShopeePay khusus NataGamestore tersimpan & terenkripsi." });
        await qc.invalidateQueries({ queryKey: ["nata-admin-payment"] });
      } else {
        setMsg({ ok: false, text: res.error });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCheckToken = async () => {
    setTokenBusy(true);
    setMsg(null);
    try {
      const res = await checkNataQrisTokenAction();
      if (res.ok) {
        setMsg({
          ok: res.valid,
          text: `${res.message} (${res.latencyMs} ms)`,
        });
        await qc.invalidateQueries({ queryKey: ["nata-admin-payment"] });
      } else {
        setMsg({ ok: false, text: res.error });
      }
    } finally {
      setTokenBusy(false);
    }
  };

  const handleUpdateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newToken.trim()) return;
    setTokenBusy(true);
    setMsg(null);
    try {
      const res = await updateNataQrisTokenAction({ data: { token: newToken.trim() } });
      if (res.ok) {
        setNewToken("");
        setMsg({ ok: true, text: res.message });
        await qc.invalidateQueries({ queryKey: ["nata-admin-payment"] });
      } else {
        setMsg({ ok: false, text: res.error });
      }
    } finally {
      setTokenBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="payment"
      title="Pembayaran QRIS Khusus NataGamestore"
      subtitle="Terhubung ke akun Shopee Partner milik owner NataGamestore melalui sidecar terisolasi (port 3046) dengan 0% MDR UMI."
    >
      {msg ? (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold ${
            msg.ok
              ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
              : "border border-rose-500/35 bg-rose-500/10 text-rose-200"
          }`}
        >
          {msg.text}
        </div>
      ) : null}

      {/* Ringkasan Status Sidecar & Token */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="nata-card p-4">
          <div className="text-xs text-[var(--nata-muted)]">Status Gateway</div>
          <div className="mt-1.5 flex items-center gap-2 text-sm font-bold text-[var(--nata-text)]">
            <QrCode className="h-4 w-4 text-[var(--nata-accent)]" />
            {d?.ready ? "Aktif & Siap" : "Belum Lengkap"}
          </div>
          <div className="nata-mono mt-1 text-[11px] text-[var(--nata-muted)]">
            Sidecar: {d?.baseUrl ?? "http://127.0.0.1:3046"}
          </div>
        </div>

        <div className="nata-card p-4">
          <div className="text-xs text-[var(--nata-muted)]">Sesi Token Shopee Partner</div>
          <div className="mt-1.5 flex items-center gap-2 text-sm font-bold">
            <ShieldCheck className={`h-4 w-4 ${d?.lastTokenValid ? "text-emerald-400" : "text-amber-400"}`} />
            <span className={d?.lastTokenValid ? "text-emerald-300" : "text-amber-300"}>
              {d?.lastTokenValid === true ? "Token Valid" : d?.lastTokenValid === false ? "Perlu Perbarui Token" : "Belum Dicek"}
            </span>
          </div>
          <div className="mt-1 truncate text-[11px] text-[var(--nata-muted)]">
            {d?.lastTokenMessage || "Klik Cek Token untuk menguji koneksi sidecar."}
          </div>
        </div>

        <div className="nata-card p-4">
          <div className="text-xs text-[var(--nata-muted)]">Reservasi Kode Unik Aktif</div>
          <div className="nata-num mt-1.5 text-2xl font-extrabold text-[var(--nata-text)]">
            {d?.activeReservations ?? 0}
          </div>
          <div className="text-[11px] text-[var(--nata-muted)]">Pool terpisah dari Ebrystore</div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Form Konfigurasi Merchant QRIS */}
        <form onSubmit={handleSave} className="nata-card space-y-4 p-5 lg:col-span-7">
          <h2 className="text-sm font-bold text-[var(--nata-text)]">Konfigurasi QRIS Merchant</h2>

          <label className="flex items-center gap-2.5 rounded-lg border border-[var(--nata-border)] bg-[#0d121c] px-3.5 py-2.5 text-xs font-semibold">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            Aktifkan Pembayaran ShopeePay QRIS Otomatis di Storefront NataGamestore
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold">Label Merchant (Tampil ke Pembeli)</label>
              <input value={merchantLabel} onChange={(e) => setMerchantLabel(e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">URL Sidecar Khusus Teman</label>
              <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold">
              API Key Sidecar {d?.apiKeyPreview ? `(Tersimpan: ${d.apiKeyPreview})` : "*"}
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={d?.hasApiKey ? "Biarkan kosong bila tidak ingin mengganti" : "Tempel API Key sidecar port 3046"}
              className="nata-input nata-mono mt-1 !text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-bold">
              String QRIS Statis Akun Shopee Partner Teman {d?.staticQrisPreview ? `(Tersimpan: ${d.staticQrisPreview})` : "*"}
            </label>
            <p className="mt-0.5 text-[11px] text-[var(--nata-muted)]">
              Scan/decode gambar QRIS Statis Shopee Partner milik teman menjadi string EMVCo berawalan <code>000201...</code>.
            </p>
            <textarea
              rows={3}
              value={staticQris}
              onChange={(e) => setStaticQris(e.target.value)}
              placeholder={d?.hasStaticQris ? "Biarkan kosong bila tidak ingin mengganti QRIS statis" : "00020101021126..."}
              className="nata-input nata-mono mt-1 !text-xs"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-bold">Min Transaksi (Rp)</label>
              <input type="number" value={minAmount} onChange={(e) => setMinAmount(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Maks UMI 0% (Rp)</label>
              <input type="number" value={maxAmount} onChange={(e) => setMaxAmount(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Kedaluwarsa (Menit)</label>
              <input type="number" min={5} max={30} value={expiryMin} onChange={(e) => setExpiryMin(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold">Biaya Admin Flat ke Pembeli (Rp)</label>
              <input type="number" min={0} value={feeFlat} onChange={(e) => setFeeFlat(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Biaya Admin Persen (%)</label>
              <input type="number" min={0} max={10} step="0.1" value={feePct} onChange={(e) => setFeePct(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
          </div>

          <button type="submit" disabled={busy} className="nata-btn-primary">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            Simpan Pengaturan QRIS
          </button>
        </form>

        {/* Panel Token Sesi Shopee Partner */}
        <div className="space-y-4 lg:col-span-5">
          <div className="nata-card space-y-4 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--nata-text)]">Token Sesi Shopee Partner</h2>
              <button
                type="button"
                onClick={handleCheckToken}
                disabled={tokenBusy}
                className="nata-btn-secondary !py-1.5 !px-3 !text-xs"
              >
                {tokenBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                Cek Token
              </button>
            </div>
            <p className="text-xs text-[var(--nata-muted)]">
              Login ke akun Shopee Partner milik owner NataGamestore menggunakan ekstensi Chrome pengambil token, lalu tempel token sesi di bawah untuk dikirim langsung ke sidecar port 3046.
            </p>
            <form onSubmit={handleUpdateToken} className="space-y-3">
              <textarea
                rows={4}
                required
                value={newToken}
                onChange={(e) => setNewToken(e.target.value)}
                placeholder="Tempel token sesi (mis. B:...) dari ekstensi Shopee Partner"
                className="nata-input nata-mono !text-xs"
              />
              <button type="submit" disabled={tokenBusy || !newToken.trim()} className="nata-btn-primary w-full !text-xs">
                <KeyRound className="h-4 w-4" />
                Perbarui Token Sidecar
              </button>
            </form>
          </div>

          <div className="nata-card p-5">
            <h2 className="text-sm font-bold text-[var(--nata-text)]">Log Reservasi Kode Unik Terakhir</h2>
            <div className="mt-3 space-y-2 text-xs">
              {(d?.recentReservations ?? []).length === 0 ? (
                <p className="text-[var(--nata-muted)]">Belum ada riwayat tagihan QRIS.</p>
              ) : (
                (d?.recentReservations ?? []).map((r: any) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-2 border-b border-[var(--nata-border)] pb-2 last:border-none"
                  >
                    <div>
                      <span className="nata-mono font-bold text-[var(--nata-text)]">
                        {formatIdr(r.payable_amount)}
                      </span>
                      <span className="ml-1.5 text-[11px] text-[var(--nata-muted)]">
                        (+{r.unique_code})
                      </span>
                    </div>
                    <span className="rounded bg-[var(--nata-surface-2)] px-2 py-0.5 text-[11px] font-semibold">
                      {r.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Metode Pembayaran Manual Custom (Bank / E-Wallet Owner, Terenkripsi AES-256-GCM) */}
      <section className="nata-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-[var(--nata-text)]">
              Metode Pembayaran Manual Custom (Fallback Owner)
            </h2>
            <p className="text-xs text-[var(--nata-muted)]">
              Opsional: rekening bank atau e-wallet owner (disimpan terenkripsi AES-256-GCM) jika pembayaran manual diaktifkan.
            </p>
          </div>
          <button
            type="button"
            disabled={customMethods.length >= 12}
            onClick={() =>
              setCustomMethods((prev) => [
                ...prev,
                {
                  id: `pm-${Date.now()}`,
                  type: "ewallet",
                  name: "DANA",
                  account_number: "",
                  account_holder: "",
                  instruction: "Transfer nominal pas lalu kirim bukti ke WhatsApp CS.",
                  is_active: true,
                },
              ])
            }
            className="nata-btn-secondary !py-1.5 !px-3 !text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Rekening / E-Wallet
          </button>
        </div>

        {customMethods.length === 0 ? (
          <p className="text-xs text-[var(--nata-muted)]">
            Belum ada metode pembayaran manual tambahan. Saat ini checkout memakai ShopeePay QRIS Otomatis 0% MDR.
          </p>
        ) : (
          <div className="space-y-3">
            {customMethods.map((m, idx) => (
              <div key={m.id} className="grid gap-2 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3 sm:grid-cols-12">
                <select
                  value={m.type}
                  onChange={(e) => {
                    const next = [...customMethods];
                    next[idx] = { ...m, type: e.target.value as any };
                    setCustomMethods(next);
                  }}
                  className="nata-input !text-xs sm:col-span-2"
                >
                  <option value="ewallet">E-Wallet</option>
                  <option value="bank">Bank</option>
                  <option value="other">Lainnya</option>
                </select>
                <input
                  value={m.name}
                  onChange={(e) => {
                    const next = [...customMethods];
                    next[idx] = { ...m, name: e.target.value };
                    setCustomMethods(next);
                  }}
                  placeholder="Nama (BCA / DANA)"
                  className="nata-input !text-xs sm:col-span-2"
                />
                <input
                  value={m.account_number}
                  onChange={(e) => {
                    const next = [...customMethods];
                    next[idx] = { ...m, account_number: e.target.value };
                    setCustomMethods(next);
                  }}
                  placeholder="Nomor Rekening / HP"
                  className="nata-input nata-mono !text-xs sm:col-span-3"
                />
                <input
                  value={m.account_holder}
                  onChange={(e) => {
                    const next = [...customMethods];
                    next[idx] = { ...m, account_holder: e.target.value };
                    setCustomMethods(next);
                  }}
                  placeholder="Atas Nama Pemilik"
                  className="nata-input !text-xs sm:col-span-4"
                />
                <div className="flex items-center justify-end gap-2 sm:col-span-1">
                  <input
                    type="checkbox"
                    checked={m.is_active}
                    onChange={(e) => {
                      const next = [...customMethods];
                      next[idx] = { ...m, is_active: e.target.checked };
                      setCustomMethods(next);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setCustomMethods(customMethods.filter((_, i) => i !== idx))}
                    className="text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          disabled={customBusy}
          onClick={async () => {
            setCustomBusy(true);
            try {
              const res = await saveNataCustomPaymentMethods({ data: { methods: customMethods } });
              setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
            } finally {
              setCustomBusy(false);
            }
          }}
          className="nata-btn-secondary !text-xs"
        >
          {customBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
          Simpan Metode Pembayaran Manual
        </button>
      </section>
    </NataAdminShell>
  );
}
