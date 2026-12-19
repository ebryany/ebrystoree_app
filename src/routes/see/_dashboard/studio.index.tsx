import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckSquare,
  Cpu,
  FilePenLine,
  Flame,
  Layers,
  Lightbulb,
  Send,
} from "@/components/icons/lucide-compat";

import { Button } from "@/components/ui/button";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioEmptyState,
  StudioStatStrip,
  StudioStatusBadge,
} from "@/components/studio/studio-ui";
import { getPromoStudioSummary } from "@/lib/promo-studio.functions";
import {
  PROMO_CHANNEL_LABELS,
  formatRupiah,
  formatWibDateTime,
  type PromoChannel,
} from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/")({
  component: StudioControlCenterPage,
});

function StudioControlCenterPage() {
  const fetchSummary = useServerFn(getPromoStudioSummary);
  const [channelFilter, setChannelFilter] = useState<string>("all");
  const summaryQ = useQuery({
    queryKey: ["promo-studio-summary"],
    queryFn: () => fetchSummary({}),
  });

  if (summaryQ.isPending) {
    return <AdminLoading label="Memuat Pusat Kendali Studio..." />;
  }

  const res = summaryQ.data;
  if (!res || res.forbidden) {
    return (
      <StudioEmptyState
        title="Akses Studio Promosi belum tersedia"
        description="Akun Anda belum memiliki izin promo.view untuk membuka ruang kerja Studio Promosi."
      />
    );
  }

  const { counts, nextSlots, topProducts, activeCampaigns, weeklyTargets, publishedLast7dByChannel } = res;
  const filteredSlots =
    channelFilter === "all"
      ? nextSlots
      : nextSlots.filter((s) => s.platform === channelFilter);

  const actionQueue = [
    {
      label: "Draf menunggu persetujuan",
      count: counts.pendingApprovals,
      to: "/see/studio/persetujuan",
      tone: counts.pendingApprovals > 0 ? ("warning" as const) : ("neutral" as const),
    },
    {
      label: "Publikasi gagal perlu retry",
      count: counts.failedTargets,
      to: "/see/studio/publikasi",
      tone: counts.failedTargets > 0 ? ("danger" as const) : ("neutral" as const),
    },
    {
      label: "Komentar baru belum dibalas",
      count: counts.unreadComments,
      to: "/see/studio/inbox",
      tone: counts.unreadComments > 0 ? ("warning" as const) : ("neutral" as const),
    },
    {
      label: "Akun perlu koneksi ulang",
      count: counts.expiringAccounts,
      to: "/see/studio/akun",
      tone: counts.expiringAccounts > 0 ? ("danger" as const) : ("neutral" as const),
    },
    {
      label: "Aset menunggu review lisensi",
      count: counts.assetsNeedLicenseReview,
      to: "/see/studio/aset",
      tone: counts.assetsNeedLicenseReview > 0 ? ("warning" as const) : ("neutral" as const),
    },
  ];

  const channelsToTrack: PromoChannel[] = [
    "teras",
    "youtube",
    "facebook_page",
    "instagram",
    "tiktok",
    "threads",
  ];

  return (
    <div className="space-y-6">
      {res.publishKillSwitch ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden="true" />
            <p className="font-medium text-foreground">
              Kill-switch publikasi sedang aktif. Seluruh jadwal kirim otomatis dijeda sementara.
            </p>
          </div>
          <Button asChild size="sm" variant="outline">
            <Link to={"/see/studio/pengaturan" as never}>Kelola di Pengaturan</Link>
          </Button>
        </div>
      ) : null}

      {/* Pintasan Aksi Utama + Filter Kanal */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm">
            <Link to={"/see/studio/posting/baru" as never}>
              <Send className="mr-1.5 size-4" aria-hidden="true" />
              Buat Posting
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to={"/see/studio/ide" as never}>
              <Lightbulb className="mr-1.5 size-4" aria-hidden="true" />
              Buat Ide
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to={"/see/studio/naskah" as never}>
              <FilePenLine className="mr-1.5 size-4" aria-hidden="true" />
              Tulis Naskah
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to={"/see/studio/template" as never}>
              <Layers className="mr-1.5 size-4" aria-hidden="true" />
              Buat Animasi
            </Link>
          </Button>
        </div>

        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Filter kanal</span>
          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="h-9 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground"
          >
            <option value="all">Semua kanal</option>
            {channelsToTrack.map((ch) => (
              <option key={ch} value={ch}>
                {PROMO_CHANNEL_LABELS[ch]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Strip Status Hari Ini */}
      <StudioStatStrip
        items={[
          { label: "Terjadwal hari ini", value: counts.scheduledToday, hint: "Zona waktu WIB" },
          { label: "Terbit hari ini", value: counts.publishedToday, tone: "primary", hint: "Semua kanal aktif" },
          {
            label: "Menunggu persetujuan",
            value: counts.pendingApprovals,
            tone: counts.pendingApprovals > 0 ? "warning" : "default",
            hint: "Naskah & posting",
          },
          {
            label: "Antrean render",
            value: counts.activeRenders,
            hint: `${counts.ideasReady} ide siap produksi`,
          },
        ]}
      />

      {/* Peringatan Operasional Ringan (Kalender Kosong 3 Hari / Stok Ide Menipis) */}
      {(res.emptyNext3Days || res.lowIdeaStock) ? (
        <div className="grid gap-3 md:grid-cols-2">
          {res.emptyNext3Days ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-foreground">Kalender 3 hari ke depan masih kosong</p>
                <p className="text-xs text-muted-foreground">
                  Jadwalkan minimal 1 slot konten agar konsistensi mingguan tidak putus.
                </p>
              </div>
              <Button asChild size="sm" variant="outline">
                <Link to={"/see/studio/kalender" as never}>Buka Kalender</Link>
              </Button>
            </div>
          ) : null}
          {res.lowIdeaStock ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-foreground">Stok ide siap produksi menipis</p>
                <p className="text-xs text-muted-foreground">
                  Hasilkan draf batch ide dari katalog terlaris atau Radar Tren minggu ini.
                </p>
              </div>
              <Button asChild size="sm" variant="outline">
                <Link to={"/see/studio/ide" as never}>Isi Bank Ide</Link>
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Target Konsistensi Mingguan per Kanal */}
        <section className="rounded-xl border border-border bg-card p-5 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-foreground">
                Target Konsistensi Mingguan per Kanal
              </h2>
              <p className="text-xs text-muted-foreground">
                Konten terbit 7 hari terakhir dibanding target mingguan Studio.
              </p>
            </div>
            <Button asChild size="sm" variant="ghost">
              <Link to={"/see/studio/kalender" as never}>
                Atur slot <ArrowRight className="ml-1 size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {channelsToTrack.map((ch) => {
              const target = Number(weeklyTargets[ch] ?? 3);
              const done = Number(publishedLast7dByChannel[ch] ?? 0);
              const pct = target > 0 ? Math.min(100, Math.round((done / target) * 100)) : 0;
              return (
                <div key={ch} className="rounded-lg border border-border/80 bg-background px-3.5 py-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-foreground">{PROMO_CHANNEL_LABELS[ch]}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {done} / {target} minggu ini
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Antrean Perlu Tindakan */}
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-base font-semibold text-foreground">Perlu Tindakan</h2>
          <p className="text-xs text-muted-foreground">Antrean nyata yang menahan alur tayang.</p>
          <ul className="mt-4 divide-y divide-border">
            {actionQueue.map((item) => (
              <li key={item.label} className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <Link
                  to={item.to as never}
                  className="text-sm font-medium text-foreground hover:text-primary hover:underline"
                >
                  {item.label}
                </Link>
                <StudioStatusBadge label={String(item.count)} tone={item.tone} />
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* 7 Slot Posting Berikutnya */}
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-foreground">
                7 Slot Posting Berikutnya (WIB)
              </h2>
              <p className="text-xs text-muted-foreground">Jadwal lintas kanal yang sudah terkunci.</p>
            </div>
            <Calendar className="size-4 text-muted-foreground" aria-hidden="true" />
          </div>
          {filteredSlots.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              Belum ada jadwal tayang pada filter ini.{" "}
              <Link to={"/see/studio/posting/baru" as never} className="font-semibold text-primary hover:underline">
                Buat jadwal sekarang
              </Link>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {filteredSlots.map((slot) => (
                <li key={slot.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">
                      {PROMO_CHANNEL_LABELS[slot.platform as PromoChannel] ?? slot.platform}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatWibDateTime(slot.scheduled_for)}
                    </p>
                  </div>
                  <StudioStatusBadge label={slot.status} tone="primary" />
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Produk Katalog Prioritas Promosi */}
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-foreground">
                Produk Katalog Siap Dipromosikan
              </h2>
              <p className="text-xs text-muted-foreground">
                Data harga dan terjual langsung dari katalog Ebrystore.
              </p>
            </div>
            <Link to={"/see/studio/ide" as never} className="text-xs font-semibold text-primary hover:underline">
              Buat ide
            </Link>
          </div>
          <ul className="mt-4 divide-y divide-border">
            {topProducts.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">{p.name}</p>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    {formatRupiah(p.price)} · {p.sold_count} terjual
                  </p>
                </div>
                <Button asChild size="sm" variant="outline" className="h-8 text-xs">
                  <Link to={"/see/studio/template" as never}>Pakai di Template</Link>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Baris Bawah: Tren Relevan, Kampanye Aktif, Aktivitas Terbaru Tim */}
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-foreground">Tren Relevan Minggu Ini</h2>
            <Flame className="size-4 text-muted-foreground" aria-hidden="true" />
          </div>
          {res.topTrends.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Belum ada tren aktif. Catat di{" "}
              <Link to={"/see/studio/tren" as never} className="font-semibold text-primary hover:underline">
                Radar Tren
              </Link>
              .
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {res.topTrends.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-foreground">{t.title}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">Skor {t.relevance_score}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-foreground">Kampanye UTM Aktif</h2>
            <CheckSquare className="size-4 text-muted-foreground" aria-hidden="true" />
          </div>
          {activeCampaigns.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Belum ada kampanye aktif.{" "}
              <Link to="/see/kampanye" className="font-semibold text-primary hover:underline">
                Buat kampanye
              </Link>
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {activeCampaigns.map((c) => (
                <li key={c.id} className="text-xs">
                  <p className="truncate font-medium text-foreground">{c.name}</p>
                  <p className="truncate text-muted-foreground">
                    utm_source={c.utm_source} · utm_campaign={c.utm_campaign}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-foreground">Aktivitas Tim Terbaru</h2>
            <Cpu className="size-4 text-muted-foreground" aria-hidden="true" />
          </div>
          {res.recentActivity.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">Belum ada aktivitas Studio yang tercatat.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {res.recentActivity.slice(0, 5).map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-mono text-[11px] text-foreground">{a.action}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {formatWibDateTime(a.created_at).slice(0, 12)}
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
