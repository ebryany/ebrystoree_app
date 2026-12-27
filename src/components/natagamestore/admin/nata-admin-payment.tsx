import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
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
import {
  NataAdminBanner,
  NataAdminConfirmDialog,
  NataAdminField,
  NataAdminMetricStrip,
  NataAdminStateBlock,
  NataAdminStatusBadge,
} from "./nata-admin-ui";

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
  const [hydrated, setHydrated] = useState(false);

  const [newToken, setNewToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad" | "warning"; text: string } | null>(null);
  const [customMethods, setCustomMethods] = useState<NataCustomPaymentMethod[]>([]);
  const [customBusy, setCustomBusy] = useState(false);
  const [deleteMethodIdx, setDeleteMethodIdx] = useState<number | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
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
    setHydrated(true);
  }, [d]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hydrated) return;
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
        setMsg({
          tone: "good",
          text: "Konfigurasi QRIS ShopeePay NataGamestore tersimpan & terenkripsi.",
        });
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["nata-admin-payment"] }),
          qc.invalidateQueries({ queryKey: ["nata-admin-alerts-summary"] }),
          qc.invalidateQueries({ queryKey: ["nata-executive-dashboard"] }),
        ]);
      } else {
        setMsg({ tone: "bad", text: res.error });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan pengaturan QRIS. Coba lagi." });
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
          tone: res.valid ? "good" : "bad",
          text: `${res.message} (${res.latencyMs} ms)`,
        });
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["nata-admin-payment"] }),
          qc.invalidateQueries({ queryKey: ["nata-admin-alerts-summary"] }),
          qc.invalidateQueries({ queryKey: ["nata-executive-dashboard"] }),
        ]);
      } else {
        setMsg({ tone: "bad", text: res.error });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menghubungi sidecar QRIS." });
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
        setMsg({ tone: res.valid ? "good" : "warning", text: res.message });
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["nata-admin-payment"] }),
          qc.invalidateQueries({ queryKey: ["nata-admin-alerts-summary"] }),
          qc.invalidateQueries({ queryKey: ["nata-executive-dashboard"] }),
        ]);
      } else {
        setMsg({ tone: "bad", text: res.error });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal mengirim token baru ke sidecar QRIS." });
    } finally {
      setTokenBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="payment"
      title="Pembayaran QRIS ShopeePay"
      subtitle="Terhubung ke akun Shopee Partner NataGamestore melalui sidecar terisolasi (port 3046) dengan 0% MDR UMI."
    >
      {d?.ready && d?.lastTokenValid === false ? (
        <NataAdminBanner tone="bad">
          Token sesi Shopee Partner kedaluwarsa ({d.lastTokenMessage || "login timeout"}). Pembayaran QRIS pembeli tidak akan terkonfirmasi otomatis sebelum token diperbarui di panel kanan.
        </NataAdminBanner>
      ) : null}

      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat status pembayaran QRIS..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat pengaturan QRIS"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data?.unauthenticated ? (
        <NataAdminStateBlock
          kind="forbidden"
          title="Akses terbatas"
          description="Halaman ini memerlukan izin Keuangan atau akun Owner."
        />
      ) : (
        <>
          <NataAdminMetricStrip
            items={[
              {
                label: "Status Gateway",
                value: d?.ready ? "Aktif & Siap" : "Belum Lengkap",
                hint: `Sidecar: ${d?.baseUrl ?? "http://127.0.0.1:3046"}`,
                tone: d?.ready ? "good" : "warning",
              },
              {
                label: "Sesi Token Shopee Partner",
                value:
                  d?.lastTokenValid === true
                    ? "Terverifikasi"
                    : d?.lastTokenValid === false
                      ? "Kedaluwarsa"
                      : "Belum Diuji",
                hint: d?.lastTokenMessage || "Klik Uji Langsung Token untuk mengecek sesi nyata ke ShopeePay.",
                tone:
                  d?.lastTokenValid === true
                    ? "good"
                    : d?.lastTokenValid === false
                      ? "bad"
                      : "warning",
              },
              {
                label: "Reservasi Kode Unik Aktif",
                value: String(d?.activeReservations ?? 0),
                hint: "Pool terpisah khusus NataGamestore",
              },
            ]}
          />

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Form Konfigurasi Merchant QRIS */}
            <form onSubmit={handleSave} className="nata-card space-y-4 p-5 lg:col-span-7">
              <h2 className="text-sm font-bold text-[var(--nata-text)]">Konfigurasi QRIS Merchant</h2>

              <label className="na-choice-card text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--nata-accent)]"
                />
                <span>
                  Aktifkan Pembayaran ShopeePay QRIS Otomatis di Storefront NataGamestore
                </span>
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <NataAdminField label="Label Merchant (Tampil ke Pembeli)">
                  {({ id }) => (
                    <input
                      id={id}
                      value={merchantLabel}
                      onChange={(e) => setMerchantLabel(e.target.value)}
                      className="nata-input !text-xs"
                    />
                  )}
                </NataAdminField>
                <NataAdminField label="URL Sidecar QRIS">
                  {({ id }) => (
                    <input
                      id={id}
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      className="nata-input nata-mono !text-xs"
                    />
                  )}
                </NataAdminField>
              </div>

              <NataAdminField
                label={`API Key Sidecar ${d?.apiKeyPreview ? `(Tersimpan: ${d.apiKeyPreview})` : ""}`}
                required={!d?.hasApiKey}
              >
                {({ id }) => (
                  <input
                    id={id}
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    autoComplete="new-password"
                    placeholder={
                      d?.hasApiKey
                        ? "Biarkan kosong bila tidak ingin mengganti"
                        : "Tempel API Key sidecar port 3046"
                    }
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>

              <NataAdminField
                label={`String QRIS Statis Akun Shopee Partner ${d?.staticQrisPreview ? `(Tersimpan: ${d.staticQrisPreview})` : ""}`}
                hint="Decode gambar QRIS Statis Shopee Partner menjadi string EMVCo berawalan 000201..."
                required={!d?.hasStaticQris}
              >
                {({ id, describedBy }) => (
                  <textarea
                    id={id}
                    aria-describedby={describedBy}
                    rows={3}
                    value={staticQris}
                    onChange={(e) => setStaticQris(e.target.value)}
                    placeholder={
                      d?.hasStaticQris
                        ? "Biarkan kosong bila tidak ingin mengganti QRIS statis"
                        : "00020101021126..."
                    }
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>

              <div className="grid gap-3 sm:grid-cols-3">
                <NataAdminField label="Min Transaksi (Rp)">
                  {({ id }) => (
                    <input
                      id={id}
                      type="number"
                      value={minAmount}
                      onChange={(e) => setMinAmount(e.target.value)}
                      className="nata-input nata-mono !text-xs"
                    />
                  )}
                </NataAdminField>
                <NataAdminField label="Maks UMI 0% (Rp)">
                  {({ id }) => (
                    <input
                      id={id}
                      type="number"
                      value={maxAmount}
                      onChange={(e) => setMaxAmount(e.target.value)}
                      className="nata-input nata-mono !text-xs"
                    />
                  )}
                </NataAdminField>
                <NataAdminField label="Kedaluwarsa (Menit)">
                  {({ id }) => (
                    <input
                      id={id}
                      type="number"
                      min={5}
                      max={30}
                      value={expiryMin}
                      onChange={(e) => setExpiryMin(e.target.value)}
                      className="nata-input nata-mono !text-xs"
                    />
                  )}
                </NataAdminField>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <NataAdminField label="Biaya Admin Flat ke Pembeli (Rp)">
                  {({ id }) => (
                    <input
                      id={id}
                      type="number"
                      min={0}
                      value={feeFlat}
                      onChange={(e) => setFeeFlat(e.target.value)}
                      className="nata-input nata-mono !text-xs"
                    />
                  )}
                </NataAdminField>
                <NataAdminField label="Biaya Admin Persen (%)">
                  {({ id }) => (
                    <input
                      id={id}
                      type="number"
                      min={0}
                      max={10}
                      step="0.1"
                      value={feePct}
                      onChange={(e) => setFeePct(e.target.value)}
                      className="nata-input nata-mono !text-xs"
                    />
                  )}
                </NataAdminField>
              </div>

              <button type="submit" disabled={busy || !hydrated} className="nata-btn-primary">
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <CheckCircle2 className="h-4 w-4" aria-hidden />
                )}
                Simpan Pengaturan QRIS
              </button>
            </form>

            {/* Panel Token Sesi Shopee Partner */}
            <div className="space-y-4 lg:col-span-5">
              <div className="nata-card space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[var(--nata-text)]">
                    Token Sesi Shopee Partner
                  </h2>
                  <button
                    type="button"
                    onClick={handleCheckToken}
                    disabled={tokenBusy}
                    className="nata-btn-secondary !text-xs"
                  >
                    {tokenBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                    )}
                    Uji Langsung Token
                  </button>
                </div>
                <p className="text-xs leading-relaxed text-[var(--nata-muted)]">
                  Masuk ke akun Shopee Partner NataGamestore menggunakan ekstensi Chrome pengambil token, lalu tempel token sesi di bawah. Tombol Uji Langsung memverifikasi sesi langsung ke API ShopeePay (bukan hanya cek ping sidecar).
                </p>
                <form onSubmit={handleUpdateToken} className="space-y-3">
                  <NataAdminField label="Token Sesi Baru" required>
                    {({ id }) => (
                      <textarea
                        id={id}
                        rows={4}
                        required
                        value={newToken}
                        onChange={(e) => setNewToken(e.target.value)}
                        placeholder="Tempel token sesi (mis. B:...) dari ekstensi Shopee Partner"
                        className="nata-input nata-mono !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <button
                    type="submit"
                    disabled={tokenBusy || !newToken.trim()}
                    className="nata-btn-primary w-full !text-xs"
                  >
                    {tokenBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                      <KeyRound className="h-4 w-4" aria-hidden />
                    )}
                    Perbarui & Uji Token Sidecar
                  </button>
                </form>
              </div>

              <div className="nata-card p-5">
                <h2 className="text-sm font-bold text-[var(--nata-text)]">
                  Log Reservasi Kode Unik Terakhir
                </h2>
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
                        <NataAdminStatusBadge value={r.status} />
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
                  Metode Pembayaran Manual (Fallback Owner)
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
                className="nata-btn-secondary !text-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden />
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
                  <div
                    key={m.id}
                    className="grid items-center gap-2 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3 sm:grid-cols-12"
                  >
                    <select
                      aria-label={`Tipe metode pembayaran ${idx + 1}`}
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
                      aria-label={`Nama bank atau e-wallet ${idx + 1}`}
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
                      aria-label={`Nomor rekening atau HP ${idx + 1}`}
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
                      aria-label={`Atas nama pemilik ${idx + 1}`}
                      value={m.account_holder}
                      onChange={(e) => {
                        const next = [...customMethods];
                        next[idx] = { ...m, account_holder: e.target.value };
                        setCustomMethods(next);
                      }}
                      placeholder="Atas Nama Pemilik"
                      className="nata-input !text-xs sm:col-span-3"
                    />
                    <div className="flex items-center justify-end gap-2 sm:col-span-2">
                      <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-xs font-semibold">
                        <input
                          type="checkbox"
                          checked={m.is_active}
                          onChange={(e) => {
                            const next = [...customMethods];
                            next[idx] = { ...m, is_active: e.target.checked };
                            setCustomMethods(next);
                          }}
                          className="h-4 w-4 accent-[var(--nata-accent)]"
                        />
                        Aktif
                      </label>
                      <button
                        type="button"
                        onClick={() => setDeleteMethodIdx(idx)}
                        aria-label={`Hapus metode ${m.name || idx + 1}`}
                        className="na-icon-btn na-icon-btn-danger"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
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
                setMsg(null);
                try {
                  const res = await saveNataCustomPaymentMethods({ data: { methods: customMethods } });
                  setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
                } catch {
                  setMsg({ tone: "bad", text: "Gagal menyimpan metode pembayaran manual." });
                } finally {
                  setCustomBusy(false);
                }
              }}
              className="nata-btn-secondary !text-xs"
            >
              {customBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
              )}
              Simpan Metode Pembayaran Manual
            </button>
          </section>
        </>
      )}

      <NataAdminConfirmDialog
        open={deleteMethodIdx !== null}
        title="Hapus Metode Pembayaran Manual?"
        description="Baris rekening/e-wallet ini akan dihapus dari daftar. Klik Simpan Metode Pembayaran Manual untuk menerapkan perubahan ke server."
        confirmLabel="Hapus Baris"
        onCancel={() => setDeleteMethodIdx(null)}
        onConfirm={() => {
          if (deleteMethodIdx === null) return;
          setCustomMethods((prev) => prev.filter((_, i) => i !== deleteMethodIdx));
          setDeleteMethodIdx(null);
        }}
      />
    </NataAdminShell>
  );
}
