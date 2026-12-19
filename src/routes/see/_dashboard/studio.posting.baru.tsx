import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CheckCircle2, Download, Send } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AdminLoading } from "@/components/admin/admin-ui";
import { StudioStatusBadge } from "@/components/studio/studio-ui";
import {
  createPromoPostWithTargets,
  listPromoDistributionData,
} from "@/lib/promo-distribution.functions";
import { listPromoIdeas } from "@/lib/promo-studio.functions";
import {
  PROMO_BRAND_KIT_DEFAULTS,
  PROMO_CHANNEL_CAPTION_LIMITS,
  PROMO_CHANNEL_LABELS,
  detectProhibitedPromoClaims,
  formatRupiah,
  type PromoChannel,
} from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/posting/baru")({
  component: StudioCreatePostPage,
});

const ALL_CHANNELS: PromoChannel[] = [
  "teras",
  "youtube",
  "facebook_page",
  "instagram",
  "tiktok",
  "threads",
  "x",
];

function StudioCreatePostPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fetchDist = useServerFn(listPromoDistributionData);
  const fetchProducts = useServerFn(listPromoIdeas);
  const createPostFn = useServerFn(createPromoPostWithTargets);

  const [title, setTitle] = useState("");
  const [selectedChannels, setSelectedChannels] = useState<PromoChannel[]>(["teras"]);
  const [baseCaption, setBaseCaption] = useState(
    "Lihat detail {nama_produk} mulai {harga} di Ebrystore. Rapi, siap pakai, dan checkout cepat pakai Saldo Ebrystore.",
  );
  const [firstComment, setFirstComment] = useState("");
  const [scheduledWib, setScheduledWib] = useState("");
  const [scriptId, setScriptId] = useState("");
  const [assetId, setAssetId] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [productId, setProductId] = useState("");
  const [targetPath, setTargetPath] = useState("/produk");
  const [utmContent, setUtmContent] = useState("");
  const [isAiLabeled, setIsAiLabeled] = useState(false);

  const distQ = useQuery({ queryKey: ["promo-distribution"], queryFn: () => fetchDist({}) });
  const prodQ = useQuery({ queryKey: ["promo-ideas"], queryFn: () => fetchProducts({}) });

  const submitMut = useMutation({
    mutationFn: (mode: "draft" | "review" | "schedule" | "publish_teras_now") =>
      createPostFn({
        data: {
          title,
          script_id: scriptId || null,
          asset_id: assetId || null,
          campaign_id: campaignId || null,
          product_id: productId || null,
          utm_content: utmContent || undefined,
          target_path: targetPath || undefined,
          is_ai_labeled: isAiLabeled,
          mode,
          targets: selectedChannels.map((ch) => ({
            platform: ch,
            caption: baseCaption.slice(0, PROMO_CHANNEL_CAPTION_LIMITS[ch]),
            first_comment: ch === "instagram" ? firstComment || undefined : undefined,
            scheduled_for: scheduledWib ? new Date(scheduledWib).toISOString() : null,
          })),
        },
      }),
    onSuccess: (r, mode) => {
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      if (mode === "publish_teras_now" && r.terasPermalink) {
        toast.success(`Berhasil terbit langsung ke Teras (${r.terasPermalink}).`);
      } else {
        toast.success("Konten promosi berhasil disimpan.");
      }
      void qc.invalidateQueries({ queryKey: ["promo-distribution"] });
      void qc.invalidateQueries({ queryKey: ["promo-studio-summary"] });
      void navigate({ to: "/see/studio/publikasi" as never });
    },
  });

  if (distQ.isPending) return <AdminLoading label="Memuat Composer Multi-Kanal..." />;
  const res = distQ.data;
  if (!res || res.forbidden) return null;

  const products = prodQ.data && !prodQ.data.forbidden ? prodQ.data.products : [];
  const selectedAsset = res.assets.find((a) => a.id === assetId);
  const claimHits = detectProhibitedPromoClaims(
    `${title}\n${baseCaption}`,
    PROMO_BRAND_KIT_DEFAULTS.forbidden_terms,
  );

  function toggleChannel(ch: PromoChannel) {
    setSelectedChannels((prev) =>
      prev.includes(ch) ? (prev.length > 1 ? prev.filter((x) => x !== ch) : prev) : [...prev, ch],
    );
  }

  function downloadManualPack() {
    const content = [
      `JUDUL: ${title || "Konten Ebrystore"}`,
      `KANAL: ${selectedChannels.map((c) => PROMO_CHANNEL_LABELS[c]).join(", ")}`,
      `JADWAL WIB: ${scheduledWib || "Segera"}`,
      `TAUTAN: https://app.ebrystore.my.id${targetPath}${utmContent ? `?utm_content=${utmContent}` : ""}`,
      `LABEL AI: ${isAiLabeled ? "Ya (wajib centang label AI di platform)" : "Tidak"}`,
      "",
      "CAPTION:",
      baseCaption,
      firstComment ? `\nFIRST COMMENT IG:\n${firstComment}` : "",
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `paket-posting-manual-${Date.now()}.txt`;
    a.click();
    toast.success("Paket posting manual (.txt) diunduh.");
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <section className="space-y-4 rounded-xl border border-border bg-card p-5 lg:col-span-8">
        <div>
          <label className="text-xs font-medium text-foreground">Judul konten internal</label>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Contoh: Reels Demo Template CV ATS Desember"
            className="mt-1"
          />
        </div>

        {/* Pilih Kanal Target */}
        <div>
          <p className="text-xs font-medium text-foreground">Target kanal publikasi</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {ALL_CHANNELS.map((ch) => {
              const active = selectedChannels.includes(ch);
              return (
                <button
                  key={ch}
                  type="button"
                  onClick={() => toggleChannel(ch)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-muted"
                  }`}
                >
                  {PROMO_CHANNEL_LABELS[ch]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tautan Naskah, Aset, Produk, Kampanye */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-foreground">Ambil dari Naskah</label>
            <select
              value={scriptId}
              onChange={(e) => {
                setScriptId(e.target.value);
                const found = res.scripts.find((s) => s.id === e.target.value);
                if (found) {
                  setTitle(found.title);
                  const firstCap = Object.values(found.captions_json ?? {}).find((v) => v?.trim());
                  if (firstCap) setBaseCaption(firstCap);
                }
              }}
              className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2.5 text-xs"
            >
              <option value="">Tulis langsung</option>
              {res.scripts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.status})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-foreground">Pilih Aset Media</label>
            <select
              value={assetId}
              onChange={(e) => {
                setAssetId(e.target.value);
                const found = res.assets.find((a) => a.id === e.target.value);
                if (found?.is_ai_generated) setIsAiLabeled(true);
              }}
              className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2.5 text-xs"
            >
              <option value="">Tanpa lampiran aset</option>
              {res.assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} ({a.asset_kind} · {a.license_status})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-foreground">Produk Katalog (hidrasi harga otomatis)</label>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2.5 text-xs"
            >
              <option value="">Opsional</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatRupiah(p.discount_price ?? p.price)})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-foreground">Tautkan Kampanye UTM</label>
            <select
              value={campaignId}
              onChange={(e) => setCampaignId(e.target.value)}
              className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2.5 text-xs"
            >
              <option value="">Opsional</option>
              {res.campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.utm_campaign})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Caption & First Comment */}
        <div>
          <label className="text-xs font-medium text-foreground">
            Caption utama (variabel {"{nama_produk}"}, {"{harga}"}, {"{diskon}"} diisi otomatis dari katalog)
          </label>
          <Textarea
            rows={4}
            value={baseCaption}
            onChange={(e) => setBaseCaption(e.target.value)}
            className="mt-1"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="text-xs font-medium text-foreground">Path tujuan internal Ebrystore</label>
            <Input
              value={targetPath}
              onChange={(e) => setTargetPath(e.target.value)}
              placeholder="/produk"
              className="mt-1 font-mono text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-foreground">utm_content</label>
            <Input
              value={utmContent}
              onChange={(e) => setUtmContent(e.target.value)}
              placeholder="reels_des_01"
              className="mt-1 font-mono text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-foreground">Jadwal tayang (WIB)</label>
            <Input
              type="datetime-local"
              value={scheduledWib}
              onChange={(e) => setScheduledWib(e.target.value)}
              className="mt-1 text-xs"
            />
          </div>
        </div>

        {selectedChannels.includes("instagram") ? (
          <div>
            <label className="text-xs font-medium text-foreground">First comment Instagram (opsional)</label>
            <Input
              value={firstComment}
              onChange={(e) => setFirstComment(e.target.value)}
              placeholder="Tulis hashtag tambahan atau info cara checkout..."
              className="mt-1"
            />
          </div>
        ) : null}

        <label className="flex items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={isAiLabeled}
            disabled={Boolean(selectedAsset?.is_ai_generated)}
            onChange={(e) => setIsAiLabeled(e.target.checked)}
          />
          Aktifkan label konten AI (otomatis terkunci aktif bila aset berasal dari generator AI)
        </label>

        {claimHits.length > 0 ? (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>Klaim terlarang terdeteksi: {claimHits.join(", ")}</span>
          </div>
        ) : null}

        {/* Aksi Publikasi */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          <Button type="button" size="sm" variant="outline" onClick={downloadManualPack}>
            <Download className="mr-1.5 size-3.5" aria-hidden="true" />
            Unduh Paket Posting Manual
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!title || submitMut.isPending || claimHits.length > 0}
              onClick={() => submitMut.mutate("draft")}
            >
              Simpan Draf
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!title || submitMut.isPending || claimHits.length > 0}
              onClick={() => submitMut.mutate("review")}
            >
              Ajukan Review
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!title || !scheduledWib || submitMut.isPending || claimHits.length > 0}
              onClick={() => submitMut.mutate("schedule")}
            >
              Jadwalkan
            </Button>
            {selectedChannels.includes("teras") ? (
              <Button
                type="button"
                size="sm"
                disabled={!title || submitMut.isPending || claimHits.length > 0}
                onClick={() => submitMut.mutate("publish_teras_now")}
              >
                <Send className="mr-1.5 size-3.5" aria-hidden="true" />
                Terbitkan ke Teras Sekarang
              </Button>
            ) : null}
          </div>
        </div>
      </section>

      {/* Checklist Pra-Publish */}
      <aside className="space-y-4 rounded-xl border border-border bg-card p-5 lg:col-span-4">
        <h2 className="font-display text-sm font-semibold text-foreground">
          Checklist Pra-Publish
        </h2>
        <ul className="space-y-2 text-xs">
          {[
            { label: "Klaim akademik & kata terlarang bersih", ok: claimHits.length === 0 },
            {
              label: "Lisensi aset media cleared",
              ok: !selectedAsset || selectedAsset.license_status === "cleared",
            },
            { label: "Tautan tujuan mengarah ke path internal Ebrystore", ok: targetPath.startsWith("/") },
            { label: "Kill-switch publikasi tidak aktif", ok: !res.publishKillSwitch },
          ].map((c) => (
            <li
              key={c.label}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2"
            >
              <span>{c.label}</span>
              {c.ok ? (
                <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
              ) : (
                <StudioStatusBadge label="Blok" tone="danger" />
              )}
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
