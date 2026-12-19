import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  BadgeCheck,
  Flag,
  Hash,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  Users,
} from "@/components/icons/lucide-compat";

import {
  formatAdminDateTime,
  SocialMigrationBanner,
  SocialPageHeader,
  SocialStatCell,
} from "@/components/social-admin/social-admin-primitives";
import { getSocialAdminOverview } from "@/lib/social-admin.functions";
import { SOCIAL_REPORT_REASON_LABELS, type ThreadReportReason } from "@/lib/social-threads.shared";

export const Route = createFileRoute("/see/as/socialadmin/")({
  component: SocialAdminOverviewPage,
});

function SocialAdminOverviewPage() {
  const fetchOverview = useServerFn(getSocialAdminOverview);
  const query = useQuery({
    queryKey: ["social-admin-overview"],
    queryFn: () => fetchOverview({}),
    staleTime: 25_000,
  });

  if (query.isPending) {
    return (
      <div aria-busy="true" aria-label="Memuat ringkasan Teras dan Klip" className="space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="h-7 w-56 rounded-lg bg-muted/60 motion-safe:animate-pulse" />
            <div className="h-4 w-80 max-w-full rounded-md bg-muted/45 motion-safe:animate-pulse" />
          </div>
          <div className="h-10 w-28 rounded-xl bg-muted/50 motion-safe:animate-pulse" />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-24 rounded-xl border border-border bg-card/80 p-4 motion-safe:animate-pulse"
            />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="h-20 rounded-xl border border-border bg-card/80 motion-safe:animate-pulse"
            />
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="h-60 rounded-xl border border-border bg-card/80 motion-safe:animate-pulse lg:col-span-7" />
          <div className="h-60 rounded-xl border border-border bg-card/80 motion-safe:animate-pulse lg:col-span-5" />
        </div>
      </div>
    );
  }

  const res = query.data;
  if (!res || ("forbidden" in res && res.forbidden) || !("kpis" in res)) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
        Data ringkasan belum dapat dimuat.
      </div>
    );
  }

  const { kpis, reasonBreakdown, dailyTrend, topHashtags, recentAudits, migrationPending } = res;
  const maxTrend = Math.max(1, ...dailyTrend.map((d) => d.threads + d.reels));

  return (
    <div className="space-y-6">
      <SocialPageHeader
        title="Ringkasan Teras & Klip"
        description="Pulse aktivitas komunitas, antrean Trust & Safety, verifikasi Centang Biru, dan social-commerce secara real-time."
        actions={
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-muted"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Muat ulang</span>
          </button>
        }
      />

      <SocialMigrationBanner pending={migrationPending} />

      {/* Grup 1: Prioritas Trust & Safety (perlu tindakan segera dipisahkan dari metrik tren) */}
      <section aria-labelledby="social-safety-heading" className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2
            id="social-safety-heading"
            className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground"
          >
            Antrean &amp; Kesehatan Trust &amp; Safety
          </h2>
          <span className="text-xs text-muted-foreground">
            {kpis.openReports + kpis.pendingVerifications > 0
              ? `${kpis.openReports + kpis.pendingVerifications} antrean menunggu tinjauan`
              : "Semua antrean terkendali"}
          </span>
        </div>
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-4 sm:divide-y-0">
            <SocialStatCell
              label="Laporan Terbuka"
              value={kpis.openReports}
              hint={
                kpis.openReports > 0
                  ? `Tertua ${kpis.oldestOpenHours} jam yang lalu`
                  : "Antrean moderasi bersih"
              }
              tone={kpis.openReports > 0 ? "danger" : "default"}
            />
            <SocialStatCell
              label="Antrean Verifikasi"
              value={kpis.pendingVerifications}
              hint={
                kpis.verificationReviewFlagged > 0
                  ? `+ ${kpis.verificationReviewFlagged} perlu tinjau ganti nama/handle`
                  : `${kpis.verifiedCreators} akun terverifikasi aktif`
              }
              tone={
                kpis.pendingVerifications > 0 || kpis.verificationReviewFlagged > 0
                  ? "warning"
                  : "primary"
              }
            />
            <SocialStatCell
              label="Sanksi Sosial Aktif"
              value={kpis.activeSanctions}
              hint={`Dari ${kpis.profilesTotal} profil Teras`}
              tone={kpis.activeSanctions > 0 ? "warning" : "default"}
            />
            <SocialStatCell
              label="Aktif Online (Opt-in)"
              value={kpis.onlineOptInCount}
              hint="Agregat presence aktif saat ini"
            />
          </div>
        </div>
      </section>

      {/* Grup 2: Aktivitas Komunitas & Social Commerce */}
      <section aria-labelledby="social-pulse-heading" className="space-y-2.5">
        <h2
          id="social-pulse-heading"
          className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground"
        >
          Aktivitas Komunitas &amp; Social Commerce (7 Hari)
        </h2>
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-4 sm:divide-y-0">
            <SocialStatCell
              label="Kiriman 7 Hari"
              value={kpis.posts7d}
              hint={`${kpis.posts24h} dalam 24 jam · ${kpis.reelsTotal} total Klip`}
            />
            <SocialStatCell
              label="Kreator Aktif 7 Hari"
              value={kpis.activeAuthors7d}
              hint={`Rata-rata ${kpis.avgEngagement7d} interaksi / kiriman`}
            />
            <SocialStatCell
              label="Kiriman Berproduk/Jasa"
              value={kpis.commercePostsTotal}
              hint="Terhubung ke katalog Ebrystore"
            />
            <SocialStatCell
              label="Auto-DM Terkirim"
              value={kpis.autoDmDeliveriesTotal}
              hint={`${kpis.freebiesTotal} tautan Freebie aktif`}
            />
          </div>
        </div>
      </section>

      {/* Tindakan Cepat Prioritas */}
      <section className="grid gap-4 lg:grid-cols-3">
        <Link
          to="/see/as/socialadmin/moderasi"
          className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/40"
        >
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-destructive/10 text-destructive">
              <Flag className="size-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">Tinjau Antrean Laporan</p>
              <p className="text-xs text-muted-foreground">
                {kpis.openReports} laporan menunggu keputusan
              </p>
            </div>
          </div>
          <ArrowRight
            className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </Link>

        <Link
          to="/see/as/socialadmin/verifikasi"
          className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/40"
        >
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-info/15 text-info">
              <BadgeCheck className="size-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">Kelola Centang Biru</p>
              <p className="text-xs text-muted-foreground">
                {kpis.pendingVerifications} pengajuan · {kpis.verifiedCreators} akun aktif
              </p>
            </div>
          </div>
          <ArrowRight
            className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </Link>

        <Link
          to="/see/as/socialadmin/commerce"
          className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/40"
        >
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Megaphone className="size-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">Audit Auto-DM &amp; Freebie</p>
              <p className="text-xs text-muted-foreground">
                Periksa tautan eksternal &amp; kampanye aktif
              </p>
            </div>
          </div>
          <ArrowRight
            className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </Link>
      </section>

      {/* Tren 7 Hari & Distribusi Kategori Laporan */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-border bg-card p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-foreground">
              Volume Kiriman 7 Hari Terakhir
            </h2>
            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm bg-primary" /> Utas
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm bg-chart-4" /> Klip
              </span>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-7 items-end gap-2.5 h-44">
            {dailyTrend.map((day) => {
              const total = day.threads + day.reels;
              const pct = Math.max(6, Math.round((total / maxTrend) * 100));
              const reelPct = total > 0 ? Math.round((day.reels / total) * 100) : 0;
              return (
                <div
                  key={day.date}
                  className="flex h-full flex-col items-center justify-end gap-1.5"
                >
                  <span className="text-[11px] font-semibold tabular-nums text-foreground">
                    {total}
                  </span>
                  <div
                    className="flex w-full max-w-10 flex-col justify-end overflow-hidden rounded-t-md bg-muted"
                    style={{ height: `${pct}%` }}
                    title={`${day.date}: ${day.threads} utas, ${day.reels} Klip`}
                  >
                    {day.reels > 0 ? (
                      <div className="w-full bg-chart-4" style={{ height: `${reelPct}%` }} />
                    ) : null}
                    <div className="w-full flex-1 bg-primary" />
                  </div>
                  <span className="text-[10.5px] tabular-nums text-muted-foreground">
                    {day.date.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-5 lg:col-span-5">
          <h2 className="flex items-center gap-2 font-display text-sm font-bold text-foreground">
            <ShieldAlert className="size-4 text-destructive" aria-hidden="true" />
            <span>Kategori Laporan Terbuka</span>
          </h2>
          <ul className="mt-4 divide-y divide-border text-xs">
            {(Object.keys(reasonBreakdown) as ThreadReportReason[]).map((reason) => (
              <li key={reason} className="flex items-center justify-between py-2.5">
                <span className="font-medium text-foreground">
                  {SOCIAL_REPORT_REASON_LABELS[reason]}
                </span>
                <span className="rounded-full bg-muted px-2.5 py-0.5 font-semibold tabular-nums text-foreground">
                  {reasonBreakdown[reason]}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Top Hashtags & Log Audit Terbaru */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-border bg-card p-5 lg:col-span-5">
          <h2 className="flex items-center gap-2 font-display text-sm font-bold text-foreground">
            <Hash className="size-4 text-primary" aria-hidden="true" />
            <span>Topik Paling Aktif (7 Hari)</span>
          </h2>
          {topHashtags.length === 0 ? (
            <p className="mt-4 text-xs text-muted-foreground">
              Belum ada tagar pada 7 hari terakhir.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-border text-xs">
              {topHashtags.map((item) => (
                <li key={item.tag} className="flex items-center justify-between py-2">
                  <span className="font-semibold text-foreground">#{item.tag}</span>
                  <span className="tabular-nums text-muted-foreground">{item.count} kiriman</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-foreground">
              <Users className="size-4 text-primary" aria-hidden="true" />
              <span>Aktivitas Audit Super Admin Terbaru</span>
            </h2>
            <Link
              to="/see/as/socialadmin/pengaturan"
              className="text-xs font-semibold text-primary hover:underline"
            >
              Lihat semua
            </Link>
          </div>
          {recentAudits.length === 0 ? (
            <p className="mt-4 text-xs text-muted-foreground">
              Belum ada aktivitas moderasi sosial tercatat.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {recentAudits.slice(0, 6).map((a) => (
                <li
                  key={a.id}
                  className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] font-semibold text-foreground">
                      {a.action}
                    </p>
                    {a.reason ? <p className="truncate text-muted-foreground">{a.reason}</p> : null}
                  </div>
                  <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">
                    {formatAdminDateTime(a.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
