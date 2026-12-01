export type MarginMode = "percent" | "fixed" | "custom";
export type RoundStep = 1 | 100 | 500 | 1000;

export interface MarginCalculationInput {
  costIdr: number;
  mode: MarginMode;
  marginValue: number;
  roundTo?: RoundStep;
  adminFeeIdr?: number;
  gatewayFeePercent?: number;
  costBufferPercent?: number;
  quantity?: number;
}

export interface MarginCalculationResult {
  costIdr: number;
  sellingPrice: number;
  buyerTotal: number;
  grossProfit: number;
  estimatedGatewayFee: number;
  netProfit: number;
  markupPercent: number;
  marginPercent: number;
  breakEvenMaxCost: number;
  recommendedMaxCost: number;
  quantity: number;
  totalCost: number;
  totalRevenue: number;
  totalNetProfit: number;
  isLoss: boolean;
}

function clampInt(value: number, min = 0): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.round(value));
}

function roundUpTo(value: number, step: RoundStep): number {
  if (step <= 1 || value <= 0) return Math.round(value);
  return Math.ceil(value / step) * step;
}

export function calculateMarginMetrics(input: MarginCalculationInput): MarginCalculationResult {
  const costIdr = clampInt(input.costIdr, 0);
  const roundTo: RoundStep = input.roundTo ?? 1;
  const adminFeeIdr = clampInt(input.adminFeeIdr ?? 0, 0);
  const gatewayRate = Number.isFinite(input.gatewayFeePercent)
    ? Math.max(0, Math.min(50, input.gatewayFeePercent ?? 0))
    : 0;
  const bufferRate = Number.isFinite(input.costBufferPercent)
    ? Math.max(0, Math.min(100, input.costBufferPercent ?? 0))
    : 0;
  const quantity = Math.max(1, clampInt(input.quantity ?? 1, 1));
  const rawMargin = Number.isFinite(input.marginValue) ? Math.max(0, input.marginValue) : 0;

  let sellingPrice = 0;
  if (input.mode === "custom") {
    sellingPrice = clampInt(rawMargin, 0);
  } else if (input.mode === "fixed") {
    sellingPrice = roundUpTo(costIdr + clampInt(rawMargin, 0), roundTo);
  } else {
    sellingPrice = roundUpTo(costIdr * (1 + rawMargin / 100), roundTo);
  }

  const buyerTotal = sellingPrice + adminFeeIdr;
  const grossProfit = sellingPrice - costIdr;
  const estimatedGatewayFee = gatewayRate > 0 ? Math.round((buyerTotal * gatewayRate) / 100) : 0;
  const netProfit = grossProfit - estimatedGatewayFee;
  const markupPercent = costIdr > 0 ? (grossProfit / costIdr) * 100 : 0;
  const marginPercent = sellingPrice > 0 ? (netProfit / sellingPrice) * 100 : 0;
  const breakEvenMaxCost = Math.max(0, sellingPrice - estimatedGatewayFee);
  const bufferedCost = Math.round(costIdr * (1 + bufferRate / 100));
  const recommendedMaxCost =
    sellingPrice > 0 ? Math.min(sellingPrice, Math.max(costIdr, bufferedCost)) : costIdr;

  return {
    costIdr,
    sellingPrice,
    buyerTotal,
    grossProfit,
    estimatedGatewayFee,
    netProfit,
    markupPercent,
    marginPercent,
    breakEvenMaxCost,
    recommendedMaxCost,
    quantity,
    totalCost: costIdr * quantity,
    totalRevenue: sellingPrice * quantity,
    totalNetProfit: netProfit * quantity,
    isLoss: sellingPrice < costIdr || netProfit < 0,
  };
}
