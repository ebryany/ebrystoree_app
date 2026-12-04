import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  SocEmptyState,
  SocStatStrip,
  SocStatusBadge,
  formatSocWib,
} from "@/components/security-soc/soc-ui";
import { getSocRateLimitMonitor } from "@/lib/security-soc.functions";

export const Route = createFileRoute("/as/see/securityserv/ratelimit")({
  component: SocRateLimitPage,
});

function SocRateLimitPage() {
  const fetchRl = useServerFn(getSocRateLimitMonitor);
  const q = useQuery({ queryKey: ["soc-ratelimit"], queryFn: () => fetchRl({}) });

  if (q.isPending) return <AdminLoading label="Memuat data Rate Limit & Abuse..." />;
  const res = q.data;
  if (!res || res.forbidden) return null;

  return (
    <div className="space-y-6">
      <SocStatStrip
        items={[
          { label: "Total bucket fail-closed", value: res.failClosedBuckets.length, tone: "primary" },
          { label: "Entri rate_limit_hits (24j)", value: res.topHits.length },
          {
            label: "Pelanggaran 429 (24j)",
            value: res.exceededEvents.length,
            tone: res.exceededEvents.length > 0 ? "warning" : "default",
          },
          { label: "Total kebijakan bucket", value: 42, hint: "DB atomik check_rate_limit" },
        ]}
      />

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-sm font-semibold text-foreground">
          18 Bucket Kritis Fail-Closed (Auth, Finansial &amp; Studio)
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Bila database rate limiter bermasalah, bucket ini menolak permintaan secara aman (OWASP A10:2025).
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {res.failClosedBuckets.map((b) => (
            <SocStatusBadge key={b} label={b} tone="primary" />
          ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Top Konsumsi Window Aktif (`rate_limit_hits`, 24 Jam)
          </h2>
          {res.topHits.length === 0 ? (
            <div className="mt-4">
              <SocEmptyState
                title="Belum ada lonjakan hits"
                description="Tabel rate_limit_hits dalam 24 jam terakhir masih rendah."
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.topHits.slice(0, 20).map((h, i) => (
                <li key={`${h.key}-${i}`} className="flex items-center justify-between gap-2 py-2">
                  <span className="truncate font-mono text-foreground">{h.key}</span>
                  <span className="shrink-0 tabular-nums font-semibold text-primary">{h.hits} hits</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Pelanggaran Rate Limit (429) 24 Jam Terakhir
          </h2>
          {res.exceededEvents.length === 0 ? (
            <div className="mt-4">
              <SocEmptyState
                title="Nol pelanggaran 429 dalam 24 jam"
                description="Tidak ada IP atau akun yang melampaui ambang rate limit."
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.exceededEvents.map((e) => (
                <li key={e.id} className="py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-foreground">{e.endpoint}</span>
                    <SocStatusBadge label={`${e.occurrence_count}x`} tone="warning" />
                  </div>
                  <p className="mt-0.5 text-muted-foreground">
                    IP: {e.ip_address || "-"} · {formatSocWib(e.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
