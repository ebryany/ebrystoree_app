import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Plus, Trash2 } from "@/components/icons/lucide-compat";
import {
  DEFAULT_NATA_WEBSITE_SETTINGS,
  NATA_PROTECTED_NAV_URLS,
  type NataWebsiteSettingsConfig,
} from "@/lib/natagamestore/admin-modules";
import {
  getNataWebsiteSettingsFull,
  saveNataWebsiteSettingsSection,
} from "@/lib/natagamestore/admin-suite-system.functions";
import { resolveNataHref } from "@/lib/natagamestore/types";
import { NataAdminShell } from "./nata-admin-shell";

type SettingsTab =
  | "umum"
  | "branding"
  | "kontak"
  | "navigasi"
  | "seo"
  | "storefront"
  | "transaksi"
  | "fitur"
  | "maintenance";

const TABS: Array<{ key: SettingsTab; label: string; group: "Konten" | "Toko & Order" | "Sistem" }> = [
  { key: "umum", label: "Konten Umum", group: "Konten" },
  { key: "branding", label: "Branding & Banner", group: "Konten" },
  { key: "kontak", label: "Kontak & Pembayaran Manual", group: "Konten" },
  { key: "navigasi", label: "Navigasi", group: "Konten" },
  { key: "seo", label: "SEO & Verifikasi", group: "Konten" },
  { key: "storefront", label: "Storefront Top-Up", group: "Toko & Order" },
  { key: "transaksi", label: "Transaksi & Order", group: "Toko & Order" },
  { key: "fitur", label: "Fitur Toko", group: "Sistem" },
  { key: "maintenance", label: "Maintenance & Legal", group: "Sistem" },
];

export function NataAdminSettingsView({ initialTab = "umum" }: { initialTab?: SettingsTab }) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [form, setForm] = useState<NataWebsiteSettingsConfig>({ ...DEFAULT_NATA_WEBSITE_SETTINGS });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["nata-website-settings-full"],
    queryFn: () => getNataWebsiteSettingsFull(),
    staleTime: 20_000,
  });

  useEffect(() => {
    if (data?.ok && data.settings) {
      setForm({ ...DEFAULT_NATA_WEBSITE_SETTINGS, ...data.settings });
    }
  }, [data]);

  const setField = <K extends keyof NataWebsiteSettingsConfig>(key: K, val: NataWebsiteSettingsConfig[K]) => {
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const saveSection = async (section: SettingsTab | "legal") => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await saveNataWebsiteSettingsSection({
        data: { section, patch: form as unknown as Record<string, unknown> },
      });
      setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
      if (res.ok) {
        await qc.invalidateQueries({ queryKey: ["nata-website-settings-full"] });
        await qc.invalidateQueries({ queryKey: ["nata-brand-public"] });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav={initialTab === "seo" ? "seo-legal" : "settings"}
      title={initialTab === "seo" ? "SEO, OpenGraph & Dokumen Legal" : "Pengaturan Website NataGamestore"}
      subtitle="Konfigurasi menyeluruh setara Pengaturan Website Ebrystore - disesuaikan khusus untuk web top-up game & PPOB."
      actions={
        <a href={resolveNataHref("/admin/m/notifications")} className="nata-btn-secondary !text-xs">
          Atur Email SMTP & WhatsApp
        </a>
      }
    >
      {msg ? (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold ${
            msg.ok
              ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
              : "border border-rose-500/35 bg-rose-500/10 text-rose-300"
          }`}
        >
          {msg.text}
        </div>
      ) : null}

      {/* Navigasi Tab Horizontal Scroll-Snap */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setTab(t.key);
              setMsg(null);
            }}
            className={`shrink-0 rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${
              tab === t.key
                ? "border-[var(--nata-accent)] bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
                : "border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. KONTEN UMUM */}
      {tab === "umum" ? (
        <section className="nata-card space-y-4 p-5">
          <h2 className="text-sm font-extrabold">Konten Umum Website</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold">Nama Toko *</label>
              <input value={form.store_name} onChange={(e) => setField("store_name", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Nama Usaha / Bisnis</label>
              <input value={form.site_business_name} onChange={(e) => setField("site_business_name", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Domain Utama</label>
              <input value={form.domain} onChange={(e) => setField("domain", e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Email Utama Situs</label>
              <input type="email" value={form.site_primary_email} onChange={(e) => setField("site_primary_email", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold">Tagline Toko</label>
              <input value={form.site_tagline} onChange={(e) => setField("site_tagline", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold">Deskripsi Singkat Situs</label>
              <textarea rows={2} value={form.site_description} onChange={(e) => setField("site_description", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Zona Waktu</label>
              <select value={form.site_timezone} onChange={(e) => setField("site_timezone", e.target.value as any)} className="nata-input mt-1 !text-xs">
                <option value="Asia/Jakarta">WIB (Asia/Jakarta)</option>
                <option value="Asia/Makassar">WITA (Asia/Makassar)</option>
                <option value="Asia/Jayapura">WIT (Asia/Jayapura)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold">Status Peluncuran</label>
              <select value={form.site_status} onChange={(e) => setField("site_status", e.target.value as any)} className="nata-input mt-1 !text-xs">
                <option value="live">Live (Publik Penuh)</option>
                <option value="soft_launch">Soft Launch</option>
              </select>
            </div>
            <div className="sm:col-span-2 space-y-2 border-t border-[var(--nata-border)] pt-3">
              <label className="inline-flex items-center gap-2 text-xs font-bold">
                <input type="checkbox" checked={form.announcement_active} onChange={(e) => setField("announcement_active", e.target.checked)} />
                Tampilkan Bar Pengumuman Berjalan di Bagian Atas
              </label>
              <input value={form.announcement_text} onChange={(e) => setField("announcement_text", e.target.value)} className="nata-input !text-xs" />
            </div>
          </div>
          <button type="button" disabled={busy} onClick={() => void saveSection("umum")} className="nata-btn-primary !text-xs">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            Simpan Konten Umum
          </button>
        </section>
      ) : null}

      {/* 2. BRANDING LENGKAP (Logo, Warna, Banner Desktop/Mobile, Banner Tambahan, Fokus X%/Y%) */}
      {tab === "branding" ? (
        <section className="nata-card space-y-5 p-5">
          <h2 className="text-sm font-extrabold">Branding, Warna & Fokus Banner Home</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold">URL Logo Website (Utama / Terang)</label>
              <input value={form.site_logo_url} onChange={(e) => setField("site_logo_url", e.target.value)} placeholder="https://... atau /images/..." className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">URL Logo Mode Gelap</label>
              <input value={form.site_logo_dark_url} onChange={(e) => setField("site_logo_dark_url", e.target.value)} placeholder="https://..." className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">URL Favicon</label>
              <input value={form.site_favicon_url} onChange={(e) => setField("site_favicon_url", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">URL Logo Kotak (Square Icon)</label>
              <input value={form.site_square_logo_url} onChange={(e) => setField("site_square_logo_url", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
          </div>

          <div className="grid gap-4 border-t border-[var(--nata-border)] pt-4 sm:grid-cols-3">
            {(
              [
                ["site_accent_color", "Warna Aksen Utama"],
                ["site_website_color", "Warna Website"],
                ["site_background_color", "Warna Background"],
              ] as const
            ).map(([k, lbl]) => (
              <div key={k}>
                <label className="block text-xs font-bold">{lbl}</label>
                <div className="mt-1 flex items-center gap-2">
                  <input type="color" value={form[k]} onChange={(e) => setField(k, e.target.value)} className="h-9 w-11 rounded border border-[var(--nata-border)] bg-transparent p-0.5" />
                  <input value={form[k]} onChange={(e) => setField(k, e.target.value)} className="nata-input nata-mono !text-xs" />
                </div>
              </div>
            ))}
          </div>

          {/* Banner Home Desktop, Mobile Opsional, Deskripsi & Fokus Horizontal/Vertikal % */}
          <div className="space-y-4 border-t border-[var(--nata-border)] pt-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--nata-muted)]">
              Banner Home (Desktop, Mobile Opsional & Fokus Crop)
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold">URL Banner Home Khusus Desktop</label>
                <input value={form.home_banner_image_url} onChange={(e) => setField("home_banner_image_url", e.target.value)} placeholder="https://..." className="nata-input mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">URL Banner Home Khusus Mobile (Opsional)</label>
                <input value={form.home_banner_mobile_image_url} onChange={(e) => setField("home_banner_mobile_image_url", e.target.value)} placeholder="Kosongkan untuk pakai versi desktop" className="nata-input mt-1 !text-xs" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold">Deskripsi Banner (Alt Text & Aksesibilitas)</label>
                <input value={form.home_banner_alt} onChange={(e) => setField("home_banner_alt", e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
              <div>
                <label className="flex justify-between text-xs font-bold">
                  <span>Fokus Horizontal Banner (%)</span>
                  <span className="nata-mono text-[var(--nata-accent)]">{form.home_banner_position_x}%</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={form.home_banner_position_x}
                  onChange={(e) => setField("home_banner_position_x", Number(e.target.value))}
                  className="mt-2 w-full"
                />
              </div>
              <div>
                <label className="flex justify-between text-xs font-bold">
                  <span>Fokus Vertikal Banner (%)</span>
                  <span className="nata-mono text-[var(--nata-accent)]">{form.home_banner_position_y}%</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={form.home_banner_position_y}
                  onChange={(e) => setField("home_banner_position_y", Number(e.target.value))}
                  className="mt-2 w-full"
                />
              </div>
            </div>

            {form.home_banner_image_url ? (
              <div className="overflow-hidden rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)]">
                <div className="px-3 py-1.5 text-[11px] font-semibold text-[var(--nata-muted)]">
                  Pratinjau Fokus Banner ({form.home_banner_position_x}% × {form.home_banner_position_y}%)
                </div>
                <img
                  src={form.home_banner_image_url}
                  alt={form.home_banner_alt}
                  className="h-44 w-full object-cover"
                  style={{ objectPosition: `${form.home_banner_position_x}% ${form.home_banner_position_y}%` }}
                />
              </div>
            ) : null}

            {/* Banner Tambahan 1..5 (+ gambar mobile opsional) */}
            <div className="space-y-3 border-t border-[var(--nata-border)] pt-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold">Banner Tambahan (Maks. 5 Slide + Gambar Mobile Opsional)</h4>
                  <p className="text-[11px] text-[var(--nata-muted)]">Tambahkan Banner Tambahan 1, 2, dst. untuk slider beranda.</p>
                </div>
                <button
                  type="button"
                  disabled={form.home_banner_slides.length >= 5}
                  onClick={() =>
                    setField("home_banner_slides", [
                      ...form.home_banner_slides,
                      { imageUrl: "", mobileUrl: "", alt: "", targetUrl: "/topup/mlbb" },
                    ])
                  }
                  className="nata-btn-secondary !py-1.5 !px-3 !text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Banner
                </button>
              </div>
              {form.home_banner_slides.map((slide, idx) => (
                <div key={idx} className="grid gap-2.5 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3 sm:grid-cols-2">
                  <div className="sm:col-span-2 flex items-center justify-between text-xs font-bold">
                    <span>Banner Tambahan #{idx + 1}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setField(
                          "home_banner_slides",
                          form.home_banner_slides.filter((_, i) => i !== idx),
                        )
                      }
                      className="text-rose-300 hover:underline"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    value={slide.imageUrl}
                    onChange={(e) => {
                      const arr = [...form.home_banner_slides];
                      arr[idx] = { ...slide, imageUrl: e.target.value };
                      setField("home_banner_slides", arr);
                    }}
                    placeholder="URL Gambar Desktop *"
                    className="nata-input !text-xs"
                  />
                  <input
                    value={slide.mobileUrl}
                    onChange={(e) => {
                      const arr = [...form.home_banner_slides];
                      arr[idx] = { ...slide, mobileUrl: e.target.value };
                      setField("home_banner_slides", arr);
                    }}
                    placeholder="URL Gambar Mobile (Opsional)"
                    className="nata-input !text-xs"
                  />
                  <input
                    value={slide.alt}
                    onChange={(e) => {
                      const arr = [...form.home_banner_slides];
                      arr[idx] = { ...slide, alt: e.target.value };
                      setField("home_banner_slides", arr);
                    }}
                    placeholder="Deskripsi Banner"
                    className="nata-input !text-xs"
                  />
                  <input
                    value={slide.targetUrl}
                    onChange={(e) => {
                      const arr = [...form.home_banner_slides];
                      arr[idx] = { ...slide, targetUrl: e.target.value };
                      setField("home_banner_slides", arr);
                    }}
                    placeholder="Tautan tujuan (mis. /topup/mlbb)"
                    className="nata-input !text-xs"
                  />
                </div>
              ))}
            </div>
          </div>

          <button type="button" disabled={busy} onClick={() => void saveSection("branding")} className="nata-btn-primary !text-xs">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            Simpan Branding & Banner
          </button>
        </section>
      ) : null}

      {/* 3. KONTAK & PEMILIK PEMBAYARAN MANUAL */}
      {tab === "kontak" ? (
        <section className="nata-card space-y-4 p-5">
          <h2 className="text-sm font-extrabold">Kontak Resmi, Tombol Bantuan & Pemilik Pembayaran Manual</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold">Email Support / CS</label>
              <input type="email" value={form.site_support_email} onChange={(e) => setField("site_support_email", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Nomor WhatsApp CS</label>
              <input value={form.site_whatsapp} onChange={(e) => setField("site_whatsapp", e.target.value)} placeholder="081234567890" className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Nomor Telepon Pemilik Situs</label>
              <input value={form.site_phone} onChange={(e) => setField("site_phone", e.target.value)} placeholder="08..." className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Jam Operasional</label>
              <input value={form.site_operating_hours} onChange={(e) => setField("site_operating_hours", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold">Alamat Usaha</label>
              <textarea rows={2} value={form.site_address} onChange={(e) => setField("site_address", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Teks Tombol Bantuan</label>
              <input value={form.site_help_cta_label} onChange={(e) => setField("site_help_cta_label", e.target.value)} placeholder="Hubungi kami" className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">URL Bantuan / Pusat CS</label>
              <input value={form.site_help_url} onChange={(e) => setField("site_help_url", e.target.value)} placeholder="/lacak atau https://wa.me/..." className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Instagram URL</label>
              <input value={form.instagram_url} onChange={(e) => setField("instagram_url", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">TikTok / Discord URL</label>
              <input value={form.discord_url} onChange={(e) => setField("discord_url", e.target.value)} placeholder="https://discord.gg/..." className="nata-input mt-1 !text-xs" />
            </div>
          </div>

          <div className="grid gap-4 border-t border-[var(--nata-border)] pt-4 sm:grid-cols-2">
            <div className="sm:col-span-2 text-xs font-extrabold text-[var(--nata-accent)]">
              Data Pemilik Pembayaran Manual (Privat Owner - Tidak Diekspos ke API Publik)
            </div>
            <div>
              <label className="block text-xs font-bold">Nama Pemilik Pembayaran (Owner)</label>
              <input value={form.manual_payment_holder} onChange={(e) => setField("manual_payment_holder", e.target.value)} placeholder="Nama sesuai rekening / e-wallet" className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Nomor Rekening / Pembayaran Manual</label>
              <input value={form.manual_payment_number} onChange={(e) => setField("manual_payment_number", e.target.value)} placeholder="Nomor rekening / DANA / ShopeePay" className="nata-input nata-mono mt-1 !text-xs" />
            </div>
          </div>

          <button type="button" disabled={busy} onClick={() => void saveSection("kontak")} className="nata-btn-primary !text-xs">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            Simpan Kontak & Data Pemilik
          </button>
        </section>
      ) : null}

      {/* 4. NAVIGASI */}
      {tab === "navigasi" ? (
        <section className="nata-card space-y-4 p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-extrabold">Navigasi Header & Footer</h2>
              <p className="text-xs text-[var(--nata-muted)]">Tautan penting ({NATA_PROTECTED_NAV_URLS.join(", ")}) selalu dijaga tetap aktif.</p>
            </div>
            <button
              type="button"
              onClick={() =>
                setField("site_nav_items", [
                  ...form.site_nav_items,
                  { label: "Menu Baru", url: "/daftar-harga", location: "header", sort_order: form.site_nav_items.length + 1, is_active: true, open_in_new_tab: false },
                ])
              }
              className="nata-btn-secondary !py-1.5 !px-3 !text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Tautan
            </button>
          </div>
          <div className="space-y-2">
            {form.site_nav_items.map((item, idx) => (
              <div key={idx} className="grid gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-2.5 sm:grid-cols-12 items-center">
                <input
                  value={item.label}
                  onChange={(e) => {
                    const arr = [...form.site_nav_items];
                    arr[idx] = { ...item, label: e.target.value };
                    setField("site_nav_items", arr);
                  }}
                  className="nata-input !text-xs sm:col-span-3"
                />
                <input
                  value={item.url}
                  onChange={(e) => {
                    const arr = [...form.site_nav_items];
                    arr[idx] = { ...item, url: e.target.value };
                    setField("site_nav_items", arr);
                  }}
                  className="nata-input nata-mono !text-xs sm:col-span-4"
                />
                <select
                  value={item.location}
                  onChange={(e) => {
                    const arr = [...form.site_nav_items];
                    arr[idx] = { ...item, location: e.target.value as any };
                    setField("site_nav_items", arr);
                  }}
                  className="nata-input !text-xs sm:col-span-3"
                >
                  <option value="header">Header</option>
                  <option value="footer_product">Footer Produk</option>
                  <option value="footer_help">Footer Bantuan</option>
                  <option value="footer_legal">Footer Legal</option>
                </select>
                <div className="flex items-center justify-end gap-2 sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={item.is_active}
                    onChange={(e) => {
                      const arr = [...form.site_nav_items];
                      arr[idx] = { ...item, is_active: e.target.checked };
                      setField("site_nav_items", arr);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setField("site_nav_items", form.site_nav_items.filter((_, i) => i !== idx))}
                    className="text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button type="button" disabled={busy} onClick={() => void saveSection("navigasi")} className="nata-btn-primary !text-xs">
            Simpan Navigasi
          </button>
        </section>
      ) : null}

      {/* 5. SEO LENGKAP 1:1 EBRYSTORE */}
      {tab === "seo" ? (
        <section className="nata-card space-y-4 p-5">
          <h2 className="text-sm font-extrabold">SEO, Open Graph, Twitter/X Card & Verifikasi Mesin Pencari</h2>
          <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3.5">
            <div className="text-[11px] text-[var(--nata-muted)]">{form.seo_canonical_base}</div>
            <div className="text-sm font-bold text-[var(--nata-accent)]">{form.seo_default_title}</div>
            <div className="mt-0.5 text-xs text-[var(--nata-muted)]">{form.seo_default_description}</div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold">Meta Title Default</label>
              <input value={form.seo_default_title} onChange={(e) => setField("seo_default_title", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Title Template (gunakan %s)</label>
              <input value={form.seo_title_template} onChange={(e) => setField("seo_title_template", e.target.value)} placeholder="%s | NataGamestore" className="nata-input mt-1 !text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold">Meta Description Default</label>
              <textarea rows={2} value={form.seo_default_description} onChange={(e) => setField("seo_default_description", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold">Keywords (pisahkan koma)</label>
              <input value={form.seo_keywords} onChange={(e) => setField("seo_keywords", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Canonical Base URL</label>
              <input value={form.seo_canonical_base} onChange={(e) => setField("seo_canonical_base", e.target.value)} placeholder="https://natagamestore.com" className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Robots Policy</label>
              <select value={form.seo_robots} onChange={(e) => setField("seo_robots", e.target.value as any)} className="nata-input mt-1 !text-xs">
                <option value="index, follow">index, follow (Izinkan Google Mengindeks)</option>
                <option value="noindex, nofollow">noindex, nofollow (Sembunyikan dari Pencarian)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold">Open Graph Title</label>
              <input value={form.seo_og_title} onChange={(e) => setField("seo_og_title", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Tipe Kartu Twitter / X</label>
              <select value={form.seo_twitter_card} onChange={(e) => setField("seo_twitter_card", e.target.value as any)} className="nata-input mt-1 !text-xs">
                <option value="summary_large_image">summary_large_image (Gambar Lebar)</option>
                <option value="summary">summary (Ringkas)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold">Open Graph Description</label>
              <textarea rows={2} value={form.seo_og_description} onChange={(e) => setField("seo_og_description", e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold">Open Graph Image URL</label>
              <input value={form.seo_og_image} onChange={(e) => setField("seo_og_image", e.target.value)} placeholder="https://..." className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Google Search Console Verification</label>
              <input value={form.seo_google_verification} onChange={(e) => setField("seo_google_verification", e.target.value)} placeholder="Kode meta google-site-verification" className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Bing Webmaster Verification</label>
              <input value={form.seo_bing_verification} onChange={(e) => setField("seo_bing_verification", e.target.value)} placeholder="Kode meta msvalidate.01" className="nata-input nata-mono mt-1 !text-xs" />
            </div>
          </div>
          <button type="button" disabled={busy} onClick={() => void saveSection("seo")} className="nata-btn-primary !text-xs">
            Simpan Pengaturan SEO
          </button>
        </section>
      ) : null}

      {/* 6. STOREFRONT TOP-UP */}
      {tab === "storefront" ? (
        <section className="nata-card space-y-4 p-5">
          <h2 className="text-sm font-extrabold">Konfigurasi Storefront Web Top-Up</h2>
          <div className="grid gap-3 sm:grid-cols-2 text-xs">
            {(
              [
                ["storefront_show_catalog_public", "Tampilkan Katalog Game & PPOB ke Publik"],
                ["storefront_show_ppob", "Tampilkan Kategori PPOB (Pulsa, Data, PLN, E-Wallet)"],
                ["storefront_show_flash_sale", "Tampilkan Seksi Nata Gaming Fest / Flash Sale"],
                ["storefront_show_quick_topup", "Tampilkan Kotak TOP UP KILAT di Beranda Kanan"],
                ["storefront_show_explore", "Tampilkan Seksi Explore (Artikel, Turnamen, Livescore)"],
                ["storefront_show_strike_price", "Tampilkan Harga Coret pada Promo"],
                ["storefront_show_stock_badge", "Tampilkan Badge Status Stok / Gangguan"],
              ] as const
            ).map(([k, lbl]) => (
              <label key={k} className="flex items-center gap-2.5 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2.5 font-semibold">
                <input type="checkbox" checked={Boolean(form[k])} onChange={(e) => setField(k, e.target.checked as never)} />
                <span>{lbl}</span>
              </label>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold">Jumlah Game Unggulan Awal di Beranda</label>
              <input type="number" min={4} max={24} value={form.storefront_featured_games} onChange={(e) => setField("storefront_featured_games", Number(e.target.value))} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Urutan Default Katalog</label>
              <select value={form.storefront_default_sort} onChange={(e) => setField("storefront_default_sort", e.target.value as any)} className="nata-input mt-1 !text-xs">
                <option value="popular">Game Populer Teratas</option>
                <option value="manual">Urutan Manual Admin</option>
                <option value="name">Abjad A–Z</option>
                <option value="newest">Terbaru Ditambahkan</option>
              </select>
            </div>
          </div>
          <button type="button" disabled={busy} onClick={() => void saveSection("storefront")} className="nata-btn-primary !text-xs">
            Simpan Storefront
          </button>
        </section>
      ) : null}

      {/* 7. TRANSAKSI & ORDER WEB TOP-UP */}
      {tab === "transaksi" ? (
        <section className="nata-card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold">Pengaturan Order & Pembayaran Web Top-Up</h2>
            <div className="flex gap-2">
              <a href={resolveNataHref("/admin/pembayaran")} className="nata-btn-secondary !py-1.5 !px-3 !text-xs">
                Atur ShopeePay QRIS (:3046)
              </a>
              <a href={resolveNataHref("/admin/m/fee-rules")} className="nata-btn-secondary !py-1.5 !px-3 !text-xs">
                Biaya Admin Berjenjang
              </a>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-bold">Kedaluwarsa Order (Menit)</label>
              <input type="number" value={form.order_expiry_minutes} onChange={(e) => setField("order_expiry_minutes", Number(e.target.value))} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Kedaluwarsa QRIS (Menit)</label>
              <input type="number" value={form.qris_expiry_minutes} onChange={(e) => setField("qris_expiry_minutes", Number(e.target.value))} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Prefix Nomor Invoice</label>
              <input value={form.invoice_number_prefix} onChange={(e) => setField("invoice_number_prefix", e.target.value)} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Minimal Nominal Order (Rp)</label>
              <input type="number" value={form.order_min_amount_idr} onChange={(e) => setField("order_min_amount_idr", Number(e.target.value))} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Maksimal QRIS UMI 0% (Rp)</label>
              <input type="number" value={form.order_max_umi_amount_idr} onChange={(e) => setField("order_max_umi_amount_idr", Number(e.target.value))} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Batas Waktu Pengajuan Refund (Jam)</label>
              <input type="number" value={form.refund_window_hours} onChange={(e) => setField("refund_window_hours", Number(e.target.value))} className="nata-input nata-mono mt-1 !text-xs" />
            </div>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
            {(
              [
                ["qris_shopeepay_active", "Aktifkan Payment Gateway ShopeePay QRIS Otomatis (0% MDR)"],
                ["manual_payment_active", "Aktifkan Pembayaran Manual Fallback (Rekening Owner)"],
                ["auto_cancel_unpaid", "Batalkan Otomatis Tagihan Belum Dibayar Saat Kedaluwarsa"],
                ["auto_retry_digiflazz", "Coba Kirim Ulang Otomatis Saat Supplier Timeout Sementara"],
              ] as const
            ).map(([k, lbl]) => (
              <label key={k} className="flex items-center gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2.5 font-semibold">
                <input type="checkbox" checked={Boolean(form[k])} onChange={(e) => setField(k, e.target.checked as never)} />
                <span>{lbl}</span>
              </label>
            ))}
          </div>
          <button type="button" disabled={busy} onClick={() => void saveSection("transaksi")} className="nata-btn-primary !text-xs">
            Simpan Pengaturan Transaksi
          </button>
        </section>
      ) : null}

      {/* 8. FITUR TOKO */}
      {tab === "fitur" ? (
        <section className="nata-card space-y-4 p-5">
          <h2 className="text-sm font-extrabold">Saklar Fitur Website Top-Up</h2>
          <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
            {(
              [
                ["feature_guest_checkout", "Guest Checkout (Beli Tanpa Daftar Akun)"],
                ["feature_member_login", "Akun Member Ringan & Riwayat Lintas Perangkat"],
                ["feature_rewards_points", "Sistem Poin Reward & Tukar Hadiah"],
                ["feature_referral_affiliate", "Program Kode Referral & Afiliasi Kreator"],
                ["feature_voucher_promo", "Kode Voucher Diskon di Checkout"],
                ["feature_flash_sale", "Flash Sale & Nata Gaming Fest"],
                ["feature_explore_articles", "Halaman Penuh Artikel & Panduan Game"],
                ["feature_tournaments", "Pendaftaran Turnamen Komunitas"],
                ["feature_livescore", "Livescore Pertandingan Esports"],
                ["feature_ppob_services", "Layanan PPOB (Pulsa, Data, PLN, E-Wallet)"],
                ["feature_wa_receipt", "Pengiriman Struk Otomatis via WhatsApp Gateway"],
                ["feature_email_receipt", "Pengiriman Struk Otomatis via Email SMTP/Mailgun"],
              ] as const
            ).map(([k, lbl]) => (
              <label key={k} className="flex items-center gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2.5 font-semibold">
                <input type="checkbox" checked={Boolean(form[k])} onChange={(e) => setField(k, e.target.checked as never)} />
                <span>{lbl}</span>
              </label>
            ))}
          </div>
          <button type="button" disabled={busy} onClick={() => void saveSection("fitur")} className="nata-btn-primary !text-xs">
            Simpan Fitur Toko
          </button>
        </section>
      ) : null}

      {/* 9. MAINTENANCE & LEGAL */}
      {tab === "maintenance" ? (
        <div className="space-y-5">
          <section className="nata-card space-y-4 p-5">
            <h2 className="text-sm font-extrabold">Mode Maintenance Khusus NataGamestore</h2>
            <label className="flex items-center gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs font-bold text-amber-300">
              <input type="checkbox" checked={form.maintenance_active} onChange={(e) => setField("maintenance_active", e.target.checked)} />
              Aktifkan Mode Tutup Sementara (Tidak Memengaruhi Ebrystore)
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold">Judul Halaman Maintenance</label>
                <input value={form.maintenance_title} onChange={(e) => setField("maintenance_title", e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Estimasi Selesai (ETA)</label>
                <input value={form.maintenance_eta} onChange={(e) => setField("maintenance_eta", e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold">Pesan ke Pengunjung</label>
                <textarea rows={2} value={form.maintenance_message} onChange={(e) => setField("maintenance_message", e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
            </div>
            <button type="button" disabled={busy} onClick={() => void saveSection("maintenance")} className="nata-btn-primary !text-xs">
              Simpan Pengaturan Maintenance
            </button>
          </section>

          <section className="nata-card space-y-4 p-5">
            <h2 className="text-sm font-extrabold">Dokumen Legal (Syarat & Ketentuan + Privasi)</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold">Syarat & Ketentuan</label>
                <textarea rows={5} value={form.terms_markdown} onChange={(e) => setField("terms_markdown", e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
              <div>
                <label className="block text-xs font-bold">Kebijakan Privasi</label>
                <textarea rows={5} value={form.privacy_markdown} onChange={(e) => setField("privacy_markdown", e.target.value)} className="nata-input mt-1 !text-xs" />
              </div>
            </div>
            <button type="button" disabled={busy} onClick={() => void saveSection("legal")} className="nata-btn-secondary !text-xs">
              Simpan Dokumen Legal
            </button>
          </section>
        </div>
      ) : null}
    </NataAdminShell>
  );
}
