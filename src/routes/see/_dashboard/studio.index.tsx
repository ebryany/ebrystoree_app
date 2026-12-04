import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  Film,
  Flame,
  FolderOpen,
  Lightbulb,
  Palette,
  ShieldCheck,
} from "lucide-react";

import { AdminError } from "@/components/admin/admin-ui";
import {
  EmptyWell,
  LoadingPanels,
  MetricCard,
  Reveal,
  SectionCard,
  StatusPill,
} from "@/components/growth/primitives";
import { Button } from "@/components/ui/button";
import { formatRupiah } from "@/lib/format";
import { getPromoStudioSummary } from "@/lib/promo-studio.functions";

export const Route = createFileRoute("/see/_dashboard/studio/")({
  component: PromoStudioOverviewPage,
});

function PromoStudioOverviewPage() {
  const fetchSummary = useServerFn(getPromoStudioSummary);
  const { data, isPending, error } = useQuery({
    queryKey: ["promo-studio-summary"],
    queryFn: () => fetchSummary({}),
    staleTime: 30_000,
  });

  if (isPending) return <LoadingPanels cards={4} />;
  if (error || !data || data.forbidden) {
    return (
      <AdminError message="Ringkasan Studio Promosi tidak dapat dimuat atau izin promo.view belum diberikan." />
    );
  }

  const { counts, securityReadiness, schemaReady, topProducts, activeCampaigns, nextSlots } = data;

  return (
    <Reveal>
      <div className="space-y-6">
        {!schemaReady ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-foreground"
          >
            <div>
              <p className="font-semibold text-warning-foreground dark:text-warning">
                Migrasi database Tahap P1-1 belum diterapkan pada server ini
              </p>
              <p className="mt-0.5 text-muted-foreground">
                Jalankan berkas{" "}
                <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px]">
                  supabase/migrations/20261205010000_promo_studio_foundation.sql
                </code>{" "}
                untuk mengaktifkan seluruh 13 tabel `promo_*` dan bucket privat `promo-assets`.
              </p>
            </div>
            <Button asChild variant="outline" size="sm" className="min-h-9">
              <Link to="/see/studio/status">Periksa Status OWASP</Link>
            </Button>
          </div>
        ) : null}

        {/* Strip Status Hari Ini */}
        <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Ide siap produksi"
            value={counts.ideasReady}
            hint={`${counts.ideasTotal} total ide tercatat di Bank Ide`}
          />
          <MetricCard
            label="Tren aktif dipantau"
            value={counts.trendsActive}
            hint="Status baru, naik, dan puncak di Radar Tren"
          />
          <MetricCard
            label="Aset pustaka privat"
            value={counts.assetsTotal}
            hint={
              counts.assetsNeedLicenseReview > 0
                ? `${counts.assetsNeedLicenseReview} aset perlu tinjauan lisensi`
                : "Seluruh aset berstatus lisensi jelas"
            }
          />
          <MetricCard
            label="Terjadwal hari ini (WIB)"
            value={counts.scheduledToday}
            tone={counts.failedTargets > 0 ? "danger" : "default"}
            hint={`${counts.publishedToday} terbit hari ini · ${counts.failedTargets} gagal`}
          />
        </dl>

        {/* Pintasan Operasional P1-1 */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { to: "/see/studio/tren", label: "Catat Tren", icon: Flame, note: "Radar Tren" },
            { to: "/see/studio/ide", label: "Buat Ide", icon: Lightbulb, note: "Bank Ide" },
            { to: "/see/studio/stok", label: "Cari Stok Video", icon: Film, note: "Pexels & Pixabay" },
            { to: "/see/studio/aset", label: "Unggah Media", icon: FolderOpen, note: "Storage privat" },
            { to: "/see/studio/brand", label: "Atur Brand Kit", icon: Palette, note: "Logo & kontras" },
          ].map((shortcut) => {
            const Icon = shortcut.icon;
            return (
              <Link
                key={shortcut.to}
                to={shortcut.to}
                className="group flex min-h-14 items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-foreground/30 hover:bg-surface/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-foreground">
                      {shortcut.label}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {shortcut.note}
                    </span>
                  </span>
                </span>
                <ArrowUpRight
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            );
          })}
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          {/* Kesiapan Keamanan OWASP */}
          <SectionCard
            title="Kesiapan keamanan & integrasi (OWASP)"
            description="Pemeriksaan langsung konfigurasi server tanpa membuka nilai rahasia."
            action={
              <Button asChild variant="outline" size="sm" className="min-h-9">
                <Link to="/see/studio/status">
                  <ShieldCheck className="size-4" aria-hidden="true" />
                  Detail OWASP
                </Link>
              </Button>
            }
          >
            <ul className="divide-y divide-border/70 text-sm">
              <li className="flex items-center justify-between gap-3 py-2.5 first:pt-0">
                <span className="text-foreground">Skema 13 tabel `promo_*` &amp; RLS</span>
                <StatusPill tone={schemaReady ? "success" : "warning"}>
                  {schemaReady ? "Aktif" : "Menunggu migrasi"}
                </StatusPill>
              </li>
              <li className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-foreground">Kunci Vault OAuth (`PROMO_TOKEN_ENCRYPTION_KEY`)</span>
                <StatusPill tone={securityReadiness.vaultKeyReady ? "success" : "warning"}>
                  {securityReadiness.vaultKeyReady ? "Siap (Fail-Closed)" : "Belum diset"}
                </StatusPill>
              </li>
              <li className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-foreground">API Stok Video (Pexels / Pixabay)</span>
                <StatusPill
                  tone={
                    securityReadiness.pexelsConfigured || securityReadiness.pixabayConfigured
                      ? "success"
                      : "neutral"
                  }
                >
                  {securityReadiness.pexelsConfigured || securityReadiness.pixabayConfigured
                    ? "Terhubung"
                    : "Belum dikonfigurasi"}
                </StatusPill>
              </li>
              <li className="flex items-center justify-between gap-3 py-2.5 last:pb-0">
                <span className="text-foreground">Akun media sosial terhubung</span>
                <StatusPill tone={counts.accountsConnected > 0 ? "success" : "neutral"}>
                  {counts.accountsConnected} aktif
                </StatusPill>
              </li>
            </ul>
          </SectionCard>

          {/* Antrean Jadwal Berikutnya */}
          <SectionCard
            title="Tujuh slot publikasi berikutnya (WIB)"
            description="Jadwal publikasi otomatis yang sudah melewati tahap persetujuan."
          >
            {nextSlots.length === 0 ? (
              <EmptyWell>
                Belum ada konten terjadwal. Lengkapi ide di Bank Ide dan siapkan aset di Pustaka
                Media untuk memasuki fase produksi dan penjadwalan.
              </EmptyWell>
            ) : (
              <ul className="divide-y divide-border/70 text-sm">
                {nextSlots.map((slot) => (
                  <li key={slot.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-medium capitalize text-foreground">
                        {slot.platform.replace("_", " ")}
                      </p>
                      <p className="text-xs tabular-nums text-muted-foreground">
                        {slot.scheduled_for
                          ? new Date(slot.scheduled_for).toLocaleString("id-ID", {
                              dateStyle: "medium",
                              timeStyle: "short",
                              timeZone: "Asia/Jakarta",
                            }) + " WIB"
                          : "-"}
                      </p>
                    </div>
                    <StatusPill tone="accent">{slot.status}</StatusPill>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          {/* Produk Katalog Siap Dipromosikan */}
          <SectionCard
            title="Produk katalog prioritas untuk konten"
            description="Data nyata dari katalog aktif untuk menghasilkan draf ide tanpa halusinasi harga."
            action={
              <Button asChild variant="outline" size="sm" className="min-h-9">
                <Link to="/see/studio/ide">Buka Bank Ide</Link>
              </Button>
            }
          >
            {topProducts.length === 0 ? (
              <EmptyWell>Belum ada produk digital aktif di katalog.</EmptyWell>
            ) : (
              <ul className="divide-y divide-border/70 text-sm">
                {topProducts.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{p.name}</p>
                      <p className="text-xs tabular-nums text-muted-foreground">
                        {p.sold_count} terjual
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums text-foreground">
                      {formatRupiah(p.price)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          {/* Kampanye UTM Aktif */}
          <SectionCard
            title="Kampanye UTM aktif"
            description="Seluruh konten promosi menaut ke kampanye ini agar order tercatat otomatis."
            action={
              <Button asChild variant="outline" size="sm" className="min-h-9">
                <Link to="/see/kampanye">Kelola Kampanye</Link>
              </Button>
            }
          >
            {activeCampaigns.length === 0 ? (
              <EmptyWell>
                Belum ada kampanye aktif. Buat satu kampanye UTM di halaman Kampanye agar setiap
                postingan punya tautan atribusi order.
              </EmptyWell>
            ) : (
              <ul className="divide-y divide-border/70 text-sm">
                {activeCampaigns.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{c.name}</p>
                      <p className="truncate font-mono text-xs text-muted-foreground">
                        utm_source={c.utm_source}&amp;utm_campaign={c.utm_campaign}
                      </p>
                    </div>
                    <StatusPill tone="success">{c.channel}</StatusPill>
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
