/**
 * Isomorphic shared domain types, Indonesian Payroll Engine (PPh 21 TER PP 58/2023 + BPJS),
 * EbryFlow DAG Validator (anti-cycle, anti-RCE, anti-SSRF), & PII masking helpers
 * untuk EbryOS Staff ERP (`staff.ebrystore.com`).
 */

export type StaffDepartment =
  | "operations"
  | "customer_support"
  | "finance"
  | "marketplace_ops"
  | "engineering"
  | "growth"
  | "executive";

export type StaffAvailability = "online" | "break" | "busy" | "offline";
export type StaffEmploymentType = "full_time" | "part_time" | "freelance" | "intern";
export type StaffStatus = "active" | "on_leave" | "suspended" | "offboarded";
export type PtkpStatus = "TK/0" | "TK/1" | "TK/2" | "TK/3" | "K/0" | "K/1" | "K/2" | "K/3";
export type TerCategory = "A" | "B" | "C";

export const STAFF_DEPARTMENT_LABELS: Record<StaffDepartment, string> = {
  operations: "Operator & Pengerjaan",
  customer_support: "Customer Support (CS)",
  finance: "Finance & Settlement",
  marketplace_ops: "Marketplace Ops & Moderasi",
  engineering: "Engineering & QA",
  growth: "Konten & Pertumbuhan",
  executive: "Founder & Manajemen",
};

export const STAFF_EMPLOYMENT_LABELS: Record<StaffEmploymentType, string> = {
  full_time: "Penuh Waktu (PKWTT/PKWT)",
  part_time: "Paruh Waktu",
  freelance: "Freelance / Operator Komisi",
  intern: "Magang",
};

export const STAFF_AVAILABILITY_META: Record<
  StaffAvailability,
  { label: string; dotClass: string; badgeClass: string }
> = {
  online: {
    label: "Online Shift",
    dotClass: "bg-[#3B6300] dark:bg-[#C6F432]",
    badgeClass: "bg-[#C6F432]/25 text-[#2E4D00] dark:bg-[#C6F432]/20 dark:text-[#C6F432]",
  },
  busy: {
    label: "Fokus / Sibuk",
    dotClass: "bg-amber-500",
    badgeClass: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  },
  break: {
    label: "Istirahat",
    dotClass: "bg-sky-500",
    badgeClass: "bg-sky-500/15 text-sky-800 dark:text-sky-300",
  },
  offline: {
    label: "Offline",
    dotClass: "bg-muted-foreground/45",
    badgeClass: "bg-muted text-muted-foreground",
  },
};

/* ============================================================================
 * 1. Indonesian Payroll Engine (PP 58/2023 & PMK 168/2023 PPh 21 TER + BPJS)
 * ========================================================================== */

/** Batas upah maksimal perhitungan BPJS Kesehatan (Perpres) & JP BPJS TK. */
export const BPJS_KES_MAX_WAGE_IDR = 12_000_000;
export const BPJS_JP_MAX_WAGE_IDR = 10_042_300;

export function resolveTerCategory(ptkp: PtkpStatus): TerCategory {
  if (ptkp === "TK/0" || ptkp === "TK/1" || ptkp === "K/0") return "A";
  if (ptkp === "K/3") return "C";
  return "B";
}

/**
 * Tabel tarif efektif bulanan (TER) dalam basis points (100 bps = 1.00%)
 * mengacu pada Lampiran PP 58 Tahun 2023 (Januari s.d. November).
 */
const TER_TABLE_BPS: Record<TerCategory, ReadonlyArray<readonly [number, number]>> = {
  A: [
    [5_400_000, 0],
    [5_650_000, 25],
    [5_950_000, 50],
    [6_300_000, 75],
    [6_750_000, 100],
    [7_500_000, 125],
    [8_550_000, 150],
    [9_650_000, 175],
    [10_050_000, 200],
    [10_350_000, 225],
    [10_700_000, 250],
    [11_050_000, 300],
    [11_600_000, 350],
    [12_500_000, 400],
    [13_750_000, 500],
    [15_100_000, 600],
    [16_950_000, 700],
    [19_750_000, 800],
    [24_150_000, 900],
    [26_450_000, 1000],
    [28_000_000, 1100],
    [30_050_000, 1200],
    [32_400_000, 1300],
    [35_400_000, 1400],
    [39_100_000, 1500],
    [43_850_000, 1600],
    [47_800_000, 1700],
    [51_400_000, 1800],
    [56_300_000, 1900],
    [62_200_000, 2000],
    [68_600_000, 2100],
    [77_500_000, 2200],
    [89_000_000, 2300],
    [103_000_000, 2400],
    [125_000_000, 2500],
    [157_000_000, 2600],
    [206_000_000, 2700],
    [337_000_000, 2800],
    [454_000_000, 2900],
    [550_000_000, 3000],
    [695_000_000, 3100],
    [910_000_000, 3200],
    [1_400_000_000, 3300],
    [Number.MAX_SAFE_INTEGER, 3400],
  ],
  B: [
    [6_200_000, 0],
    [6_500_000, 25],
    [6_850_000, 50],
    [7_300_000, 75],
    [9_200_000, 100],
    [10_750_000, 150],
    [11_250_000, 200],
    [11_600_000, 250],
    [12_600_000, 300],
    [13_600_000, 400],
    [14_950_000, 500],
    [16_400_000, 600],
    [18_450_000, 700],
    [21_850_000, 800],
    [26_000_000, 900],
    [27_700_000, 1000],
    [29_350_000, 1100],
    [31_450_000, 1200],
    [33_950_000, 1300],
    [37_100_000, 1400],
    [41_100_000, 1500],
    [45_800_000, 1600],
    [49_500_000, 1700],
    [53_800_000, 1800],
    [58_500_000, 1900],
    [64_000_000, 2000],
    [71_000_000, 2100],
    [80_000_000, 2200],
    [93_000_000, 2300],
    [109_000_000, 2400],
    [129_000_000, 2500],
    [163_000_000, 2600],
    [211_000_000, 2700],
    [374_000_000, 2800],
    [459_000_000, 2900],
    [555_000_000, 3000],
    [704_000_000, 3100],
    [957_000_000, 3200],
    [1_405_000_000, 3300],
    [Number.MAX_SAFE_INTEGER, 3400],
  ],
  C: [
    [6_600_000, 0],
    [6_950_000, 25],
    [7_350_000, 50],
    [7_800_000, 75],
    [8_850_000, 100],
    [9_800_000, 125],
    [10_950_000, 150],
    [11_200_000, 175],
    [12_050_000, 200],
    [12_950_000, 300],
    [14_150_000, 400],
    [15_550_000, 500],
    [17_050_000, 600],
    [19_500_000, 700],
    [22_700_000, 800],
    [26_600_000, 900],
    [28_100_000, 1000],
    [30_100_000, 1100],
    [32_600_000, 1200],
    [35_400_000, 1300],
    [38_900_000, 1400],
    [43_000_000, 1500],
    [47_400_000, 1600],
    [51_200_000, 1700],
    [55_800_000, 1800],
    [60_400_000, 1900],
    [66_700_000, 2000],
    [74_500_000, 2100],
    [83_200_000, 2200],
    [95_600_000, 2300],
    [110_500_000, 2400],
    [134_000_000, 2500],
    [169_000_000, 2600],
    [221_000_000, 2700],
    [390_000_000, 2800],
    [463_000_000, 2900],
    [561_000_000, 3000],
    [709_000_000, 3100],
    [965_000_000, 3200],
    [1_419_000_000, 3300],
    [Number.MAX_SAFE_INTEGER, 3400],
  ],
};

export function lookupTerRateBps(category: TerCategory, monthlyGrossIdr: number): number {
  const gross = Math.max(0, Math.round(monthlyGrossIdr));
  for (const [maxGross, bps] of TER_TABLE_BPS[category]) {
    if (gross <= maxGross) return bps;
  }
  return 3400;
}

/** Hitung upah lembur sesuai PP 35/2021 (UU Cipta Kerja): 1/173 * (gaji pokok + tunjangan tetap). */
export function calculateOvertimeIdr(
  monthlyFixedWageIdr: number,
  overtimeHours: number,
): number {
  if (monthlyFixedWageIdr <= 0 || overtimeHours <= 0) return 0;
  const hourly = monthlyFixedWageIdr / 173;
  const firstHour = Math.min(1, overtimeHours);
  const nextHours = Math.max(0, overtimeHours - 1);
  return Math.round(hourly * (firstHour * 1.5 + nextHours * 2.0));
}

export type PayrollCalculationInput = {
  ptkpStatus: PtkpStatus;
  baseSalaryIdr: number;
  fixedAllowanceIdr: number;
  overtimeHours: number;
  commissionIdr: number;
  reimbursementIdr: number;
  ewaDeductionIdr: number;
  otherDeductionIdr?: number;
  bpjsKesActive: boolean;
  bpjsTkActive: boolean;
};

export type PayrollCalculationResult = {
  terCategory: TerCategory;
  terRateBps: number;
  baseSalaryIdr: number;
  fixedAllowanceIdr: number;
  overtimeIdr: number;
  commissionIdr: number;
  reimbursementIdr: number;
  bpjsKesEmployerIdr: number;
  bpjsKesEmployeeIdr: number;
  bpjsTkEmployerIdr: number;
  bpjsTkEmployeeIdr: number;
  bpjsEmployerTaxableIdr: number;
  grossIdr: number;
  pph21Idr: number;
  ewaDeductionIdr: number;
  otherDeductionIdr: number;
  netPayIdr: number;
  totalCompanyCostIdr: number;
};

export function calculateIndonesianMonthlyPayroll(
  input: PayrollCalculationInput,
): PayrollCalculationResult {
  const baseSalaryIdr = Math.max(0, Math.round(input.baseSalaryIdr));
  const fixedAllowanceIdr = Math.max(0, Math.round(input.fixedAllowanceIdr));
  const fixedWage = baseSalaryIdr + fixedAllowanceIdr;
  const overtimeIdr = calculateOvertimeIdr(fixedWage, Math.max(0, input.overtimeHours));
  const commissionIdr = Math.max(0, Math.round(input.commissionIdr));
  const reimbursementIdr = Math.max(0, Math.round(input.reimbursementIdr));
  const ewaDeductionIdr = Math.max(0, Math.round(input.ewaDeductionIdr));
  const otherDeductionIdr = Math.max(0, Math.round(input.otherDeductionIdr ?? 0));

  // BPJS Kesehatan: 4% perusahaan + 1% karyawan (cap Rp12.000.000)
  const bpjsKesBase = input.bpjsKesActive && fixedWage > 0 ? Math.min(fixedWage, BPJS_KES_MAX_WAGE_IDR) : 0;
  const bpjsKesEmployerIdr = Math.round(bpjsKesBase * 0.04);
  const bpjsKesEmployeeIdr = Math.round(bpjsKesBase * 0.01);

  // BPJS Ketenagakerjaan:
  // JKK (0.24% risiko sangat rendah/IT) + JKM (0.30%) -> ditanggung perusahaan & menambah penghasilan bruto TER
  // JHT (3.7% perusahaan + 2% karyawan) + JP (2% perusahaan + 1% karyawan, cap Rp10.042.300)
  const bpjsTkBase = input.bpjsTkActive && fixedWage > 0 ? fixedWage : 0;
  const bpjsJpBase = input.bpjsTkActive && fixedWage > 0 ? Math.min(fixedWage, BPJS_JP_MAX_WAGE_IDR) : 0;
  const jkkEmployer = Math.round(bpjsTkBase * 0.0024);
  const jkmEmployer = Math.round(bpjsTkBase * 0.003);
  const jhtEmployer = Math.round(bpjsTkBase * 0.037);
  const jhtEmployee = Math.round(bpjsTkBase * 0.02);
  const jpEmployer = Math.round(bpjsJpBase * 0.02);
  const jpEmployee = Math.round(bpjsJpBase * 0.01);

  const bpjsTkEmployerIdr = jkkEmployer + jkmEmployer + jhtEmployer + jpEmployer;
  const bpjsTkEmployeeIdr = jhtEmployee + jpEmployee;
  // Penambah bruto pajak sesuai PP 58/2023: BPJS Kes perusahaan + JKK + JKM
  const bpjsEmployerTaxableIdr = bpjsKesEmployerIdr + jkkEmployer + jkmEmployer;

  // Penghasilan bruto pajak (reimbursement biaya operasional non-objek pajak dipisahkan)
  const grossIdr = fixedWage + overtimeIdr + commissionIdr + bpjsEmployerTaxableIdr;
  const terCategory = resolveTerCategory(input.ptkpStatus);
  const terRateBps = lookupTerRateBps(terCategory, grossIdr);
  const pph21Idr = Math.round((grossIdr * terRateBps) / 10_000);

  const cashEarnings = fixedWage + overtimeIdr + commissionIdr + reimbursementIdr;
  const employeeDeductions = pph21Idr + bpjsKesEmployeeIdr + bpjsTkEmployeeIdr + ewaDeductionIdr + otherDeductionIdr;
  const netPayIdr = Math.max(0, cashEarnings - employeeDeductions);
  const totalCompanyCostIdr =
    fixedWage + overtimeIdr + commissionIdr + reimbursementIdr + bpjsKesEmployerIdr + bpjsTkEmployerIdr;

  return {
    terCategory,
    terRateBps,
    baseSalaryIdr,
    fixedAllowanceIdr,
    overtimeIdr,
    commissionIdr,
    reimbursementIdr,
    bpjsKesEmployerIdr,
    bpjsKesEmployeeIdr,
    bpjsTkEmployerIdr,
    bpjsTkEmployeeIdr,
    bpjsEmployerTaxableIdr,
    grossIdr,
    pph21Idr,
    ewaDeductionIdr,
    otherDeductionIdr,
    netPayIdr,
    totalCompanyCostIdr,
  };
}

/* ============================================================================
 * 2. EbryFlow DAG Validator (Anti-Cycle, Anti-RCE, Anti-SSRF, Step Budget)
 * ========================================================================== */

export const ALLOWED_EBRYFLOW_NODE_KINDS = new Set([
  "trigger",
  "ai_agent",
  "tool_query",
  "condition",
  "delay",
  "action",
  "approval",
  "skill",
  "composio",
] as const);

export type EbryFlowNodeKind =
  | "trigger"
  | "ai_agent"
  | "tool_query"
  | "condition"
  | "delay"
  | "action"
  | "approval"
  | "skill"
  | "composio";

export type EbryFlowConditionOperator =
  | "contains"
  | "not_contains"
  | "equals"
  | "not_equals"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "truthy"
  | "falsy"
  | "starts_with";

export type EbryFlowNodeDTO = {
  id: string;
  type?: string;
  position: { x: number; y: number };
  data: {
    kind: EbryFlowNodeKind;
    label: string;
    subtitle?: string;
    triggerEvent?: string;
    agentHandle?: string;
    modelOverride?: string;
    promptTemplate?: string;
    queryKind?: string;
    queryParam?: string;
    conditionField?: string;
    conditionOperator?: EbryFlowConditionOperator;
    conditionValue?: string;
    actionType?: string;
    targetChannel?: string;
    messageTemplate?: string;
    approvalTool?: string;
    riskLevel?: "medium" | "high" | "critical";
    skillSlug?: string;
    toolkit?: string;
    delayMinutes?: number;
    channel?: string;
  };
};

export type EbryFlowEdgeDTO = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  type?: string;
  data?: { label?: string };
};

export type AiShiftSlot = "pagi" | "siang" | "malam";

export const AI_SHIFT_SLOT_META: Record<
  AiShiftSlot,
  { label: string; windowLabel: string; startWib: string; endWib: string; description: string }
> = {
  pagi: {
    label: "Shift Pagi",
    windowLabel: "07:00 - 15:00 WIB",
    startWib: "07:00",
    endWib: "15:00",
    description: "Jam aktif CS, aktivasi seller, & pemantauan order pagi",
  },
  siang: {
    label: "Shift Siang / Sore",
    windowLabel: "15:00 - 23:00 WIB",
    startWib: "15:00",
    endWib: "23:00",
    description: "Jam puncak top-up game NataGamestore, QRIS & Digiflazz",
  },
  malam: {
    label: "Shift Malam (Night Lockdown)",
    windowLabel: "23:00 - 07:00 WIB",
    startWib: "23:00",
    endWib: "07:00",
    description: "Auto-reply CS 24 jam + SOC Watchdog saat Founder tidur (nol mutasi finansial otomatis)",
  },
};

export const AI_STAFF_TOOL_CATALOG = [
  {
    id: "lookup_order_status",
    label: "Cek Status Order & Invoice",
    tier: "L1",
    description: "Baca status pembayaran, Digiflazz & SN ter-masking di orders dan nata_orders.",
  },
  {
    id: "get_ops_health_snapshot",
    label: "Snapshot Kesehatan Ops",
    tier: "L1",
    description: "Hitung tiket CS terbuka, Digiflazz pending/gagal, QRIS menunggu & stok kritis.",
  },
  {
    id: "search_ebrystore_knowledge",
    label: "Cari SOP, Canned Reply & Artikel",
    tier: "L1",
    description: "Cari panduan resmi Ebrystore & NataGamestore agar jawaban 100% faktual.",
  },
  {
    id: "get_recent_security_alerts",
    label: "Pantau Event Keamanan SOC",
    tier: "L1",
    description: "Ringkasan event keamanan 8 jam terakhir tanpa membocorkan token/secret.",
  },
  {
    id: "reply_cs_ticket",
    label: "Balas Tiket CS / Live Chat",
    tier: "L1/L2",
    description: "Kirim balasan ke pelanggan atau simpan sebagai ai_draft pada cs_ticket_messages.",
  },
  {
    id: "post_staff_channel",
    label: "Posting ke Channel Tim",
    tier: "L1",
    description: "Kirim ringkasan/peringatan ke #umum, #cs-eskalasi, atau #handover-shift.",
  },
  {
    id: "create_staff_task",
    label: "Buat Tugas Operasional",
    tier: "L1",
    description: "Buat tugas tindak lanjut nyata pada tabel admin_tasks.",
  },
  {
    id: "request_owner_approval",
    label: "Ajukan Approval Owner (HITL)",
    tier: "L3",
    description: "Masukkan aksi sensitif (refund/koreksi saldo/blokir) ke antrean persetujuan ber-SHA-256.",
  },
] as const;

export type AiStaffToolId = (typeof AI_STAFF_TOOL_CATALOG)[number]["id"];

export function getJakartaClockParts(now: Date = new Date()): {
  dateIso: string;
  hour: number;
  minute: number;
  dayOfWeek: number;
  hhmm: string;
  shiftSlot: AiShiftSlot;
} {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hour12: false,
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const y = get("year") || "2026";
    const mo = get("month") || "12";
    const d = get("day") || "21";
    const hour = Number(get("hour") || 0) % 24;
    const minute = Number(get("minute") || 0);
    const wdMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const dayOfWeek = wdMap[get("weekday")] ?? now.getUTCDay();
    const hhmm = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    const shiftSlot: AiShiftSlot =
      hour >= 7 && hour < 15 ? "pagi" : hour >= 15 && hour < 23 ? "siang" : "malam";
    return { dateIso: `${y}-${mo}-${d}`, hour, minute, dayOfWeek, hhmm, shiftSlot };
  } catch {
    const wib = new Date(now.getTime() + 7 * 3600_000);
    const hour = wib.getUTCHours();
    const minute = wib.getUTCMinutes();
    const shiftSlot: AiShiftSlot =
      hour >= 7 && hour < 15 ? "pagi" : hour >= 15 && hour < 23 ? "siang" : "malam";
    return {
      dateIso: wib.toISOString().slice(0, 10),
      hour,
      minute,
      dayOfWeek: wib.getUTCDay(),
      hhmm: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
      shiftSlot,
    };
  }
}

export function isTimeWithinShiftWindow(hhmm: string, startWib: string, endWib: string): boolean {
  const toMin = (s: string) => {
    const [h, m] = s.split(":").map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  };
  const cur = toMin(hhmm);
  const start = toMin(startWib);
  const end = toMin(endWib);
  if (start === end) return true;
  if (start < end) return cur >= start && cur < end;
  // Shift melewati tengah malam (mis. 23:00 -> 07:00)
  return cur >= start || cur < end;
}

const FORBIDDEN_PATH_KEYS = new Set(["__proto__", "prototype", "constructor"]);

export function readSafeNestedValue(ctx: Record<string, unknown>, dotPath: string): unknown {
  const segments = dotPath
    .trim()
    .split(".")
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0 || segments.length > 8) return undefined;
  let cur: unknown = ctx;
  for (const seg of segments) {
    if (FORBIDDEN_PATH_KEYS.has(seg)) return undefined;
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

/**
 * Resolver ekspresi aman ala n8n (`{{input.message}}`, `{{prev.reply}}`, `{{nodes.ai_nadia.reply}}`)
 * secara deterministik murni (tanpa eksekusi kode dinamis) dan terlindungi dari prototype pollution.
 */
export function resolveSafeFlowTemplate(
  template: string | null | undefined,
  ctx: Record<string, unknown>,
): string {
  if (!template) return "";
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]{1,100})\s*\}\}/g, (_match, expr: string) => {
    const val = readSafeNestedValue(ctx, expr);
    if (val === undefined || val === null) return "";
    if (typeof val === "string") return val;
    if (typeof val === "number" || typeof val === "boolean") return String(val);
    try {
      return JSON.stringify(val);
    } catch {
      return "";
    }
  });
}

/** Evaluator kondisi IF/ELSE nyata untuk node `condition` EbryFlow. */
export function evaluateFlowCondition(params: {
  field: string;
  operator: EbryFlowConditionOperator;
  expectedValue?: string;
  ctx: Record<string, unknown>;
}): { matched: boolean; actualValue: unknown } {
  const actual = readSafeNestedValue(params.ctx, params.field);
  const actualStr = actual === undefined || actual === null ? "" : String(actual);
  const expectedStr = String(params.expectedValue ?? "");
  const actualNum = Number(actual);
  const expectedNum = Number(expectedStr);

  switch (params.operator) {
    case "contains":
      return {
        matched: actualStr.toLowerCase().includes(expectedStr.toLowerCase()),
        actualValue: actual,
      };
    case "not_contains":
      return {
        matched: !actualStr.toLowerCase().includes(expectedStr.toLowerCase()),
        actualValue: actual,
      };
    case "equals":
      return {
        matched: actualStr.trim().toLowerCase() === expectedStr.trim().toLowerCase(),
        actualValue: actual,
      };
    case "not_equals":
      return {
        matched: actualStr.trim().toLowerCase() !== expectedStr.trim().toLowerCase(),
        actualValue: actual,
      };
    case "starts_with":
      return {
        matched: actualStr.toLowerCase().startsWith(expectedStr.toLowerCase()),
        actualValue: actual,
      };
    case "gt":
      return {
        matched: Number.isFinite(actualNum) && Number.isFinite(expectedNum) && actualNum > expectedNum,
        actualValue: actual,
      };
    case "gte":
      return {
        matched: Number.isFinite(actualNum) && Number.isFinite(expectedNum) && actualNum >= expectedNum,
        actualValue: actual,
      };
    case "lt":
      return {
        matched: Number.isFinite(actualNum) && Number.isFinite(expectedNum) && actualNum < expectedNum,
        actualValue: actual,
      };
    case "lte":
      return {
        matched: Number.isFinite(actualNum) && Number.isFinite(expectedNum) && actualNum <= expectedNum,
        actualValue: actual,
      };
    case "truthy":
      return { matched: Boolean(actual) && actualStr !== "false" && actualStr !== "0", actualValue: actual };
    case "falsy":
      return { matched: !actual || actualStr === "false" || actualStr === "0", actualValue: actual };
    default:
      return { matched: false, actualValue: actual };
  }
}

export const EBRYFLOW_MAX_NODES = 30;
export const EBRYFLOW_MAX_STEPS_PER_RUN = 25;

export function validateEbryFlowDag(
  nodes: EbryFlowNodeDTO[],
  edges: EbryFlowEdgeDTO[],
): { ok: true; topologicalOrder: string[] } | { ok: false; error: string } {
  if (!Array.isArray(nodes) || nodes.length === 0) {
    return { ok: false, error: "Flow wajib memiliki minimal 1 node." };
  }
  if (nodes.length > EBRYFLOW_MAX_NODES) {
    return { ok: false, error: `Maksimal ${EBRYFLOW_MAX_NODES} node per flow demi stabilitas.` };
  }

  const nodeIds = new Set<string>();
  let triggerCount = 0;

  for (const node of nodes) {
    if (!node || typeof node.id !== "string" || !/^[a-zA-Z0-9_-]{1,40}$/.test(node.id)) {
      return { ok: false, error: "ID node tidak valid." };
    }
    if (nodeIds.has(node.id)) {
      return { ok: false, error: `ID node duplikat: ${node.id}` };
    }
    const kind = node.data?.kind;
    if (!kind || !ALLOWED_EBRYFLOW_NODE_KINDS.has(kind)) {
      return {
        ok: false,
        error: `Jenis node '${String(kind)}' tidak diizinkan (hanya curated node aman, tanpa code/HTTP bebas).`,
      };
    }
    if (kind === "trigger") triggerCount += 1;
    nodeIds.add(node.id);
  }

  if (triggerCount === 0) {
    return { ok: false, error: "Flow wajib memiliki minimal 1 node Trigger." };
  }

  // Bangun adjacency list & jalankan DFS Cycle Detection (anti infinite loop)
  const adj = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const id of nodeIds) {
    adj.set(id, []);
    inDegree.set(id, 0);
  }

  for (const edge of edges ?? []) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      return { ok: false, error: `Koneksi tidak valid: ${edge.source} -> ${edge.target}` };
    }
    if (edge.source === edge.target) {
      return { ok: false, error: "Self-loop pada node tidak diizinkan (anti infinite loop)." };
    }
    adj.get(edge.source)!.push(edge.target);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  // Kahn's Topological Sort: jika hasil < jumlah node berarti ada siklus (cycle)
  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  const order: string[] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    order.push(cur);
    for (const next of adj.get(cur) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  if (order.length !== nodeIds.size) {
    return {
      ok: false,
      error: "Terdeteksi jalur melingkar (cycle) pada flow. Putus loop agar aman dari infinite recursion.",
    };
  }

  return { ok: true, topologicalOrder: order };
}

/* ============================================================================
 * 3. PII Masking & Safe CSV Helpers (UU PDP & OWASP A03)
 * ========================================================================== */

export function maskBankAccountNumber(raw: string | null | undefined): string {
  const digits = (raw ?? "").replace(/[^\d]/g, "");
  if (digits.length < 4) return digits ? "****" : "-";
  return `${"*".repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export function maskContactPii(raw: string | null | undefined): string {
  const clean = (raw ?? "").trim();
  if (!clean) return "-";
  if (clean.includes("@")) {
    const [local, domain] = clean.split("@");
    const safeLocal = local.length <= 2 ? `${local[0] ?? "*"}*` : `${local.slice(0, 2)}***`;
    return `${safeLocal}@${domain}`;
  }
  const digits = clean.replace(/[^\d+]/g, "");
  if (digits.length <= 5) return "***";
  return `${digits.slice(0, 4)}****${digits.slice(-3)}`;
}

export function sanitizeCsvCell(val: unknown): string {
  const str = String(val ?? "").replace(/\r?\n/g, " ");
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function getCurrentJakartaPeriodMonth(): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === "year")?.value ?? "2026";
    const m = parts.find((p) => p.type === "month")?.value ?? "12";
    return `${y}-${m}`;
  } catch {
    return new Date().toISOString().slice(0, 7);
  }
}

export function getCurrentJakartaDate(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}
