import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Check, Save, ShieldAlert, SlidersHorizontal } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import {
  GuardrailTierTable,
  ScaleCard,
  ScaleSectionHeader,
  ScaleSegmentedControl,
  ScaleStatusPill,
} from "@/components/scale/scale-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatRupiah } from "@/lib/format";
import {
  DEFAULT_GATEWAY_PROFILES,
  DEFAULT_SCALE_PRICING_POLICY,
  RECOMMENDED_ANTI_BONCOS_POLICY,
  computeHybridWithdrawalFee,
  evaluateGuardrailTiers,
  formatBpsAsPercent,
  type BuyerFeeMode,
  type GatewayFeeProfile,
  type GatewayProviderKey,
  type ScalePricingPolicy,
} from "@/lib/scale-economics";
import {
  getScalePulseOverview,
  saveGatewayFeeProfile,
  saveScalePricingPolicy,
} from "@/lib/scale-economics.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/as/scale/tarif")({
  component: ScaleTarifPage,
});

function toNonNegInt(raw: string, fallback = 0): number {
  const n = Number(raw.replace(/[^0-9]/g, ""));
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : fallback;
}

function ScaleTarifPage() {
  const qc = useQueryClient();
  const fetchOverview = useServerFn(getScalePulseOverview);
  const savePricing = useServerFn(saveScalePricingPolicy);
  const saveGateway = useServerFn(saveGatewayFeeProfile);

  const overviewQ = useQuery({
    queryKey: ["scale-overview", "30", "tarif"],
    queryFn: () => fetchOverview({ data: { days: 30 } }),
    staleTime: 30_000,
  });

  const [policy, setPolicy] = useState<ScalePricingPolicy>(DEFAULT_SCALE_PRICING_POLICY);
  const [initialized, setInitialized] = useState(false);
  const [previewKind, setPreviewKind] = useState<"digital" | "service">("digital");
  const [confirmLossOverride, setConfirmLossOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [selectedProvider, setSelectedProvider] = useState<GatewayProviderKey>("sennpayy");
  const [gwDraft, setGwDraft] = useState<GatewayFeeProfile>(DEFAULT_GATEWAY_PROFILES[0]);

  useEffect(() => {
    if (!overviewQ.data?.ok || initialized) return;
    setPolicy(overviewQ.data.policy);
    const active =
      overviewQ.data.profiles.find((p) => p.isActive) ??
      overviewQ.data.profiles[0] ??
      DEFAULT_GATEWAY_PROFILES[0];
    setSelectedProvider(active.provider);
    setGwDraft(active);
    setInitialized(true);
  }, [overviewQ.data, initialized]);

  const profiles = useMemo(
    () => (overviewQ.data?.ok ? overviewQ.data.profiles : DEFAULT_GATEWAY_PROFILES),
    [overviewQ.data],
  );

  function selectGatewayProvider(provider: GatewayProviderKey) {
    setSelectedProvider(provider);
    const found =
      profiles.find((p) => p.provider === provider) ??
      DEFAULT_GATEWAY_PROFILES.find((p) => p.provider === provider) ??
      DEFAULT_GATEWAY_PROFILES[0];
    setGwDraft(found);
  }

  const activeGatewayForSim = useMemo(() => {
    if (gwDraft.isActive) return gwDraft;
    return profiles.find((p) => p.isActive) ?? gwDraft;
  }, [gwDraft, profiles]);

  const digitalEval = useMemo(
    () => evaluateGuardrailTiers("digital_seller", policy, activeGatewayForSim),
    [policy, activeGatewayForSim],
  );
  const serviceEval = useMemo(
    () => evaluateGuardrailTiers("service_marketplace", policy, activeGatewayForSim),
    [policy, activeGatewayForSim],
  );
  const shownEval = previewKind === "digital" ? digitalEval : serviceEval;
  const anyLoss = digitalEval.hasAnyLoss || serviceEval.hasAnyLoss;

  const savePricingMut = useMutation({
    mutationFn: () =>
      savePricing({
        data: {
          ...policy,
          ...(confirmLossOverride ? { confirmLossOverride: true, overrideReason } : {}),
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Kebijakan tarif & komisi disimpan dan tercatat di audit log.");
      setConfirmLossOverride(false);
      setOverrideReason("");
      void qc.invalidateQueries({ queryKey: ["scale-overview"] });
      void qc.invalidateQueries({ queryKey: ["admin-settings"] });
      void qc.invalidateQueries({ queryKey: ["website-settings"] });
    },
    onError: () => toast.error("Gagal menyimpan kebijakan tarif."),
  });

  const saveGatewayMut = useMutation({
    mutationFn: () =>
      saveGateway({
        data: {
          provider: gwDraft.provider,
          displayName: gwDraft.displayName,
          isActive: gwDraft.isActive,
          tierThresholdIdr: gwDraft.tierThresholdIdr,
          belowThresholdBps: gwDraft.belowThresholdBps,
          belowThresholdFlatIdr: gwDraft.belowThresholdFlatIdr,
          aboveThresholdBps: gwDraft.aboveThresholdBps,
          aboveThresholdFlatIdr: gwDraft.aboveThresholdFlatIdr,
          settlementDays: gwDraft.settlementDays,
          feeBearer: gwDraft.feeBearer,
          notes: gwDraft.notes ?? null,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Profil tarif gateway ${gwDraft.displayName} diperbarui.`);
      void qc.invalidateQueries({ queryKey: ["scale-overview"] });
    },
    onError: () => toast.error("Gagal menyimpan profil tarif gateway."),
  });

  if (overviewQ.isPending) return <AdminLoading />;
  if (overviewQ.error || !overviewQ.data?.ok) {
    return (
      <AdminError
        message={
          overviewQ.data && !overviewQ.data.ok
            ? overviewQ.data.error
            : "Pengaturan tarif tidak dapat dimuat."
        }
      />
    );
  }

  const canManage = overviewQ.data.canManage;

  return (
    <div className="space-y-6 sm:space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Domain 1 &amp; 2 · Pricing Engine &amp; Gateway Profile
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            Kontrol Tarif, Komisi &amp; Gateway
          </h1>
        </div>
        {canManage ? (
          <Button
            type="button"
            variant="outline"
            className="min-h-11 rounded-full bg-card"
            onClick={() => {
              setPolicy(RECOMMENDED_ANTI_BONCOS_POLICY);
              setConfirmLossOverride(false);
              toast.info(
                "Preset rekomendasi Anti-Boncos dimuat ke draf. Periksa simulator lalu klik Simpan.",
              );
            }}
          >
            <SlidersHorizontal className="size-4 text-primary" aria-hidden="true" />
            Muat Preset Anti-Boncos
          </Button>
        ) : null}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        {/* Kolom Kiri: Form Inset Bergaya Apple */}
        <div className="space-y-6">
          {/* 1. Biaya Layanan Pembeli */}
          <ScaleCard className="space-y-5">
            <ScaleSectionHeader
              eyebrow="F-001 · Biaya Layanan Pembeli"
              title="Skema Biaya Layanan Checkout"
              description="Ditambahkan pada total tagihan pembeli di semua jalur order. Mode Hybrid (persen + flat dengan batas min/max) menutup biaya gateway di semua rentang harga."
            />

            <div className="space-y-2">
              <Label>Mode perhitungan</Label>
              <div>
                <ScaleSegmentedControl<BuyerFeeMode>
                  label="Mode biaya layanan pembeli"
                  value={policy.adminFeeMode}
                  onChange={(next) => setPolicy((p) => ({ ...p, adminFeeMode: next }))}
                  options={[
                    { value: "flat", label: "Flat (Rp)" },
                    { value: "percent", label: "Persentase (%)" },
                    { value: "hybrid", label: "Hybrid (% + Flat)" },
                  ]}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="admin-fee-flat">Komponen Flat (Rp)</Label>
                <Input
                  id="admin-fee-flat"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(policy.adminFeeFlat)}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, adminFeeFlat: toNonNegInt(e.target.value) }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="admin-fee-bps">
                  Persentase (bps) ·{" "}
                  <span className="font-semibold text-foreground">
                    {formatBpsAsPercent(policy.adminFeePercentBps)}
                  </span>
                </Label>
                <Input
                  id="admin-fee-bps"
                  inputMode="numeric"
                  disabled={!canManage || policy.adminFeeMode === "flat"}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(policy.adminFeePercentBps)}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      adminFeePercentBps: Math.min(2000, toNonNegInt(e.target.value)),
                    }))
                  }
                />
                <p className="text-[11px] text-muted-foreground">100 bps = 1%, 150 bps = 1,5%.</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="admin-fee-min">Minimum Biaya Layanan (Rp)</Label>
                <Input
                  id="admin-fee-min"
                  inputMode="numeric"
                  disabled={!canManage || policy.adminFeeMode === "flat"}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(policy.adminFeeMin)}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, adminFeeMin: toNonNegInt(e.target.value) }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="admin-fee-max">Maksimum / Cap (Rp, 0 = tanpa batas)</Label>
                <Input
                  id="admin-fee-max"
                  inputMode="numeric"
                  disabled={!canManage || policy.adminFeeMode === "flat"}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(policy.adminFeeMax)}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, adminFeeMax: toNonNegInt(e.target.value) }))
                  }
                />
              </div>
            </div>
          </ScaleCard>

          {/* 2. Komisi Seller & Minimum Order */}
          <ScaleCard className="space-y-5">
            <ScaleSectionHeader
              eyebrow="F-002, F-003, F-004 · Komisi & Batas Bawah"
              title="Komisi Seller & Minimum Order"
              description="Komisi dipotong otomatis saat dana dilepas ke saldo seller (tidak berlaku mundur untuk order lama)."
            />

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="digital-fee-bps">
                  Produk Digital (bps) ·{" "}
                  <span className="font-semibold text-foreground">
                    {formatBpsAsPercent(policy.digitalCommissionBps)}
                  </span>
                </Label>
                <Input
                  id="digital-fee-bps"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(policy.digitalCommissionBps)}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      digitalCommissionBps: Math.min(5000, toNonNegInt(e.target.value)),
                    }))
                  }
                />
                <p className="text-[11px] text-muted-foreground">Rekomendasi: 500 bps (5%).</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="service-fee-bps">
                  Jasa Marketplace (bps) ·{" "}
                  <span className="font-semibold text-foreground">
                    {formatBpsAsPercent(policy.serviceCommissionBps)}
                  </span>
                </Label>
                <Input
                  id="service-fee-bps"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(policy.serviceCommissionBps)}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      serviceCommissionBps: Math.min(5000, toNonNegInt(e.target.value)),
                    }))
                  }
                />
                <p className="text-[11px] text-muted-foreground">Rekomendasi: 800 - 1000 bps.</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="min-order-sub">Min Subtotal Order (Rp)</Label>
                <Input
                  id="min-order-sub"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(policy.minOrderSubtotal)}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, minOrderSubtotal: toNonNegInt(e.target.value) }))
                  }
                />
                <p className="text-[11px] text-muted-foreground">0 = nonaktif. Disarankan 5rb - 10rb.</p>
              </div>
            </div>
          </ScaleCard>

          {/* 3. Kebijakan Penarikan (Withdraw) Hybrid */}
          <ScaleCard className="space-y-5">
            <ScaleSectionHeader
              eyebrow="F-005 & F-023 · Pencairan Dana Seller"
              title="Biaya Withdraw Hybrid & Biaya Bank"
              description="Saat komisi sudah dipotong per transaksi, ubah fee withdraw menjadi flat Rp3.500 - Rp5.000 (0 bps) agar adil bagi seller sambil tetap menutup biaya transfer BI-FAST."
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="wd-flat">Fee Withdraw Flat (Rp)</Label>
                <Input
                  id="wd-flat"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(policy.withdrawalFeeFlat)}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      withdrawalFeeFlat: Math.min(100000, toNonNegInt(e.target.value)),
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="wd-bps">
                  Fee Withdraw Persen (bps) ·{" "}
                  <span className="font-semibold text-foreground">
                    {formatBpsAsPercent(policy.withdrawalFeeBps)}
                  </span>
                </Label>
                <Input
                  id="wd-bps"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(policy.withdrawalFeeBps)}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      withdrawalFeeBps: Math.min(5000, toNonNegInt(e.target.value)),
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="wd-min">Minimum Penarikan Bruto (Rp)</Label>
                <Input
                  id="wd-min"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(policy.withdrawalMinPayout)}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      withdrawalMinPayout: Math.max(1000, toNonNegInt(e.target.value)),
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="wd-bank-cost">Biaya Transfer Bank Aktual Default (Rp)</Label>
                <Input
                  id="wd-bank-cost"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(policy.disbursementCostDefault)}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      disbursementCostDefault: Math.min(100000, toNonNegInt(e.target.value)),
                    }))
                  }
                />
                <p className="text-[11px] text-muted-foreground">
                  BI-FAST umumnya Rp2.500; dipakai untuk hitung P&amp;L.
                </p>
              </div>
            </div>

            {/* Guardrail Override jika masih boncos */}
            {anyLoss ? (
              <div className="space-y-3 rounded-2xl border border-destructive/35 bg-destructive/[0.06] p-4">
                <div className="flex items-start gap-2.5 text-xs text-foreground">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
                  <div>
                    <p className="font-semibold text-destructive">
                      Peringatan Anti-Boncos: ada titik harga yang menghasilkan laba negatif
                    </p>
                    <p className="mt-0.5 text-muted-foreground">
                      Naikkan biaya layanan atau komisi sampai seluruh titik harga hijau, atau
                      centang konfirmasi override beserta alasan bila memang disengaja untuk promo.
                    </p>
                  </div>
                </div>
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={confirmLossOverride}
                    onChange={(e) => setConfirmLossOverride(e.target.checked)}
                    className="size-4 rounded border-border accent-destructive"
                  />
                  Saya memahami risiko margin negatif dan tetap ingin menyimpan tarif ini
                </label>
                {confirmLossOverride ? (
                  <div className="space-y-1">
                    <Label htmlFor="override-reason" className="text-xs">
                      Alasan override (wajib, tercatat di audit log)
                    </Label>
                    <Textarea
                      id="override-reason"
                      rows={2}
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Contoh: Promo peluncuran 14 hari pertama, subsidi gateway ditanggung anggaran iklan."
                      className="rounded-xl text-xs"
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
              <p className="text-xs text-muted-foreground">
                Berlaku hanya untuk order &amp; payout baru. Tidak mengubah riwayat transaksi lama.
              </p>
              <Button
                type="button"
                className="min-h-11 rounded-full px-6"
                disabled={!canManage || savePricingMut.isPending}
                onClick={() => savePricingMut.mutate()}
              >
                <Save className="size-4" aria-hidden="true" />
                {savePricingMut.isPending ? "Menyimpan..." : "Simpan Kebijakan Tarif"}
              </Button>
            </div>
          </ScaleCard>

          {/* 4. Profil Tarif Payment Gateway Berjenjang */}
          <ScaleCard className="space-y-5">
            <ScaleSectionHeader
              eyebrow="F-021 & F-027 · Tarif Payment Gateway"
              title="Profil Biaya Berjenjang per Provider"
              description="Atur skema tarif berjenjang seperti Midtrans Connect (0,7% + Rp500 di bawah Rp100rb, 1% mulai Rp100rb) atau kontrak SennPayy Anda."
            />

            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Pilih provider gateway">
              {(["sennpayy", "midtrans", "sumopod", "shopeepay", "manual"] as const).map((prov) => {
                const selected = selectedProvider === prov;
                const item = profiles.find((p) => p.provider === prov);
                return (
                  <button
                    key={prov}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => selectGatewayProvider(prov)}
                    className={cn(
                      "inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium capitalize transition-colors",
                      selected
                        ? "border-foreground bg-foreground text-background"
                        : "border-border/70 bg-surface text-foreground hover:bg-muted",
                    )}
                  >
                    {prov}
                    {item?.isActive ? (
                      <span className="size-1.5 rounded-full bg-emerald-400" aria-label="Aktif" />
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="gw-threshold">Ambang Batas Tier (Rp)</Label>
                <Input
                  id="gw-threshold"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(gwDraft.tierThresholdIdr)}
                  onChange={(e) =>
                    setGwDraft((g) => ({ ...g, tierThresholdIdr: toNonNegInt(e.target.value) }))
                  }
                />
                <p className="text-[11px] text-muted-foreground">
                  Contoh: 100000 untuk tier &lt; Rp100rb vs &gt;= Rp100rb.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="gw-settlement">Settlement Delay (Hari)</Label>
                <Input
                  id="gw-settlement"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(gwDraft.settlementDays)}
                  onChange={(e) =>
                    setGwDraft((g) => ({
                      ...g,
                      settlementDays: Math.min(30, toNonNegInt(e.target.value)),
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="gw-below-bps">
                  Di Bawah Ambang (bps) ·{" "}
                  <span className="font-semibold text-foreground">
                    {formatBpsAsPercent(gwDraft.belowThresholdBps)}
                  </span>
                </Label>
                <Input
                  id="gw-below-bps"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(gwDraft.belowThresholdBps)}
                  onChange={(e) =>
                    setGwDraft((g) => ({
                      ...g,
                      belowThresholdBps: Math.min(2000, toNonNegInt(e.target.value)),
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="gw-below-flat">Di Bawah Ambang Flat (Rp)</Label>
                <Input
                  id="gw-below-flat"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(gwDraft.belowThresholdFlatIdr)}
                  onChange={(e) =>
                    setGwDraft((g) => ({
                      ...g,
                      belowThresholdFlatIdr: Math.min(100000, toNonNegInt(e.target.value)),
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="gw-above-bps">
                  Mulai Ambang (bps) ·{" "}
                  <span className="font-semibold text-foreground">
                    {formatBpsAsPercent(gwDraft.aboveThresholdBps)}
                  </span>
                </Label>
                <Input
                  id="gw-above-bps"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(gwDraft.aboveThresholdBps)}
                  onChange={(e) =>
                    setGwDraft((g) => ({
                      ...g,
                      aboveThresholdBps: Math.min(2000, toNonNegInt(e.target.value)),
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="gw-above-flat">Mulai Ambang Flat (Rp)</Label>
                <Input
                  id="gw-above-flat"
                  inputMode="numeric"
                  disabled={!canManage}
                  className="h-11 rounded-xl tabular-nums"
                  value={String(gwDraft.aboveThresholdFlatIdr)}
                  onChange={(e) =>
                    setGwDraft((g) => ({
                      ...g,
                      aboveThresholdFlatIdr: Math.min(100000, toNonNegInt(e.target.value)),
                    }))
                  }
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-surface/60 px-4 py-3 text-xs">
              <label className="flex min-h-10 cursor-pointer items-center gap-2 font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={gwDraft.isActive}
                  disabled={!canManage}
                  onChange={(e) => setGwDraft((g) => ({ ...g, isActive: e.target.checked }))}
                  className="size-4 rounded border-border accent-primary"
                />
                Jadikan profil acuan utama simulator &amp; P&amp;L
              </label>
              <span className="text-muted-foreground">
                Kepatuhan BI QRIS: MDR QRIS disarankan tetap ditanggung merchant dan ditutup lewat
                biaya layanan platform.
              </span>
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 rounded-full px-5"
                disabled={!canManage || saveGatewayMut.isPending}
                onClick={() => saveGatewayMut.mutate()}
              >
                <Check className="size-4" aria-hidden="true" />
                {saveGatewayMut.isPending ? "Menyimpan..." : `Simpan Profil ${gwDraft.displayName}`}
              </Button>
            </div>
          </ScaleCard>
        </div>

        {/* Kolom Kanan: Sticky Live Guardrail Preview */}
        <div className="space-y-5 lg:sticky lg:top-20">
          <ScaleCard contain className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                  Live Guardrail · {activeGatewayForSim.displayName}
                </p>
                <h2
                  id="live-guardrail-preview-heading"
                  className="font-display text-lg font-semibold tracking-[-0.02em] text-foreground"
                >
                  Pratinjau Margin Sebelum Simpan
                </h2>
              </div>
              <ScaleStatusPill tone={shownEval.hasAnyLoss ? "danger" : "ok"}>
                {shownEval.hasAnyLoss
                  ? `${shownEval.lossCount} Titik Boncos`
                  : `Rata-rata ${shownEval.avgTakeRatePercent}%`}
              </ScaleStatusPill>
            </div>

            <ScaleSegmentedControl
              label="Tipe simulasi pratinjau"
              value={previewKind}
              onChange={setPreviewKind}
              options={[
                { value: "digital", label: "Produk Digital" },
                { value: "service", label: "Jasa Marketplace" },
              ]}
            />

            {shownEval.hasAnyLoss ? (
              <div className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/[0.06] px-3.5 py-2.5 text-xs text-destructive">
                <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                <span>
                  Titik terburuk di {formatRupiah(shownEval.worstPricePoint)}:{" "}
                  <strong>{formatRupiah(shownEval.worstNetProfit)}</strong> per transaksi.
                </span>
              </div>
            ) : null}

            <GuardrailTierTable
              captionId="live-guardrail-preview-heading"
              caption="Pratinjau laba bersih real-time pada 8 titik harga"
              points={shownEval.points}
              compact
            />
          </ScaleCard>

          {/* Pratinjau Withdraw Seller */}
          <ScaleCard contain className="space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
              Pratinjau Penarikan Dana Seller
            </p>
            <div className="divide-y divide-border/60 text-xs">
              {[50_000, 100_000, 500_000].map((gross) => {
                const res = computeHybridWithdrawalFee(
                  gross,
                  policy.withdrawalFeeBps,
                  policy.withdrawalFeeFlat,
                );
                const netAfterBank = res.fee - policy.disbursementCostDefault;
                return (
                  <div key={gross} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div>
                      <p className="font-semibold tabular-nums text-foreground">
                        Tarik {formatRupiah(gross)}
                      </p>
                      <p className="text-muted-foreground tabular-nums">
                        Seller terima {formatRupiah(res.net)} · fee {formatRupiah(res.fee)}
                      </p>
                    </div>
                    <ScaleStatusPill tone={netAfterBank >= 0 ? "ok" : "danger"}>
                      Net bank {netAfterBank >= 0 ? "+" : ""}
                      {formatRupiah(netAfterBank)}
                    </ScaleStatusPill>
                  </div>
                );
              })}
            </div>
          </ScaleCard>
        </div>
      </div>
    </div>
  );
}
