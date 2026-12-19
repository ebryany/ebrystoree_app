import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CheckCircle2, Lock, Plus, Save, Send, Trash2 } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioEmptyState,
  StudioStatStrip,
  StudioStatusBadge,
} from "@/components/studio/studio-ui";
import {
  listPromoScripts,
  savePromoScript,
  type PromoScene,
  type PromoScriptDTO,
} from "@/lib/promo-production.functions";
import {
  PROMO_BRAND_KIT_DEFAULTS,
  PROMO_CHANNEL_CAPTION_LIMITS,
  PROMO_CHANNEL_LABELS,
  computeCaptionReadability,
  detectProhibitedPromoClaims,
  estimateReadingSeconds,
  formatRupiah,
  type PromoChannel,
} from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/naskah")({
  component: StudioScriptsPage,
});

const DEFAULT_SCENES: PromoScene[] = [
  {
    label: "Hook (0-3d)",
    durationSec: 3,
    voiceOver: "Masih buang waktu berjam-jam menyusun dari nol?",
    onScreenText: "Stop bikin manual dari nol",
    assetNote: "B-roll laptop atau kinetic text",
  },
  {
    label: "Isi (3-15d)",
    durationSec: 12,
    voiceOver: "Pakai {nama_produk} dari Ebrystore. Tinggal pilih format, sesuaikan isi, langsung rapi.",
    onScreenText: "3 langkah rapi dalam hitungan menit",
    assetNote: "Mockup 2.5D layar produk nyata",
  },
  {
    label: "CTA (15-20d)",
    durationSec: 5,
    voiceOver: "Cek detail dan harga {harga} lewat tautan di bio atau bayar cepat pakai Saldo Ebrystore.",
    onScreenText: "Mulai dari {harga} di Ebrystore",
    assetNote: "Kartu harga + logo Ebrystore",
  },
];

const CHANNELS: PromoChannel[] = ["teras", "instagram", "facebook_page", "youtube", "tiktok", "threads", "x"];

function StudioScriptsPage() {
  const qc = useQueryClient();
  const fetchScripts = useServerFn(listPromoScripts);
  const saveFn = useServerFn(savePromoScript);

  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState("Naskah Demo Produk Baru");
  const [ideaId, setIdeaId] = useState<string>("");
  const [previewProductId, setPreviewProductId] = useState<string>("");
  const [scenes, setScenes] = useState<PromoScene[]>(DEFAULT_SCENES);
  const [activeChannel, setActiveChannel] = useState<PromoChannel>("teras");
  const [captions, setCaptions] = useState<Record<string, string>>({
    teras: "Cek {nama_produk} mulai {harga}. Ringkas, rapi, siap pakai langsung lewat Ebrystore.",
    instagram: "Hemat jam kerja dengan {nama_produk} ({harga}). Klik tautan di bio untuk detail lengkap. #ebrystore #produkdigital #produktivitas",
    youtube: "Demo Cepat {nama_produk} di Ebrystore ({harga})",
    facebook_page: "Lihat demo singkat {nama_produk} seharga {harga}. Checkout mudah lewat Saldo Ebrystore & QRIS.",
    tiktok: "Cara kerja lebih rapi pakai {nama_produk} ({harga}). Cek keranjang/tautan bio. #ebrystore #produktivitas #template",
    threads: "Baru rilis: {nama_produk} ({harga}) di Ebrystore. Fokus rapi tanpa ribet.",
    x: "Cek {nama_produk} ({harga}) di Ebrystore.",
  });
  const [hashtagsRaw, setHashtagsRaw] = useState("#ebrystore, #produkdigital, #produktivitas");
  const [isLockedApproved, setIsLockedApproved] = useState(false);

  const scriptsQ = useQuery({
    queryKey: ["promo-scripts"],
    queryFn: () => fetchScripts({}),
  });

  const saveMut = useMutation({
    mutationFn: (status: "draft" | "review") =>
      saveFn({
        data: {
          id: selectedId,
          idea_id: ideaId || null,
          title,
          scenes_json: scenes,
          captions_json: captions,
          hashtags: hashtagsRaw
            .split(",")
            .map((h) => h.trim())
            .filter(Boolean)
            .slice(0, 10),
          status,
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(`Naskah tersimpan (v${r.version}).`);
      setSelectedId(r.id);
      void qc.invalidateQueries({ queryKey: ["promo-scripts"] });
      void qc.invalidateQueries({ queryKey: ["promo-studio-summary"] });
    },
  });

  const combinedText = useMemo(
    () => [title, ...scenes.map((s) => `${s.voiceOver} ${s.onScreenText}`), ...Object.values(captions)].join("\n"),
    [title, scenes, captions],
  );
  const claimHits = useMemo(
    () => detectProhibitedPromoClaims(combinedText, PROMO_BRAND_KIT_DEFAULTS.forbidden_terms),
    [combinedText],
  );
  const totalVoiceText = scenes.map((s) => s.voiceOver).join(" ");
  const estReadSec = estimateReadingSeconds(totalVoiceText);
  const totalSceneSec = scenes.reduce((acc, s) => acc + Number(s.durationSec || 0), 0);

  if (scriptsQ.isPending) return <AdminLoading label="Memuat Naskah & Caption..." />;
  const res = scriptsQ.data;
  if (!res || res.forbidden) return null;

  const selectedProduct = res.products.find((p) => p.id === previewProductId) ?? res.products[0];
  const hydratePreview = (txt: string) => {
    if (!selectedProduct) return txt;
    const price = formatRupiah(selectedProduct.discount_price ?? selectedProduct.price);
    return txt
      .replace(/\{nama_produk\}/gi, selectedProduct.name)
      .replace(/\{harga\}/gi, price)
      .replace(/\{diskon\}/gi, formatRupiah(selectedProduct.price));
  };

  function loadScript(s: PromoScriptDTO) {
    setSelectedId(s.id);
    setTitle(s.title);
    setIdeaId(s.idea_id ?? "");
    setScenes(Array.isArray(s.scenes_json) && s.scenes_json.length > 0 ? s.scenes_json : DEFAULT_SCENES);
    setCaptions(s.captions_json ?? {});
    setHashtagsRaw((s.hashtags ?? []).join(", "));
    setIsLockedApproved(s.status === "approved");
  }

  function resetNewScript() {
    setSelectedId(undefined);
    setTitle("Naskah Promosi Baru");
    setIdeaId("");
    setScenes(DEFAULT_SCENES);
    setIsLockedApproved(false);
  }

  const activeCaptionText = captions[activeChannel] ?? "";
  const activeLimit = PROMO_CHANNEL_CAPTION_LIMITS[activeChannel];
  const readability = computeCaptionReadability(activeCaptionText);

  return (
    <div className="space-y-6">
      <StudioStatStrip
        items={[
          { label: "Total naskah", value: res.items.length },
          {
            label: "Menunggu review",
            value: res.items.filter((i) => i.status === "review").length,
            tone: "warning",
          },
          {
            label: "Disetujui & terkunci",
            value: res.items.filter((i) => i.status === "approved").length,
            tone: "primary",
          },
          {
            label: "Estimasi baca aktif",
            value: `${estReadSec} dtk`,
            hint: `Total scene ${totalSceneSec} dtk`,
          },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Daftar Naskah */}
        <section className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-foreground">Daftar Naskah</h2>
            <Button type="button" size="sm" variant="outline" onClick={resetNewScript}>
              <Plus className="mr-1 size-3.5" aria-hidden="true" />
              Baru
            </Button>
          </div>
          {res.items.length === 0 ? (
            <div className="mt-4">
              <StudioEmptyState
                title="Belum ada naskah"
                description="Tulis naskah pertama Anda di panel kanan lalu simpan sebagai draf atau ajukan review."
              />
            </div>
          ) : (
            <ul className="mt-3 space-y-2">
              {res.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => loadScript(item)}
                    className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      selectedId === item.id
                        ? "border-primary bg-surface-selected"
                        : "border-border bg-background hover:bg-muted"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                      <StudioStatusBadge
                        label={item.status}
                        tone={
                          item.status === "approved"
                            ? "success"
                            : item.status === "review"
                              ? "warning"
                              : "neutral"
                        }
                      />
                    </div>
                    <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                      v{item.version} · ~{item.estimated_duration_sec} detik
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Editor Naskah & Caption Multi-Kanal */}
        <section className="space-y-5 rounded-xl border border-border bg-card p-5 lg:col-span-2">
          {isLockedApproved ? (
            <div className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3.5 py-2.5 text-xs text-foreground">
              <Lock className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>
                Naskah ini sudah disetujui dan terkunci di database. Klik <strong>Baru</strong> untuk membuat revisi terpisah.
              </span>
            </div>
          ) : null}

          {claimHits.length > 0 ? (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Terdeteksi klaim terlarang</p>
                <p className="mt-0.5">{claimHits.join("; ")}</p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
              <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
              <span>Pemeriksa klaim akademik &amp; kata dilarang: bersih.</span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-foreground">Judul naskah</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={isLockedApproved}
                className="mt-1"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Tautkan ide (opsional)</label>
              <select
                value={ideaId}
                onChange={(e) => setIdeaId(e.target.value)}
                disabled={isLockedApproved}
                className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2.5 text-sm"
              >
                <option value="">Tanpa tautan ide</option>
                {res.ideas.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Scene Builder */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Storyboard &amp; Naskah per Scene
              </h3>
              {!isLockedApproved ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setScenes((prev) => [
                      ...prev,
                      {
                        label: `Scene ${prev.length + 1}`,
                        durationSec: 5,
                        voiceOver: "",
                        onScreenText: "",
                        assetNote: "",
                      },
                    ])
                  }
                >
                  <Plus className="mr-1 size-3.5" aria-hidden="true" />
                  Tambah Scene
                </Button>
              ) : null}
            </div>

            {scenes.map((scene, idx) => (
              <div key={idx} className="rounded-lg border border-border bg-background p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={scene.label}
                    disabled={isLockedApproved}
                    onChange={(e) =>
                      setScenes((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, label: e.target.value } : s)),
                      )
                    }
                    className="h-8 flex-1 text-xs font-semibold"
                  />
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    Durasi
                    <Input
                      type="number"
                      min={1}
                      max={60}
                      disabled={isLockedApproved}
                      value={scene.durationSec}
                      onChange={(e) =>
                        setScenes((prev) =>
                          prev.map((s, i) =>
                            i === idx ? { ...s, durationSec: Number(e.target.value) || 3 } : s,
                          ),
                        )
                      }
                      className="h-8 w-16 text-xs tabular-nums"
                    />
                    dtk
                  </label>
                  {!isLockedApproved && scenes.length > 1 ? (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      onClick={() => setScenes((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
                <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="text-[11px] text-muted-foreground">Voice-over / Ucapan</label>
                    <Textarea
                      rows={2}
                      disabled={isLockedApproved}
                      value={scene.voiceOver}
                      onChange={(e) =>
                        setScenes((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, voiceOver: e.target.value } : s)),
                        )
                      }
                      className="mt-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground">Teks layar (overlay) &amp; catatan aset</label>
                    <Input
                      disabled={isLockedApproved}
                      value={scene.onScreenText}
                      onChange={(e) =>
                        setScenes((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, onScreenText: e.target.value } : s)),
                        )
                      }
                      placeholder="Teks singkat max 8 kata di layar"
                      className="mt-1 h-8 text-xs"
                    />
                    <Input
                      disabled={isLockedApproved}
                      value={scene.assetNote ?? ""}
                      onChange={(e) =>
                        setScenes((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, assetNote: e.target.value } : s)),
                        )
                      }
                      placeholder="Aset: mockup 2.5D / b-roll"
                      className="mt-1.5 h-8 text-xs"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Caption Multi-Kanal + Pratinjau Variabel Katalog */}
          <div className="space-y-3 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Caption per Kanal &amp; Variabel Harga Katalog
              </h3>
              <select
                value={previewProductId}
                onChange={(e) => setPreviewProductId(e.target.value)}
                className="h-8 rounded-md border border-border bg-background px-2 text-xs"
              >
                {res.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    Pratinjau: {p.name} ({formatRupiah(p.discount_price ?? p.price)})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Pilih kanal caption">
              {CHANNELS.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  role="tab"
                  aria-selected={activeChannel === ch}
                  onClick={() => setActiveChannel(ch)}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    activeChannel === ch
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-muted"
                  }`}
                >
                  {PROMO_CHANNEL_LABELS[ch]}
                </button>
              ))}
            </div>

            <Textarea
              rows={3}
              disabled={isLockedApproved}
              value={activeCaptionText}
              onChange={(e) =>
                setCaptions((prev) => ({ ...prev, [activeChannel]: e.target.value }))
              }
              placeholder="Gunakan variabel {nama_produk}, {harga}, {diskon} agar selalu sinkron dengan katalog."
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="tabular-nums">
                Panjang: {activeCaptionText.length} / {activeLimit} karakter
              </span>
              <span>
                Skor keterbacaan: <strong className="text-foreground">{readability.score}/100</strong> ({readability.note})
              </span>
            </div>

            <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
              <p className="font-semibold text-foreground">Pratinjau terhidrasi dari katalog nyata:</p>
              <p className="mt-1 whitespace-pre-wrap text-foreground/90">
                {hydratePreview(activeCaptionText)}
              </p>
            </div>

            <div>
              <label className="text-xs font-medium text-foreground">
                Hashtag relevan (disarankan 3 sampai 5, pisahkan koma)
              </label>
              <Input
                disabled={isLockedApproved}
                value={hashtagsRaw}
                onChange={(e) => setHashtagsRaw(e.target.value)}
                className="mt-1"
              />
            </div>
          </div>

          {!isLockedApproved ? (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                disabled={saveMut.isPending || claimHits.length > 0}
                onClick={() => saveMut.mutate("draft")}
              >
                <Save className="mr-1.5 size-4" aria-hidden="true" />
                Simpan Draf
              </Button>
              <Button
                type="button"
                disabled={saveMut.isPending || claimHits.length > 0}
                onClick={() => saveMut.mutate("review")}
              >
                <Send className="mr-1.5 size-4" aria-hidden="true" />
                Ajukan Persetujuan
              </Button>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
