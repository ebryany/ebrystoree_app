import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Clock, Search, ShieldCheck } from "@/components/icons/lucide-compat";

import {
  ScaleCard,
  ScaleSectionHeader,
  ScaleSegmentedControl,
  ScaleStatusPill,
  ScaleTableRegion,
} from "@/components/scale/scale-ui";
import { Input } from "@/components/ui/input";
import { formatRupiah } from "@/lib/format";
import { SCALE_ROADMAP_200 } from "@/lib/scale-economics";
import { getScaleFraudAndForecast } from "@/lib/scale-domains.functions";
import { listScaleAuditLogs } from "@/lib/scale-economics.functions";

export const Route = createFileRoute("/as/scale/katalog")({
  component: ScaleKatalogPage,
});

function ScaleKatalogPage() {
  const [filter, setFilter] = useState<"all" | "live" | "p1" | "p2">("all");
  const [search, setSearch] = useState("");
  const [forecastMonths, setForecastMonths] = useState<"3" | "6" | "12">("6");
  const fetchAudit = useServerFn(listScaleAuditLogs);
  const fetchForecast = useServerFn(getScaleFraudAndForecast);

  const auditQ = useQuery({
    queryKey: ["scale-audit-logs"],
    queryFn: () => fetchAudit({ data: { limit: 25 } }),
    staleTime: 30_000,
  });
  const forecastQ = useQuery({
    queryKey: ["scale-fraud", "30"],
    queryFn: () => fetchForecast({ data: { days: 30 } }),
    staleTime: 60_000,
  });

  const baseMonthlyGmv =
    forecastQ.data?.ok && forecastQ.data.mom.currentGmv > 0
      ? forecastQ.data.mom.currentGmv
      : 18_000_000;
  const baseMonthlyRev =
    forecastQ.data?.ok && forecastQ.data.mom.currentPlatformRev > 0
      ? forecastQ.data.mom.currentPlatformRev
      : Math.round(baseMonthlyGmv * 0.07);
  const horizon = Number(forecastMonths);
  const forecastScenarios = [
    { label: "Konservatif (+5%/bln)", mult: 1.05, tone: "neutral" as const },
    { label: "Realistis (+15%/bln)", mult: 1.15, tone: "ok" as const },
    { label: "Optimis (+30%/bln)", mult: 1.3, tone: "ok" as const },
  ].map((s) => {
    let cumGmv = 0;
    let cumRev = 0;
    for (let m = 0; m < horizon; m += 1) {
      const f = Math.pow(s.mult, m);
      cumGmv += Math.round(baseMonthlyGmv * f);
      cumRev += Math.round(baseMonthlyRev * f);
    }
    const pphFinalUmkm = Math.round(cumRev * 0.005);
    const estPpnIfPkp = Math.round(cumRev * 0.11);
    return { ...s, cumGmv, cumRev, pphFinalUmkm, estPpnIfPkp };
  });

  const totals = useMemo(() => {
    const active = SCALE_ROADMAP_200.reduce((s, d) => s + d.activeP0, 0);
    const p1 = SCALE_ROADMAP_200.reduce((s, d) => s + d.plannedP1, 0);
    const p2 = SCALE_ROADMAP_200.reduce((s, d) => s + d.plannedP2, 0);
    return { active, p1, p2, total: active + p1 + p2 };
  }, []);

  const filteredDomains = useMemo(() => {
    const q = search.trim().toLowerCase();
    return SCALE_ROADMAP_200.map((domain) => {
      const matchedHighlights = domain.highlights.filter((h) => {
        if (filter === "live" && !h.live) return false;
        if (filter === "p1" && h.priority !== "P1") return false;
        if (filter === "p2" && h.priority !== "P2") return false;
        if (!q) return true;
        return (
          h.code.toLowerCase().includes(q) ||
          h.label.toLowerCase().includes(q) ||
          domain.title.toLowerCase().includes(q)
        );
      });
      return { ...domain, matchedHighlights };
    }).filter((d) => {
      if (q) {
        return (
          d.matchedHighlights.length > 0 ||
          d.title.toLowerCase().includes(q) ||
          d.summary.toLowerCase().includes(q)
        );
      }
      if (filter === "live") return d.activeP0 > 0;
      if (filter === "p1") return d.plannedP1 > 0;
      if (filter === "p2") return d.plannedP2 > 0;
      return true;
    });
  }, [filter, search]);

  return (
    <div className="space-y-6 sm:space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Arsitektur 10 Domain · {totals.total} Kapabilitas Terpetakan
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            Peta Jalan 200 Fitur, Kepatuhan &amp; Audit
          </h1>
        </div>
        <ScaleSegmentedControl
          label="Filter tahap fitur"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: `Semua (${totals.total})` },
            { value: "live", label: `Aktif (${totals.active})` },
            { value: "p1", label: `Tahap P1 (${totals.p1})` },
            { value: "p2", label: `Tahap P2 (${totals.p2})` },
          ]}
        />
      </div>

      {/* Forecasting 3-12 Bulan & Estimasi Pajak (F-185, F-187, F-190) */}
      <ScaleCard contain className="space-y-4">
        <ScaleSectionHeader
          eyebrow="F-185, F-187 & F-190 · Forecasting & Estimasi Pajak"
          title={`Proyeksi ${horizon} Bulan ke Depan & Cadangan Pajak`}
          description={`Berbasis omzet 30 hari terakhir (${formatRupiah(baseMonthlyGmv)}) dan pendapatan platform (${formatRupiah(baseMonthlyRev)}/bln). Estimasi PPh Final UMKM 0,5% dan kesiapan PPN 11% bila PKP.`}
          action={
            <ScaleSegmentedControl
              label="Horizon proyeksi"
              value={forecastMonths}
              onChange={setForecastMonths}
              options={[
                { value: "3", label: "3 Bulan" },
                { value: "6", label: "6 Bulan" },
                { value: "12", label: "12 Bulan" },
              ]}
            />
          }
        />
        <div className="grid gap-4 md:grid-cols-3">
          {forecastScenarios.map((sc) => (
            <div
              key={sc.label}
              className="space-y-2.5 rounded-2xl border border-border/60 bg-surface/60 p-4 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">{sc.label}</span>
                <ScaleStatusPill tone={sc.tone}>{horizon} bln</ScaleStatusPill>
              </div>
              <dl className="divide-y divide-border/55">
                <div className="flex justify-between py-1.5">
                  <dt className="text-muted-foreground">Proyeksi GMV</dt>
                  <dd className="font-semibold tabular-nums">{formatRupiah(sc.cumGmv)}</dd>
                </div>
                <div className="flex justify-between py-1.5">
                  <dt className="text-muted-foreground">Pendapatan Platform</dt>
                  <dd className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatRupiah(sc.cumRev)}
                  </dd>
                </div>
                <div className="flex justify-between py-1.5">
                  <dt className="text-muted-foreground">Est. PPh Final UMKM (0,5%)</dt>
                  <dd className="tabular-nums">{formatRupiah(sc.pphFinalUmkm)}</dd>
                </div>
                <div className="flex justify-between py-1.5">
                  <dt className="text-muted-foreground">Simulasi PPN (11% jika PKP)</dt>
                  <dd className="tabular-nums text-muted-foreground">
                    {formatRupiah(sc.estPpnIfPkp)}
                  </dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      </ScaleCard>

      {/* Pencarian Domain */}
      <div className="relative max-w-md">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari kode (misal F-001) atau nama fitur..."
          aria-label="Cari fitur pada peta jalan 200 fitur"
          className="h-11 rounded-full bg-card pl-10 text-sm"
        />
      </div>

      {/* Grid 10 Domain */}
      <div className="grid gap-4 md:grid-cols-2">
        {filteredDomains.map((domain) => (
          <ScaleCard key={domain.id} contain className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <p className="font-mono text-[11px] font-semibold text-muted-foreground">
                  {domain.range}
                </p>
                <h2 className="font-display text-base font-semibold tracking-[-0.02em] text-foreground">
                  {domain.title}
                </h2>
                <p className="text-xs leading-relaxed text-muted-foreground">{domain.summary}</p>
              </div>
              <ScaleStatusPill tone={domain.activeP0 > 0 ? "ok" : "neutral"}>
                {domain.activeP0}/20 Aktif
              </ScaleStatusPill>
            </div>

            <ul className="space-y-2 border-t border-border/60 pt-3 text-xs">
              {domain.matchedHighlights.map((item) => (
                <li key={item.code} className="flex items-start justify-between gap-2.5">
                  <span className="flex min-w-0 items-start gap-2">
                    {item.live ? (
                      <CheckCircle2
                        className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                    ) : (
                      <Clock
                        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    )}
                    <span className="text-foreground">
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {item.code}
                      </span>{" "}
                      {item.label}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                    {item.live ? "Aktif" : item.priority}
                  </span>
                </li>
              ))}
            </ul>
          </ScaleCard>
        ))}
      </div>

      {/* Checklist Kepatuhan BI QRIS (F-189) */}
      <ScaleCard contain className="space-y-3">
        <ScaleSectionHeader
          eyebrow="F-189 · Kepatuhan Pembayaran"
          title="Checklist Kepatuhan BI QRIS & Proteksi Keuangan"
        />
        <ul className="grid gap-3 sm:grid-cols-2 text-xs">
          {[
            "Label tagihan pembeli selalu dinamai 'Biaya admin' / 'Biaya layanan platform', bukan surcharge QRIS.",
            "Seluruh perhitungan biaya layanan, komisi seller, dan fee withdraw dikunci 100% di fungsi PostgreSQL.",
            "Perubahan tarif tidak bersifat retroaktif; order dan payout lama tetap mengacu snapshot saat dibuat.",
            "Dana Saldo Ebrystore dan Saldo Seller dipisahkan tegas sebagai liabilitas pihak ketiga, bukan laba.",
          ].map((item) => (
            <li
              key={item}
              className="flex items-start gap-2.5 rounded-2xl border border-border/60 bg-surface/60 p-3.5 text-muted-foreground"
            >
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </ScaleCard>

      {/* Audit Trail Perubahan Ekonomi (F-183) */}
      <ScaleCard contain className="space-y-4">
        <ScaleSectionHeader
          id="scale-audit-heading"
          eyebrow="F-183 · Jejak Audit Permanen"
          title="Riwayat Perubahan Tarif, OPEX & Payout"
          description="Setiap mutasi kebijakan ekonomi melalui scaleproduk.ebrystore.my.id otomatis dicatat di audit_logs."
        />

        {auditQ.isPending ? (
          <p className="text-xs text-muted-foreground">Memuat jejak audit...</p>
        ) : !auditQ.data?.ok || auditQ.data.items.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border/80 p-5 text-center text-xs text-muted-foreground">
            Belum ada riwayat perubahan ekonomi yang tercatat.
          </p>
        ) : (
          <ScaleTableRegion labelledBy="scale-audit-heading">
            <table className="w-full min-w-[600px] border-separate border-spacing-0 text-left text-xs">
              <caption className="sr-only">Riwayat audit perubahan ekonomi dan payout</caption>
              <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
                <tr className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5">
                    Waktu
                  </th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5">
                    Aksi
                  </th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5">
                    Peran
                  </th>
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5">
                    Catatan
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {auditQ.data.items.map((row) => (
                  <tr key={row.id} className="hover:bg-surface/60">
                    <th
                      scope="row"
                      className="whitespace-nowrap px-3.5 py-2.5 font-normal tabular-nums text-muted-foreground"
                    >
                      {new Date(row.created_at).toLocaleString("id-ID", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </th>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono font-medium text-foreground">
                      {row.action}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                      {row.actor_role ?? "-"}
                    </td>
                    <td className="px-3.5 py-2.5 text-muted-foreground">{row.reason ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScaleTableRegion>
        )}
      </ScaleCard>
    </div>
  );
}
