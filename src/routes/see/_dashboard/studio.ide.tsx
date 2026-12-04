import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Loader2, Plus, ShieldAlert, Wand2 } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import {
  createPromoIdea,
  generatePromoIdeaDraftsFromProduct,
  listPromoIdeas,
  updatePromoIdeaStatus,
} from "@/lib/promo-studio.functions";
import {
  PROMO_FORMAT_LABELS,
  PROMO_IDEA_STATUS_LABELS,
  PROMO_PILLAR_LABELS,
  detectProhibitedPromoClaims,
  type PromoIdeaStatus,
  type PromoPillar,
  type PromoTargetFormat,
} from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/ide")({
  component: PromoIdeaBankPage,
});

function PromoIdeaBankPage() {
  const queryClient = useQueryClient();
  const canCreate = useCan("promo.create");
  const canApprove = useCan("promo.approve");

  const fetchIdeas = useServerFn(listPromoIdeas);
  const createFn = useServerFn(createPromoIdea);
  const generateFn = useServerFn(generatePromoIdeaDraftsFromProduct);
  const statusFn = useServerFn(updatePromoIdeaStatus);

  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [genFormat, setGenFormat] = useState<PromoTargetFormat>("reels");
  const [draftSuggestions, setDraftSuggestions] = useState<
    Array<{
      title: string;
      hook: string;
      angle_summary: string;
      pillar: PromoPillar;
      target_format: PromoTargetFormat;
      impact_score: number;
      effort_score: number;
      source_citation: string;
    }>
  >([]);

  // Form ide manual / hasil draf yang diedit
  const [title, setTitle] = useState("");
  const [hook, setHook] = useState("");
  const [angleSummary, setAngleSummary] = useState("");
  const [pillar, setPillar] = useState<PromoPillar>("demo");
  const [targetFormat, setTargetFormat] = useState<PromoTargetFormat>("reels");
  const [impactScore, setImpactScore] = useState(4);
  const [effortScore, setEffortScore] = useState(2);
  const [sourceCitation, setSourceCitation] = useState("Riset tim promosi Ebrystore");

  const { data, isPending, error } = useQuery({
    queryKey: ["promo-ideas"],
    queryFn: () => fetchIdeas({}),
    staleTime: 20_000,
  });

  const generateMutation = useMutation({
    mutationFn: () =>
      generateFn({ data: { productId: selectedProductId, targetFormat: genFormat } }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setDraftSuggestions(res.drafts);
      toast.success("3 draf ide berbasis katalog nyata siap ditinjau dan diedit.");
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createFn({
        data: {
          title: title.trim(),
          hook: hook.trim(),
          angle_summary: angleSummary.trim() || undefined,
          pillar,
          target_format: targetFormat,
          impact_score: Number(impactScore) || 3,
          effort_score: Number(effortScore) || 2,
          product_id: selectedProductId || null,
          source_citation: sourceCitation.trim(),
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Ide disimpan ke Bank Ide.");
      setTitle("");
      setHook("");
      setAngleSummary("");
      void queryClient.invalidateQueries({ queryKey: ["promo-ideas"] });
      void queryClient.invalidateQueries({ queryKey: ["promo-studio-summary"] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (payload: { id: string; status: PromoIdeaStatus }) => statusFn({ data: payload }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Status ide diperbarui.");
      void queryClient.invalidateQueries({ queryKey: ["promo-ideas"] });
    },
  });

  if (isPending) return <LoadingPanels cards={2} />;
  if (error || !data || data.forbidden) {
    return <AdminError message="Bank Ide tidak dapat dimuat." />;
  }

  const claimHits = detectProhibitedPromoClaims(`${title}\n${hook}\n${angleSummary}`);

  function handleSaveIdea(e: FormEvent) {
    e.preventDefault();
    if (!canCreate || claimHits.length > 0) return;
    createMutation.mutate();
  }

  return (
    <Reveal>
      <div className="space-y-6">
        {!data.schemaReady ? (
          <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-warning-foreground dark:text-warning">
            Tabel `promo_ideas` belum dimigrasi. Generator draf dari katalog tetap bisa dicoba,
            tetapi penyimpanan ke DB memerlukan `20261205010000_promo_studio_foundation.sql`.
          </div>
        ) : null}

        {canCreate ? (
          <SectionCard
            title="Buat draf ide dari katalog produk nyata"
            description="Mengambil data harga, jumlah terjual, dan ulasan anonim bebas PII (OWASP LLM02/LLM09). Semua hasil tampil sebagai draf yang wajib diedit manusia."
          >
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px_auto]">
              <div className="space-y-1.5">
                <Label htmlFor="idea-product">Pilih produk aktif Ebrystore</Label>
                <Select value={selectedProductId} onValueChange={setSelectedProductId}>
                  <SelectTrigger id="idea-product" className="min-h-11">
                    <SelectValue placeholder="Pilih produk dari katalog..." />
                  </SelectTrigger>
                  <SelectContent>
                    {data.products.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} ({p.sold_count} terjual)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="idea-gen-fmt">Format target</Label>
                <Select
                  value={genFormat}
                  onValueChange={(v) => setGenFormat(v as PromoTargetFormat)}
                >
                  <SelectTrigger id="idea-gen-fmt" className="min-h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(PROMO_FORMAT_LABELS).map(([k, v]) => (
                      <SelectItem key={k} value={k}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-end">
                <Button
                  type="button"
                  disabled={!selectedProductId || generateMutation.isPending}
                  onClick={() => generateMutation.mutate()}
                  className="min-h-11 w-full gap-1.5 font-semibold sm:w-auto"
                >
                  {generateMutation.isPending ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Wand2 className="size-4" aria-hidden="true" />
                  )}
                  Buat 3 draf ide
                </Button>
              </div>
            </div>

            {draftSuggestions.length > 0 ? (
              <div className="mt-4 grid gap-3 lg:grid-cols-3">
                {draftSuggestions.map((draft, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col rounded-xl border border-border bg-surface/50 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <StatusPill tone="accent">{PROMO_PILLAR_LABELS[draft.pillar]}</StatusPill>
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        Dampak {draft.impact_score}/5 · Usaha {draft.effort_score}/5
                      </span>
                    </div>
                    <h3 className="mt-2 text-sm font-semibold text-foreground">{draft.title}</h3>
                    <p className="mt-1 text-xs text-foreground/90">Hook: {draft.hook}</p>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                      {draft.source_citation}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-3 min-h-9 w-full gap-1"
                      onClick={() => {
                        setTitle(draft.title);
                        setHook(draft.hook);
                        setAngleSummary(draft.angle_summary);
                        setPillar(draft.pillar);
                        setTargetFormat(draft.target_format);
                        setImpactScore(draft.impact_score);
                        setEffortScore(draft.effort_score);
                        setSourceCitation(draft.source_citation);
                        toast.info("Draf dimuat ke editor di bawah untuk ditinjau sebelum disimpan.");
                      }}
                    >
                      <Check className="size-3.5" aria-hidden="true" />
                      Pakai &amp; edit draf ini
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
          </SectionCard>
        ) : null}

        {canCreate ? (
          <SectionCard
            title="Editor ide & pemeriksa kepatuhan"
            description="Setiap ide menyimpan sitasi sumber data dan diperiksa ulang di server terhadap daftar klaim terlarang jasa akademik."
          >
            <form onSubmit={handleSaveIdea} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="id-title">Judul ide</Label>
                <Input
                  id="id-title"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Demo 20 detik Template CV ATS + cara checkout Saldo"
                  className="min-h-11 text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="id-pillar">Pilar konten</Label>
                <Select value={pillar} onValueChange={(v) => setPillar(v as PromoPillar)}>
                  <SelectTrigger id="id-pillar" className="min-h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(PROMO_PILLAR_LABELS).map(([k, v]) => (
                      <SelectItem key={k} value={k}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="id-format">Format target</Label>
                <Select
                  value={targetFormat}
                  onValueChange={(v) => setTargetFormat(v as PromoTargetFormat)}
                >
                  <SelectTrigger id="id-format" className="min-h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(PROMO_FORMAT_LABELS).map(([k, v]) => (
                      <SelectItem key={k} value={k}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="id-hook">Hook detik 0 sampai 2</Label>
                <Input
                  id="id-hook"
                  required
                  value={hook}
                  onChange={(e) => setHook(e.target.value)}
                  placeholder="Kalimat pembuka singkat yang menghentikan scroll"
                  className="min-h-11 text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="id-impact">Dampak (1 sampai 5)</Label>
                <Input
                  id="id-impact"
                  type="number"
                  min={1}
                  max={5}
                  value={impactScore}
                  onChange={(e) => setImpactScore(Number(e.target.value) || 3)}
                  className="min-h-11 tabular-nums text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="id-effort">Usaha produksi (1 sampai 5)</Label>
                <Input
                  id="id-effort"
                  type="number"
                  min={1}
                  max={5}
                  value={effortScore}
                  onChange={(e) => setEffortScore(Number(e.target.value) || 2)}
                  className="min-h-11 tabular-nums text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="id-angle">Ringkasan alur &amp; catatan scene</Label>
                <Textarea
                  id="id-angle"
                  rows={2}
                  value={angleSummary}
                  onChange={(e) => setAngleSummary(e.target.value)}
                  placeholder="Poin isi, variabel {harga}, dan CTA ke produk"
                  className="text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="id-source">Sitasi sumber data (wajib)</Label>
                <Input
                  id="id-source"
                  required
                  value={sourceCitation}
                  onChange={(e) => setSourceCitation(e.target.value)}
                  className="min-h-11 text-base sm:text-sm"
                />
              </div>

              {claimHits.length > 0 ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive sm:col-span-2 lg:col-span-4"
                >
                  <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
                  <span>
                    Klaim terlarang terdeteksi: <strong>{claimHits.join(", ")}</strong>. Ubah ke
                    bahasa bimbingan, formatting, atau review sebelum menyimpan.
                  </span>
                </div>
              ) : null}

              <div className="sm:col-span-2 lg:col-span-4">
                <Button
                  type="submit"
                  disabled={createMutation.isPending || claimHits.length > 0}
                  className="min-h-11 gap-1.5 font-semibold"
                >
                  {createMutation.isPending ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Plus className="size-4" aria-hidden="true" />
                  )}
                  Simpan ke Bank Ide
                </Button>
              </div>
            </form>
          </SectionCard>
        ) : null}

        <SectionCard
          title={`Antrean Bank Ide (${data.items.length})`}
          description="Status disetujui memerlukan izin promo.approve terpisah (Separation of Duties OWASP A01:2025)."
        >
          {data.items.length === 0 ? (
            <EmptyWell>
              Bank Ide masih kosong. Pilih produk aktif di atas untuk menghasilkan 3 draf ide
              berbasis katalog nyata.
            </EmptyWell>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="pb-2.5 pr-4 font-semibold">Judul, hook &amp; sumber</th>
                    <th className="pb-2.5 pr-4 font-semibold">Pilar &amp; format</th>
                    <th className="pb-2.5 pr-4 font-semibold">Prioritas</th>
                    <th className="pb-2.5 text-right font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {data.items.map((item) => (
                    <tr key={item.id}>
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-foreground">{item.title}</p>
                        <p className="mt-0.5 text-xs text-foreground/85">{item.hook}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {item.source_citation}
                        </p>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap gap-1.5">
                          <StatusPill tone="accent">{PROMO_PILLAR_LABELS[item.pillar]}</StatusPill>
                          <StatusPill tone="neutral">
                            {PROMO_FORMAT_LABELS[item.target_format]}
                          </StatusPill>
                        </div>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs tabular-nums text-muted-foreground">
                        D {item.impact_score}/5 · U {item.effort_score}/5
                      </td>
                      <td className="py-3 text-right">
                        {canCreate ? (
                          <Select
                            value={item.status}
                            onValueChange={(v) =>
                              statusMutation.mutate({
                                id: item.id,
                                status: v as PromoIdeaStatus,
                              })
                            }
                          >
                            <SelectTrigger className="ml-auto h-9 w-36 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {Object.entries(PROMO_IDEA_STATUS_LABELS).map(([k, v]) => (
                                <SelectItem
                                  key={k}
                                  value={k}
                                  disabled={k === "disetujui" && !canApprove}
                                >
                                  {v}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <StatusPill tone={item.status === "disetujui" ? "success" : "neutral"}>
                            {PROMO_IDEA_STATUS_LABELS[item.status]}
                          </StatusPill>
                        )}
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
