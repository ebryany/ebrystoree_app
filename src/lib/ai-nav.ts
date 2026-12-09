/**
 * Definisi navigasi dan formatter untuk Portal Control Plane AI (`aisystem.ebrystore.my.id/as/ai`).
 */
export type AiNavItem = {
  to:
    | "/as/ai"
    | "/as/ai/mobile"
    | "/as/ai/agents"
    | "/as/ai/knowledge"
    | "/as/ai/approvals"
    | "/as/ai/guardrails"
    | "/as/ai/budget";
  label: string;
  shortLabel: string;
  description: string;
  group: "Operasional" | "Konfigurasi & Keamanan";
  exact?: boolean;
};

export const AI_PORTAL_NAV_ITEMS: AiNavItem[] = [
  {
    to: "/as/ai",
    label: "Command Center",
    shortLabel: "Ringkasan",
    description: "Status 9Router, kill-switch darurat, pemakaian budget, dan sandbox analis.",
    group: "Operasional",
    exact: true,
  },
  {
    to: "/as/ai/mobile",
    label: "Propagasi Aplikasi",
    shortLabel: "Teras App",
    description: "Kendali Path A (v1.4.2 instan), flag Path B (v1.5+), dan banner rilis APK.",
    group: "Operasional",
  },
  {
    to: "/as/ai/approvals",
    label: "Antrian Persetujuan",
    shortLabel: "Approvals",
    description: "Tinjauan manusia (dual-control) untuk proposal draf dan eskalasi anomali.",
    group: "Operasional",
  },
  {
    to: "/as/ai/agents",
    label: "Kebijakan Agen",
    shortLabel: "Agen",
    description: "Versi prompt, batas token/tool, dan isolasi kanal 5 persona AI.",
    group: "Konfigurasi & Keamanan",
  },
  {
    to: "/as/ai/knowledge",
    label: "Basis Pengetahuan RAG",
    shortLabel: "RAG",
    description: "Sinkronisasi korpus publik aman dan uji pencarian hybrid FTS+trigram.",
    group: "Konfigurasi & Keamanan",
  },
  {
    to: "/as/ai/guardrails",
    label: "Guardrails & Jejak Audit",
    shortLabel: "Guardrails",
    description: "Aturan anti-injeksi, DLP output, dan log eksekusi tool teraudit.",
    group: "Konfigurasi & Keamanan",
  },
  {
    to: "/as/ai/budget",
    label: "9Router & Plafon Biaya",
    shortLabel: "Budget",
    description: "Koneksi terenkripsi AES-256-GCM, model fallback, serta kuota harian/bulanan.",
    group: "Konfigurasi & Keamanan",
  },
];

export const IDR_PER_USD_ESTIMATE = 16_000;

export function formatMicroUsdToUsd(microUsd: number): string {
  const usd = Math.max(0, Number(microUsd || 0)) / 1_000_000;
  return `$${usd.toFixed(usd >= 1 ? 2 : 4)}`;
}

export function formatMicroUsdToIdr(microUsd: number): string {
  const idr = Math.round((Math.max(0, Number(microUsd || 0)) / 1_000_000) * IDR_PER_USD_ESTIMATE);
  return `Rp${idr.toLocaleString("id-ID")}`;
}

export function formatCompactTokens(tokens: number): string {
  const n = Math.max(0, Math.round(Number(tokens || 0)));
  return n.toLocaleString("id-ID");
}
