import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, RefreshCw, ShieldCheck } from "@/components/icons/lucide-compat";
import {
  getNataDigiflazzAdminState,
  saveNataDigiflazzConfig,
  triggerNataDigiflazzAction,
} from "@/lib/natagamestore/admin.functions";
import { formatIdr, resolveNataHref } from "@/lib/natagamestore/types";
import { NataAdminShell } from "./nata-admin-shell";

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

  const [busy, setBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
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
  }, [d]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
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
        setMsg({ ok: true, text: "Pengaturan Digiflazz & proteksi Anti-Boncos tersimpan." });
        await qc.invalidateQueries({ queryKey: ["nata-admin-digiflazz"] });
      } else {
        setMsg({ ok: false, text: res.error });
      }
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
          setMsg({ ok: true, text: `Saldo deposit Digiflazz saat ini: ${formatIdr(res.depositIdr)}` });
        } else if ("syncedCount" in res) {
          setMsg({ ok: true, text: `Sinkronisasi berhasil (${res.syncedCount} SKU).` });
        }
        await qc.invalidateQueries({ queryKey: ["nata-admin-digiflazz"] });
      } else {
        setMsg({ ok: false, text: res.error });
      }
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
            disabled={Boolean(actionBusy)}
            onClick={() => void runQuickAction("check_balance")}
            className="nata-btn-secondary"
          >
            {actionBusy === "check_balance" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Cek Saldo
          </button>
          <button
            type="button"
            disabled={Boolean(actionBusy)}
            onClick={() => void runQuickAction("sync_catalog")}
            className="nata-btn-primary"
          >
            {actionBusy === "sync_catalog" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Sinkron Katalog
          </button>
        </>
      }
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

      <div className="flex flex-wrap gap-2">
        <a href={resolveNataHref("/admin/digiflazz")} className="rounded-lg border border-[var(--nata-accent)] bg-[var(--nata-accent)] px-3 py-1.5 text-xs font-bold text-white">1. Koneksi & Saldo</a>
        <a href={resolveNataHref("/admin/m/anti-boncos")} className="rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] px-3 py-1.5 text-xs font-bold text-[var(--nata-muted)] hover:text-[var(--nata-text)]">2. Pengaman Anti Rugi</a>
        <a href={resolveNataHref("/admin/m/sku-health")} className="rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] px-3 py-1.5 text-xs font-bold text-[var(--nata-muted)] hover:text-[var(--nata-text)]">3. Produk Gangguan & Cut-Off</a>
        <a href={resolveNataHref("/admin/m/deposit-ledger")} className="rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] px-3 py-1.5 text-xs font-bold text-[var(--nata-muted)] hover:text-[var(--nata-text)]">4. Catatan Isi Saldo Modal</a>
        <a href={resolveNataHref("/admin/m/supplier-logs")} className="rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] px-3 py-1.5 text-xs font-bold text-[var(--nata-muted)] hover:text-[var(--nata-text)]">5. Sandbox & Log Webhook</a>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="nata-card p-4">
          <div className="text-xs text-[var(--nata-muted)]">Saldo Deposit Aktif</div>
          <div className="nata-num mt-1.5 text-2xl font-extrabold text-[var(--nata-text)]">
            {d?.activeDepositIdr != null ? formatIdr(d.activeDepositIdr) : "Belum dicek"}
          </div>
          <div className={`mt-1 text-xs ${d?.depositBlocked ? "text-rose-300 font-semibold" : "text-emerald-300"}`}>
            {d?.depositBlocked ? "Deposit di bawah batas kritis (Guard aktif)" : "Di atas batas aman"}
          </div>
        </div>
        <div className="nata-card p-4">
          <div className="text-xs text-[var(--nata-muted)]">Mode Sumber Akun</div>
          <div className="mt-1.5 text-base font-bold text-[var(--nata-accent)]">
            {sourceMode === "dedicated_nata" ? "Akun Digiflazz Tersendiri" : "Shared Digiflazz Server"}
          </div>
          <div className="mt-1 text-xs text-[var(--nata-muted)]">Dapat diganti kapan saja oleh Owner</div>
        </div>
        <div className="nata-card p-4">
          <div className="text-xs text-[var(--nata-muted)]">SKU Aktif di Etalase</div>
          <div className="nata-num mt-1.5 text-2xl font-extrabold text-[var(--nata-text)]">
            {d?.skuCount ?? 0}
          </div>
          <div className="mt-1 text-xs text-[var(--nata-muted)]">
            Status: {d?.serviceActive ? "Aktif melayani pesanan" : "Dijeda / nonaktif"}
          </div>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-5">
        <div className="nata-card space-y-4 p-5">
          <h2 className="text-sm font-bold text-[var(--nata-text)]">1. Sumber Koneksi Digiflazz</h2>

          <div className="grid gap-3 sm:grid-cols-2">
            <label
              className={`cursor-pointer rounded-xl border p-4 text-xs ${
                sourceMode === "shared_ebrystore"
                  ? "border-[var(--nata-accent)] bg-[#0f1c2e]"
                  : "border-[var(--nata-border)] bg-[#0d121c]"
              }`}
            >
              <input
                type="radio"
                name="sourceMode"
                checked={sourceMode === "shared_ebrystore"}
                onChange={() => setSourceMode("shared_ebrystore")}
                className="mr-2"
              />
              <strong className="text-[var(--nata-text)]">Pakai Akun Digiflazz Aktif Server</strong>
              <p className="mt-1 text-[var(--nata-muted)]">
                Langsung memakai katalog & koneksi Digiflazz yang sudah aktif di server (override harga NataGamestore tetap terpisah).
              </p>
            </label>

            <label
              className={`cursor-pointer rounded-xl border p-4 text-xs ${
                sourceMode === "dedicated_nata"
                  ? "border-[var(--nata-accent)] bg-[#0f1c2e]"
                  : "border-[var(--nata-border)] bg-[#0d121c]"
              }`}
            >
              <input
                type="radio"
                name="sourceMode"
                checked={sourceMode === "dedicated_nata"}
                onChange={() => setSourceMode("dedicated_nata")}
                className="mr-2"
              />
              <strong className="text-[var(--nata-text)]">Pakai Akun Digiflazz Sendiri (Pisah Saldo)</strong>
              <p className="mt-1 text-[var(--nata-muted)]">
                Masukkan Username & Production Key Digiflazz milik owner NataGamestore sendiri (terenkripsi AES-256-GCM).
              </p>
            </label>
          </div>

          <div className="flex flex-wrap gap-5 text-xs">
            <label className="inline-flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              Layanan Digiflazz Aktif
            </label>
            <label className="inline-flex items-center gap-2 font-semibold text-amber-300">
              <input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} />
              Jeda Sementara Checkout (Maintenance Digiflazz)
            </label>
          </div>

          {sourceMode === "dedicated_nata" ? (
            <div className="grid gap-3 border-t border-[var(--nata-border)] pt-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold">Username Digiflazz</label>
                <input value={username} onChange={(e) => setUsername(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Environment Mode</label>
                <select value={mode} onChange={(e) => setMode(e.target.value as any)} className="nata-input mt-1 !text-xs">
                  <option value="production">Production (Transaksi Nyata)</option>
                  <option value="sandbox">Sandbox / Development</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold">
                  Production Key {d?.config?.hasProdKey ? "(Tersimpan)" : ""}
                </label>
                <input
                  type="password"
                  value={prodKey}
                  onChange={(e) => setProdKey(e.target.value)}
                  placeholder="Biarkan kosong jika tidak diganti"
                  className="nata-input nata-mono mt-1 !text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold">
                  Development Key {d?.config?.hasDevKey ? "(Tersimpan)" : ""}
                </label>
                <input
                  type="password"
                  value={devKey}
                  onChange={(e) => setDevKey(e.target.value)}
                  placeholder="Biarkan kosong jika tidak diganti"
                  className="nata-input nata-mono mt-1 !text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold">
                  Webhook Secret {d?.config?.hasWebhookSecret ? "(Tersimpan)" : ""}
                </label>
                <input
                  type="password"
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  placeholder="Secret webhook Digiflazz"
                  className="nata-input nata-mono mt-1 !text-xs"
                />
              </div>
            </div>
          ) : null}
        </div>

        <div className="nata-card space-y-4 p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-bold text-[var(--nata-text)]">2. Aturan Harga & Proteksi Anti-Boncos</h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-bold">Mode Margin Default</label>
              <select value={marginMode} onChange={(e) => setMarginMode(e.target.value as any)} className="nata-input mt-1 !text-xs">
                <option value="percent">Persentase (%)</option>
                <option value="fixed">Tetap (Rp)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold">Nilai Margin</label>
              <input type="number" step="0.1" value={marginValue} onChange={(e) => setMarginValue(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Pembulatan Harga</label>
              <select value={roundTo} onChange={(e) => setRoundTo(Number(e.target.value) as any)} className="nata-input mt-1 !text-xs">
                <option value={1}>Rp1</option>
                <option value={100}>Rp100</option>
                <option value={500}>Rp500</option>
                <option value={1000}>Rp1.000</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold">Buffer Modal (%)</label>
              <input type="number" step="0.5" value={bufferPct} onChange={(e) => setBufferPct(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 border-t border-[var(--nata-border)] pt-4">
            <div>
              <label className="block text-xs font-bold">Ambang Alert Deposit (Rp)</label>
              <input type="number" value={alertThr} onChange={(e) => setAlertThr(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Batas Kritis Deposit Guard (Rp)</label>
              <input type="number" value={critFloor} onChange={(e) => setCritFloor(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Batas Lonjakan Harga (%)</label>
              <input type="number" value={spikePct} onChange={(e) => setSpikePct(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
          </div>

          <div className="flex flex-wrap gap-5 text-xs">
            <label className="inline-flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={depositGuard} onChange={(e) => setDepositGuard(e.target.checked)} />
              Aktifkan Pre-Checkout Deposit Guard
            </label>
            <label className="inline-flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={spikeGuard} onChange={(e) => setSpikeGuard(e.target.checked)} />
              Aktifkan Price Spike Hold
            </label>
          </div>
        </div>

        <button type="submit" disabled={busy} className="nata-btn-primary">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          Simpan Konfigurasi Digiflazz
        </button>
      </form>
    </NataAdminShell>
  );
}
