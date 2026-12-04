import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  SocEmptyState,
  SocSeverityBadge,
  SocStatStrip,
  SocStatusBadge,
  formatSocWib,
} from "@/components/security-soc/soc-ui";
import { getSocStudioSecurity } from "@/lib/security-soc.functions";

export const Route = createFileRoute("/as/see/securityserv/studio")({
  component: SocStudioSecurityPage,
});

function SocStudioSecurityPage() {
  const fetchStudio = useServerFn(getSocStudioSecurity);
  const q = useQuery({ queryKey: ["soc-studio"], queryFn: () => fetchStudio({}) });

  if (q.isPending) return <AdminLoading label="Memuat postur OWASP Studio Promosi..." />;
  const res = q.data;
  if (!res || res.forbidden) return null;

  const defenses = [
    {
      layer: "1. Portal Gate & RBAC 5-Izin",
      owasp: "A01:2025 · API5:2023",
      status: "Aktif",
      tone: "primary" as const,
      detail: "Cookie HMAC `/see`, 5 permission promo.* terpisah, dan persetujuan 2-orang.",
    },
    {
      layer: "2. Vault Token OAuth AES-256-GCM",
      owasp: "A04:2025 · ASVS V11",
      status: res.vaultKeyReady ? "Aktif (Fail-Closed)" : "Env Kunci Belum Diset",
      tone: res.vaultKeyReady ? ("primary" as const) : ("warning" as const),
      detail: "Wajib PROMO_TOKEN_ENCRYPTION_KEY terpisah (tanpa fallback service role).",
    },
    {
      layer: "3. Anti-SSRF & Magic Bytes Media",
      owasp: "A01:2025 · API7:2023 · ASVS V5",
      status: "Aktif",
      tone: "primary" as const,
      detail: "DNS-resolve + blokir IP privat/metadata, tolak PHP/HTML/SVG, storage privat.",
    },
    {
      layer: "4. Guard AI Generatif & Anggaran",
      owasp: "LLM01..LLM10:2025",
      status: `$${res.monthSpendUsd.toFixed(2)} / $${res.monthlyBudgetUsd}`,
      tone: res.monthSpendUsd >= res.monthlyBudgetUsd ? ("danger" as const) : ("primary" as const),
      detail: "PII scrubber, hidrasi harga katalog server-side, tanpa auto-publish AI.",
    },
    {
      layer: "5. Kill-Switch & Idempotensi",
      owasp: "A08:2025 · A10:2025",
      status: res.killSwitchActive ? "Kill-Switch Aktif" : "Siap",
      tone: res.killSwitchActive ? ("warning" as const) : ("primary" as const),
      detail: "UNIQUE (post_id, platform, idempotency_key) & 6 bucket rate limit fail-closed.",
    },
  ];

  return (
    <div className="space-y-6">
      <SocStatStrip
        items={[
          {
            label: "OAuth Vault Key",
            value: res.vaultKeyReady ? "Siap" : "Belum Diset",
            tone: res.vaultKeyReady ? "primary" : "warning",
            hint: "PROMO_TOKEN_ENCRYPTION_KEY",
          },
          {
            label: "Pemakaian AI Bulan Ini",
            value: `$${res.monthSpendUsd.toFixed(2)}`,
            hint: `Batas $${res.monthlyBudgetUsd}/bln`,
          },
          {
            label: "Event Keamanan Studio",
            value: res.studioSecurityEvents.length,
            tone: res.studioSecurityEvents.length > 0 ? "warning" : "primary",
            hint: "SSRF, magic bytes, kill-switch",
          },
          {
            label: "Aturan 2-Orang",
            value: res.twoPersonApproval ? "Aktif" : "Longgar",
            tone: res.twoPersonApproval ? "primary" : "warning",
          },
        ]}
      />

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-base font-semibold text-foreground">
          5 Lapisan Pertahanan OWASP Studio Promosi (Dipantau dari SOC)
        </h2>
        <div className="mt-4 divide-y divide-border">
          {defenses.map((d) => (
            <div key={d.layer} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="text-sm font-semibold text-foreground">{d.layer}</p>
                <p className="text-xs text-muted-foreground">{d.detail}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-muted-foreground">{d.owasp}</span>
                <SocStatusBadge label={d.status} tone={d.tone} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Event Keamanan Studio (SSRF / Upload / Kill-Switch)
          </h2>
          {res.studioSecurityEvents.length === 0 ? (
            <div className="mt-4">
              <SocEmptyState
                title="Nol insiden keamanan di Studio Promosi"
                description="Semua percobaan SSRF, unggah berbahaya, atau manipulasi akses akan muncul di sini."
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.studioSecurityEvents.map((e) => (
                <li key={e.id} className="py-2.5">
                  <div className="flex items-center justify-between">
                    <SocSeverityBadge severity={e.severity} />
                    <span className="tabular-nums text-muted-foreground">{formatSocWib(e.created_at)}</span>
                  </div>
                  <p className="mt-1 font-semibold text-foreground">{e.event_type}</p>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {e.endpoint} · {e.reason_code}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Audit Log Aktivitas Studio (`promo.*`)
          </h2>
          {res.studioAudits.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">Belum ada audit log Studio Promosi.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.studioAudits.slice(0, 15).map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="truncate font-mono text-foreground">{a.action}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{formatSocWib(a.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
