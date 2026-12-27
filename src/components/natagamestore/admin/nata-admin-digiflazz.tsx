import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, RefreshCw, ShieldCheck } from "@/components/icons/lucide-compat";
import {
  getNataDigiflazzAdminState,
  saveNataDigiflazzConfig,
  triggerNataDigiflazzAction,
} from "@/lib/natagamestore/admin.functions";
import { formatIdr } from "@/lib/natagamestore/types";
import { NataAdminShell } from "./nata-admin-shell";
import {
  NataAdminBanner,
  NataAdminField,
  NataAdminMetricStrip,
  NataAdminStateBlock,
  NataAdminSubNav,
} from "./nata-admin-ui";

const DIGIFLAZZ_SUBNAV = [
  { key: "digiflazz", label: "Koneksi & Saldo", href: "/admin/digiflazz" },
  { key: "anti-boncos", label: "Pengaman Anti Rugi", href: "/admin/m/anti-boncos" },
  { key: "sku-health", label: "Produk Gangguan & Cut-Off", href: "/admin/m/sku-health" },
  { key: "deposit-ledger", label: "Buku Besar Saldo Modal", href: "/admin/m/deposit-ledger" },
  { key: "supplier-logs", label: "Log Supplier & Sandbox", href: "/admin/m/supplier-logs" },
] as const;

export function NataAdminDigiflazzView() {
  const [sourceMode, setSourceMode] = useState<"shared_ebrystore" | "dedicated_nata">("shared_ebrystore");
  const [enabled, setEnabled] = useState(true);
  const [paused, setPaused] = useState(false);
  const [mode, setMode] = useState<"sandbox" | "production">("production");
  const [username, setUsername] = useState("");
  const [devKey, setDevKey] = useState("");
  const [prodKey, setProdKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [marginMode, setMarginMode] = useState<"fixed" | "percent">("percent");
  const [marginValue, setMarginValue] = useState("4");
  const [roundTo, setRoundTo] = useState<1 | 100 | 500 | 1000>(100);
  const [bufferPct, setBufferPct] = useState("2");
  const [depositGuard, setDepositGuard] = useState(true);
  const [alertThr, setAlertThr] = useState("200000");
  const [critFloor, setCritFloor] = useState("50000");
  const [spikeGuard, setSpikeGuard] = useState(true);
  const [spikePct, setSpikePct] = useState("15");

  const [hydrated, setHydrated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-admin-digiflazz"],
    queryFn: () => getNataDigiflazzAdminState(),
    staleTime: 20_000,
  });

  const d = data && !data.unauthenticated ? data : null;

  useEffect(() => {
    if (!d?.config) return;
    const c = d.config;
    setSourceMode(c.sourceMode);
    setEnabled(c.enabled);
    setPaused(c.paused);
    setMode(c.mode);
    setUsername(c.username ?? "");
    setMarginMode(c.defaultMarginMode);
    setMarginValue(String(c.defaultMarginValue));
    setRoundTo(c.defaultRoundTo);
    setBufferPct(String(c.costBufferPercent));
    setDepositGuard(c.enforceDepositGuard);
    setAlertThr(String(c.depositAlertThresholdIdr));
    setCritFloor(String(c.depositCriticalFloorIdr));
    setSpikeGuard(c.enforcePriceSpikeGuard);
    setSpikePct(String(c.priceSpikeThresholdPercent));
    setHydrated(true);
  }, [d]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hydrated) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await saveNataDigiflazzConfig({
        data: {
          sourceMode,
          enabled,
          paused,
          mode,
          username: username.trim(),
          devKey: devKey.trim(),
          prodKey: prodKey.trim(),
          webhookSecret: webhookSecret.trim(),
          defaultMarginMode: marginMode,
          defaultMarginValue: Number(marginValue) || 0,
          defaultRoundTo: roundTo,
          costBufferPercent: Number(bufferPct) || 0,
          enforceDepositGuard: depositGuard,
          depositAlertThresholdIdr: Number(alertThr) || 0,
          depositCriticalFloorIdr: Number(critFloor) || 0,
          enforcePriceSpikeGuard: spikeGuard,
          priceSpikeThresholdPercent: Number(spikePct) || 15,
        },
      });
      if (res.ok) {
        setDevKey("");
        setProdKey("");
        setWebhookSecret("");
        setMsg({ tone: "good", text: "Pengaturan Digiflazz & proteksi Anti-Boncos tersimpan." });
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["nata-admin-digiflazz"] }),
          qc.invalidateQueries({ queryKey: ["nata-admin-alerts-summary"] }),
          qc.invalidateQueries({ queryKey: ["nata-executive-dashboard"] }),
        ]);
      } else {
        setMsg({ tone: "bad", text: res.error });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan pengaturan Digiflazz. Coba lagi." });
    } finally {
      setBusy(false);
    }
  };

  const runQuickAction = async (action: "check_balance" | "sync_catalog") => {
    setActionBusy(action);
    setMsg(null);
    try {
      const res = await triggerNataDigiflazzAction({ data: { action } });
      if (res.ok) {
        if ("depositIdr" in res) {
          setMsg({
            tone: "good",
            text: `Saldo deposit Digiflazz terverifikasi: ${formatIdr(res.depositIdr)} (${res.sourceMode === "dedicated_nata" ? "Akun Tersendiri" : "Shared Server"}).`,
          });
        } else if ("syncedCount" in res) {
          setMsg({ tone: "good", text: `Sinkronisasi katalog selesai (${res.syncedCount} SKU).` });
        }
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["nata-admin-digiflazz"] }),
          qc.invalidateQueries({ queryKey: ["nata-admin-alerts-summary"] }),
          qc.invalidateQueries({ queryKey: ["nata-executive-dashboard"] }),
        ]);
      } else {
        setMsg({ tone: "bad", text: res.error });
      }
    } catch {
      setMsg({ tone: "bad", text: "Permintaan ke Digiflazz gagal diproses. Coba beberapa saat lagi." });
    } finally {
      setActionBusy(null);
    }
  };

  return (
    <NataAdminShell
      activeNav="digiflazz"
      title="Integrasi Digiflazz & Anti-Boncos"
      subtitle="Pilih sumber akun Digiflazz (berbagi atau akun tersendiri) serta atur margin default dan proteksi saldo."
      actions={
        <>
          <button
            type="button"
            disabled={Boolean(actionBusy) || !d}
            onClick={() => void runQuickAction("check_balance")}
            className="nata-btn-secondary"
          >
            {actionBusy === "check_balance" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <RefreshCw className="h-4 w-4" aria-hidden />
            )}
            Cek Saldo
          </button>
          <button
            type="button"
            disabled={Boolean(actionBusy) || !d}
            onClick={() => void runQuickAction("sync_catalog")}
            className="nata-btn-primary"
          >
            {actionBusy === "sync_catalog" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <RefreshCw className="h-4 w-4" aria-hidden />
            )}
            Sinkron Katalog
          </button>
        </>
      }
    >
      <NataAdminSubNav
        items={DIGIFLAZZ_SUBNAV}
        activeKey="digiflazz"
        ariaLabel="Sub-menu Integrasi Digiflazz"
      />

      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat konfigurasi Digiflazz..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat status Digiflazz"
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
          description="Halaman ini memerlukan izin domain Digiflazz atau akun Owner."
        />
      ) : (
        <>
          <NataAdminMetricStrip
            items={[
              {
                label: "Saldo Deposit Aktif",
                value: d?.activeDepositIdr != null ? formatIdr(d.activeDepositIdr) : "Belum dicek",
                hint: d?.depositBlocked
                  ? "Di bawah batas kritis (Deposit Guard aktif)"
                  : "Di atas batas aman",
                tone: d?.depositBlocked ? "bad" : "good",
              },
              {
                label: "Mode Sumber Akun",
                value: sourceMode === "dedicated_nata" ? "Akun Tersendiri" : "Shared Server",
                hint: "Dapat diganti kapan saja oleh Owner",
              },
              {
                label: "SKU Aktif di Etalase",
                value: String(d?.skuCount ?? 0),
                hint: d?.serviceActive ? "Aktif melayani pesanan" : "Dijeda / nonaktif",
                tone: d?.serviceActive ? "good" : "warning",
              },
            ]}
          />

          <form onSubmit={handleSave} className="space-y-5">
            <section className="nata-card space-y-4 p-5">
              <h2 className="text-sm font-bold text-[var(--nata-text)]">1. Sumber Koneksi Digiflazz</h2>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="na-choice-card text-xs">
                  <input
                    type="radio"
                    name="sourceMode"
                    checked={sourceMode === "shared_ebrystore"}
                    onChange={() => setSourceMode("shared_ebrystore")}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--nata-accent)]"
                  />
                  <span>
                    <strong className="block text-[var(--nata-text)]">
                      Pakai Akun Digiflazz Aktif Server
                    </strong>
                    <span className="mt-1 block text-[var(--nata-muted)]">
                      Memakai koneksi API & saldo Digiflazz aktif server, namun seluruh katalog produk (termasuk E-Wallet), aktivasi SKU, dan margin dikelola 100% mandiri di Admin NataGamestore.
                    </span>
                  </span>
                </label>

                <label className="na-choice-card text-xs">
                  <input
                    type="radio"
                    name="sourceMode"
                    checked={sourceMode === "dedicated_nata"}
                    onChange={() => setSourceMode("dedicated_nata")}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--nata-accent)]"
                  />
                  <span>
                    <strong className="block text-[var(--nata-text)]">
                      Pakai Akun Digiflazz Sendiri (Pisah Saldo)
                    </strong>
                    <span className="mt-1 block text-[var(--nata-muted)]">
                      Masukkan Username & Production Key Digiflazz khusus NataGamestore (disimpan terenkripsi AES-256-GCM).
                    </span>
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs">
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-semibold text-[var(--nata-text)]">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[var(--nata-accent)]"
                  />
                  Layanan Digiflazz Aktif
                </label>
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-semibold na-ink-warn">
                  <input
                    type="checkbox"
                    checked={paused}
                    onChange={(e) => setPaused(e.target.checked)}
                    className="h-4 w-4 accent-[var(--nata-accent)]"
                  />
                  Jeda Sementara Checkout (Maintenance Digiflazz)
                </label>
              </div>

              {sourceMode === "dedicated_nata" ? (
                <div className="grid gap-3 border-t border-[var(--nata-border)] pt-4 sm:grid-cols-2">
                  <NataAdminField label="Username Digiflazz">
                    {({ id }) => (
                      <input
                        id={id}
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        autoComplete="off"
                        className="nata-input nata-mono !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <NataAdminField label="Environment Mode">
                    {({ id }) => (
                      <select
                        id={id}
                        value={mode}
                        onChange={(e) => setMode(e.target.value as any)}
                        className="nata-input !text-xs"
                      >
                        <option value="production">Production (Transaksi Nyata)</option>
                        <option value="sandbox">Sandbox / Development</option>
                      </select>
                    )}
                  </NataAdminField>
                  <NataAdminField
                    label={`Production Key ${d?.config?.hasProdKey ? "(Tersimpan)" : ""}`}
                  >
                    {({ id }) => (
                      <input
                        id={id}
                        type="password"
                        value={prodKey}
                        onChange={(e) => setProdKey(e.target.value)}
                        autoComplete="new-password"
                        placeholder="Biarkan kosong jika tidak diganti"
                        className="nata-input nata-mono !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <NataAdminField
                    label={`Development Key ${d?.config?.hasDevKey ? "(Tersimpan)" : ""}`}
                  >
                    {({ id }) => (
                      <input
                        id={id}
                        type="password"
                        value={devKey}
                        onChange={(e) => setDevKey(e.target.value)}
                        autoComplete="new-password"
                        placeholder="Biarkan kosong jika tidak diganti"
                        className="nata-input nata-mono !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <div className="sm:col-span-2">
                    <NataAdminField
                      label={`Webhook Secret ${d?.config?.hasWebhookSecret ? "(Tersimpan)" : ""}`}
                    >
                      {({ id }) => (
                        <input
                          id={id}
                          type="password"
                          value={webhookSecret}
                          onChange={(e) => setWebhookSecret(e.target.value)}
                          autoComplete="new-password"
                          placeholder="Secret webhook Digiflazz"
                          className="nata-input nata-mono !text-xs"
                        />
                      )}
                    </NataAdminField>
                  </div>
                </div>
              ) : null}
            </section>

            <section className="nata-card space-y-4 p-5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 na-ink-good" aria-hidden />
                <h2 className="text-sm font-bold text-[var(--nata-text)]">
                  2. Aturan Harga & Proteksi Anti-Boncos
                </h2>
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                <NataAdminField label="Mode Margin Default">
                  {({ id }) => (
                    <select
                      id={id}
                      value={marginMode}
                      onChange={(e) => setMarginMode(e.target.value as any)}
                      className="nata-input !text-xs"
                    >
                      <option value="percent">Persentase (%)</option>
                      <option value="fixed">Tetap (Rp)</option>
                    </select>
                  )}
                </NataAdminField>
                <NataAdminField label="Nilai Margin">
                  {({ id }) => (
                    <input
                      id={id}
                      type="number"
                      step="0.1"
                      value={marginValue}
                      onChange={(e) => setMarginValue(e.target.value)}
                      className="nata-input nata-mono !text-xs"
                    />
                  )}
                </NataAdminField>
                <NataAdminField label="Pembulatan Harga">
                  {({ id }) => (
                    <select
                      id={id}
                      value={roundTo}
                      onChange={(e) => setRoundTo(Number(e.target.value) as any)}
                      className="nata-input !text-xs"
                    >
                      <option value={1}>Rp1</option>
                      <option value={100}>Rp100</option>
                      <option value={500}>Rp500</option>
                      <option value={1000}>Rp1.000</option>
                    </select>
                  )}
                </NataAdminField>
                <NataAdminField label="Buffer Modal (%)">
                  {({ id }) => (
                    <input
                      id={id}
                      type="number"
                      step="0.5"
                      value={bufferPct}
                      onChange={(e) => setBufferPct(e.target.value)}
                      className="nata-input nata-mono !text-xs"
                    />
                  )}
                </NataAdminField>
              </div>

              <div className="grid gap-3 border-t border-[var(--nata-border)] pt-4 sm:grid-cols-3">
                <NataAdminField label="Ambang Alert Deposit (Rp)">
                  {({ id }) => (
                    <input
                      id={id}
                      type="number"
                      value={alertThr}
                      onChange={(e) => setAlertThr(e.target.value)}
                      className="nata-input nata-mono !text-xs"
                    />
                  )}
                </NataAdminField>
                <NataAdminField label="Batas Kritis Deposit Guard (Rp)">
                  {({ id }) => (
                    <input
                      id={id}
                      type="number"
                      value={critFloor}
                      onChange={(e) => setCritFloor(e.target.value)}
                      className="nata-input nata-mono !text-xs"
                    />
                  )}
                </NataAdminField>
                <NataAdminField label="Batas Lonjakan Harga (%)">
                  {({ id }) => (
                    <input
                      id={id}
                      type="number"
                      value={spikePct}
                      onChange={(e) => setSpikePct(e.target.value)}
                      className="nata-input nata-mono !text-xs"
                    />
                  )}
                </NataAdminField>
              </div>

              <div className="flex flex-wrap gap-5 text-xs">
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-semibold text-[var(--nata-text)]">
                  <input
                    type="checkbox"
                    checked={depositGuard}
                    onChange={(e) => setDepositGuard(e.target.checked)}
                    className="h-4 w-4 accent-[var(--nata-accent)]"
                  />
                  Aktifkan Pre-Checkout Deposit Guard
                </label>
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-semibold text-[var(--nata-text)]">
                  <input
                    type="checkbox"
                    checked={spikeGuard}
                    onChange={(e) => setSpikeGuard(e.target.checked)}
                    className="h-4 w-4 accent-[var(--nata-accent)]"
                  />
                  Aktifkan Price Spike Hold
                </label>
              </div>
            </section>

            <button type="submit" disabled={busy || !hydrated} className="nata-btn-primary">
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <CheckCircle2 className="h-4 w-4" aria-hidden />
              )}
              Simpan Konfigurasi Digiflazz
            </button>
          </form>
        </>
      )}
    </NataAdminShell>
  );
}
