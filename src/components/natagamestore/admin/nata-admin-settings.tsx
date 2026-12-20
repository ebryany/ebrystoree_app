import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2 } from "@/components/icons/lucide-compat";
import {
  getNataAdminBrandSettings,
  saveNataAdminBrandSettings,
} from "@/lib/natagamestore/admin.functions";
import { DEFAULT_NATA_BRAND_SETTINGS, type NataBrandSettings } from "@/lib/natagamestore/types";
import { NataAdminShell } from "./nata-admin-shell";

export function NataAdminSettingsView() {
  const [form, setForm] = useState<NataBrandSettings>({ ...DEFAULT_NATA_BRAND_SETTINGS });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["nata-admin-brand-settings"],
    queryFn: () => getNataAdminBrandSettings(),
    staleTime: 20_000,
  });

  useEffect(() => {
    if (data && !data.unauthenticated && data.brand) {
      setForm({ ...DEFAULT_NATA_BRAND_SETTINGS, ...data.brand });
    }
  }, [data]);

  const setField = <K extends keyof NataBrandSettings>(key: K, val: NataBrandSettings[K]) => {
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const { updated_at: _omit, ...payload } = form;
      const res = await saveNataAdminBrandSettings({ data: payload });
      if (res.ok) {
        setMsg({ ok: true, text: "Seluruh pengaturan brand NataGamestore berhasil disimpan." });
        await qc.invalidateQueries({ queryKey: ["nata-admin-brand-settings"] });
        await qc.invalidateQueries({ queryKey: ["nata-brand-public"] });
      } else {
        setMsg({ ok: false, text: res.error });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="settings"
      title="Pengaturan Brand NataGamestore"
      subtitle="Atur identitas lengkap brand, logo, warna aksen, domain natagamestore.com, kontak CS, SEO, teks legal, dan mode maintenance."
    >
      {msg ? (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold ${
            msg.ok
              ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
              : "border border-rose-500/35 bg-rose-500/10 text-rose-200"
          }`}
        >
          {msg.text}
        </div>
      ) : null}

      <form onSubmit={handleSave} className="space-y-6">
        {/* 1. Identitas & Tampilan Brand */}
        <section className="nata-card space-y-4 p-5">
          <h2 className="text-sm font-bold text-[var(--nata-text)]">1. Identitas & Visual Brand</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold">Nama Brand *</label>
              <input
                required
                value={form.brand_name}
                onChange={(e) => setField("brand_name", e.target.value)}
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold">Domain Utama *</label>
              <input
                required
                value={form.domain}
                onChange={(e) => setField("domain", e.target.value)}
                placeholder="natagamestore.com"
                className="nata-input nata-mono mt-1 !text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold">Tagline Toko</label>
              <input
                value={form.tagline}
                onChange={(e) => setField("tagline", e.target.value)}
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold">URL Logo Brand (Dark / Utama)</label>
              <input
                value={form.logo_dark_url}
                onChange={(e) => setField("logo_dark_url", e.target.value)}
                placeholder="https://..."
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold">URL Favicon</label>
              <input
                value={form.favicon_url}
                onChange={(e) => setField("favicon_url", e.target.value)}
                placeholder="https://..."
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold">Warna Aksen Utama</label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="color"
                  value={form.accent_color}
                  onChange={(e) => setField("accent_color", e.target.value)}
                  className="h-9 w-12 rounded border border-[var(--nata-border)] bg-transparent p-1"
                />
                <input
                  value={form.accent_color}
                  onChange={(e) => setField("accent_color", e.target.value)}
                  className="nata-input nata-mono !text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold">Warna Highlight Flash Sale</label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="color"
                  value={form.secondary_accent}
                  onChange={(e) => setField("secondary_accent", e.target.value)}
                  className="h-9 w-12 rounded border border-[var(--nata-border)] bg-transparent p-1"
                />
                <input
                  value={form.secondary_accent}
                  onChange={(e) => setField("secondary_accent", e.target.value)}
                  className="nata-input nata-mono !text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-6 pt-1 text-xs">
            <label className="inline-flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={form.show_ppob_categories}
                onChange={(e) => setField("show_ppob_categories", e.target.checked)}
              />
              Tampilkan Kategori PPOB (Pulsa, Data, PLN, E-Wallet) di Storefront
            </label>
            <label className="inline-flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={form.announcement_active}
                onChange={(e) => setField("announcement_active", e.target.checked)}
              />
              Tampilkan Bar Pengumuman Atas
            </label>
          </div>

          <div>
            <label className="block text-xs font-bold">Teks Pengumuman Berjalan</label>
            <input
              value={form.announcement_text}
              onChange={(e) => setField("announcement_text", e.target.value)}
              className="nata-input mt-1 !text-xs"
            />
          </div>
        </section>

        {/* 2. Kontak CS & Media Sosial */}
        <section className="nata-card space-y-4 p-5">
          <h2 className="text-sm font-bold text-[var(--nata-text)]">2. Kontak CS & Media Sosial</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold">Nomor WhatsApp CS Resmi</label>
              <input
                value={form.whatsapp_cs}
                onChange={(e) => setField("whatsapp_cs", e.target.value)}
                placeholder="081234567890"
                className="nata-input nata-mono mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold">Email Support</label>
              <input
                type="email"
                value={form.support_email}
                onChange={(e) => setField("support_email", e.target.value)}
                placeholder="cs@natagamestore.com"
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold">Jam Operasional</label>
              <input
                value={form.operational_hours}
                onChange={(e) => setField("operational_hours", e.target.value)}
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold">Instagram URL</label>
              <input
                value={form.instagram_url}
                onChange={(e) => setField("instagram_url", e.target.value)}
                placeholder="https://instagram.com/natagamestore"
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold">TikTok URL</label>
              <input
                value={form.tiktok_url}
                onChange={(e) => setField("tiktok_url", e.target.value)}
                placeholder="https://tiktok.com/@natagamestore"
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold">Discord URL</label>
              <input
                value={form.discord_url}
                onChange={(e) => setField("discord_url", e.target.value)}
                placeholder="https://discord.gg/..."
                className="nata-input mt-1 !text-xs"
              />
            </div>
          </div>
        </section>

        {/* 3. SEO & OpenGraph */}
        <section className="nata-card space-y-4 p-5">
          <h2 className="text-sm font-bold text-[var(--nata-text)]">3. SEO & Pratinjau Link (Google / WhatsApp)</h2>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold">SEO Title *</label>
              <input
                required
                value={form.seo_title}
                onChange={(e) => setField("seo_title", e.target.value)}
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold">SEO Meta Description</label>
              <textarea
                rows={2}
                value={form.seo_description}
                onChange={(e) => setField("seo_description", e.target.value)}
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold">SEO Keywords</label>
                <input
                  value={form.seo_keywords}
                  onChange={(e) => setField("seo_keywords", e.target.value)}
                  className="nata-input mt-1 !text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold">URL Gambar OG Share</label>
                <input
                  value={form.seo_og_image_url}
                  onChange={(e) => setField("seo_og_image_url", e.target.value)}
                  placeholder="https://..."
                  className="nata-input mt-1 !text-xs"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 4. Legal & Maintenance */}
        <section className="nata-card space-y-4 p-5">
          <h2 className="text-sm font-bold text-[var(--nata-text)]">4. Dokumen Legal & Mode Maintenance</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold">Syarat & Ketentuan</label>
              <textarea
                rows={5}
                value={form.terms_markdown}
                onChange={(e) => setField("terms_markdown", e.target.value)}
                className="nata-input mt-1 !text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold">Kebijakan Privasi</label>
              <textarea
                rows={5}
                value={form.privacy_markdown}
                onChange={(e) => setField("privacy_markdown", e.target.value)}
                className="nata-input mt-1 !text-xs"
              />
            </div>
          </div>

          <div className="border-t border-[var(--nata-border)] pt-4 space-y-3">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-amber-300">
              <input
                type="checkbox"
                checked={form.maintenance_mode}
                onChange={(e) => setField("maintenance_mode", e.target.checked)}
              />
              Aktifkan Mode Maintenance Khusus NataGamestore (tidak memengaruhi Ebrystore)
            </label>
            <input
              value={form.maintenance_message}
              onChange={(e) => setField("maintenance_message", e.target.value)}
              className="nata-input !text-xs"
            />
          </div>
        </section>

        <button type="submit" disabled={busy} className="nata-btn-primary">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          Simpan Semua Pengaturan Brand
        </button>
      </form>
    </NataAdminShell>
  );
}
