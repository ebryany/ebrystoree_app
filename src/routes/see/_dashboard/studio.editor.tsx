import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Cpu, Plus, Save, Trash2 } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioEmptyState,
  StudioSchemaBanner,
  StudioStatusBadge,
} from "@/components/studio/studio-ui";
import {
  enqueuePromoRender,
  listEditorProjects,
  saveEditorProject,
  type PromoEditorProjectDTO,
} from "@/lib/promo-production.functions";
import { formatFileSize } from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/editor")({
  component: StudioEditorPage,
});

function StudioEditorPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fetchProjects = useServerFn(listEditorProjects);
  const saveFn = useServerFn(saveEditorProject);
  const enqueueFn = useServerFn(enqueuePromoRender);

  const [projectId, setProjectId] = useState<string | undefined>(undefined);
  const [version, setVersion] = useState<number | undefined>(undefined);
  const [title, setTitle] = useState("Proyek Reels Baru");
  const [sourceAssetId, setSourceAssetId] = useState<string>("");
  const [scriptId, setScriptId] = useState<string>("");
  const [aspectRatio, setAspectRatio] = useState<"9:16" | "1:1" | "4:5" | "16:9">("9:16");
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(20);
  const [speed, setSpeed] = useState(1);
  const [transition, setTransition] = useState<"cut" | "fade" | "slide">("cut");
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [bgBlur, setBgBlur] = useState(false);
  const [normalizeLufs, setNormalizeLufs] = useState(true);
  const [autoDuck, setAutoDuck] = useState(true);
  const [watermark, setWatermark] = useState(true);
  const [introOutro, setIntroOutro] = useState(false);
  const [isAi, setIsAi] = useState(false);
  const [subtitles, setSubtitles] = useState<Array<{ startSec: number; endSec: number; text: string }>>([
    { startSec: 0, endSec: 3, text: "Hemat jam kerja minggu ini" },
    { startSec: 3, endSec: 9, text: "Pakai produk digital siap edit di Ebrystore" },
  ]);

  const editorQ = useQuery({
    queryKey: ["promo-editor-projects"],
    queryFn: () => fetchProjects({}),
  });

  const saveMut = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          id: projectId,
          expectedVersion: version,
          title,
          script_id: scriptId || null,
          source_asset_id: sourceAssetId || null,
          aspect_ratio: aspectRatio,
          trim_start_sec: trimStart,
          trim_end_sec: trimEnd,
          playback_speed: speed,
          transition_kind: transition,
          brightness,
          contrast,
          bg_blur_horizontal: bgBlur,
          normalize_lufs: normalizeLufs,
          auto_duck_music: autoDuck,
          watermark_enabled: watermark,
          intro_outro_enabled: introOutro,
          is_ai_generated: isAi,
          subtitles_json: subtitles,
          layers_json: watermark
            ? [{ id: "logo", kind: "logo", content: "Ebrystore", position: "top" }]
            : [],
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(`Proyek editor tersimpan (v${r.version}).`);
      setProjectId(r.id);
      setVersion(r.version);
      void qc.invalidateQueries({ queryKey: ["promo-editor-projects"] });
    },
  });

  const renderMut = useMutation({
    mutationFn: () =>
      enqueueFn({
        data: {
          templateSlug: "kinetic-typography-9x16",
          scriptId: scriptId || null,
          title: `Export Editor: ${title}`,
          aspectRatio,
          durationSec: Math.max(5, Math.min(180, Math.round((trimEnd - trimStart) / speed))),
          headline: subtitles[0]?.text || title,
          points: subtitles.slice(1).map((s) => s.text),
          ctaLabel: "Cek produk di Ebrystore",
          priority: "normal",
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success("Proyek dikirim ke Antrean Render.");
      void navigate({ to: "/see/studio/render" as never });
    },
  });

  if (editorQ.isPending) return <AdminLoading label="Memuat Editor Video..." />;
  const res = editorQ.data;
  if (!res || res.forbidden) return null;

  const selectedAsset = res.videoAssets.find((a) => a.id === sourceAssetId);
  const effectiveDuration = Math.max(0, (trimEnd - trimStart) / speed);
  const specChecks = [
    { label: "Durasi Teras/IG (<= 90 dtk)", ok: effectiveDuration >= 3 && effectiveDuration <= 90 },
    { label: "Durasi YouTube Shorts (<= 60 dtk)", ok: effectiveDuration >= 3 && effectiveDuration <= 60 },
    {
      label: "Ukuran file Teras (<= 30 MB)",
      ok: !selectedAsset || selectedAsset.size_bytes <= 30 * 1024 * 1024,
    },
    { label: "Loudness -14 LUFS aktif", ok: normalizeLufs },
  ];

  function loadProject(p: PromoEditorProjectDTO) {
    setProjectId(p.id);
    setVersion(p.version);
    setTitle(p.title);
    setSourceAssetId(p.source_asset_id ?? "");
    setScriptId(p.script_id ?? "");
    setAspectRatio(p.aspect_ratio);
    setTrimStart(Number(p.trim_start_sec));
    setTrimEnd(Number(p.trim_end_sec));
    setSpeed(Number(p.playback_speed));
    setTransition(p.transition_kind);
    setBrightness(p.brightness);
    setContrast(p.contrast);
    setBgBlur(p.bg_blur_horizontal);
    setNormalizeLufs(p.normalize_lufs);
    setAutoDuck(p.auto_duck_music);
    setWatermark(p.watermark_enabled);
    setIntroOutro(p.intro_outro_enabled);
    setIsAi(p.is_ai_generated);
    setSubtitles(Array.isArray(p.subtitles_json) ? p.subtitles_json : []);
  }

  return (
    <div className="space-y-6">
      <StudioSchemaBanner schemaReady={res.schemaReady} />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Daftar Proyek Draf */}
        <section className="rounded-xl border border-border bg-card p-4 lg:col-span-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-foreground">Proyek Tersimpan</h2>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setProjectId(undefined);
                setVersion(undefined);
                setTitle("Proyek Reels Baru");
              }}
            >
              <Plus className="mr-1 size-3.5" aria-hidden="true" />
              Baru
            </Button>
          </div>
          {res.items.length === 0 ? (
            <div className="mt-4">
              <StudioEmptyState
                title="Belum ada proyek editor"
                description="Atur trim, rasio, dan subtitle karaoke di panel kanan lalu simpan sebagai draf."
              />
            </div>
          ) : (
            <ul className="mt-3 space-y-2">
              {res.items.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => loadProject(p)}
                    className={`w-full rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                      projectId === p.id
                        ? "border-primary bg-surface-selected"
                        : "border-border bg-background hover:bg-muted"
                    }`}
                  >
                    <p className="truncate font-semibold text-foreground">{p.title}</p>
                    <p className="mt-0.5 tabular-nums text-muted-foreground">
                      {p.aspect_ratio} · v{p.version} · {p.trim_start_sec}s-{p.trim_end_sec}s
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Pengaturan Trim, Rasio, Warna, Audio & Subtitle */}
        <section className="space-y-4 rounded-xl border border-border bg-card p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-foreground">
              Timeline, Rasio &amp; Subtitle Karaoke
            </h2>
            {version ? <StudioStatusBadge label={`Versi terkunci v${version}`} tone="primary" /> : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-foreground">Nama proyek</label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1" />
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Rasio kanvas</label>
              <div className="mt-1 grid grid-cols-4 gap-1.5">
                {(["9:16", "4:5", "1:1", "16:9"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setAspectRatio(r)}
                    className={`h-10 rounded-md border text-xs font-semibold ${
                      aspectRatio === r
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground hover:bg-muted"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-foreground">Sumber video dari Pustaka Media</label>
              <select
                value={sourceAssetId}
                onChange={(e) => {
                  setSourceAssetId(e.target.value);
                  const found = res.videoAssets.find((v) => v.id === e.target.value);
                  if (found?.is_ai_generated) setIsAi(true);
                }}
                className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2.5 text-xs"
              >
                <option value="">Tanpa klip mentah (pakai kanvas template)</option>
                {res.videoAssets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} ({formatFileSize(a.size_bytes)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Tautkan naskah</label>
              <select
                value={scriptId}
                onChange={(e) => setScriptId(e.target.value)}
                className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2.5 text-xs"
              >
                <option value="">Opsional</option>
                {res.scripts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="text-xs text-muted-foreground">Mulai (dtk)</label>
              <Input
                type="number"
                min={0}
                max={175}
                value={trimStart}
                onChange={(e) => setTrimStart(Number(e.target.value))}
                className="mt-1 tabular-nums"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Akhir (dtk)</label>
              <Input
                type="number"
                min={1}
                max={180}
                value={trimEnd}
                onChange={(e) => setTrimEnd(Number(e.target.value))}
                className="mt-1 tabular-nums"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Kecepatan</label>
              <select
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2 text-xs tabular-nums"
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((sp) => (
                  <option key={sp} value={sp}>
                    {sp}x
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Transisi</label>
              <select
                value={transition}
                onChange={(e) => setTransition(e.target.value as "cut" | "fade" | "slide")}
                className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2 text-xs"
              >
                <option value="cut">Cut</option>
                <option value="fade">Fade</option>
                <option value="slide">Slide</option>
              </select>
            </div>
          </div>

          {/* Kecerahan, Kontras & Opsi Audio/Brand */}
          <div className="grid gap-3 rounded-lg border border-border bg-background p-3.5 sm:grid-cols-2">
            <div>
              <label className="flex justify-between text-xs text-muted-foreground">
                <span>Kecerahan</span>
                <span className="tabular-nums text-foreground">{brightness}%</span>
              </label>
              <input
                type="range"
                min={70}
                max={130}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="mt-1 w-full accent-primary"
              />
            </div>
            <div>
              <label className="flex justify-between text-xs text-muted-foreground">
                <span>Kontras</span>
                <span className="tabular-nums text-foreground">{contrast}%</span>
              </label>
              <input
                type="range"
                min={70}
                max={130}
                value={contrast}
                onChange={(e) => setContrast(Number(e.target.value))}
                className="mt-1 w-full accent-primary"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input type="checkbox" checked={bgBlur} onChange={(e) => setBgBlur(e.target.checked)} />
              Latar blur footage horizontal ke 9:16
            </label>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input type="checkbox" checked={normalizeLufs} onChange={(e) => setNormalizeLufs(e.target.checked)} />
              Normalisasi volume -14 LUFS
            </label>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input type="checkbox" checked={autoDuck} onChange={(e) => setAutoDuck(e.target.checked)} />
              Musik mengecil saat voice-over
            </label>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input type="checkbox" checked={watermark} onChange={(e) => setWatermark(e.target.checked)} />
              Watermark logo Ebrystore
            </label>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input type="checkbox" checked={introOutro} onChange={(e) => setIntroOutro(e.target.checked)} />
              Intro &amp; outro brand otomatis
            </label>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={isAi}
                disabled={Boolean(selectedAsset?.is_ai_generated)}
                onChange={(e) => setIsAi(e.target.checked)}
              />
              Tandai mengandung aset generatif AI
            </label>
          </div>

          {/* Editor Subtitle Per Baris */}
          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Subtitle Karaoke (Tersinkron Brand Kit)
              </h3>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setSubtitles((prev) => {
                    const lastEnd = prev[prev.length - 1]?.endSec ?? 0;
                    return [...prev, { startSec: lastEnd, endSec: lastEnd + 4, text: "" }];
                  })
                }
              >
                <Plus className="mr-1 size-3.5" aria-hidden="true" />
                Baris Subtitle
              </Button>
            </div>
            {subtitles.map((sub, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  type="number"
                  value={sub.startSec}
                  onChange={(e) =>
                    setSubtitles((prev) =>
                      prev.map((s, idx) => (idx === i ? { ...s, startSec: Number(e.target.value) } : s)),
                    )
                  }
                  className="h-8 w-16 text-xs tabular-nums"
                  aria-label="Detik mulai"
                />
                <Input
                  type="number"
                  value={sub.endSec}
                  onChange={(e) =>
                    setSubtitles((prev) =>
                      prev.map((s, idx) => (idx === i ? { ...s, endSec: Number(e.target.value) } : s)),
                    )
                  }
                  className="h-8 w-16 text-xs tabular-nums"
                  aria-label="Detik selesai"
                />
                <Input
                  value={sub.text}
                  onChange={(e) =>
                    setSubtitles((prev) =>
                      prev.map((s, idx) => (idx === i ? { ...s, text: e.target.value } : s)),
                    )
                  }
                  placeholder="Teks subtitle per frase"
                  className="h-8 flex-1 text-xs"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  onClick={() => setSubtitles((prev) => prev.filter((_, idx) => idx !== i))}
                >
                  <Trash2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="outline" disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>
              <Save className="mr-1.5 size-4" aria-hidden="true" />
              {saveMut.isPending ? "Menyimpan..." : "Simpan Draf Proyek"}
            </Button>
            <Button type="button" disabled={renderMut.isPending} onClick={() => renderMut.mutate()}>
              <Cpu className="mr-1.5 size-4" aria-hidden="true" />
              Kirim ke Antrean Render
            </Button>
          </div>
        </section>

        {/* Pemeriksa Spesifikasi Pra-Publish */}
        <section className="space-y-4 rounded-xl border border-border bg-card p-5 lg:col-span-3">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Validasi Spesifikasi Platform
          </h2>
          <p className="text-xs tabular-nums text-muted-foreground">
            Durasi hasil: <strong className="text-foreground">{effectiveDuration.toFixed(1)} detik</strong> · Rasio{" "}
            <strong className="text-foreground">{aspectRatio}</strong>
          </p>
          <ul className="space-y-2 text-xs">
            {specChecks.map((c) => (
              <li
                key={c.label}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2"
              >
                <span className="text-foreground">{c.label}</span>
                {c.ok ? (
                  <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
                ) : (
                  <StudioStatusBadge label="Perlu sesuaikan" tone="warning" />
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
