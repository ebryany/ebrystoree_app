import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw } from "lucide-react";

import { AdminError } from "@/components/admin/admin-ui";
import {
  EmptyWell,
  LoadingPanels,
  Reveal,
  SectionCard,
  StatusPill,
} from "@/components/growth/primitives";
import { Button } from "@/components/ui/button";
import { getPromoSecurityHealth } from "@/lib/promo-studio.functions";

export const Route = createFileRoute("/see/_dashboard/studio/status")({
  component: PromoSecurityStatusPage,
});

function PromoSecurityStatusPage() {
  const fetchHealth = useServerFn(getPromoSecurityHealth);
  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: ["promo-security-health"],
    queryFn: () => fetchHealth({}),
    staleTime: 20_000,
  });

  if (isPending) return <LoadingPanels cards={2} />;
  if (error || !data || data.forbidden) {
    return <AdminError message="Status keamanan OWASP tidak dapat dimuat." />;
  }

  const { checks, recentAudits, recentSecurityEvents } = data;

  const layers = [
    {
      code: "A01:2025 / API5",
      name: "Portal Gate & RBAC promo.*",
      detail: "Cookie HMAC seePortalVerified + assertPermission(serverFn:see:promo.*) + RLS default-deny",
      ok: checks.schemaReady,
      statusLabel: checks.schemaReady ? "Aktif" : "Migrasi belum jalan",
    },
    {
      code: "A04:2025 / ASVS V11",
      name: "OAuth Token Vault Fail-Closed",
      detail: "AES-256-GCM memakai env PROMO_TOKEN_ENCRYPTION_KEY terpisah (tanpa fallback service role)",
      ok: checks.vaultKeyReady,
      statusLabel: checks.vaultKeyReady ? "Siap" : "Env key belum diset",
    },
    {
      code: "A01:2025 / API7",
      name: "Anti-SSRF Guard & Magic Bytes",
      detail: "Allowlist domain HTTPS, DNS check blokir IP privat/metadata, anti-redirect liar, magic bytes ASVS V5",
      ok: true,
      statusLabel: "Aktif di server",
    },
    {
      code: "A10:2025 / LLM10",
      name: "Rate Limiter Fail-Closed (6 Bucket)",
      detail: checks.failClosedBuckets.join(", "),
      ok: checks.failClosedBuckets.length === 6,
      statusLabel: `${checks.failClosedBuckets.length} bucket terkunci`,
    },
    {
      code: "LLM02 / LLM09",
      name: "PII Scrubber & Filter Klaim Akademik",
      detail: "Sensor email/HP/kode transaksi sebelum prompt dan blokir klaim nilai/lulus di server",
      ok: true,
      statusLabel: "Aktif di server",
    },
    {
      code: "API10:2023",
      name: "Koneksi Stok Video (Pexels / Pixabay)",
      detail: `Pexels: ${checks.pexelsConfigured ? "siap" : "belum diset"} · Pixabay: ${checks.pixabayConfigured ? "siap" : "belum diset"}`,
      ok: checks.pexelsConfigured || checks.pixabayConfigured,
      statusLabel:
        checks.pexelsConfigured || checks.pixabayConfigured ? "Siap" : "Menunggu API key",
    },
  ];

  return (
    <Reveal>
      <div className="space-y-6">
        <SectionCard
          title="Matriks 6 lapisan pertahanan OWASP Studio Promosi"
          description="Mengacu OWASP Top 10:2025, API Security Top 10:2023, LLM Top 10:2025, dan ASVS v5.0 Level 2."
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-9 gap-1.5"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Segarkan
            </Button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="pb-2.5 pr-4 font-semibold">Acuan OWASP</th>
                  <th className="pb-2.5 pr-4 font-semibold">Kontrol</th>
                  <th className="pb-2.5 pr-4 font-semibold">Implementasi</th>
                  <th className="pb-2.5 text-right font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {layers.map((layer) => (
                  <tr key={layer.name}>
                    <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                      {layer.code}
                    </td>
                    <td className="py-3 pr-4 font-semibold text-foreground">{layer.name}</td>
                    <td className="py-3 pr-4 text-xs text-muted-foreground">{layer.detail}</td>
                    <td className="py-3 text-right">
                      <StatusPill tone={layer.ok ? "success" : "warning"}>
                        {layer.statusLabel}
                      </StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>

        <div className="grid gap-6 xl:grid-cols-2">
          <SectionCard
            title="Log audit Studio Promosi terbaru"
            description="Setiap perubahan Brand Kit, aset, tren, dan ide tercatat permanen (OWASP A09:2025)."
          >
            {recentAudits.length === 0 ? (
              <EmptyWell>Belum ada catatan audit `promo.*`.</EmptyWell>
            ) : (
              <ul className="divide-y divide-border/60 text-xs">
                {recentAudits.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-mono font-semibold text-foreground">
                        {row.action}
                      </p>
                      <p className="text-muted-foreground">{row.entity_type}</p>
                    </div>
                    <time className="shrink-0 tabular-nums text-muted-foreground">
                      {new Date(row.created_at).toLocaleString("id-ID", {
                        dateStyle: "short",
                        timeStyle: "short",
                        timeZone: "Asia/Jakarta",
                      })}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard
            title="Event keamanan diblokir (Security Monitoring)"
            description="Percobaan SSRF, berkas berbahaya, bypass izin, atau rate limit fail-closed."
          >
            {recentSecurityEvents.length === 0 ? (
              <EmptyWell>
                Tidak ada pelanggaran keamanan yang tercatat pada endpoint Studio Promosi.
              </EmptyWell>
            ) : (
              <ul className="divide-y divide-border/60 text-xs">
                {recentSecurityEvents.map((ev) => (
                  <li key={ev.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-mono font-semibold text-foreground">
                        {ev.event_type} ({ev.reason_code})
                      </p>
                      <p className="truncate text-muted-foreground">{ev.endpoint}</p>
                    </div>
                    <StatusPill tone={ev.severity === "HIGH" || ev.severity === "CRITICAL" ? "danger" : "warning"}>
                      {ev.severity}
                    </StatusPill>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>
    </Reveal>
  );
}
