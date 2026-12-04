import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

import { AdminError, useCan } from "@/components/admin/admin-ui";
import { LoadingPanels, Reveal, SectionCard, StatusPill } from "@/components/growth/primitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getPromoBrandKit, savePromoBrandKit } from "@/lib/promo-studio.functions";
import {
  PROMO_BRAND_KIT_DEFAULTS,
  computeWcagContrastRatio,
  type PromoBrandKitDTO,
} from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/brand")({
  component: PromoBrandKitPage,
});

function PromoBrandKitPage() {
  const queryClient = useQueryClient();
  const canManage = useCan("promo.accounts.manage");
  const fetchKit = useServerFn(getPromoBrandKit);
  const saveKit = useServerFn(savePromoBrandKit);

  const { data, isPending, error } = useQuery({
    queryKey: ["promo-brand-kit"],
    queryFn: () => fetchKit({}),
    staleTime: 60_000,
  });

  const [form, setForm] = useState<PromoBrandKitDTO>(PROMO_BRAND_KIT_DEFAULTS);
  const [requiredText, setRequiredText] = useState(PROMO_BRAND_KIT_DEFAULTS.required_terms.join(", "));
  const [forbiddenText, setForbiddenText] = useState(
    PROMO_BRAND_KIT_DEFAULTS.forbidden_terms.join("\n"),
  );
  const [ctaText, setCtaText] = useState(PROMO_BRAND_KIT_DEFAULTS.cta_templates.join("\n"));

  useEffect(() => {
    if (!data || data.forbidden) return;
    const kit = data.brandKit;
    setForm(kit);
    setRequiredText((kit.required_terms ?? []).join(", "));
    setForbiddenText((kit.forbidden_terms ?? []).join("\n"));
    setCtaText((kit.cta_templates ?? []).join("\n"));
  }, [data]);

  const mutation = useMutation({
    mutationFn: () =>
      saveKit({
        data: {
          brand_name: form.brand_name,
          logo_light_url: form.logo_light_url || null,
          logo_dark_url: form.logo_dark_url || null,
          logo_monogram_url: form.logo_monogram_url || null,
          primary_hex: form.primary_hex,
          accent_hex: form.accent_hex,
          surface_light_hex: form.surface_light_hex,
          surface_dark_hex: form.surface_dark_hex,
          ink_light_hex: form.ink_light_hex,
          ink_dark_hex: form.ink_dark_hex,
          font_display: form.font_display,
          font_body: form.font_body,
          min_caption_px: Number(form.min_caption_px) || 36,
          tone_of_voice: form.tone_of_voice,
          required_terms: requiredText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          forbidden_terms: forbiddenText
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          cta_templates: ctaText
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          academic_disclaimer: form.academic_disclaimer,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Brand Kit disimpan (versi v${res.version}).`);
      void queryClient.invalidateQueries({ queryKey: ["promo-brand-kit"] });
    },
    onError: () => toast.error("Validasi gagal. Periksa format hex #RRGGBB dan URL logo non-SVG."),
  });

  if (isPending) return <LoadingPanels cards={2} />;
  if (error || !data || data.forbidden) {
    return <AdminError message="Brand Kit tidak dapat dimuat." />;
  }

  const primaryOnLight = computeWcagContrastRatio(form.primary_hex, form.surface_light_hex);
  const inkOnLight = computeWcagContrastRatio(form.ink_light_hex, form.surface_light_hex);
  const inkOnDark = computeWcagContrastRatio(form.ink_dark_hex, form.surface_dark_hex);
  const accentOnDark = computeWcagContrastRatio(form.accent_hex, form.surface_dark_hex);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    mutation.mutate();
  }

  return (
    <Reveal>
      <form onSubmit={handleSubmit} className="space-y-6">
        {!data.schemaReady ? (
          <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-warning-foreground dark:text-warning">
            Menampilkan nilai bawaan Ebrystore. Jalankan migrasi `20261205010000_promo_studio_foundation.sql` untuk menyimpan perubahan permanen ke database.
          </div>
        ) : null}

        {!canManage ? (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-xs text-muted-foreground">
            <ShieldAlert className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Mode baca-saja. Perubahan Brand Kit memerlukan izin <code className="font-mono">promo.accounts.manage</code> (OWASP A01:2025).
            </span>
          </div>
        ) : null}

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(300px,1fr)]">
          <div className="space-y-6">
            <SectionCard
              title="Identitas & logo (non-SVG)"
              description="URL logo wajib HTTPS atau path internal berformat PNG/WebP untuk mencegah Stored XSS melalui SVG (OWASP A05:2025 / ASVS V5)."
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="bk-name">Nama merek utama</Label>
                  <Input
                    id="bk-name"
                    disabled={!canManage}
                    value={form.brand_name}
                    onChange={(e) => setForm((f) => ({ ...f, brand_name: e.target.value }))}
                    className="min-h-11 text-base sm:text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bk-logo-light">URL Logo latar terang (PNG/WebP)</Label>
                  <Input
                    id="bk-logo-light"
                    disabled={!canManage}
                    placeholder="/logo-ebrystore-dark.png"
                    value={form.logo_light_url ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, logo_light_url: e.target.value }))}
                    className="min-h-11 text-base sm:text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bk-logo-dark">URL Logo latar gelap (PNG/WebP)</Label>
                  <Input
                    id="bk-logo-dark"
                    disabled={!canManage}
                    placeholder="/logo-ebrystore-light.png"
                    value={form.logo_dark_url ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, logo_dark_url: e.target.value }))}
                    className="min-h-11 text-base sm:text-sm"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="bk-logo-mono">URL Logo monogram (PNG/WebP)</Label>
                  <Input
                    id="bk-logo-mono"
                    disabled={!canManage}
                    placeholder="/icon-192.png"
                    value={form.logo_monogram_url ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, logo_monogram_url: e.target.value }))}
                    className="min-h-11 text-base sm:text-sm"
                  />
                </div>
              </div>
            </SectionCard>

            <SectionCard
              title="Palet warna & tipografi video"
              description="Dikunci ke seluruh template animasi agar tidak muncul warna neon atau gradien generik."
            >
              <div className="grid gap-4 sm:grid-cols-3">
                {(
                  [
                    ["primary_hex", "Primary (Ink-Teal)"],
                    ["accent_hex", "Accent"],
                    ["surface_light_hex", "Kanvas Terang"],
                    ["surface_dark_hex", "Kanvas Gelap"],
                    ["ink_light_hex", "Teks Mode Terang"],
                    ["ink_dark_hex", "Teks Mode Gelap"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key} className="space-y-1.5">
                    <Label htmlFor={`bk-${key}`}>{label}</Label>
                    <div className="flex items-center gap-2">
                      <span
                        className="size-9 shrink-0 rounded-lg border border-border"
                        style={{ backgroundColor: form[key] }}
                        aria-hidden="true"
                      />
                      <Input
                        id={`bk-${key}`}
                        disabled={!canManage}
                        value={form[key]}
                        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                        className="min-h-11 font-mono text-base sm:text-sm"
                      />
                    </div>
                  </div>
                ))}

                <div className="space-y-1.5">
                  <Label htmlFor="bk-font-display">Font judul (Display)</Label>
                  <Input
                    id="bk-font-display"
                    disabled={!canManage}
                    value={form.font_display}
                    onChange={(e) => setForm((f) => ({ ...f, font_display: e.target.value }))}
                    className="min-h-11 text-base sm:text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bk-font-body">Font isi (Body)</Label>
                  <Input
                    id="bk-font-body"
                    disabled={!canManage}
                    value={form.font_body}
                    onChange={(e) => setForm((f) => ({ ...f, font_body: e.target.value }))}
                    className="min-h-11 text-base sm:text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bk-min-px">Ukuran minimum subtitle (px)</Label>
                  <Input
                    id="bk-min-px"
                    type="number"
                    min={18}
                    max={120}
                    disabled={!canManage}
                    value={form.min_caption_px}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, min_caption_px: Number(e.target.value) || 36 }))
                    }
                    className="min-h-11 tabular-nums text-base sm:text-sm"
                  />
                </div>
              </div>
            </SectionCard>

            <SectionCard
              title="Tone of voice, kata terlarang & kepatuhan akademik"
              description="Daftar kata terlarang langsung digunakan pemeriksa server saat menyimpan ide dan naskah."
            >
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="bk-tone">Gaya bahasa utama</Label>
                  <Textarea
                    id="bk-tone"
                    rows={2}
                    disabled={!canManage}
                    value={form.tone_of_voice}
                    onChange={(e) => setForm((f) => ({ ...f, tone_of_voice: e.target.value }))}
                    className="text-base sm:text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bk-required">Istilah wajib (pisahkan koma)</Label>
                  <Input
                    id="bk-required"
                    disabled={!canManage}
                    value={requiredText}
                    onChange={(e) => setRequiredText(e.target.value)}
                    className="min-h-11 text-base sm:text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bk-forbidden">Kata / klaim dilarang (satu baris per frasa)</Label>
                  <Textarea
                    id="bk-forbidden"
                    rows={4}
                    disabled={!canManage}
                    value={forbiddenText}
                    onChange={(e) => setForbiddenText(e.target.value)}
                    className="font-mono text-base sm:text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bk-cta">Template CTA standar (satu baris per CTA)</Label>
                  <Textarea
                    id="bk-cta"
                    rows={3}
                    disabled={!canManage}
                    value={ctaText}
                    onChange={(e) => setCtaText(e.target.value)}
                    className="text-base sm:text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bk-disclaimer">Disclaimer standar layanan akademik</Label>
                  <Textarea
                    id="bk-disclaimer"
                    rows={2}
                    disabled={!canManage}
                    value={form.academic_disclaimer}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, academic_disclaimer: e.target.value }))
                    }
                    className="text-base sm:text-sm"
                  />
                </div>
              </div>
            </SectionCard>
          </div>

          {/* Panel Pemeriksa Kontras WCAG Real-Time */}
          <div className="space-y-6">
            <SectionCard
              title="Pemeriksa kontras WCAG AA"
              description="Teks normal membutuhkan rasio minimal 4,5:1 dan teks besar 3,0:1."
              action={<StatusPill tone="neutral">v{form.version}</StatusPill>}
            >
              <ul className="divide-y divide-border/70 text-sm">
                {[
                  { label: "Primary di kanvas terang", ratio: primaryOnLight },
                  { label: "Teks gelap di kanvas terang", ratio: inkOnLight },
                  { label: "Teks terang di kanvas gelap", ratio: inkOnDark },
                  { label: "Accent di kanvas gelap", ratio: accentOnDark },
                ].map((row) => (
                  <li key={row.label} className="flex items-center justify-between gap-2 py-2.5">
                    <span className="text-muted-foreground">{row.label}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold tabular-nums">
                        {row.ratio.toFixed(2)}:1
                      </span>
                      <StatusPill
                        tone={row.ratio >= 4.5 ? "success" : row.ratio >= 3 ? "warning" : "danger"}
                      >
                        {row.ratio >= 4.5 ? "AA" : row.ratio >= 3 ? "Teks besar" : "Gagal"}
                      </StatusPill>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <div
                  className="rounded-lg border border-border p-3"
                  style={{ backgroundColor: form.surface_light_hex, color: form.ink_light_hex }}
                >
                  <p className="text-[11px] font-semibold" style={{ color: form.primary_hex }}>
                    {form.brand_name}
                  </p>
                  <p className="mt-1 text-xs font-medium">Pratinjau slide terang</p>
                </div>
                <div
                  className="rounded-lg border border-border p-3"
                  style={{ backgroundColor: form.surface_dark_hex, color: form.ink_dark_hex }}
                >
                  <p className="text-[11px] font-semibold" style={{ color: form.accent_hex }}>
                    {form.brand_name}
                  </p>
                  <p className="mt-1 text-xs font-medium">Pratinjau slide gelap</p>
                </div>
              </div>
            </SectionCard>

            {canManage ? (
              <Button
                type="submit"
                disabled={mutation.isPending}
                className="min-h-11 w-full gap-2 font-semibold"
              >
                {mutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Menyimpan Brand Kit...
                  </>
                ) : (
                  <>
                    <Check className="size-4" aria-hidden="true" />
                    Simpan Brand Kit
                  </>
                )}
              </Button>
            ) : null}
          </div>
        </div>
      </form>
    </Reveal>
  );
}
