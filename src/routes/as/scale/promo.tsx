import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ShieldAlert, Tag, TrendingUp, Wallet } from "@/components/icons/lucide-compat";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import {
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
  simulatePricingPoint,
} from "@/lib/scale-economics";
import { getScaleGrowthAndSellers } from "@/lib/scale-domains.functions";
import { getScalePulseOverview } from "@/lib/scale-economics.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/as/scale/promo")({
  component: ScalePromoPage,
});

function toInt(raw: string, fb = 0): number {
  const n = Number(raw.replace(/[^0-9]/g, ""));
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : fb;
}

function ScalePromoPage() {
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [bearer, setBearer] = useState<"platform" | "cofunded" | "seller">("platform");
  const [orderPrice, setOrderPrice] = useState(50_000);
  const [voucherValue, setVoucherValue] = useState(5_000);
  const [campaignQuota, setCampaignQuota] = useState(100);

  const fetchGrowth = useServerFn(getScaleGrowthAndSellers);
  const fetchOverview = useServerFn(getScalePulseOverview);

  const growthQ = useQuery({
    queryKey: ["scale-growth", days],
    queryFn: () => fetchGrowth({ data: { days: Number(days) } }),
    staleTime: 30_000,
  });
  const overviewQ = useQuery({
    queryKey: ["scale-overview", "30", "promo"],
    queryFn: () => fetchOverview({ data: { days: 30 } }),
    staleTime: 60_000,
  });

  const policy = overviewQ.data?.ok ? overviewQ.data.policy : DEFAULT_SCALE_PRICING_POLICY;
  const activeGateway = overviewQ.data?.ok
    ? (overviewQ.data.profiles.find((p) => p.isActive) ?? DEFAULT_GATEWAY_PROFILES[0])
    : DEFAULT_GATEWAY_PROFILES[0];

  const sim = useMemo(() => {
    const base = simulatePricingPoint(orderPrice, "digital_seller", policy, activeGateway);
    const clampedVoucher = Math.min(voucherValue, orderPrice);
    const platformSubsidyPerOrder =
      bearer === "platform"
        ? clampedVoucher
        : bearer === "cofunded"
          ? Math.round(clampedVoucher / 2)
          : 0;
    const sellerDiscountPerOrder = clampedVoucher - platformSubsidyPerOrder;
    const netAfterSubsidy = base.platformNet - platformSubsidyPerOrder;
    const maxBudgetRisk = platformSubsidyPerOrder * campaignQuota;
    return {
      base,
      platformSubsidyPerOrder,
      sellerDiscountPerOrder,
      netAfterSubsidy,
      maxBudgetRisk,
      isLoss: netAfterSubsidy < 0,
    };
  }, [orderPrice, voucherValue, campaignQuota, bearer, policy, activeGateway]);

  if (growthQ.isPending) return <AdminLoading />;
  if (growthQ.error || !growthQ.data?.ok) {
    return (
      <AdminError
        message={
          growthQ.data && !growthQ.data.ok ? growthQ.data.error : "Data promo tidak dapat dimuat."
        }
      />
    );
  }

  const { promo, creditAdoption } = growthQ.data;
  const totalOrders = promo.promoOrders + promo.organicOrders;
  const organicPct = totalOrders > 0 ? Math.round((promo.organicOrders / totalOrders) * 100) : 100;

  return (
    <div className="space-y-6 sm:space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Domain 6 · Promo, Voucher &amp; Guardrail Subsidi (F-101 - F-120)
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            Kontrol Subsidi Promo &amp; Voucher Anti-Boncos
          </h1>
        </div>
        <ScaleSegmentedControl
          label="Periode promo"
          value={days}
          onChange={setDays}
          options={[
            { value: "7", label: "7 Hari" },
            { value: "30", label: "30 Hari" },
            { value: "90", label: "90 Hari" },
          ]}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ScaleMetricTile
          label={`Total Diskon Tercatat (${days}h)`}
          value={formatRupiah(promo.promoDiscountTotal)}
          subtext={`Dari ${promo.promoOrders} order berdiskon`}
          icon={<Tag className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Porsi Transaksi Organik"
          value={`${organicPct}%`}
          subtext={`${promo.organicOrders} order organik (${formatRupiah(promo.organicGmv)})`}
          tone="positive"
          icon={<TrendingUp className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="GMV Order Berpromo"
          value={formatRupiah(promo.promoGmv)}
          subtext={`${promo.promoOrders} order memakai diskon`}
          icon={<Tag className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Adopsi Saldo Ebrystore"
          value={`${creditAdoption.adoptionPct}%`}
          subtext={`${creditAdoption.orders} order pakai saldo (${formatRupiah(creditAdoption.totalUsed)})`}
          icon={<Wallet className="size-4" aria-hidden="true" />}
        />
      </div>

      {/* Simulator Guardrail Voucher & Hard Budget Cap (F-101, F-103, F-115) */}
      <ScaleCard contain className="space-y-5">
        <ScaleSectionHeader
          eyebrow="F-101, F-103, F-115 · Guardrail Subsidi Sebelum Kampanye"
          title="Simulator Risiko Subsidi Voucher Platform vs Seller"
          description="Hitung berapa maksimal anggaran subsidi yang keluar dan pastikan diskon platform tidak melampaui margin transaksi Anda."
          action={
            <ScaleSegmentedControl
              label="Penanggung biaya voucher"
              value={bearer}
              onChange={setBearer}
              options={[
                { value: "platform", label: "100% Platform" },
                { value: "cofunded", label: "Patungan 50/50" },
                { value: "seller", label: "100% Seller" },
              ]}
            />
          }
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="promo-price">Harga Order Min. (Rp)</Label>
            <Input
              id="promo-price"
              inputMode="numeric"
              className="h-11 rounded-xl tabular-nums"
              value={String(orderPrice)}
              onChange={(e) => setOrderPrice(toInt(e.target.value, 0))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="promo-voucher">Nominal Voucher / Cashback (Rp)</Label>
            <Input
              id="promo-voucher"
              inputMode="numeric"
              className="h-11 rounded-xl tabular-nums"
              value={String(voucherValue)}
              onChange={(e) => setVoucherValue(toInt(e.target.value, 0))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="promo-quota">Kuota Maksimum (Transaksi)</Label>
            <Input
              id="promo-quota"
              inputMode="numeric"
              className="h-11 rounded-xl tabular-nums"
              value={String(campaignQuota)}
              onChange={(e) => setCampaignQuota(Math.max(1, toInt(e.target.value, 1)))}
            />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-border/60 bg-surface/60 p-4 space-y-1">
            <p className="text-xs text-muted-foreground">Beban Subsidi Platform / Order</p>
            <p className="font-display text-xl font-semibold tabular-nums text-foreground">
              {formatRupiah(sim.platformSubsidyPerOrder)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Ditanggung seller: {formatRupiah(sim.sellerDiscountPerOrder)}
            </p>
          </div>

          <div className="rounded-2xl border border-border/60 bg-surface/60 p-4 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">Laba Bersih / Order Pasca Promo</span>
              <ScaleStatusPill tone={sim.isLoss ? "danger" : "ok"}>
                {sim.isLoss ? "Subsidi Minus" : "Margin Positif"}
              </ScaleStatusPill>
            </div>
            <p
              className={cn(
                "font-display text-xl font-semibold tabular-nums",
                sim.isLoss ? "text-destructive" : "text-emerald-700 dark:text-emerald-400",
              )}
            >
              {sim.netAfterSubsidy >= 0 ? "+" : ""}
              {formatRupiah(sim.netAfterSubsidy)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Margin normal sebelum promo: {formatRupiah(sim.base.platformNet)}
            </p>
          </div>

          <div className="rounded-2xl border border-border/60 bg-surface/60 p-4 space-y-1">
            <p className="text-xs text-muted-foreground">
              Plafon Risiko Anggaran ({campaignQuota} kuota)
            </p>
            <p className="font-display text-xl font-semibold tabular-nums text-foreground">
              {formatRupiah(sim.maxBudgetRisk)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Hard cap wajib untuk mencegah promo jebol.
            </p>
          </div>
        </div>

        {sim.isLoss ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-destructive/30 bg-destructive/[0.06] px-4 py-3 text-xs text-foreground">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <span>
              <strong>Peringatan Guardrail Subsidi:</strong> diskon platform{" "}
              {formatRupiah(sim.platformSubsidyPerOrder)} lebih besar daripada laba bersih transaksi
              ({formatRupiah(sim.base.platformNet)}). Naikkan minimum belanja, ganti menjadi{" "}
              <strong>Patungan 50/50</strong>, atau berikan dalam bentuk{" "}
              <strong>Cashback Saldo Ebrystore</strong> agar uang tidak keluar dari kas bank.
            </span>
          </div>
        ) : null}
      </ScaleCard>
    </div>
  );
}
