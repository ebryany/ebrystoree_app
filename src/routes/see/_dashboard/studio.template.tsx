import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Cpu, Layers } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioAnimationPreview,
  StudioStatusBadge,
  type SafeAreaMode,
} from "@/components/studio/studio-ui";
import {
  enqueuePromoRender,
  listPromoTemplatesAndContext,
} from "@/lib/promo-production.functions";
import {
  PROMO_TEMPLATE_CATALOG_FALLBACK,
  formatRupiah,
} from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/template")({
  component: StudioTemplatesPage,
});

function StudioTemplatesPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fetchCtx = useServerFn(listPromoTemplatesAndContext);
  const enqueueFn = useServerFn(enqueuePromoRender);

  const [selectedSlug, setSelectedSlug] = useState<string>("kinetic-typography-9x16");
  const [title, setTitle] = useState("Promo Produk Digital Mingguan");
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [selectedScriptId, setSelectedScriptId] = useState<string>("");
  const [headline, setHeadline] = useState("Rapikan tugas & kerjaan dalam 10 menit");
  const [subline, setSubline] = useState("Template siap pakai, format standar, langsung edit.");
  const [pointsRaw, setPointsRaw] = useState(
    "Struktur rapi siap pakai\nBebas atur font dan warna\nCheckout cepat pakai Saldo Ebrystore",
  );
  const [ctaLabel, setCtaLabel] = useState("Cek detail produknya lewat tautan di bio.");
  const [durationSec, setDurationSec] = useState(18);
  const [safeArea, setSafeArea] = useState<SafeAreaMode>("tiktok");
  const [darkCanvas, setDarkCanvas] = useState(true);

  const ctxQ = useQuery({
    queryKey: ["promo-templates-ctx"],
    queryFn: () => fetchCtx({}),
  });

  const enqueueMut = useMutation({
    mutationFn: (payload: { aspectRatio: "9:16" | "4:5" | "1:1" | "16:9"; priceLabel: string }) =>
      enqueueFn({
        data: {
          templateSlug: selectedSlug,
          scriptId: selectedScriptId || null,
          title,
          aspectRatio: payload.aspectRatio,
          durationSec,
          headline,
          subline,
          points: pointsRaw
            .split("\n")
            .map((p) => p.trim())
            .filter(Boolean)
            .slice(0, 6),
          priceLabel: payload.priceLabel,
          ctaLabel,
          priority: "normal",
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success("Job animasi dikirim ke Antrean Render.");
      void qc.invalidateQueries({ queryKey: ["promo-renders"] });
      void navigate({ to: "/see/studio/render" as never });
    },
  });

  if (ctxQ.isPending) return <AdminLoading label="Memuat 12 Template Animasi..." />;
  const res = ctxQ.data;
  if (!res || res.forbidden) return null;

  const activeTemplate =
    res.templates.find((t) => t.slug === selectedSlug) ?? res.templates[0];
  const fallbackMeta = PROMO_TEMPLATE_CATALOG_FALLBACK.find((f) => f.slug === activeTemplate?.slug);
  const selectedProduct = res.products.find((p) => p.id === selectedProductId);
  const priceLabel = selectedProduct
    ? formatRupiah(selectedProduct.discount_price ?? selectedProduct.price)
    : "Mulai Rp 15.000";
  const aspectRatio = (activeTemplate?.aspect_ratio === "4:5" ? "4:5" : "9:16") as
    | "9:16"
    | "4:5";

  return (
    <div className="space-y-6">
      {/* Galeri 12 Template Animasi */}
      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-foreground">
              Galeri 12 Template Animasi Tren (Terkunci Brand Kit)
            </h2>
            <p className="text-xs text-muted-foreground">
              Seluruh template memakai warna dan tipografi resmi Ebrystore tanpa visual AI generik.
            </p>
          </div>
          <StudioStatusBadge label={`${res.templates.length} template aktif`} tone="primary" />
        </div>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {res.templates.map((tpl) => {
            const meta = PROMO_TEMPLATE_CATALOG_FALLBACK.find((f) => f.slug === tpl.slug);
            const active = tpl.slug === selectedSlug;
            return (
              <button
                key={tpl.slug}
                type="button"
                onClick={() => {
                  setSelectedSlug(tpl.slug);
                  setDurationSec(tpl.default_duration_sec);
                }}
                className={`flex flex-col rounded-lg border p-3 text-left transition-colors ${
                  active
                    ? "border-primary bg-surface-selected"
                    : "border-border bg-background hover:bg-muted"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Layers className="size-4 text-primary" aria-hidden="true" />
                  <span className="rounded border border-border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-muted-foreground">
                    {tpl.aspect_ratio} · {tpl.default_duration_sec}d
                  </span>
                </div>
                <p className="mt-2 font-display text-sm font-semibold text-foreground">{tpl.name}</p>
                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                  {meta?.summary ?? tpl.category}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Workspace Isi Template + Pratinjau Langsung 9:16 + Safe Area */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="space-y-3.5 rounded-xl border border-border bg-card p-5 lg:col-span-5">
          <h2 className="font-display text-base font-semibold text-foreground">
            Isian Template: {activeTemplate?.name}
          </h2>
          <p className="text-xs text-muted-foreground">{fallbackMeta?.summary}</p>

          <div>
            <label className="text-xs font-medium text-foreground">Judul job render</label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1" />
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-foreground">Tarik harga dari katalog</label>
              <select
                value={selectedProductId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedProductId(id);
                  const prod = res.products.find((p) => p.id === id);
                  if (prod) {
                    setHeadline(prod.name);
                    setTitle(`Animasi ${prod.name}`);
                  }
                }}
                className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2.5 text-xs"
              >
                <option value="">Isi manual</option>
                {res.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatRupiah(p.discount_price ?? p.price)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Tautkan naskah (opsional)</label>
              <select
                value={selectedScriptId}
                onChange={(e) => setSelectedScriptId(e.target.value)}
                className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2.5 text-xs"
              >
                <option value="">Tanpa tautan naskah</option>
                {res.scripts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-foreground">Hook / Judul utama layar</label>
            <Input value={headline} onChange={(e) => setHeadline(e.target.value)} className="mt-1" />
          </div>

          <div>
            <label className="text-xs font-medium text-foreground">Subjudul / Konteks sebelum</label>
            <Input value={subline} onChange={(e) => setSubline(e.target.value)} className="mt-1" />
          </div>

          <div>
            <label className="text-xs font-medium text-foreground">Poin isi (1 baris per poin)</label>
            <Textarea
              rows={3}
              value={pointsRaw}
              onChange={(e) => setPointsRaw(e.target.value)}
              className="mt-1 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-xs font-medium text-foreground">CTA akhir</label>
              <Input value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} className="mt-1" />
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Durasi (detik)</label>
              <Input
                type="number"
                min={6}
                max={90}
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value) || 15)}
                className="mt-1 tabular-nums"
              />
            </div>
          </div>

          <Button
            type="button"
            disabled={enqueueMut.isPending}
            className="w-full"
            onClick={() => enqueueMut.mutate({ aspectRatio, priceLabel })}
          >
            <Cpu className="mr-1.5 size-4" aria-hidden="true" />
            {enqueueMut.isPending ? "Mengirim ke Antrean..." : "Kirim ke Antrean Render MP4"}
          </Button>
        </section>

        {/* Pratinjau Langsung 9:16 & Kontrol Safe Area */}
        <section className="flex flex-col items-center justify-between gap-4 rounded-xl border border-border bg-card p-5 lg:col-span-4">
          <div className="w-full text-center">
            <h2 className="font-display text-sm font-semibold text-foreground">
              Pratinjau Langsung ({aspectRatio})
            </h2>
            <p className="text-xs text-muted-foreground">
              Periksa area aman sebelum mengirim job render.
            </p>
          </div>
          <StudioAnimationPreview
            templateSlug={selectedSlug}
            aspectRatio={aspectRatio}
            durationSec={durationSec}
            brandName={res.brandKit.brand_name}
            primaryHex={res.brandKit.primary_hex}
            accentHex={res.brandKit.accent_hex}
            headline={headline}
            subline={subline}
            points={pointsRaw.split("\n").map((s) => s.trim()).filter(Boolean)}
            priceLabel={priceLabel}
            ctaLabel={ctaLabel}
            safeArea={safeArea}
            darkCanvas={darkCanvas}
          />
        </section>

        {/* Panel Spesifikasi & Overlay Safe Area */}
        <section className="space-y-4 rounded-xl border border-border bg-card p-5 lg:col-span-3">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Safe Area &amp; Spesifikasi Output
          </h2>
          <div>
            <label className="text-xs font-medium text-foreground">Overlay Safe Area</label>
            <select
              value={safeArea}
              onChange={(e) => setSafeArea(e.target.value as SafeAreaMode)}
              className="mt-1 h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs"
            >
              <option value="tiktok">TikTok (9:16)</option>
              <option value="instagram">Instagram Reels</option>
              <option value="youtube">YouTube Shorts</option>
              <option value="teras">Teras Reels</option>
              <option value="none">Tanpa overlay</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-medium text-foreground">Tema kanvas video</label>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <Button
                type="button"
                size="sm"
                variant={darkCanvas ? "default" : "outline"}
                onClick={() => setDarkCanvas(true)}
              >
                Gelap (#0A0A0A)
              </Button>
              <Button
                type="button"
                size="sm"
                variant={!darkCanvas ? "default" : "outline"}
                onClick={() => setDarkCanvas(false)}
              >
                Terang (#FFFFFF)
              </Button>
            </div>
          </div>

          <dl className="space-y-2 border-t border-border pt-3 text-xs">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Resolusi</dt>
              <dd className="font-mono font-medium text-foreground">
                {aspectRatio === "4:5" ? "1080x1350" : "1080x1920"}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Codec target</dt>
              <dd className="font-mono font-medium text-foreground">MP4 H.264 / AAC</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Batas Teras</dt>
              <dd className="font-medium text-foreground">Maks 30 MB</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Estimasi biaya</dt>
              <dd className="font-semibold tabular-nums text-primary">$0,00 (Template Kode)</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
