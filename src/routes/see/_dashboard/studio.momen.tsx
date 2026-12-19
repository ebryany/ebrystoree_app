import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, Lightbulb, Plus, Trash2 } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioEmptyState,
  StudioSchemaBanner,
  StudioStatStrip,
  StudioStatusBadge,
} from "@/components/studio/studio-ui";
import { createPromoIdea } from "@/lib/promo-studio.functions";
import {
  createPromoMoment,
  deletePromoMoment,
  listPromoMoments,
} from "@/lib/promo-production.functions";
import {
  PROMO_MOMENT_CATEGORY_LABELS,
  PROMO_PILLAR_LABELS,
  type PromoMomentCategory,
  type PromoPillar,
} from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/momen")({
  component: StudioMomentsPage,
});

function StudioMomentsPage() {
  const qc = useQueryClient();
  const fetchMoments = useServerFn(listPromoMoments);
  const addMoment = useServerFn(createPromoMoment);
  const removeMoment = useServerFn(deletePromoMoment);
  const addIdea = useServerFn(createPromoIdea);

  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<PromoMomentCategory>("belanja");
  const [startDate, setStartDate] = useState("2027-01-25");
  const [prepDays, setPrepDays] = useState(14);
  const [pillar, setPillar] = useState<PromoPillar>("promo");
  const [angleNote, setAngleNote] = useState("");

  const momentsQ = useQuery({
    queryKey: ["promo-moments"],
    queryFn: () => fetchMoments({}),
  });

  const createMut = useMutation({
    mutationFn: () =>
      addMoment({
        data: {
          title,
          category,
          start_date: startDate,
          prep_days_before: prepDays,
          suggested_pillar: pillar,
          angle_note: angleNote || undefined,
          is_recurring: true,
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success("Momen ditambahkan ke Kalender Momen.");
      setTitle("");
      setAngleNote("");
      void qc.invalidateQueries({ queryKey: ["promo-moments"] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => removeMoment({ data: { id } }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Momen dihapus.");
        void qc.invalidateQueries({ queryKey: ["promo-moments"] });
      }
    },
  });

  const promoteToIdeaMut = useMutation({
    mutationFn: (m: { title: string; start_date: string; suggested_pillar: PromoPillar; angle_note: string | null }) =>
      addIdea({
        data: {
          title: `Konten momen ${m.title}`,
          hook: `Siap sambut ${m.title}? Ini solusi cepat yang bisa kamu pakai sekarang.`,
          angle_summary: m.angle_note || `Rencana konten menyambut momen ${m.title} (${m.start_date}).`,
          pillar: m.suggested_pillar,
          target_format: "reels",
          impact_score: 5,
          effort_score: 2,
          source_citation: `Kalender Momen: ${m.title} (${m.start_date})`,
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else toast.success("Berhasil dikirim ke Bank Ide.");
    },
  });

  if (momentsQ.isPending) return <AdminLoading label="Memuat Kalender Momen..." />;
  const res = momentsQ.data;
  if (!res || res.forbidden) return null;

  const items = res.items;
  const filtered =
    categoryFilter === "all" ? items : items.filter((m) => m.category === categoryFilter);
  const todayMs = Date.now();

  return (
    <div className="space-y-6">
      <StudioSchemaBanner schemaReady={res.schemaReady} />

      <StudioStatStrip
        items={[
          { label: "Total momen terjadwal", value: items.length },
          {
            label: "Promo belanja",
            value: items.filter((m) => m.category === "belanja").length,
            tone: "primary",
          },
          {
            label: "Kalender akademik",
            value: items.filter((m) => m.category === "akademik").length,
          },
          {
            label: "Hari besar nasional",
            value: items.filter((m) => m.category === "nasional").length,
          },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Form Tambah Momen */}
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-base font-semibold text-foreground">Tambah Momen Baru</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Catat tanggal penting promo, kampus, atau peluncuran fitur baru.
          </p>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              createMut.mutate();
            }}
          >
            <div>
              <label className="text-xs font-medium text-foreground">Nama momen</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Promo Gajian Maret"
                required
                className="mt-1"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-medium text-foreground">Kategori</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as PromoMomentCategory)}
                  className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2.5 text-sm"
                >
                  {Object.entries(PROMO_MOMENT_CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-foreground">Pilar saran</label>
                <select
                  value={pillar}
                  onChange={(e) => setPillar(e.target.value as PromoPillar)}
                  className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2.5 text-sm"
                >
                  {Object.entries(PROMO_PILLAR_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-medium text-foreground">Tanggal mulai</label>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-foreground">Siapkan H- (hari)</label>
                <Input
                  type="number"
                  min={1}
                  max={90}
                  value={prepDays}
                  onChange={(e) => setPrepDays(Number(e.target.value))}
                  className="mt-1"
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Sudut konten</label>
              <Textarea
                value={angleNote}
                onChange={(e) => setAngleNote(e.target.value)}
                rows={3}
                placeholder="Produk yang didorong, promo voucher, dan pesan utama."
                className="mt-1"
              />
            </div>
            <Button type="submit" disabled={createMut.isPending} className="w-full">
              <Plus className="mr-1.5 size-4" aria-hidden="true" />
              {createMut.isPending ? "Menyimpan..." : "Simpan Momen"}
            </Button>
          </form>
        </section>

        {/* Daftar Kalender Momen */}
        <section className="space-y-4 lg:col-span-2">
          <div className="flex flex-wrap items-center gap-2">
            {(["all", "belanja", "akademik", "nasional", "musiman", "internal"] as const).map((cat) => (
              <Button
                key={cat}
                type="button"
                size="sm"
                variant={categoryFilter === cat ? "default" : "outline"}
                onClick={() => setCategoryFilter(cat)}
              >
                {cat === "all" ? "Semua" : PROMO_MOMENT_CATEGORY_LABELS[cat]}
              </Button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <StudioEmptyState
              title="Belum ada momen pada filter ini"
              description="Tambahkan agenda promo atau terapkan migrasi P2/P3 untuk memuat 12 momen Indonesia & akademik bawaan."
            />
          ) : (
            <div className="space-y-3">
              {filtered.map((m) => {
                const daysLeft = Math.ceil((new Date(m.start_date).getTime() - todayMs) / (1000 * 60 * 60 * 24));
                const inPrepWindow = daysLeft >= 0 && daysLeft <= m.prep_days_before;
                return (
                  <article
                    key={m.id}
                    className="rounded-xl border border-border bg-card p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <CalendarClock className="size-4 text-primary" aria-hidden="true" />
                          <h3 className="font-display text-sm font-semibold text-foreground">{m.title}</h3>
                          <StudioStatusBadge
                            label={PROMO_MOMENT_CATEGORY_LABELS[m.category]}
                            tone={m.category === "akademik" ? "primary" : "neutral"}
                          />
                          {inPrepWindow ? (
                            <StudioStatusBadge label={`Siapkan sekarang (H-${daysLeft})`} tone="warning" />
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                          Tanggal: {m.start_date}
                          {m.end_date ? ` s.d. ${m.end_date}` : ""} · Persiapan H-{m.prep_days_before} · Pilar:{" "}
                          {PROMO_PILLAR_LABELS[m.suggested_pillar]}
                        </p>
                        {m.angle_note ? (
                          <p className="mt-2 text-xs leading-relaxed text-foreground/90">{m.angle_note}</p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={promoteToIdeaMut.isPending}
                          onClick={() => promoteToIdeaMut.mutate(m)}
                        >
                          <Lightbulb className="mr-1.5 size-3.5" aria-hidden="true" />
                          Jadikan Ide
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Hapus ${m.title}`}
                          onClick={() => deleteMut.mutate(m.id)}
                        >
                          <Trash2 className="size-4 text-muted-foreground" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
