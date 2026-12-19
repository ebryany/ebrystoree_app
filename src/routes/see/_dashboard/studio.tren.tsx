import { useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, Lightbulb, Loader2, Plus } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminError, useCan } from "@/components/admin/admin-ui";
import {
  EmptyWell,
  LoadingPanels,
  Reveal,
  SectionCard,
  StatusPill,
} from "@/components/growth/primitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  createPromoTrend,
  listPromoTrends,
  updatePromoTrendStatus,
} from "@/lib/promo-studio.functions";
import { safeExternalHref } from "@/lib/utils";
import {
  PROMO_TREND_LIFECYCLE_LABELS,
  PROMO_TREND_PLATFORM_LABELS,
  type PromoTrendLifecycle,
  type PromoTrendPlatform,
} from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/tren")({
  component: PromoTrendsPage,
});

function PromoTrendsPage() {
  const queryClient = useQueryClient();
  const canCreate = useCan("promo.create");
  const fetchTrends = useServerFn(listPromoTrends);
  const createFn = useServerFn(createPromoTrend);
  const statusFn = useServerFn(updatePromoTrendStatus);

  const [title, setTitle] = useState("");
  const [platform, setPlatform] = useState<PromoTrendPlatform>("tiktok");
  const [sourceUrl, setSourceUrl] = useState("");
  const [formatKind, setFormatKind] = useState("kinetic_typography");
  const [hookNote, setHookNote] = useState("");
  const [audioNote, setAudioNote] = useState("");
  const [relevance, setRelevance] = useState(80);
  const [riskNote, setRiskNote] = useState("");

  const { data, isPending, error } = useQuery({
    queryKey: ["promo-trends"],
    queryFn: () => fetchTrends({}),
    staleTime: 20_000,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createFn({
        data: {
          title: title.trim(),
          platform,
          source_url: sourceUrl.trim(),
          format_kind: formatKind,
          hook_note: hookNote.trim() || undefined,
          audio_note: audioNote.trim() || undefined,
          relevance_score: Number(relevance) || 75,
          risk_note: riskNote.trim() || undefined,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Tren dicatat dan lolos validasi tautan HTTPS.");
      setTitle("");
      setSourceUrl("");
      setHookNote("");
      setAudioNote("");
      setRiskNote("");
      void queryClient.invalidateQueries({ queryKey: ["promo-trends"] });
      void queryClient.invalidateQueries({ queryKey: ["promo-studio-summary"] });
    },
    onError: () => toast.error("Pastikan judul dan URL HTTPS dari platform resmi sudah benar."),
  });

  const statusMutation = useMutation({
    mutationFn: (payload: { id: string; lifecycle_status: PromoTrendLifecycle }) =>
      statusFn({ data: payload }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ["promo-trends"] });
    },
  });

  if (isPending) return <LoadingPanels cards={2} />;
  if (error || !data || data.forbidden) {
    return <AdminError message="Radar Tren tidak dapat dimuat." />;
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canCreate) return;
    createMutation.mutate();
  }

  return (
    <Reveal>
      <div className="space-y-6">
        {!data.schemaReady ? (
          <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-warning-foreground dark:text-warning">
            Tabel `promo_trends` belum dimigrasi. Jalankan `20261205010000_promo_studio_foundation.sql`.
          </div>
        ) : null}

        {canCreate ? (
          <SectionCard
            title="Catat referensi tren baru"
            description="Masukkan tautan referensi dari TikTok, Instagram, YouTube, Threads, Facebook, atau Ebrystore beserta catatan hook dan durasi."
          >
            <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="tr-title">Judul tren / pola konten</Label>
                <Input
                  id="tr-title"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Kinetic typography hitung mundur 15 detik + suara klik UI"
                  className="min-h-11 text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tr-platform">Platform sumber</Label>
                <Select value={platform} onValueChange={(v) => setPlatform(v as PromoTrendPlatform)}>
                  <SelectTrigger id="tr-platform" className="min-h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(PROMO_TREND_PLATFORM_LABELS).map(([k, v]) => (
                      <SelectItem key={k} value={k}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tr-format">Format animasi</Label>
                <Select value={formatKind} onValueChange={setFormatKind}>
                  <SelectTrigger id="tr-format" className="min-h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="kinetic_typography">Kinetic Typography</SelectItem>
                    <SelectItem value="mockup_25d">Mockup 2.5D</SelectItem>
                    <SelectItem value="before_after">Before-After</SelectItem>
                    <SelectItem value="testimonial">Testimoni Bergerak</SelectItem>
                    <SelectItem value="mixed_media">Mixed Media Bertekstur</SelectItem>
                    <SelectItem value="pov_meme">POV / Meme CML</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="tr-url">URL contoh (HTTPS resmi)</Label>
                <Input
                  id="tr-url"
                  type="url"
                  required
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://www.tiktok.com/@akun/video/..."
                  className="min-h-11 text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tr-hook">Catatan hook (0 sampai 3 detik)</Label>
                <Input
                  id="tr-hook"
                  value={hookNote}
                  onChange={(e) => setHookNote(e.target.value)}
                  placeholder="Teks besar langsung di detik pertama"
                  className="min-h-11 text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tr-score">Skor relevansi (0 sampai 100)</Label>
                <Input
                  id="tr-score"
                  type="number"
                  min={0}
                  max={100}
                  value={relevance}
                  onChange={(e) => setRelevance(Number(e.target.value) || 0)}
                  className="min-h-11 tabular-nums text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="tr-audio">Catatan audio / ID CML</Label>
                <Input
                  id="tr-audio"
                  value={audioNote}
                  onChange={(e) => setAudioNote(e.target.value)}
                  placeholder="Nama track Commercial Music Library atau SFX"
                  className="min-h-11 text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tr-risk">Catatan risiko / hak cipta</Label>
                <Input
                  id="tr-risk"
                  value={riskNote}
                  onChange={(e) => setRiskNote(e.target.value)}
                  placeholder="Pastikan audio berasal dari CML"
                  className="min-h-11 text-base sm:text-sm"
                />
              </div>

              <div className="flex items-end">
                <Button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="min-h-11 w-full gap-1.5 font-semibold"
                >
                  {createMutation.isPending ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Plus className="size-4" aria-hidden="true" />
                  )}
                  Simpan tren
                </Button>
              </div>
            </form>
          </SectionCard>
        ) : null}

        <SectionCard
          title={`Daftar tren dipantau (${data.items.length})`}
          description="Pantau siklus tren dan ubah tren yang relevan menjadi ide konten di Bank Ide."
        >
          {data.items.length === 0 ? (
            <EmptyWell>
              Belum ada tren dicatat. Simpan contoh video animasi pendek yang relevan agar tim
              mudah mengadaptasinya ke produk Ebrystore.
            </EmptyWell>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="pb-2.5 pr-4 font-semibold">Tren &amp; hook</th>
                    <th className="pb-2.5 pr-4 font-semibold">Platform</th>
                    <th className="pb-2.5 pr-4 font-semibold">Relevansi</th>
                    <th className="pb-2.5 pr-4 font-semibold">Siklus</th>
                    <th className="pb-2.5 text-right font-semibold">Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {data.items.map((item) => (
                    <tr key={item.id}>
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-foreground">{item.title}</p>
                        {item.hook_note ? (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Hook: {item.hook_note}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3 pr-4">
                        <StatusPill tone="neutral">
                          {PROMO_TREND_PLATFORM_LABELS[item.platform]}
                        </StatusPill>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs font-semibold tabular-nums">
                        {item.relevance_score}/100
                      </td>
                      <td className="py-3 pr-4">
                        {canCreate ? (
                          <Select
                            value={item.lifecycle_status}
                            onValueChange={(v) =>
                              statusMutation.mutate({
                                id: item.id,
                                lifecycle_status: v as PromoTrendLifecycle,
                              })
                            }
                          >
                            <SelectTrigger className="h-9 w-36 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {Object.entries(PROMO_TREND_LIFECYCLE_LABELS).map(([k, v]) => (
                                <SelectItem key={k} value={k}>
                                  {v}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <StatusPill tone="accent">
                            {PROMO_TREND_LIFECYCLE_LABELS[item.lifecycle_status]}
                          </StatusPill>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button asChild variant="outline" size="sm" className="min-h-9 gap-1">
                            <Link to="/see/studio/ide">
                              <Lightbulb className="size-3.5" aria-hidden="true" />
                              Jadikan ide
                            </Link>
                          </Button>
                          {safeExternalHref(item.source_url) ? (
                            <Button asChild variant="ghost" size="icon" className="min-h-9 min-w-9">
                              <a
                                href={safeExternalHref(item.source_url)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Buka referensi ${item.title}`}
                              >
                                <ExternalLink className="size-4" aria-hidden="true" />
                              </a>
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      </div>
    </Reveal>
  );
}
