import { createFileRoute } from "@tanstack/react-router";
import { SocStatStrip, SocStatusBadge } from "@/components/security-soc/soc-ui";

export const Route = createFileRoute("/as/see/securityserv/owasp")({
  component: SocOwaspMatrixPage,
});

const OWASP_CONTROLS = [
  {
    code: "A01:2025 / API1/API5",
    title: "Broken Access Control & SSRF",
    scope: "Ebrystore · Teras · Studio",
    status: "Terverifikasi",
    detail: "Cookie portal HMAC terpisah (`admin` vs `see`), 404 concealment, RLS default-deny, DNS+private-IP SSRF guard, SEC-01 Auto-DM ownership lock, SEC-03 SOC portal gate.",
  },
  {
    code: "A02:2025 / API8",
    title: "Security Misconfiguration",
    scope: "Server · Storage · DB",
    status: "Terverifikasi",
    detail: "CSP, HSTS, nosniff, `no-store` & `noindex` pada `/admin`, `/see`, dan `/as/see/securityserv`, 11+ bucket storage privat tanpa SVG/HTML.",
  },
  {
    code: "A04:2025 / ASVS V11",
    title: "Cryptographic Failures",
    scope: "SennPayy · Lhie · Studio OAuth",
    status: "Terverifikasi",
    detail: "Enkripsi AES-256-GCM; Studio OAuth vault mewajibkan `PROMO_TOKEN_ENCRYPTION_KEY` fail-closed tanpa fallback service role.",
  },
  {
    code: "A05:2025 / ASVS V1/V5",
    title: "Injection, XSS & File Validation",
    scope: "Teras · Studio · Exports",
    status: "Terverifikasi",
    detail: "SEC-02 ketat ISO datetime pada cursor PostgREST, nol `dangerouslySetInnerHTML` di Teras/Studio, binary magic-bytes media check, anti-CSV Formula Injection.",
  },
  {
    code: "A07:2025 / API2",
    title: "Authentication Failures",
    scope: "Portal Admin · /see · Mobile",
    status: "Terverifikasi",
    detail: "Honeypot & MFA TOTP `aal2` di `/as/feb/auth/admin`, logging gagal login `/see/masuk` & rate limit fail-closed IP + akun.",
  },
  {
    code: "A08:2025 / API6",
    title: "Software, Data & Flow Integrity",
    scope: "Webhook · Ledger · Studio",
    status: "Terverifikasi",
    detail: "Verifikasi webhook server-to-server fail-closed (SennPayy, ShopeePay, SumoPod SEC-09), trigger lock naskah pasca-approval, idempotency key publikasi & ledger.",
  },
  {
    code: "A09:2025 / ASVS V16",
    title: "Security Logging & Alerting",
    scope: "Seluruh Ekosistem",
    status: "Terverifikasi",
    detail: "Instrumentasi `recordSecurityEvent` di Teras, `/see/masuk`, MCP, Cron Lhie, Webhook, dan Studio; perbaikan 4 bug telemetry Social Admin (`TEL-01`..`TEL-04`).",
  },
  {
    code: "A10:2025 / API4 / LLM01..10",
    title: "Fail-Closed & Generative AI Safety",
    scope: "Rate Limit · Studio AI",
    status: "Terverifikasi",
    detail: "18 bucket fail-closed, PII scrubber sebelum prompt, hidrasi harga katalog server-side, human-in-the-loop wajib, dan sanitasi error dengan `X-Request-Id`.",
  },
];

const REMEDIATION_REGISTER = [
  { id: "SEC-01", severity: "CRITICAL", title: "Cross-Store Auto-DM Impersonation di Teras", status: "Dipatch di kode" },
  { id: "SEC-02", severity: "HIGH", title: "PostgREST Filter Injection `cursorCreatedAt`", status: "Dipatch di kode" },
  { id: "SEC-03", severity: "HIGH", title: "Bypass Cookie Portal Admin pada `requireSecurityAccess`", status: "Dipatch di kode" },
  { id: "SEC-04", severity: "HIGH", title: "Eksposur kolom `auto_dm_message` & moderasi di PostgREST", status: "Siap migrasi DB" },
  { id: "SEC-05", severity: "HIGH", title: "Bypass handle terkunci & priority laporan via PostgREST", status: "Siap migrasi DB" },
  { id: "SEC-06", severity: "MEDIUM", title: "Pembatasan eksekusi 3 RPC postur DB dari role `authenticated`", status: "Siap migrasi DB" },
  { id: "SEC-07", severity: "MEDIUM", title: "Write guard `uploadThreadImage`, `blockedDomains` body, cache reel 30s", status: "Dipatch di kode" },
  { id: "SEC-08", severity: "MEDIUM", title: "Instrumentasi login `/see/masuk` & penolakan MCP tools", status: "Dipatch di kode" },
  { id: "SEC-09", severity: "MEDIUM", title: "SumoPod fail-closed server-to-server & audit 401 cron Lhie", status: "Dipatch di kode" },
  { id: "TEL-01..04", severity: "MEDIUM", title: "Perbaikan 4 bug telemetry kosong di Social Admin Teras", status: "Dipatch di kode" },
];

function SocOwaspMatrixPage() {
  return (
    <div className="space-y-6">
      <SocStatStrip
        items={[
          { label: "Standar Acuan", value: "4 Standar", tone: "primary", hint: "OWASP 2025 · API 2023 · LLM 2025 · ASVS v5" },
          { label: "Domain Terlindungi", value: "8/8", tone: "primary" },
          { label: "Temuan SEC & TEL Dipatch", value: "7 Kode + 3 DB", tone: "primary" },
          { label: "Migrasi Hardening DB", value: "20261205030000", hint: "Siap diterapkan di Supabase" },
        ]}
      />

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-base font-semibold text-foreground">
          Matriks Kontrol OWASP Terbaru (Ebrystore + Teras + Studio)
        </h2>
        <div className="mt-4 divide-y divide-border">
          {OWASP_CONTROLS.map((c) => (
            <div key={c.code} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-primary">{c.code}</span>
                  <span className="text-sm font-semibold text-foreground">{c.title}</span>
                  <SocStatusBadge label={c.scope} tone="neutral" />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{c.detail}</p>
              </div>
              <SocStatusBadge label={c.status} tone="primary" />
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-base font-semibold text-foreground">
          Register Remediasi Audit Arsitektur (`SEC-01`..`SEC-09` &amp; `TEL-01`..`TEL-04`)
        </h2>
        <ul className="mt-3 divide-y divide-border text-xs">
          {REMEDIATION_REGISTER.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-bold text-foreground">{r.id}</span>
                <SocStatusBadge
                  label={r.severity}
                  tone={r.severity === "CRITICAL" || r.severity === "HIGH" ? "danger" : "warning"}
                />
                <span className="text-foreground">{r.title}</span>
              </div>
              <SocStatusBadge
                label={r.status}
                tone={r.status.includes("Dipatch") ? "primary" : "warning"}
              />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
