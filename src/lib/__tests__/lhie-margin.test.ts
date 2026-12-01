import { describe, expect, it } from "vitest";
import { calculateMarginMetrics } from "../lhie-margin";

describe("calculateMarginMetrics", () => {
  it("computes percentage markup with rounding up, buyer admin fee, gateway fee, and volume totals", () => {
    const res = calculateMarginMetrics({
      costIdr: 21300,
      mode: "percent",
      marginValue: 20,
      roundTo: 500,
      adminFeeIdr: 2500,
      gatewayFeePercent: 0.7,
      costBufferPercent: 5,
      quantity: 10,
    });

    // 21300 * 1.2 = 25560 -> ceil to nearest 500 = 26000
    expect(res.sellingPrice).toBe(26000);
    expect(res.buyerTotal).toBe(28500);
    expect(res.grossProfit).toBe(4700);
    // 28500 * 0.7% = 199.5 -> 200
    expect(res.estimatedGatewayFee).toBe(200);
    expect(res.netProfit).toBe(4500);
    expect(res.breakEvenMaxCost).toBe(25800);
    // 21300 * 1.05 = 22365
    expect(res.recommendedMaxCost).toBe(22365);
    expect(res.totalCost).toBe(213000);
    expect(res.totalRevenue).toBe(260000);
    expect(res.totalNetProfit).toBe(45000);
    expect(res.isLoss).toBe(false);
    expect(res.markupPercent).toBeCloseTo((4700 / 21300) * 100, 4);
    expect(res.marginPercent).toBeCloseTo((4500 / 26000) * 100, 4);
  });

  it("computes fixed markup with step rounding", () => {
    const res = calculateMarginMetrics({
      costIdr: 14200,
      mode: "fixed",
      marginValue: 5000,
      roundTo: 1000,
    });

    // 14200 + 5000 = 19200 -> ceil to nearest 1000 = 20000
    expect(res.sellingPrice).toBe(20000);
    expect(res.grossProfit).toBe(5800);
    expect(res.netProfit).toBe(5800);
    expect(res.isLoss).toBe(false);
  });

  it("uses exact custom selling price without markup rounding and flags loss when below cost or gateway fee", () => {
    const lossByPrice = calculateMarginMetrics({
      costIdr: 30000,
      mode: "custom",
      marginValue: 28000,
      roundTo: 500,
    });
    expect(lossByPrice.sellingPrice).toBe(28000);
    expect(lossByPrice.netProfit).toBe(-2000);
    expect(lossByPrice.isLoss).toBe(true);
    // recommendedMaxCost caps at sellingPrice when custom price < costIdr
    expect(lossByPrice.recommendedMaxCost).toBe(28000);

    const lossByGateway = calculateMarginMetrics({
      costIdr: 10000,
      mode: "custom",
      marginValue: 10100,
      adminFeeIdr: 2500,
      gatewayFeePercent: 2,
    });
    // gateway fee on 12600 @ 2% = 252 > gross profit 100 => netProfit = -152
    expect(lossByGateway.estimatedGatewayFee).toBe(252);
    expect(lossByGateway.netProfit).toBe(-152);
    expect(lossByGateway.isLoss).toBe(true);
  });

  it("handles zero cost and non-finite inputs safely", () => {
    const res = calculateMarginMetrics({
      costIdr: Number.NaN,
      mode: "percent",
      marginValue: Number.NaN,
      gatewayFeePercent: 99,
      quantity: 0,
    });

    expect(res.costIdr).toBe(0);
    expect(res.sellingPrice).toBe(0);
    expect(res.quantity).toBe(1);
    expect(res.markupPercent).toBe(0);
    expect(res.marginPercent).toBe(0);
    expect(res.isLoss).toBe(false);
  });
});
