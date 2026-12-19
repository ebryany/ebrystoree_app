import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRightLeft, Calculator } from "@/components/icons/lucide-compat";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import {
  GuardrailTierTable,
  ScaleCard,
  ScaleMetricTile,
  ScaleSectionHeader,
  ScaleSegmentedControl,
  ScaleStatusPill,
} from "@/components/scale/scale-ui";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatRupiah } from "@/lib/format";
import {
  DEFAULT_GATEWAY_PROFILES,
  DEFAULT_SCALE_PRICING_POLICY,
  RECOMMENDED_ANTI_BONCOS_POLICY,
  STANDARD_SIMULATION_PRICES,
  computeBreakEvenMetrics,
  computeHybridWithdrawalFee,
  evaluateGuardrailTiers,
  simulatePricingPoint,
  type GatewayProviderKey,
  type SimulationOrderKind,
} from "@/lib/scale-economics";
import { getScaleGatewayAndBacktest } from "@/lib/scale-domains.functions";
import { getScalePulseOverview } from "@/lib/scale-economics.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/as/scale/simulator")({
  component: ScaleSimulatorPage,
});

function parseIntSafe(raw: string, fallback = 0): number {
  const n = Number(raw.replace(/[^0-9]/g, ""));
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : fallback;
}

function ScaleSimulatorPage() {
  const fetchOverview = useServerFn(getScalePulseOverview);
  const fetchBacktest = useServerFn(getScaleGatewayAndBacktest);
  const overviewQ = useQuery({
    queryKey: ["scale-overview", "30", "simulator"],
    queryFn: () => fetchOverview({ data: { days: 30 } }),
    staleTime: 60_000,
  });
  const backtestQ = useQuery({
    queryKey: ["scale-gateway", "30"],
    queryFn: () => fetchBacktest({ data: { days: 30 } }),
    staleTime: 60_000,
  });

  const [policyPreset, setPolicyPreset] = useState<"live" | "recommended">("live");
  const [kind, setKind] = useState<SimulationOrderKind>("digital_seller");
  const [customPrice, setCustomPrice] = useState(50_000);
  const [providerA, setProviderA] = useState<GatewayProviderKey>("sennpayy");
  const [providerB, setProviderB] = useState<GatewayProviderKey>("midtrans");
  const [simOpex, setSimOpex] = useState(2_500_000);
  const [simAov, setSimAov] = useState(50_000);
  const [simWithdrawGross, setSimWithdrawGross] = useState(100_000);

  const livePolicy = overviewQ.data?.ok ? overviewQ.data.policy : DEFAULT_SCALE_PRICING_POLICY;
  const profiles = overviewQ.data?.ok ? overviewQ.data.profiles : DEFAULT_GATEWAY_PROFILES;

  const activePolicy = policyPreset === "recommended" ? RECOMMENDED_ANTI_BONCOS_POLICY : livePolicy;
  const profA =
    profiles.find((p) => p.provider === providerA) ??
    DEFAULT_GATEWAY_PROFILES.find((p) => p.provider === providerA) ??
    DEFAULT_GATEWAY_PROFILES[0];
  const profB =
    profiles.find((p) => p.provider === providerB) ??
    DEFAULT_GATEWAY_PROFILES.find((p) => p.provider === providerB) ??
    DEFAULT_GATEWAY_PROFILES[1];

  const simA = useMemo(
    () => simulatePricingPoint(customPrice, kind, activePolicy, profA),
    [customPrice, kind, activePolicy, profA],
  );
  const simB = useMemo(
    () => simulatePricingPoint(customPrice, kind, activePolicy, profB),
    [customPrice, kind, activePolicy, profB],
  );
  const evalA = useMemo(
    () => evaluateGuardrailTiers(kind, activePolicy, profA),
    [kind, activePolicy, profA],
  );
  const breakEvenSim = useMemo(() => {
    const aovPoint = simulatePricingPoint(simAov, kind, activePolicy, profA);
    const rate = simAov > 0 && aovPoint.platformNet > 0 ? aovPoint.platformNet / simAov : 0.001;
    return computeBreakEvenMetrics({
      totalOpexIdr: simOpex,
      currentNetContributionIdr: 0,
      avgNetTakeRateRatio: rate,
      avgOrderValueIdr: simAov,
    });
  }, [simOpex, simAov, kind, activePolicy, profA]);

  const withdrawSim = useMemo(
    () =>
      computeHybridWithdrawalFee(
        simWithdrawGross,
        activePolicy.withdrawalFeeBps,
        activePolicy.withdrawalFeeFlat,
      ),
    [simWithdrawGross, activePolicy],
  );

  if (overviewQ.isPending) return <AdminLoading />;
  if (overviewQ.error || !overviewQ.data?.ok) {
    return (
      <AdminError
        message={
          overviewQ.data && !overviewQ.data.ok
            ? overviewQ.data.error
            : "Data simulator tidak dapat dimuat."
        }
      />
    );
  }

  return (
    <div className="space-y-6 sm:space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Domain 3 · Sandbox Simulator Anti-Boncos (F-041 - F-053)
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            Simulator Harga, Provider &amp; Break-Even
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ScaleSegmentedControl
            label="Sumber kebijakan tarif"
            value={policyPreset}
            onChange={setPolicyPreset}
            options={[
              { value: "live", label: "Tarif Live Saat Ini" },
              { value: "recommended", label: "Preset Anti-Boncos" },
            ]}
          />
          <ScaleSegmentedControl
            label="Jenis transaksi"
            value={kind}
            onChange={setKind}
            options={[
              { value: "digital_seller", label: "Produk Digital" },
              { value: "service_marketplace", label: "Jasa Marketplace" },
            ]}
          />
        </div>
      </div>

      {/* Kalkulator Bebas + Perbandingan Provider A vs Provider B */}
      <ScaleCard contain className="space-y-5">
        <ScaleSectionHeader
          eyebrow="F-042 & F-051 · Komparasi Provider What-If"
          title="Uji 1 Harga Spesifik pada 2 Gateway Sekaligus"
          description="Bandingkan langsung potongan gateway dan laba bersih Ebrystore antar-provider (misalnya SennPayy vs Midtrans Connect)."
        />

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <Label htmlFor="sim-price">Harga Jual Produk / Jasa (Rp)</Label>
            <Input
              id="sim-price"
              inputMode="numeric"
              className="h-12 rounded-xl font-display text-lg font-semibold tabular-nums"
              value={String(customPrice)}
              onChange={(e) => setCustomPrice(parseIntSafe(e.target.value, 0))}
            />
            <div className="flex flex-wrap gap-1.5">
              {STANDARD_SIMULATION_PRICES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCustomPrice(preset)}
                  className={cn(
                    "min-h-9 rounded-full border px-3 text-xs font-medium tabular-nums transition-colors",
                    customPrice === preset
                      ? "border-foreground bg-foreground text-background"
                      : "border-border/70 bg-surface text-foreground hover:bg-muted",
                  )}
                >
                  {formatRupiah(preset)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="prov-a">Provider A</Label>
              <select
                id="prov-a"
                value={providerA}
                onChange={(e) => setProviderA(e.target.value as GatewayProviderKey)}
                className="h-12 w-full rounded-xl border border-input bg-background px-3 text-sm"
              >
                {profiles.map((p) => (
                  <option key={p.provider} value={p.provider}>
                    {p.displayName}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prov-b">Provider B</Label>
              <select
                id="prov-b"
                value={providerB}
                onChange={(e) => setProviderB(e.target.value as GatewayProviderKey)}
                className="h-12 w-full rounded-xl border border-input bg-background px-3 text-sm"
              >
                {profiles.map((p) => (
                  <option key={p.provider} value={p.provider}>
                    {p.displayName}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {[
            { label: profA.displayName, sim: simA, settle: profA.settlementDays },
            { label: profB.displayName, sim: simB, settle: profB.settlementDays },
          ].map(({ label, sim, settle }) => (
            <div
              key={label}
              className="rounded-2xl border border-border/65 bg-surface/65 p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-display text-base font-semibold text-foreground">{label}</p>
                  <p className="text-xs text-muted-foreground">Settlement T+{settle} hari</p>
                </div>
                <ScaleStatusPill
                  tone={sim.isLoss ? "danger" : sim.isThin ? "warn" : "ok"}
                >
                  {sim.isLoss ? "Boncos" : sim.isThin ? "Margin Tipis" : "Profit Aman"}
                </ScaleStatusPill>
              </div>
              <dl className="divide-y divide-border/55 text-xs">
                <div className="flex justify-between py-2">
                  <dt className="text-muted-foreground">Pembeli bayar total</dt>
                  <dd className="font-semibold tabular-nums">{formatRupiah(sim.buyerTotal)}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-muted-foreground">Biaya layanan + komisi</dt>
                  <dd className="tabular-nums">
                    {formatRupiah(sim.buyerFee)} + {formatRupiah(sim.commissionFee)}
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-muted-foreground">Potongan payment gateway</dt>
                  <dd className="tabular-nums text-destructive">
                    -{formatRupiah(sim.merchantGatewayFee)}
                  </dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt className="text-muted-foreground">Diterima seller</dt>
                  <dd className="font-medium tabular-nums">{formatRupiah(sim.sellerReceives)}</dd>
                </div>
                <div className="flex items-baseline justify-between pt-2.5">
                  <dt className="font-semibold text-foreground">Laba bersih Ebrystore</dt>
                  <dd
                    className={cn(
                      "font-display text-lg font-semibold tabular-nums",
                      sim.isLoss
                        ? "text-destructive"
                        : "text-emerald-700 dark:text-emerald-400",
                    )}
                  >
                    {sim.platformNet >= 0 ? "+" : ""}
                    {formatRupiah(sim.platformNet)} ({sim.netMarginPercent.toFixed(1)}%)
                  </dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      </ScaleCard>

      {/* Kalkulator Break-Even & Withdraw Seller */}
      <div className="grid gap-6 lg:grid-cols-2">
        <ScaleCard contain className="space-y-4">
          <ScaleSectionHeader
            eyebrow="F-052 · Kalkulator Break-Even"
            title="Berapa Order/Hari Supaya Biaya Bulanan Tertutup?"
            description="Masukkan estimasi biaya VPS + Supabase + maintainer bulanan Anda untuk melihat target transaksi minimal."
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sim-opex">Biaya Tetap / OPEX Bulanan (Rp)</Label>
              <Input
                id="sim-opex"
                inputMode="numeric"
                className="h-11 rounded-xl tabular-nums"
                value={String(simOpex)}
                onChange={(e) => setSimOpex(parseIntSafe(e.target.value, 0))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sim-aov">Rata-Rata Harga Order / AOV (Rp)</Label>
              <Input
                id="sim-aov"
                inputMode="numeric"
                className="h-11 rounded-xl tabular-nums"
                value={String(simAov)}
                onChange={(e) => setSimAov(Math.max(5000, parseIntSafe(e.target.value, 50000)))}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <ScaleMetricTile
              label="Target GMV Impas / Bulan"
              value={formatRupiah(breakEvenSim.estimatedGmvNeededIdr)}
              subtext={`Dengan tarif ${policyPreset === "live" ? "Live" : "Preset Anti-Boncos"} (${profA.displayName})`}
              icon={<Calculator className="size-4" aria-hidden="true" />}
            />
            <ScaleMetricTile
              label="Minimal Order Lunas"
              value={`${breakEvenSim.estimatedOrdersNeeded} order/bln`}
              subtext={`Sekitar ${Math.max(1, Math.ceil(breakEvenSim.estimatedOrdersNeeded / 30))} order per hari`}
              tone="positive"
              icon={<ArrowRightLeft className="size-4" aria-hidden="true" />}
            />
          </div>
        </ScaleCard>

        <ScaleCard contain className="space-y-4">
          <ScaleSectionHeader
            eyebrow="F-053 · Simulator Withdraw"
            title="Dampak Biaya Penarikan bagi Seller & Platform"
            description="Uji seberapa adil nominal terima seller dibanding biaya transfer bank aktual yang Anda bayar."
          />
          <div className="space-y-1.5">
            <Label htmlFor="sim-wd-gross">Nominal Tarik Saldo Seller (Rp)</Label>
            <Input
              id="sim-wd-gross"
              inputMode="numeric"
              className="h-11 rounded-xl tabular-nums"
              value={String(simWithdrawGross)}
              onChange={(e) => setSimWithdrawGross(parseIntSafe(e.target.value, 0))}
            />
          </div>
          <dl className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-surface/60 px-4 text-xs">
            <div className="flex justify-between py-2.5">
              <dt className="text-muted-foreground">Total potongan withdraw seller</dt>
              <dd className="font-semibold tabular-nums">{formatRupiah(withdrawSim.fee)}</dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-muted-foreground">Neto diterima di rekening seller</dt>
              <dd className="font-semibold tabular-nums text-foreground">
                {formatRupiah(withdrawSim.net)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-muted-foreground">Biaya transfer bank (BI-FAST)</dt>
              <dd className="tabular-nums text-muted-foreground">
                -{formatRupiah(activePolicy.disbursementCostDefault)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="font-semibold text-foreground">Margin bersih payout Ebrystore</dt>
              <dd
                className={cn(
                  "font-semibold tabular-nums",
                  withdrawSim.fee - activePolicy.disbursementCostDefault >= 0
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-destructive",
                )}
              >
                {withdrawSim.fee - activePolicy.disbursementCostDefault >= 0 ? "+" : ""}
                {formatRupiah(withdrawSim.fee - activePolicy.disbursementCostDefault)}
              </dd>
            </div>
          </dl>
        </ScaleCard>
      </div>

      {/* Backtesting 30 Hari Data Transaksi Nyata (F-050 & F-057) */}
      {backtestQ.data?.ok ? (
        <ScaleCard contain className="space-y-4">
          <ScaleSectionHeader
            eyebrow="F-050 & F-057 · Backtesting Data Historis 30 Hari"
            title={`Simulasi pada ${backtestQ.data.backtest.orderCount} Order Lunas Nyata`}
            description={`Membandingkan laba transaksi nyata 30 hari terakhir jika dijalankan memakai Tarif Live vs Preset Anti-Boncos. Terdeteksi ${backtestQ.data.backtest.microOrderCount} order mikro (< Rp15.000).`}
          />
          <div className="grid gap-4 md:grid-cols-3">
            <ScaleMetricTile
              label="Realisasi Aktual (30h)"
              value={formatRupiah(backtestQ.data.backtest.actualNet)}
              subtext="Admin fee aktual dikurangi estimasi biaya gateway"
              tone={backtestQ.data.backtest.actualNet >= 0 ? "neutral" : "danger"}
            />
            <ScaleMetricTile
              label="Jika Pakai Tarif Live Saat Ini"
              value={formatRupiah(backtestQ.data.backtest.liveNet)}
              subtext="Menggunakan kebijakan yang sedang aktif di Pengaturan Tarif"
              tone={backtestQ.data.backtest.liveNet >= 0 ? "positive" : "danger"}
            />
            <ScaleMetricTile
              label="Jika Pakai Preset Anti-Boncos"
              value={formatRupiah(backtestQ.data.backtest.recommendedNet)}
              subtext={`Selisih vs aktual: ${backtestQ.data.backtest.deltaRecommendedVsActual >= 0 ? "+" : ""}${formatRupiah(backtestQ.data.backtest.deltaRecommendedVsActual)}`}
              tone="positive"
            />
          </div>
        </ScaleCard>
      ) : null}

      {/* Matriks Lengkap 8 Titik Harga */}
      <ScaleCard contain className="space-y-4">
        <ScaleSectionHeader
          id="sim-matrix-heading"
          eyebrow={`Matriks Penuh · ${profA.displayName}`}
          title="Simulasi Lengkap 8 Titik Harga"
        />
        <GuardrailTierTable
          captionId="sim-matrix-heading"
          caption="Tabel simulasi penuh 8 titik harga"
          points={evalA.points}
        />
      </ScaleCard>
    </div>
  );
}
