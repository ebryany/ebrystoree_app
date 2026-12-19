import type { LucideIcon } from "@/components/icons/lucide-compat";
import {
  Activity,
  Bot,
  Calculator,
  CreditCard,
  Landmark,
  Layers,
  PieChart,
  ShieldAlert,
  SlidersHorizontal,
  Store,
  Tag,
  TrendingUp,
} from "@/components/icons/lucide-compat";

export interface ScaleNavItem {
  to: string;
  label: string;
  shortLabel: string;
  domainCode: string;
  description: string;
  icon: LucideIcon;
  exact?: boolean;
  keywords: string[];
}

export interface ScaleNavGroup {
  label: string;
  items: ScaleNavItem[];
}

export const SCALE_NAV_GROUPS: ScaleNavGroup[] = [
  {
    label: "Ringkasan",
    items: [
      {
        to: "/as/scale",
        label: "Daily Owner Pulse",
        shortLabel: "Pulse",
        domainCode: "F-200",
        description: "Laba bersih, break-even, guardrail aktif, & order margin negatif",
        icon: Activity,
        exact: true,
        keywords: ["pulse", "ringkasan", "owner", "break even", "boncos", "overview"],
      },
      {
        to: "/as/scale/ai-advisor",
        label: "AI Profit Advisor",
        shortLabel: "AI Profit",
        domainCode: "AI-P",
        description: "Analisis laba marketplace, deteksi boncos, & saran konfigurasi tarif anti-rugi",
        icon: Bot,
        keywords: ["ai", "advisor", "profit", "keuntungan", "anti rugi", "boncos", "rekomendasi"],
      },
    ],
  },
  {
    label: "Monetisasi & Biaya",
    items: [
      {
        to: "/as/scale/tarif",
        label: "Tarif & Komisi",
        shortLabel: "Tarif",
        domainCode: "D1",
        description: "Biaya layanan dinamis, komisi digital & jasa, withdraw hybrid",
        icon: SlidersHorizontal,
        keywords: ["tarif", "komisi", "admin fee", "withdraw", "take rate", "pricing"],
      },
      {
        to: "/as/scale/gateway",
        label: "Gateway & Disbursement",
        shortLabel: "Gateway",
        domainCode: "D2",
        description: "Profil Midtrans/SennPayy, success rate, QRIS hangus, biaya top-up",
        icon: CreditCard,
        keywords: ["gateway", "midtrans", "sennpayy", "qris", "sumopod", "shopeepay", "disbursement"],
      },
      {
        to: "/as/scale/simulator",
        label: "Simulator & Backtest",
        shortLabel: "Simulator",
        domainCode: "D3",
        description: "Komparasi provider, backtest 30 hari nyata, kalkulator break-even",
        icon: Calculator,
        keywords: ["simulator", "backtest", "margin", "reseller", "perbandingan", "kalkulator"],
      },
    ],
  },
  {
    label: "Keuangan & Kas",
    items: [
      {
        to: "/as/scale/laba-rugi",
        label: "Laba Rugi & OPEX",
        shortLabel: "Laba Rugi",
        domainCode: "D4",
        description: "Waterfall P&L, OPEX bulanan, tren MoM, & ekspor akuntansi CSV",
        icon: PieChart,
        keywords: ["laba rugi", "pnl", "opex", "vps", "supabase", "maintainer", "csv", "cashflow"],
      },
      {
        to: "/as/scale/escrow",
        label: "Escrow & Treasury",
        shortLabel: "Escrow",
        domainCode: "D5",
        description: "Aging dana tertahan, liabilitas pihak ketiga, stres likuiditas",
        icon: Landmark,
        keywords: ["escrow", "treasury", "liabilitas", "saldo", "likuiditas", "payout", "clawback"],
      },
    ],
  },
  {
    label: "Pertumbuhan & Skala",
    items: [
      {
        to: "/as/scale/promo",
        label: "Promo & Subsidi",
        shortLabel: "Promo",
        domainCode: "D6",
        description: "Guardrail voucher anti-boncos, beban diskon aktual, organik vs promo",
        icon: Tag,
        keywords: ["promo", "voucher", "subsidi", "diskon", "cashback", "roi"],
      },
      {
        to: "/as/scale/analitik",
        label: "Retensi & Unit Economics",
        shortLabel: "Retensi",
        domainCode: "D7",
        description: "Funnel, MAU/Paying rate, repeat buyer, abandonment, Pareto 80/20",
        icon: TrendingUp,
        keywords: ["retensi", "mau", "dau", "paying", "aov", "ltv", "cac", "pareto", "kohort"],
      },
      {
        to: "/as/scale/seller-ops",
        label: "Seller & Infrastruktur",
        shortLabel: "Seller Ops",
        domainCode: "D8",
        description: "Scorecard kesehatan toko, stok menipis, alasan refund, cost-to-serve",
        icon: Store,
        keywords: ["seller", "toko", "scorecard", "stok", "infrastruktur", "vps", "storage"],
      },
    ],
  },
  {
    label: "Keamanan & Tata Kelola",
    items: [
      {
        to: "/as/scale/fraud",
        label: "Fraud & Integritas",
        shortLabel: "Fraud",
        domainCode: "D9",
        description: "Underpay/overpay, anomali refund, audit ledger otomatis, & SOC",
        icon: ShieldAlert,
        keywords: ["fraud", "anomali", "ledger", "underpay", "overpay", "audit", "soc"],
      },
      {
        to: "/as/scale/katalog",
        label: "Governance, Pajak & 200 Fitur",
        shortLabel: "Katalog 200",
        domainCode: "D10",
        description: "Forecasting 12 bulan, pajak PPN/PPh, BI QRIS, 200 fitur, & audit log",
        icon: Layers,
        keywords: ["governance", "pajak", "ppn", "pph", "forecast", "200 fitur", "katalog", "audit"],
      },
    ],
  },
];

export const ALL_SCALE_NAV_ITEMS: ScaleNavItem[] = SCALE_NAV_GROUPS.flatMap((g) => g.items);

export function findActiveScaleNav(pathname: string): ScaleNavItem {
  const clean = pathname.replace(/\/$/, "") || "/as/scale";
  return (
    ALL_SCALE_NAV_ITEMS.find((item) =>
      item.exact ? clean === item.to : clean === item.to || clean.startsWith(`${item.to}/`),
    ) ?? ALL_SCALE_NAV_ITEMS[0]
  );
}
