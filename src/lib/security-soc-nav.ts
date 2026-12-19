import {
  Activity,
  AlertTriangle,
  Bot,
  CheckSquare,
  CreditCard,
  Database,
  FileSearch,
  Gauge,
  KeyRound,
  Layers,
  Lock,
  MessageSquareWarning,
  Server,
  Shield,
  SlidersHorizontal,
} from "@/components/icons/lucide-compat";

export type SocBadgeKey = "openAlerts" | "criticalHigh24h" | "webhookFailures" | "terasSignals";

export type SocNavItem = {
  to: string;
  label: string;
  description: string;
  icon: typeof Shield;
  exact?: boolean;
  badgeKey?: SocBadgeKey;
  keywords?: string[];
};

export type SocNavGroup = {
  label: string;
  items: SocNavItem[];
};

/**
 * 6 grup navigasi terstruktur (14 halaman) Dashboard Security Monitoring
 * mandiri di `/as/see/securityserv/*` (sepenuhnya terpisah dari Studio Promosi).
 */
export const SECURITY_SOC_NAV_GROUPS: SocNavGroup[] = [
  {
    label: "Ringkasan",
    items: [
      {
        to: "/as/see/securityserv",
        label: "Command Center",
        description: "Postur risiko lintas Ebrystore, Teras, Studio Promosi, dan layanan server.",
        icon: Shield,
        exact: true,
        keywords: ["overview", "ringkasan", "postur", "soc"],
      },
      {
        to: "/as/see/securityserv/ai-analyst",
        label: "AI Security Analyst",
        description: "Analisis AI menyeluruh atas 6 domain keamanan, RLS, webhook, rate-limit, & OWASP LLM.",
        icon: Bot,
        keywords: ["ai", "analyst", "soc", "ancaman", "postur", "owasp", "guardrail"],
      },
    ],
  },
  {
    label: "Deteksi & Insiden",
    items: [
      {
        to: "/as/see/securityserv/events",
        label: "Security Events",
        description: "Stream event keamanan real-time lintas portal, API, Teras, webhook, dan cron.",
        icon: Activity,
        badgeKey: "criticalHigh24h",
        keywords: ["events", "insiden", "log", "ip", "request id"],
      },
      {
        to: "/as/see/securityserv/alerts",
        label: "Security Alerts",
        description: "Antrean insiden tereskalasi, triage status, dan riwayat penanganan.",
        icon: AlertTriangle,
        badgeKey: "openAlerts",
        keywords: ["alerts", "korelasi", "triage", "darurat"],
      },
      {
        to: "/as/see/securityserv/ratelimit",
        label: "Rate Limit & Abuse",
        description: "Pemantauan 42 bucket rate limit, 18 bucket fail-closed, dan top offender.",
        icon: Gauge,
        keywords: ["rate limit", "429", "spam", "ddos", "abuse"],
      },
    ],
  },
  {
    label: "Identitas & Akses",
    items: [
      {
        to: "/as/see/securityserv/auth",
        label: "Portal, Auth & Sesi",
        description: "Login gagal lintas portal (/auth, /admin, /see/masuk, mobile) & probe ilegal.",
        icon: KeyRound,
        keywords: ["login", "auth", "mfa", "cookie", "portal"],
      },
      {
        to: "/as/see/securityserv/access",
        label: "RBAC, Admin & MCP",
        description: "Hak istimewa sensitif, isolasi peran, dan aktivitas penolakan MCP tools.",
        icon: Lock,
        keywords: ["rbac", "izin", "mcp", "super admin", "role"],
      },
    ],
  },
  {
    label: "Domain Aplikasi",
    items: [
      {
        to: "/as/see/securityserv/commerce",
        label: "Commerce & Webhook",
        description: "Kesehatan webhook SennPayy, ShopeePay, SumoPod, mismatch nominal & Lhie.",
        icon: CreditCard,
        badgeKey: "webhookFailures",
        keywords: ["webhook", "sennpayy", "shopeepay", "sumopod", "lhie", "pembayaran"],
      },
      {
        to: "/as/see/securityserv/teras",
        label: "Keamanan Teras",
        description: "Blokir domain phishing, Auto-DM lintas-toko, sanksi sosial, laporan & kill-switch.",
        icon: MessageSquareWarning,
        badgeKey: "terasSignals",
        keywords: ["teras", "reels", "auto-dm", "phishing", "moderasi"],
      },
      {
        to: "/as/see/securityserv/studio",
        label: "Keamanan Studio",
        description: "Postur OWASP Studio Promosi: AES-256-GCM vault, SSRF guard, magic bytes & AI cap.",
        icon: Layers,
        keywords: ["studio", "owasp", "ssrf", "vault", "magic bytes", "ai"],
      },
    ],
  },
  {
    label: "Infrastruktur & Data",
    items: [
      {
        to: "/as/see/securityserv/database",
        label: "Database, RLS & Storage",
        description: "Audit RLS tabel, fungsi SECURITY DEFINER, eksposur anon, dan 11 bucket privat.",
        icon: Database,
        keywords: ["rls", "postgres", "storage", "bucket", "definer"],
      },
      {
        to: "/as/see/securityserv/infra",
        label: "API, Cron & Layanan",
        description: "Status HTTP cron jobs, pg_cron, email dispatch, security headers & CSP aktif.",
        icon: Server,
        keywords: ["cron", "csp", "headers", "email", "health", "vps"],
      },
    ],
  },
  {
    label: "Tata Kelola & Kepatuhan",
    items: [
      {
        to: "/as/see/securityserv/audit",
        label: "Audit Trail Terpadu",
        description: "Seluruh audit_logs lintas Core, Transaksi, Teras, Studio & Security dengan diff.",
        icon: FileSearch,
        keywords: ["audit", "diff", "csv", "log", "riwayat"],
      },
      {
        to: "/as/see/securityserv/owasp",
        label: "Matriks OWASP 2025",
        description: "Kepatuhan hidup OWASP Top 10:2025, API 2023, LLM 2025, ASVS v5.0 & status SEC-01..10.",
        icon: CheckSquare,
        keywords: ["owasp", "asvs", "llm", "compliance", "kepatuhan"],
      },
      {
        to: "/as/see/securityserv/rules",
        label: "Aturan & Retensi",
        description: "Konfigurasi retensi log 90 hari, pembersihan event lama & inventaris kontrol.",
        icon: SlidersHorizontal,
        keywords: ["retensi", "cleanup", "aturan", "alerting"],
      },
    ],
  },
];

export const ALL_SOC_NAV_ITEMS: SocNavItem[] = SECURITY_SOC_NAV_GROUPS.flatMap((g) => g.items);
