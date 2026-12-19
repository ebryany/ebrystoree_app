import { useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, Mic, Music, Plus, Square, Star } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioEmptyState,
  StudioSchemaBanner,
  StudioStatStrip,
  StudioStatusBadge,
} from "@/components/studio/studio-ui";
import {
  createPromoAudioMeta,
  exportAudioLicenseAuditCsv,
  listPromoAudioLibrary,
  togglePromoAudioFavorite,
} from "@/lib/promo-production.functions";

export const Route = createFileRoute("/see/_dashboard/studio/audio")({
  component: StudioAudioPage,
});

function StudioAudioPage() {
  const qc = useQueryClient();
  const fetchAudio = useServerFn(listPromoAudioLibrary);
  const createFn = useServerFn(createPromoAudioMeta);
  const favFn = useServerFn(togglePromoAudioFavorite);
  const exportCsvFn = useServerFn(exportAudioLicenseAuditCsv);

  const [title, setTitle] = useState("");
  const [sourceKind, setSourceKind] = useState<"cml" | "upload" | "sfx" | "tts" | "ai_music">("cml");
  const [cmlId, setCmlId] = useState("");
  const [licenseTier, setLicenseTier] = useState<"business_safe" | "personal_only" | "unknown">("business_safe");
  const [licenseProof, setLicenseProof] = useState("TikTok Commercial Music Library (Akun Bisnis)");
  const [mood, setMood] = useState("Fokus & Modern");
  const [bpm, setBpm] = useState(112);

  // Voice-over browser recorder (Fitur #185)
  const [recording, setRecording] = useState(false);
  const [voUrl, setVoUrl] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const audioQ = useQuery({
    queryKey: ["promo-audio-lib"],
    queryFn: () => fetchAudio({}),
  });

  const createMut = useMutation({
    mutationFn: () =>
      createFn({
        data: {
          title,
          source_kind: sourceKind,
          tiktok_cml_id: cmlId || undefined,
          license_tier: licenseTier,
          license_proof: licenseProof,
          mood: mood || undefined,
          bpm: bpm || null,
          lufs_normalized: true,
          is_ai_generated: sourceKind === "ai_music" || sourceKind === "tts",
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success("Audio berlisensi dicatat ke pustaka.");
      setTitle("");
      setCmlId("");
      void qc.invalidateQueries({ queryKey: ["promo-audio-lib"] });
    },
  });

  const favMut = useMutation({
    mutationFn: (vars: { id: string; isFavorite: boolean }) => favFn({ data: vars }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["promo-audio-lib"] }),
  });

  async function toggleVoiceRecorder() {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        setVoUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((t) => t.stop());
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      toast.error("Izin mikrofon ditolak atau tidak tersedia di browser.");
    }
  }

  async function handleExportCsv() {
    const res = await exportCsvFn({});
    if (!res.ok) {
      toast.error("Gagal mengekspor audit lisensi audio.");
      return;
    }
    const blob = new Blob([res.csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `audit-lisensi-audio-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    toast.success("CSV audit lisensi audio diunduh.");
  }

  if (audioQ.isPending) return <AdminLoading label="Memuat Pustaka Audio & Musik..." />;
  const res = audioQ.data;
  if (!res || res.forbidden) return null;

  return (
    <div className="space-y-6">
      <StudioSchemaBanner schemaReady={res.schemaReady} />

      <StudioStatStrip
        items={[
          { label: "Total audio tercatat", value: res.items.length },
          {
            label: "Aman akun bisnis (CML/Komersial)",
            value: res.items.filter((a) => a.license_tier === "business_safe").length,
            tone: "primary",
          },
          {
            label: "Perlu perhatian lisensi",
            value: res.items.filter((a) => a.license_tier !== "business_safe").length,
            tone: "warning",
          },
          {
            label: "Standar loudness",
            value: "-14 LUFS",
            hint: "Normalisasi otomatis aktif",
          },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Form Catat Audio / TikTok CML + Rekam Voice-Over */}
        <div className="space-y-4">
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-base font-semibold text-foreground">
              Catat Audio / ID TikTok CML
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Akun bisnis wajib memakai Commercial Music Library atau audio dengan bukti lisensi.
            </p>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                createMut.mutate();
              }}
            >
              <div>
                <label className="text-xs font-medium text-foreground">Judul audio / SFX</label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Clean Tech Upbeat CML"
                  required
                  className="mt-1"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-medium text-foreground">Sumber</label>
                  <select
                    value={sourceKind}
                    onChange={(e) => setSourceKind(e.target.value as typeof sourceKind)}
                    className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2 text-xs"
                  >
                    <option value="cml">TikTok CML</option>
                    <option value="upload">Audio Sendiri</option>
                    <option value="sfx">Efek Suara (SFX)</option>
                    <option value="tts">Voice-Over TTS (AI)</option>
                    <option value="ai_music">Musik AI Berlisensi</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-foreground">Status Lisensi</label>
                  <select
                    value={licenseTier}
                    onChange={(e) => setLicenseTier(e.target.value as typeof licenseTier)}
                    className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2 text-xs"
                  >
                    <option value="business_safe">Aman Bisnis</option>
                    <option value="personal_only">Hanya Personal</option>
                    <option value="unknown">Tidak Diketahui</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-medium text-foreground">ID TikTok CML</label>
                  <Input
                    value={cmlId}
                    onChange={(e) => setCmlId(e.target.value)}
                    placeholder="Opsional, mis. 73219..."
                    className="mt-1 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-foreground">BPM</label>
                  <Input
                    type="number"
                    min={40}
                    max={240}
                    value={bpm}
                    onChange={(e) => setBpm(Number(e.target.value))}
                    className="mt-1 tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-foreground">Mood</label>
                <Input value={mood} onChange={(e) => setMood(e.target.value)} className="mt-1" />
              </div>
              <div>
                <label className="text-xs font-medium text-foreground">Bukti lisensi (wajib)</label>
                <Input
                  value={licenseProof}
                  onChange={(e) => setLicenseProof(e.target.value)}
                  required
                  className="mt-1"
                />
              </div>
              <Button type="submit" disabled={createMut.isPending} className="w-full">
                <Plus className="mr-1.5 size-4" aria-hidden="true" />
                Simpan ke Pustaka Audio
              </Button>
            </form>
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold text-foreground">
              Rekam Voice-Over dari Browser
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Rekam narasi singkat lalu unggah ke Pustaka Media atau tempel ke proyek Editor.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={recording ? "destructive" : "outline"}
                onClick={() => void toggleVoiceRecorder()}
              >
                {recording ? (
                  <>
                    <Square className="mr-1.5 size-3.5" aria-hidden="true" />
                    Hentikan Rekam
                  </>
                ) : (
                  <>
                    <Mic className="mr-1.5 size-3.5" aria-hidden="true" />
                    Mulai Rekam VO
                  </>
                )}
              </Button>
              {voUrl ? (
                <a
                  href={voUrl}
                  download={`voiceover-${Date.now()}.webm`}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  Unduh rekaman
                </a>
              ) : null}
            </div>
            {voUrl ? <audio controls src={voUrl} className="mt-3 w-full" /> : null}
          </section>
        </div>

        {/* Daftar Pustaka Audio */}
        <section className="space-y-4 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-foreground">
              Pustaka Audio &amp; Audit Lisensi
            </h2>
            <Button type="button" size="sm" variant="outline" onClick={() => void handleExportCsv()}>
              <Download className="mr-1.5 size-4" aria-hidden="true" />
              Ekspor Audit CSV
            </Button>
          </div>

          {res.items.length === 0 ? (
            <StudioEmptyState
              title="Belum ada audio tercatat"
              description="Tambahkan ID TikTok CML atau bukti lisensi musik komersial agar video bisnis aman dari mute."
            />
          ) : (
            <div className="space-y-2.5">
              {res.items.map((track) => (
                <article
                  key={track.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Music className="size-4 text-primary" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-foreground">{track.title}</h3>
                      <StudioStatusBadge
                        label={
                          track.license_tier === "business_safe"
                            ? "Aman Bisnis"
                            : track.license_tier === "personal_only"
                              ? "Hanya Personal (Risiko Mute)"
                              : "Lisensi Belum Jelas"
                        }
                        tone={
                          track.license_tier === "business_safe"
                            ? "success"
                            : track.license_tier === "personal_only"
                              ? "danger"
                              : "warning"
                        }
                      />
                      {track.is_ai_generated ? <StudioStatusBadge label="Label AI" tone="neutral" /> : null}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {track.license_proof}
                      {track.tiktok_cml_id ? ` · CML ID: ${track.tiktok_cml_id}` : ""}
                      {track.mood ? ` · Mood: ${track.mood}` : ""}
                      {track.bpm ? ` · ${track.bpm} BPM` : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Tandai favorit"
                    onClick={() => favMut.mutate({ id: track.id, isFavorite: !track.is_favorite })}
                  >
                    <Star
                      className={`size-4 ${
                        track.is_favorite ? "fill-primary text-primary" : "text-muted-foreground"
                      }`}
                      aria-hidden="true"
                    />
                  </Button>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
