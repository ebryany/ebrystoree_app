import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Calendar, Download, PauseCircle, Plus } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioEmptyState,
  StudioStatStrip,
  StudioStatusBadge,
} from "@/components/studio/studio-ui";
import {
  listPromoDistributionData,
  reschedulePromoTarget,
  togglePromoKillSwitch,
} from "@/lib/promo-distribution.functions";
import {
  PROMO_CHANNEL_LABELS,
  formatWibDateTime,
  type PromoChannel,
} from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/kalender")({
  component: StudioCalendarPage,
});

function StudioCalendarPage() {
  const qc = useQueryClient();
  const fetchDist = useServerFn(listPromoDistributionData);
  const rescheduleFn = useServerFn(reschedulePromoTarget);
  const killSwitchFn = useServerFn(togglePromoKillSwitch);

  const [viewMode, setViewMode] = useState<"agenda" | "grid_ig" | "slots">("agenda");
  const [channelFilter, setChannelFilter] = useState<string>("all");
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [newDateTime, setNewDateTime] = useState<string>("");

  const distQ = useQuery({
    queryKey: ["promo-distribution"],
    queryFn: () => fetchDist({}),
  });

  const rescheduleMut = useMutation({
    mutationFn: (vars: { targetId: string; scheduledForIso: string }) =>
      rescheduleFn({ data: vars }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Jadwal tayang berhasil dipindahkan (WIB).");
        setRescheduleId(null);
        void qc.invalidateQueries({ queryKey: ["promo-distribution"] });
      }
    },
  });

  const pauseAllMut = useMutation({
    mutationFn: (enabled: boolean) =>
      killSwitchFn({
        data: {
          enabled,
          reason: enabled
            ? "Jeda semua publikasi dari Kalender Konten"
            : "Aktifkan kembali publikasi dari Kalender Konten",
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Status jeda publikasi diperbarui.");
        void qc.invalidateQueries({ queryKey: ["promo-distribution"] });
        void qc.invalidateQueries({ queryKey: ["promo-studio-summary"] });
      }
    },
  });

  if (distQ.isPending) return <AdminLoading label="Memuat Kalender Konten (WIB)..." />;
  const res = distQ.data;
  if (!res || res.forbidden) return null;

  const filteredTargets =
    channelFilter === "all"
      ? res.targets
      : res.targets.filter((t) => t.platform === channelFilter);

  const scheduledTargets = filteredTargets.filter((t) => t.status === "scheduled" && t.scheduled_for);

  // Deteksi jadwal terlalu rapat (< minPostGapMinutes di kanal yang sama)
  let tightGapCount = 0;
  for (let i = 1; i < scheduledTargets.length; i++) {
    const prev = scheduledTargets[i - 1];
    const curr = scheduledTargets[i];
    if (prev.platform === curr.platform && prev.scheduled_for && curr.scheduled_for) {
      const diffMin =
        Math.abs(new Date(curr.scheduled_for).getTime() - new Date(prev.scheduled_for).getTime()) /
        60000;
      if (diffMin < res.minPostGapMinutes) tightGapCount++;
    }
  }

  function exportIcal() {
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Ebrystore//Studio Promosi//ID",
    ];
    for (const t of scheduledTargets) {
      if (!t.scheduled_for) continue;
      const dt = new Date(t.scheduled_for)
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d{3}Z$/, "Z");
      lines.push(
        "BEGIN:VEVENT",
        `UID:${t.id}@ebrystore.my.id`,
        `DTSTART:${dt}`,
        `SUMMARY:[${PROMO_CHANNEL_LABELS[t.platform]}] ${t.post_title.replace(/[\r\n,;]/g, " ")}`,
        "END:VEVENT",
      );
    }
    lines.push("END:VCALENDAR");
    const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `kalender-studio-ebrystore.ics`;
    a.click();
    toast.success("Kalender iCal (.ics) berhasil diunduh.");
  }

  return (
    <div className="space-y-6">
      <StudioStatStrip
        items={[
          { label: "Total jadwal lintas kanal", value: scheduledTargets.length, hint: "Zona waktu WIB" },
          {
            label: "Lajur Teras Ebrystore",
            value: res.targets.filter((t) => t.platform === "teras").length,
            tone: "primary",
          },
          {
            label: "Peringatan jadwal rapat",
            value: tightGapCount,
            tone: tightGapCount > 0 ? "warning" : "default",
            hint: `Jeda min ${res.minPostGapMinutes} menit`,
          },
          {
            label: "Status publikasi",
            value: res.publishKillSwitch ? "Dijeda" : "Aktif",
            tone: res.publishKillSwitch ? "danger" : "primary",
          },
        ]}
      />

      {/* Toolbar Kalender */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "agenda", label: "Agenda WIB" },
              { id: "grid_ig", label: "Pratinjau Grid IG" },
              { id: "slots", label: "Slot Berulang & Momen" },
            ] as const
          ).map((tab) => (
            <Button
              key={tab.id}
              type="button"
              size="sm"
              variant={viewMode === tab.id ? "default" : "outline"}
              onClick={() => setViewMode(tab.id)}
            >
              {tab.label}
            </Button>
          ))}
          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="ml-1 h-9 rounded-md border border-border bg-card px-2.5 text-xs"
          >
            <option value="all">Semua kanal</option>
            {Object.entries(PROMO_CHANNEL_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={exportIcal}>
            <Download className="mr-1.5 size-3.5" aria-hidden="true" />
            Ekspor iCal
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" size="sm" variant={res.publishKillSwitch ? "default" : "outline"}>
                <PauseCircle className="mr-1.5 size-3.5" aria-hidden="true" />
                {res.publishKillSwitch ? "Aktifkan Publikasi" : "Jeda Semua Posting"}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {res.publishKillSwitch
                    ? "Aktifkan kembali publikasi terjadwal?"
                    : "Jeda seluruh publikasi satu klik?"}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {res.publishKillSwitch
                    ? "Antrean jadwal yang tersimpan akan kembali diproses sesuai jam WIB."
                    : "Semua target publikasi otomatis akan ditahan sampai Anda mengaktifkannya lagi."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Batal</AlertDialogCancel>
                <AlertDialogAction onClick={() => pauseAllMut.mutate(!res.publishKillSwitch)}>
                  Konfirmasi
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Button asChild size="sm">
            <Link to={"/see/studio/posting/baru" as never}>
              <Plus className="mr-1.5 size-4" aria-hidden="true" />
              Jadwalkan Konten
            </Link>
          </Button>
        </div>
      </div>

      {viewMode === "agenda" ? (
        filteredTargets.length === 0 ? (
          <StudioEmptyState
            title="Belum ada konten terjadwal di kalender"
            description="Buat posting baru dan tentukan jam tayang dalam WIB untuk mulai mengisi kalender konsistensi."
            actionLabel="Buat Posting Baru"
            actionTo="/see/studio/posting/baru"
          />
        ) : (
          <div className="space-y-2.5">
            {filteredTargets.map((t) => (
              <article
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Calendar className="size-4 text-primary" aria-hidden="true" />
                    <h3 className="truncate text-sm font-semibold text-foreground">{t.post_title}</h3>
                    <StudioStatusBadge label={PROMO_CHANNEL_LABELS[t.platform]} tone="neutral" />
                    <StudioStatusBadge
                      label={t.status}
                      tone={
                        t.status === "published"
                          ? "success"
                          : t.status === "failed"
                            ? "danger"
                            : t.status === "scheduled"
                              ? "primary"
                              : "neutral"
                      }
                    />
                  </div>
                  <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                    Jadwal: {formatWibDateTime(t.scheduled_for || t.published_at)}
                    {t.utm_content ? ` · utm_content=${t.utm_content}` : ""}
                  </p>
                </div>

                {t.status !== "published" && t.status !== "publishing" ? (
                  rescheduleId === t.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        type="datetime-local"
                        value={newDateTime}
                        onChange={(e) => setNewDateTime(e.target.value)}
                        className="h-8 w-48 text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs"
                        disabled={!newDateTime || rescheduleMut.isPending}
                        onClick={() =>
                          rescheduleMut.mutate({
                            targetId: t.id,
                            scheduledForIso: new Date(newDateTime).toISOString(),
                          })
                        }
                      >
                        Simpan
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 text-xs"
                        onClick={() => setRescheduleId(null)}
                      >
                        Batal
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={() => {
                        setRescheduleId(t.id);
                        setNewDateTime(
                          t.scheduled_for
                            ? new Date(t.scheduled_for).toISOString().slice(0, 16)
                            : new Date(Date.now() + 86400000).toISOString().slice(0, 16),
                        );
                      }}
                    >
                      Pindah Jadwal
                    </Button>
                  )
                ) : null}
              </article>
            ))}
          </div>
        )
      ) : viewMode === "grid_ig" ? (
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Pratinjau Grid Feed Instagram (3 x 3)
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Periksa keseimbangan visual dan konsistensi pesan sebelum jadwal terbit.
          </p>
          <div className="mx-auto mt-4 grid max-w-md grid-cols-3 gap-1.5">
            {Array.from({ length: 9 }, (_, i) => {
              const post = filteredTargets[i];
              return (
                <div
                  key={i}
                  className="flex aspect-[4/5] flex-col justify-between rounded-md border border-border bg-background p-2.5 text-[11px]"
                >
                  {post ? (
                    <>
                      <span className="truncate font-semibold text-primary">
                        {PROMO_CHANNEL_LABELS[post.platform]}
                      </span>
                      <p className="line-clamp-3 font-medium leading-snug text-foreground">
                        {post.post_title}
                      </p>
                      <span className="text-[10px] text-muted-foreground">{post.status}</span>
                    </>
                  ) : (
                    <span className="m-auto text-muted-foreground/60">Slot kosong</span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold text-foreground">
              Slot Posting Berulang per Kanal (WIB)
            </h2>
            <ul className="mt-3 divide-y divide-border text-sm">
              {res.recurringSlots.map((s, idx) => (
                <li key={idx} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="font-medium text-foreground">
                      {s.day} · {s.time} WIB
                    </p>
                    <p className="text-xs text-muted-foreground">Pilar: {s.pillar}</p>
                  </div>
                  <StudioStatusBadge
                    label={PROMO_CHANNEL_LABELS[s.channel as PromoChannel] ?? s.channel}
                    tone="primary"
                  />
                </li>
              ))}
            </ul>
          </section>
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold text-foreground">
              Momen Promo Mendekat
            </h2>
            {res.moments.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                Belum ada momen dimuat. Buka halaman{" "}
                <Link to={"/see/studio/momen" as never} className="font-semibold text-primary hover:underline">
                  Kalender Momen
                </Link>
                .
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-border text-sm">
                {res.moments.slice(0, 6).map((m) => (
                  <li key={m.id} className="flex items-center justify-between py-2.5">
                    <span className="font-medium text-foreground">{m.title}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">{m.start_date}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
