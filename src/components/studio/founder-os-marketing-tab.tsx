import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Play,
  Send,
  ShieldAlert,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { StudioEmptyState, StudioStatusBadge } from "@/components/studio/studio-ui";
import {
  approveAndPublishMarketingRun,
  runMarketingSkillsPipeline,
} from "@/lib/promo-founder-os.functions";
import {
  FOUNDER_PLAYBOOKS,
  MARKETING_CHANNEL_LABELS,
  type FounderPlaybookId,
  type MarketingPublishChannel,
} from "@/lib/studio-composio.shared";
import { cn, safeExternalHref } from "@/lib/utils";

const ALL_CHANNELS: MarketingPublishChannel[] = [
  "teras",
  "whatsapp_founder",
  "instagram",
  "linkedin",
  "twitter",
  "google_drive",
];

type Props = {
  runs: Array<Record<string, any>>;
  products: Array<{ id: string; name: string; price: number; sold_count: number }>;
  defaultFounderWaPhone?: string;
};

export function FounderOsMarketingTab({ runs, products, defaultFounderWaPhone = "" }: Props) {
  const qc = useQueryClient();
  const runPipelineFn = useServerFn(runMarketingSkillsPipeline);
  const approvePublishFn = useServerFn(approveAndPublishMarketingRun);

  const [playbook, setPlaybook] = useState<FounderPlaybookId>("build_in_public");
  const [brief, setBrief] = useState("");
  const [productId, setProductId] = useState<string>("");
  const [visualMode, setVisualMode] = useState<"precision" | "hybrid" | "text_only">("hybrid");
  const [visualFormat, setVisualFormat] = useState<"story_9_16" | "feed_4_5">("story_9_16");
  const [channels, setChannels] = useState<MarketingPublishChannel[]>([
    "instagram",
    "teras",
    "whatsapp_founder",
    "linkedin",
  ]);
  const [founderWa, setFounderWa] = useState(defaultFounderWaPhone);
  const [activeCopyKey, setActiveCopyKey] = useState<Record<string, string>>({});

  const selectedPlaybookMeta =
    FOUNDER_PLAYBOOKS.find((p) => p.id === playbook) ?? FOUNDER_PLAYBOOKS[0];

  function selectPlaybook(id: FounderPlaybookId) {
    setPlaybook(id);
    const meta = FOUNDER_PLAYBOOKS.find((p) => p.id === id);
    if (meta) {
      setChannels([...meta.defaultChannels]);
      setVisualFormat(meta.defaultFormat);
    }
  }

  function toggleChannel(ch: MarketingPublishChannel) {
    setChannels((prev) =>
      prev.includes(ch) ? (prev.length > 1 ? prev.filter((c) => c !== ch) : prev) : [...prev, ch],
    );
  }

  const runMut = useMutation({
    mutationFn: () =>
      runPipelineFn({
        data: {
          playbook,
          brief,
          productId: productId || null,
          targetChannels: channels,
          visualMode,
          visualFormat,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("5-Skill Pipeline selesai. Tinjau hasil di antrean Approval di bawah.");
      setBrief("");
      void qc.invalidateQueries({ queryKey: ["founder-os-overview"] });
    },
    onError: () => toast.error("Gagal menjalankan pipeline marketing."),
  });

  const publishMut = useMutation({
    mutationFn: (vars: { runId: string; publishNow: boolean }) =>
      approvePublishFn({
        data: {
          runId: vars.runId,
          publishNow: vars.publishNow,
          founderWaPhone: founderWa.trim() || null,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const okCount = Object.values(res.results ?? {}).filter((r) => r.ok).length;
      const total = Object.keys(res.results ?? {}).length;
      if (total === 0) {
        toast.success("Kampanye disetujui dan siap dipublikasikan.");
      } else {
        toast.success(`Publikasi selesai: ${okCount}/${total} kanal berhasil.`);
      }
      void qc.invalidateQueries({ queryKey: ["founder-os-overview"] });
    },
    onError: () => toast.error("Gagal mempublikasikan kampanye."),
  });

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Teks berhasil disalin.");
    } catch {
      toast.error("Gagal menyalin teks.");
    }
  }

  return (
    <div className="space-y-6">
      {/* 1. Runner 5-Skill Playbook */}
      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-foreground">
              1-Click Marketing Skills Pipeline
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Pilih Playbook Founder, masukkan 1-2 kalimat brief, lalu biarkan 5 Skill menyusun copy lintas kanal, banner Light Studio, dan cek QA sebelum Anda setujui.
            </p>
          </div>
          <StudioStatusBadge label="Human-in-the-Loop Approval" tone="primary" />
        </div>

        {/* 5 Preset Playbook */}
        <div className="mt-4 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-5">
          {FOUNDER_PLAYBOOKS.map((item) => {
            const active = item.id === playbook;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectPlaybook(item.id)}
                className={cn(
                  "rounded-xl border p-3 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-primary bg-primary/5 text-foreground"
                    : "border-border bg-background text-foreground hover:bg-muted/50",
                )}
              >
                <p className="text-xs font-semibold">{item.label}</p>
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                  {item.tagline}
                </p>
              </button>
            );
          })}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (brief.trim().length < 8) {
              toast.error("Tulis brief minimal 8 karakter.");
              return;
            }
            runMut.mutate();
          }}
          className="mt-5 grid gap-4 lg:grid-cols-3"
        >
          <div className="space-y-3 lg:col-span-2">
            <div>
              <label htmlFor="marketing-brief" className="block text-xs font-medium text-foreground">
                Brief Kampanye Founder
              </label>
              <p id="marketing-brief-hint" className="mt-0.5 text-[11px] text-muted-foreground">
                Fokus pada fakta produk, progres rilis, atau penawaran nyata (Zero-PII).
              </p>
              <Textarea
                id="marketing-brief"
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                rows={4}
                required
                minLength={8}
                aria-describedby="marketing-brief-hint"
                placeholder={selectedPlaybookMeta.briefPlaceholder}
                className="mt-1.5"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="marketing-product" className="block text-xs font-medium text-foreground">
                  Tautkan Produk DB (Opsional)
                </label>
                <select
                  id="marketing-product"
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Otomatis / Umum</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Rp{p.price.toLocaleString("id-ID")})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="marketing-visual-mode" className="block text-xs font-medium text-foreground">
                  Mode Visual Banner
                </label>
                <select
                  id="marketing-visual-mode"
                  value={visualMode}
                  onChange={(e) => setVisualMode(e.target.value as "precision" | "hybrid" | "text_only")}
                  className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="hybrid">AI Banner Studio (9Router Image + Brand Lock)</option>
                  <option value="precision">Light Studio Presisi (Sharp, instan, 0 typo)</option>
                  <option value="text_only">Teks Saja (Tanpa Banner)</option>
                </select>
              </div>

              <div>
                <label htmlFor="marketing-visual-format" className="block text-xs font-medium text-foreground">
                  Format Rasio
                </label>
                <select
                  id="marketing-visual-format"
                  value={visualFormat}
                  onChange={(e) => setVisualFormat(e.target.value as "story_9_16" | "feed_4_5")}
                  className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="story_9_16">Story 9:16 (WA / IG Story)</option>
                  <option value="feed_4_5">Feed 4:5 (IG / LinkedIn)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Target Channels + WA Founder */}
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-muted/25 p-4">
            <div>
              <p className="text-xs font-semibold text-foreground">Kanal Distribusi Tujuan</p>
              <div className="mt-2.5 space-y-2">
                {ALL_CHANNELS.map((ch) => (
                  <label key={ch} className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={channels.includes(ch)}
                      onChange={() => toggleChannel(ch)}
                      className="size-4 rounded border-border accent-primary"
                    />
                    <span>{MARKETING_CHANNEL_LABELS[ch]}</span>
                  </label>
                ))}
              </div>

              <div className="mt-4">
                <label htmlFor="founder-wa-forward" className="block text-xs font-medium text-foreground">
                  Nomor WA Founder (untuk forward Story)
                </label>
                <p className="mt-0.5 text-[11px] text-muted-foreground">Format: 62812xxxxxxx</p>
                <Input
                  id="founder-wa-forward"
                  value={founderWa}
                  onChange={(e) => setFounderWa(e.target.value)}
                  placeholder="6281234567890"
                  className="mt-1 h-9 text-xs"
                />
              </div>
            </div>

            <Button type="submit" disabled={runMut.isPending} className="w-full gap-2">
              <Play className="size-4" aria-hidden="true" />
              {runMut.isPending ? "Menjalankan 5 Skill..." : "Jalankan 5-Skill Pipeline"}
            </Button>
          </div>
        </form>
      </section>

      {/* 2. Antrean Approval & Riwayat Pipeline */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-foreground">
            Antrean Approval & Hasil Pipeline ({runs.length})
          </h2>
        </div>

        {runs.length === 0 ? (
          <StudioEmptyState
            title="Belum ada eksekusi Skills Pipeline"
            description="Jalankan salah satu Playbook Founder di atas untuk menghasilkan banner Light Studio dan copy 5 kanal secara otomatis."
          />
        ) : (
          <div className="space-y-4">
            {runs.map((run) => {
              const copies = (run.channel_copies_json ?? {}) as Record<string, string>;
              const qa = (run.qa_report_json ?? {}) as { passed?: boolean; prohibitedClaims?: string[] };
              const trace = Array.isArray(run.skill_trace_json) ? run.skill_trace_json : [];
              const results = (run.publish_results_json ?? {}) as Record<string, { ok: boolean; detail: string }>;
              const selectedTab = activeCopyKey[run.id] ?? "story_wa";
              const safeBanner = safeExternalHref(run.banner_public_url);

              return (
                <article key={run.id} className="rounded-xl border border-border bg-card p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-sm font-semibold text-foreground">{run.title}</h3>
                        <StudioStatusBadge
                          label={run.status}
                          tone={
                            run.status === "published"
                              ? "success"
                              : run.status === "pending_approval"
                                ? "warning"
                                : run.status === "failed"
                                  ? "danger"
                                  : "primary"
                          }
                        />
                        <StudioStatusBadge
                          label={qa.passed === false ? "QA Perlu Cek" : "QA Lolos"}
                          tone={qa.passed === false ? "warning" : "success"}
                        />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Playbook: <span className="font-medium text-foreground">{run.playbook}</span> · Format:{" "}
                        {run.visual_format} · {new Date(run.created_at).toLocaleString("id-ID")}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {run.status === "pending_approval" || run.status === "approved" || run.status === "partial" || run.status === "failed" ? (
                        <Button
                          size="sm"
                          disabled={publishMut.isPending}
                          onClick={() => publishMut.mutate({ runId: run.id, publishNow: true })}
                          className="gap-1.5"
                        >
                          <Send className="size-3.5" aria-hidden="true" />
                          {run.status === "pending_approval" ? "Setujui & Terbitkan" : "Terbitkan Ulang"}
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-4 grid gap-5 lg:grid-cols-12">
                    {/* Pratinjau Banner Light Studio */}
                    <div className="lg:col-span-3">
                      {safeBanner ? (
                        <div className="overflow-hidden rounded-xl border border-border bg-muted/30">
                          <img
                            src={safeBanner}
                            alt={`Banner ${run.title}`}
                            loading="lazy"
                            className="aspect-[9/16] max-h-72 w-full object-contain bg-[#F4F4F1]"
                          />
                          <div className="flex items-center justify-between border-t border-border px-3 py-2 text-[11px]">
                            <span className="text-muted-foreground">Light Studio Sharp</span>
                            <a
                              href={safeBanner}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                              Buka <ExternalLink className="size-3" aria-hidden="true" />
                            </a>
                          </div>
                        </div>
                      ) : (
                        <div className="flex h-44 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 p-4 text-center text-xs text-muted-foreground">
                          <ImageIcon className="mb-1.5 size-5" aria-hidden="true" />
                          Mode teks saja / tanpa banner
                        </div>
                      )}
                    </div>

                    {/* Copy Multi-Kanal + Trace 5 Skill */}
                    <div className="space-y-3 lg:col-span-9">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[
                          ["story_wa", "Story WA"],
                          ["instagram", "Instagram"],
                          ["linkedin", "LinkedIn"],
                          ["twitter", "X / Twitter"],
                          ["teras", "Teras"],
                        ].map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setActiveCopyKey((p) => ({ ...p, [run.id]: key }))}
                            className={cn(
                              "rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                              selectedTab === key
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-border bg-background text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {label}
                          </button>
                        ))}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="ms-auto h-7 gap-1 px-2.5 text-xs"
                          onClick={() => void copyText(copies[selectedTab] ?? "")}
                        >
                          <Copy className="size-3" aria-hidden="true" /> Salin Copy
                        </Button>
                      </div>

                      <div className="rounded-lg border border-border bg-muted/20 p-3 text-xs whitespace-pre-wrap leading-relaxed text-foreground">
                        {copies[selectedTab] || "(Kosong)"}
                      </div>

                      {/* Jejak Eksekusi Skill */}
                      {trace.length > 0 ? (
                        <div className="grid gap-1.5 sm:grid-cols-2">
                          {trace.map((step: { skill: string; status: string; summary: string }, idx: number) => (
                            <div
                              key={idx}
                              className="flex items-start gap-2 rounded-lg border border-border/70 bg-background px-2.5 py-2 text-[11px]"
                            >
                              {step.status === "ok" ? (
                                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                              ) : (
                                <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
                              )}
                              <div className="min-w-0">
                                <p className="font-semibold text-foreground">{step.skill}</p>
                                <p className="text-muted-foreground">{step.summary}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {/* Status Publikasi per Kanal */}
                      {Object.keys(results).length > 0 ? (
                        <div className="rounded-lg border border-border bg-background p-3">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Hasil Eksekusi Publikasi
                          </p>
                          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                            {Object.entries(results).map(([ch, r]) => (
                              <div key={ch} className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-medium text-foreground">
                                  {MARKETING_CHANNEL_LABELS[ch as MarketingPublishChannel] ?? ch}
                                </span>
                                <span className={cn("truncate text-[11px]", r.ok ? "text-primary" : "text-destructive")}>
                                  {r.detail}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
