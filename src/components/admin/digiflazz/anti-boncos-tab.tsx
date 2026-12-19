import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  PlayCircle,
  Save,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from "@/components/icons/lucide-compat";

import { AdminTableEmptyRow } from "@/components/admin/admin-ui";
import { DetailCard } from "@/components/admin/tx-ui";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type {
  DigiflazzAdminCommand,
  DigiflazzCatalogRow,
  DigiflazzControlState,
  DigiflazzMetricsState,
  DigiflazzTieredMarginRule,
} from "@/lib/digiflazz-admin.functions";
import {
  DIGIFLAZZ_SELECT_CLASS,
  formatDateTimeId,
  formatRupiah,
  parseFloatSafe,
  parseIntSafe,
  ResponsiveTableWrap,
} from "./shared";

interface AntiBoncosTabProps {
  control: DigiflazzControlState;
  metrics: DigiflazzMetricsState;
  catalog: DigiflazzCatalogRow[];
  busy: boolean;
  onCommand: (cmd: DigiflazzAdminCommand) => Promise<{ ok: boolean; message?: string; error?: string }>;
}

const DEFAULT_TIERED_RULES: DigiflazzTieredMarginRule[] = [
  { id: "pulsa_small", label: "Pulsa <= Rp50rb", group: "pulsa", min_cost: 0, max_cost: 50_000, margin_mode: "fixed", margin_value: 500, round_to: 100 },
  { id: "pulsa_large", label: "Pulsa Rp50rb - Rp500rb", group: "pulsa", min_cost: 50_001, max_cost: 500_000, margin_mode: "fixed", margin_value: 900, round_to: 100 },
  { id: "data_small", label: "Paket Data <= Rp50rb", group: "data", min_cost: 0, max_cost: 50_000, margin_mode: "fixed", margin_value: 600, round_to: 100 },
  { id: "data_large", label: "Paket Data Rp50rb - Rp500rb", group: "data", min_cost: 50_001, max_cost: 500_000, margin_mode: "fixed", margin_value: 1000, round_to: 100 },
  { id: "pln_all", label: "Token PLN <= Rp500rb", group: "pln", min_cost: 0, max_cost: 500_000, margin_mode: "fixed", margin_value: 1500, round_to: 100 },
  { id: "ewallet_all", label: "E-Wallet <= Rp500rb", group: "ewallet", min_cost: 0, max_cost: 500_000, margin_mode: "fixed", margin_value: 900, round_to: 100 },
  { id: "games_std", label: "Top-up Game <= Rp500rb", group: "games", min_cost: 0, max_cost: 500_000, margin_mode: "percent", margin_value: 2, round_to: 100 },
  { id: "other_std", label: "Lainnya <= Rp500rb", group: "lainnya", min_cost: 0, max_cost: 500_000, margin_mode: "fixed", margin_value: 800, round_to: 100 },
  { id: "high_ticket", label: "Semua Produk > Rp500rb (MDR Guard)", group: "all", min_cost: 500_001, max_cost: 100_000_000, margin_mode: "percent", margin_value: 2.5, round_to: 500 },
];

const GROUP_LABELS: Record<DigiflazzTieredMarginRule["group"], string> = {
  pulsa: "Pulsa",
  data: "Paket Data",
  pln: "Token PLN",
  ewallet: "E-Wallet",
  games: "Game & Voucher",
  lainnya: "Lainnya",
  all: "Semua Kategori",
};

export function DigiflazzAntiBoncosTab({
  control,
  metrics,
  catalog,
  busy,
  onCommand,
}: AntiBoncosTabProps) {
  const [minProfit, setMinProfit] = useState(String(control.min_profit_idr ?? "200"));
  const [maxAutoCost, setMaxAutoCost] = useState(String(control.max_auto_sku_cost_idr ?? "500000"));
  const [depositAlert, setDepositAlert] = useState(String(control.deposit_alert_threshold_idr ?? "300000"));
  const [depositCritical, setDepositCritical] = useState(String(control.deposit_critical_floor_idr ?? "50000"));
  const [spikePct, setSpikePct] = useState(String(control.price_spike_threshold_percent ?? "10"));
  const [bufferPct, setBufferPct] = useState(String(control.cost_buffer_percent ?? "1"));

  const [precheckoutDepositGuard, setPrecheckoutDepositGuard] = useState(
    Boolean(control.enforce_precheckout_deposit_guard ?? true),
  );
  const [nonMultiGuard, setNonMultiGuard] = useState(Boolean(control.enforce_non_multi_guard ?? true));
  const [fallbackMdrCustomer, setFallbackMdrCustomer] = useState(
    Boolean(control.fallback_mdr_customer_bearer ?? true),
  );
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(Boolean(control.auto_sync_enabled ?? true));
  const [autoReprice, setAutoReprice] = useState(Boolean(control.auto_reprice_on_sync));

  const [rules, setRules] = useState<DigiflazzTieredMarginRule[]>(() =>
    control.tiered_margin_rules && control.tiered_margin_rules.length > 0
      ? control.tiered_margin_rules
      : DEFAULT_TIERED_RULES,
  );

  const [includeUnpublished, setIncludeUnpublished] = useState(false);
  const [deactivateOverCap, setDeactivateOverCap] = useState(true);
  const [confirmApplyOpen, setConfirmApplyOpen] = useState(false);

  useEffect(() => {
    setMinProfit(String(control.min_profit_idr ?? "200"));
    setMaxAutoCost(String(control.max_auto_sku_cost_idr ?? "500000"));
    setDepositAlert(String(control.deposit_alert_threshold_idr ?? "300000"));
    setDepositCritical(String(control.deposit_critical_floor_idr ?? "50000"));
    setSpikePct(String(control.price_spike_threshold_percent ?? "10"));
    setBufferPct(String(control.cost_buffer_percent ?? "1"));
    setPrecheckoutDepositGuard(Boolean(control.enforce_precheckout_deposit_guard ?? true));
    setNonMultiGuard(Boolean(control.enforce_non_multi_guard ?? true));
    setFallbackMdrCustomer(Boolean(control.fallback_mdr_customer_bearer ?? true));
    setAutoSyncEnabled(Boolean(control.auto_sync_enabled ?? true));
    setAutoReprice(Boolean(control.auto_reprice_on_sync));
    setRules(
      control.tiered_margin_rules && control.tiered_margin_rules.length > 0
        ? control.tiered_margin_rules
        : DEFAULT_TIERED_RULES,
    );
  }, [control]);

  const spikedSkus = useMemo(
    () => catalog.filter((item) => Boolean(item.price_spike_held_at)),
    [catalog],
  );

  const depositNum = control.last_deposit_idr !== null ? parseIntSafe(control.last_deposit_idr, 0) : null;
  const alertThresholdNum = parseIntSafe(control.deposit_alert_threshold_idr ?? "300000", 300_000);
  const depositLow = depositNum !== null && alertThresholdNum > 0 && depositNum < alertThresholdNum;

  const updateRule = (idx: number, patch: Partial<DigiflazzTieredMarginRule>) => {
    setRules((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const handleSavePolicy = async (e: FormEvent) => {
    e.preventDefault();
    await onCommand({
      action: "save_anti_boncos_policy",
      minProfitIdr: Math.max(0, parseIntSafe(minProfit, 200)),
      maxAutoSkuCostIdr: Math.max(0, parseIntSafe(maxAutoCost, 500_000)),
      depositAlertThresholdIdr: Math.max(0, parseIntSafe(depositAlert, 300_000)),
      depositCriticalFloorIdr: Math.max(0, parseIntSafe(depositCritical, 50_000)),
      enforcePrecheckoutDepositGuard: precheckoutDepositGuard,
      priceSpikeThresholdPercent: Math.min(200, Math.max(0, parseFloatSafe(spikePct, 10))),
      enforceNonMultiGuard: nonMultiGuard,
      fallbackMdrCustomerBearer: fallbackMdrCustomer,
      autoSyncEnabled,
      autoRepriceOnSync: autoReprice,
      costBufferPercent: Math.min(50, Math.max(0, parseFloatSafe(bufferPct, 1))),
      tieredMarginRules: rules,
    });
  };

  const handleSaveAndApplyTiered = async () => {
    const saved = await onCommand({
      action: "save_anti_boncos_policy",
      minProfitIdr: Math.max(0, parseIntSafe(minProfit, 200)),
      maxAutoSkuCostIdr: Math.max(0, parseIntSafe(maxAutoCost, 500_000)),
      depositAlertThresholdIdr: Math.max(0, parseIntSafe(depositAlert, 300_000)),
      depositCriticalFloorIdr: Math.max(0, parseIntSafe(depositCritical, 50_000)),
      enforcePrecheckoutDepositGuard: precheckoutDepositGuard,
      priceSpikeThresholdPercent: Math.min(200, Math.max(0, parseFloatSafe(spikePct, 10))),
      enforceNonMultiGuard: nonMultiGuard,
      fallbackMdrCustomerBearer: fallbackMdrCustomer,
      autoSyncEnabled,
      autoRepriceOnSync: autoReprice,
      costBufferPercent: Math.min(50, Math.max(0, parseFloatSafe(bufferPct, 1))),
      tieredMarginRules: rules,
    });
    if (!saved.ok) return;
    await onCommand({
      action: "apply_tiered_pricing",
      includeUnpublished,
      deactivateOverCap,
    });
  };

  return (
    <div className="space-y-5">
      {/* Peringatan Risiko Real-Time */}
      {metrics.skus_below_min_profit > 0 ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/15 px-4 py-3 text-sm text-warning-foreground dark:text-warning"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                {metrics.skus_below_min_profit} SKU aktif masih memiliki laba di bawah Hard Profit Floor (
                {formatRupiah(control.min_profit_idr)}).
              </p>
              <p className="mt-0.5 text-xs opacity-90">
                Klik tombol Terapkan Rule Anti-Boncos di bawah untuk menaikkan seluruh harga SKU secara
                otomatis sesuai kategori dan batas ShopeePay QRIS 0%.
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={busy}
            className="min-h-9 shrink-0 gap-1.5"
            onClick={() => setConfirmApplyOpen(true)}
          >
            <PlayCircle className="size-4" aria-hidden="true" />
            Terapkan Rule Sekarang
          </Button>
        </div>
      ) : null}

      {/* 4 Kartu Kesehatan Anti-Boncos */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">SKU di Bawah Profit Floor</p>
          <p
            className={
              metrics.skus_below_min_profit > 0
                ? "mt-1 font-display text-2xl font-bold tabular-nums text-warning-foreground dark:text-warning"
                : "mt-1 font-display text-2xl font-bold tabular-nums text-success"
            }
          >
            {metrics.skus_below_min_profit}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Floor aktif: minimal +{formatRupiah(control.min_profit_idr)}/tx
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Ditahan Price Spike Guard</p>
          <p
            className={
              metrics.skus_price_spike_held > 0
                ? "mt-1 font-display text-2xl font-bold tabular-nums text-destructive"
                : "mt-1 font-display text-2xl font-bold tabular-nums text-foreground"
            }
          >
            {metrics.skus_price_spike_held}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Ambang lonjakan: +{control.price_spike_threshold_percent}%
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">SKU Aktif di Atas Cap Modal</p>
          <p
            className={
              metrics.skus_over_max_cost_cap > 0
                ? "mt-1 font-display text-2xl font-bold tabular-nums text-warning-foreground dark:text-warning"
                : "mt-1 font-display text-2xl font-bold tabular-nums text-foreground"
            }
          >
            {metrics.skus_over_max_cost_cap}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Cap QRIS 0%: {formatRupiah(control.max_auto_sku_cost_idr)}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Deposit vs Alert WA</p>
          <p
            className={
              depositLow
                ? "mt-1 font-display text-2xl font-bold tabular-nums text-destructive"
                : "mt-1 font-display text-2xl font-bold tabular-nums text-success"
            }
          >
            {depositNum !== null ? formatRupiah(depositNum) : "Belum dicek"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Alert &lt; {formatRupiah(control.deposit_alert_threshold_idr)} · Kritis &lt;{" "}
            {formatRupiah(control.deposit_critical_floor_idr)}
          </p>
        </div>
      </div>

      <form onSubmit={handleSavePolicy} className="space-y-5">
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Kolom kiri: Parameter Numerik & Guard */}
          <div className="lg:col-span-5">
            <DetailCard
              title="6 Guard Anti-Boncos (Database & Server)"
              description="Ditegakkan langsung pada RPC PostgreSQL dan runtime server sebelum pesanan dibuat."
            >
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="ab-min-profit">Hard Profit Floor (Rp)</Label>
                    <Input
                      id="ab-min-profit"
                      type="number"
                      min={0}
                      step={50}
                      value={minProfit}
                      disabled={busy}
                      onChange={(e) => setMinProfit(e.target.value)}
                      className="min-h-11 tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ab-max-cost">Cap Modal SKU Otomatis (Rp)</Label>
                    <Input
                      id="ab-max-cost"
                      type="number"
                      min={0}
                      step={10000}
                      value={maxAutoCost}
                      disabled={busy}
                      onChange={(e) => setMaxAutoCost(e.target.value)}
                      className="min-h-11 tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ab-dep-alert">Ambang Alert WA Deposit (Rp)</Label>
                    <Input
                      id="ab-dep-alert"
                      type="number"
                      min={0}
                      step={50000}
                      value={depositAlert}
                      disabled={busy}
                      onChange={(e) => setDepositAlert(e.target.value)}
                      className="min-h-11 tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ab-dep-crit">Saldo Kritis Blokir Order (Rp)</Label>
                    <Input
                      id="ab-dep-crit"
                      type="number"
                      min={0}
                      step={10000}
                      value={depositCritical}
                      disabled={busy}
                      onChange={(e) => setDepositCritical(e.target.value)}
                      className="min-h-11 tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ab-spike">Ambang Price Spike (%)</Label>
                    <Input
                      id="ab-spike"
                      type="number"
                      min={0}
                      max={200}
                      step="0.5"
                      value={spikePct}
                      disabled={busy}
                      onChange={(e) => setSpikePct(e.target.value)}
                      className="min-h-11 tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ab-buffer">Buffer max_price (%)</Label>
                    <Input
                      id="ab-buffer"
                      type="number"
                      min={0}
                      max={50}
                      step="0.5"
                      value={bufferPct}
                      disabled={busy}
                      onChange={(e) => setBufferPct(e.target.value)}
                      className="min-h-11 tabular-nums"
                    />
                  </div>
                </div>

                <div className="space-y-2.5 border-t border-border pt-3">
                  {[
                    {
                      id: "ab-sw-dep",
                      label: "Pre-Checkout Deposit Guard + Alert WA",
                      desc: "Tolak checkout lebih awal bila deposit Digiflazz kurang dari modal SKU / batas kritis, dan kirim WA ke owner maks 1x per 2 jam.",
                      checked: precheckoutDepositGuard,
                      onChange: setPrecheckoutDepositGuard,
                    },
                    {
                      id: "ab-sw-multi",
                      label: "Guard multi: false & Anti-Double-Order",
                      desc: "Blokir order ganda dalam 2 menit dan cegah transaksi kedua di hari WIB yang sama untuk SKU non-multi.",
                      checked: nonMultiGuard,
                      onChange: setNonMultiGuard,
                    },
                    {
                      id: "ab-sw-mdr",
                      label: "Fallback MDR ke Pembeli (SennPayy)",
                      desc: "Bila order /terasppob beralih ke SennPayy (ShopeePay QRIS down atau > Rp500rb), fee MDR otomatis ditanggung pembeli.",
                      checked: fallbackMdrCustomer,
                      onChange: setFallbackMdrCustomer,
                    },
                    {
                      id: "ab-sw-sync",
                      label: "Auto-Sync Katalog Cron Tiap 20 Menit",
                      desc: "Worker VPS menyegarkan katalog, cek deposit, dan menjalankan Price Spike Guard otomatis tiap 20 menit.",
                      checked: autoSyncEnabled,
                      onChange: setAutoSyncEnabled,
                    },
                    {
                      id: "ab-sw-reprice",
                      label: "Auto-Reprice Saat Sinkron (Hormati Profit Floor)",
                      desc: "Sesuaikan ulang harga jual & max_cost otomatis saat modal Digiflazz berubah tanpa pernah turun di bawah Hard Profit Floor.",
                      checked: autoReprice,
                      onChange: setAutoReprice,
                    },
                  ].map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/25 p-3"
                    >
                      <div className="space-y-0.5">
                        <Label htmlFor={item.id} className="text-xs font-semibold text-foreground">
                          {item.label}
                        </Label>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">{item.desc}</p>
                      </div>
                      <Switch
                        id={item.id}
                        checked={item.checked}
                        disabled={busy}
                        onCheckedChange={item.onChange}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </DetailCard>
          </div>

          {/* Kolom kanan: Aturan Margin Bertingkat per Kategori & Nominal */}
          <div className="lg:col-span-7">
            <DetailCard
              title="Aturan Margin Bertingkat (ShopeePay QRIS 0% vs > Rp500rb)"
              description="Sesuaikan target margin tiap kategori & rentang harga. Klik Simpan untuk menyimpan kebijakan, atau Terapkan ke Katalog untuk menghitung ulang harga jual seluruh SKU sekarang."
            >
              <ResponsiveTableWrap label="Tabel aturan margin bertingkat Digiflazz">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead className="border-b border-border bg-muted/50 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2.5">Aturan & Grup</th>
                      <th scope="col" className="px-2 py-2.5">Rentang Modal</th>
                      <th scope="col" className="px-2 py-2.5">Mode</th>
                      <th scope="col" className="px-2 py-2.5">Margin</th>
                      <th scope="col" className="px-3 py-2.5">Bulatkan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {rules.map((rule, idx) => (
                      <tr key={rule.id} className="hover:bg-muted/20">
                        <td className="px-3 py-2.5 align-middle">
                          <p className="font-semibold text-foreground">{rule.label}</p>
                          <p className="text-[11px] text-muted-foreground">{GROUP_LABELS[rule.group]}</p>
                        </td>
                        <td className="px-2 py-2.5 align-middle font-mono text-[11px] text-muted-foreground">
                          {formatRupiah(rule.min_cost)} s/d{" "}
                          {rule.max_cost >= 100_000_000 ? "Tak terbatas" : formatRupiah(rule.max_cost)}
                        </td>
                        <td className="px-2 py-2.5 align-middle">
                          <select
                            aria-label={`Mode margin ${rule.label}`}
                            value={rule.margin_mode}
                            disabled={busy}
                            onChange={(e) =>
                              updateRule(idx, { margin_mode: e.target.value as "fixed" | "percent" })
                            }
                            className={`${DIGIFLAZZ_SELECT_CLASS} h-9 text-xs`}
                          >
                            <option value="fixed">+Rp</option>
                            <option value="percent">+%</option>
                          </select>
                        </td>
                        <td className="px-2 py-2.5 align-middle">
                          <Input
                            aria-label={`Nilai margin ${rule.label}`}
                            type="number"
                            min={0}
                            step={rule.margin_mode === "percent" ? "0.1" : "50"}
                            value={rule.margin_value}
                            disabled={busy}
                            onChange={(e) =>
                              updateRule(idx, {
                                margin_value: Math.max(0, parseFloatSafe(e.target.value, 0)),
                              })
                            }
                            className="h-9 w-24 tabular-nums text-xs"
                          />
                        </td>
                        <td className="px-3 py-2.5 align-middle">
                          <select
                            aria-label={`Pembulatan ${rule.label}`}
                            value={rule.round_to}
                            disabled={busy}
                            onChange={(e) =>
                              updateRule(idx, {
                                round_to: Number(e.target.value) as 1 | 100 | 500 | 1000,
                              })
                            }
                            className={`${DIGIFLAZZ_SELECT_CLASS} h-9 text-xs`}
                          >
                            <option value={1}>Rp1</option>
                            <option value={100}>Rp100</option>
                            <option value={500}>Rp500</option>
                            <option value={1000}>Rp1.000</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTableWrap>

              <div className="mt-4 space-y-3 rounded-xl border border-border bg-muted/25 p-3.5 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-foreground">
                    <input
                      type="checkbox"
                      checked={includeUnpublished}
                      disabled={busy}
                      onChange={(e) => setIncludeUnpublished(e.target.checked)}
                      className="size-4 accent-primary"
                    />
                    <span>Sekaligus tayangkan SKU baru siap jual (&lt;= Cap Modal)</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-foreground">
                    <input
                      type="checkbox"
                      checked={deactivateOverCap}
                      disabled={busy}
                      onChange={(e) => setDeactivateOverCap(e.target.checked)}
                      className="size-4 accent-primary"
                    />
                    <span>Nonaktifkan SKU di atas Cap Modal ({formatRupiah(maxAutoCost)})</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <Button type="submit" variant="outline" size="sm" disabled={busy} className="min-h-10 gap-1.5">
                    <Save className="size-4" aria-hidden="true" />
                    Simpan Kebijakan Saja
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    className="min-h-10 gap-1.5"
                    onClick={() => setConfirmApplyOpen(true)}
                  >
                    <ShieldCheck className="size-4" aria-hidden="true" />
                    Simpan & Terapkan ke Seluruh Katalog
                  </Button>
                </div>
              </div>
            </DetailCard>
          </div>
        </div>
      </form>

      {/* Tabel SKU Ditahan Price Spike Guard */}
      <DetailCard
        title="SKU Ditahan Price Spike Circuit Breaker"
        description="Produk yang modalnya melonjak mendadak melebihi ambang persentase otomatis ditahan di etalase sampai Anda verifikasi."
        actions={
          spikedSkus.length > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              className="min-h-9 gap-1.5"
              onClick={() => void onCommand({ action: "release_price_spike" })}
            >
              <Unlock className="size-3.5" aria-hidden="true" />
              Lepas Semua ({spikedSkus.length})
            </Button>
          ) : (
            <Badge variant="outline" className="border-success/35 bg-success/10 text-success">
              <CheckCircle2 className="mr-1 size-3" aria-hidden="true" />
              0 Lonjakan Mencurigakan
            </Badge>
          )
        }
      >
        <ResponsiveTableWrap label="Tabel SKU ditahan lonjakan harga">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead className="border-b border-border bg-muted/50 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5">SKU & Produk</th>
                <th scope="col" className="px-3 py-2.5 text-right">Modal Lama</th>
                <th scope="col" className="px-3 py-2.5 text-right">Modal Baru</th>
                <th scope="col" className="px-3 py-2.5 text-right">Lonjakan</th>
                <th scope="col" className="px-3 py-2.5">Waktu Terdeteksi</th>
                <th scope="col" className="px-4 py-2.5 text-right">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {spikedSkus.length === 0 ? (
                <AdminTableEmptyRow
                  colSpan={6}
                  message="Tidak ada SKU yang sedang ditahan oleh Price Spike Guard."
                />
              ) : (
                spikedSkus.map((sku) => (
                  <tr key={sku.buyer_sku_code} className="hover:bg-muted/25">
                    <td className="px-4 py-2.5 text-xs">
                      <code className="font-mono font-semibold text-foreground">{sku.buyer_sku_code}</code>
                      <p className="mt-0.5 text-foreground">{sku.offering_display_name || sku.product_name}</p>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-muted-foreground">
                      {formatRupiah(sku.previous_price_idr)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums text-destructive">
                      {formatRupiah(sku.price_idr)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Badge variant="outline" className="border-destructive/35 bg-destructive/10 font-mono text-destructive">
                        +{sku.price_spike_pct ?? "0"}%
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">
                      {formatDateTimeId(sku.price_spike_held_at)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        className="min-h-8 gap-1 text-xs"
                        onClick={() =>
                          void onCommand({
                            action: "release_price_spike",
                            buyerSkuCode: sku.buyer_sku_code,
                          })
                        }
                      >
                        <ShieldAlert className="size-3.5" aria-hidden="true" />
                        Lepas Tahanan
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </ResponsiveTableWrap>
      </DetailCard>

      <AlertDialog open={confirmApplyOpen} onOpenChange={setConfirmApplyOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Simpan & terapkan Rule Margin Anti-Boncos?</AlertDialogTitle>
            <AlertDialogDescription>
              Harga jual dan batas <code>max_cost_idr</code> seluruh SKU di etalase{" "}
              <code>{control.storefront_path}</code> akan dihitung ulang mengikuti tabel aturan margin
              bertingkat dan Hard Profit Floor minimal {formatRupiah(minProfit)}, lalu cache etalase
              langsung disegarkan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmApplyOpen(false);
                void handleSaveAndApplyTiered();
              }}
            >
              Ya, Simpan & Terapkan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
