import { Link } from "@tanstack/react-router";
import { ArrowUpRight, ShoppingBag } from "lucide-react";

import { useSession } from "@/hooks/use-session";
import { useSiteNav, useWebsiteSettings } from "@/hooks/use-website-settings";
import { isRenderableImageUrl, optimizedMediaUrl, safeExternalHref } from "@/lib/utils";
import type { NavLocation } from "@/lib/website-settings";

function FooterNav({ label, location }: { label: string; location: NavLocation }) {
  const { user } = useSession();
  const items = useSiteNav(location, Boolean(user));
  if (!items.length) return null;
  return (
    <nav aria-label={label} className="min-w-0">
      <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </h2>
      <ul className="mt-3 space-y-0.5 text-sm">
        {items.map((item) => (
          <li key={`${item.url}-${item.label}`}>
            <Link
              to={item.url as string}
              target={item.open_in_new_tab ? "_blank" : undefined}
              rel={item.open_in_new_tab ? "noopener noreferrer" : undefined}
              className="group inline-flex min-h-11 w-fit max-w-full items-center gap-1 rounded-md py-2 text-foreground/80 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span className="break-words underline-offset-4 group-hover:underline">
                {item.label}
              </span>
              {item.open_in_new_tab ? (
                <ArrowUpRight
                  className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Footer bergaya Nexiron:
 * - Kartu footer putih elevasi membulat (`rounded-[28px]`) berisi identitas, kontak, dan 4 kolom tautan.
 * - Di bawah kartu mengambang, watermark tipografi raksasa nama brand terpotong halus di tepi bawah.
 */
export function SiteFooter() {
  const settings = useWebsiteSettings();
  const storeName = String(settings.store_name ?? "Ebrystore");
  const businessName = String(settings.site_business_name ?? "Ebrystore");
  const logoUrl = isRenderableImageUrl(settings.site_logo_url)
    ? String(settings.site_logo_url)
    : null;

  return (
    <footer className="pb-safe relative overflow-x-clip border-t border-border/70 bg-surface/65 pb-16 pt-8 text-foreground dark:bg-background sm:pt-12 lg:pb-0">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 2xl:max-w-[88rem]">
        {/* Kartu Footer Mengambang Elevasi (Nexiron signature) */}
        <div className="home-float-card relative z-10 rounded-[28px] px-6 py-10 sm:px-10 sm:py-12 lg:px-12">
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,2fr)] lg:gap-16">
            <div className="min-w-0">
              <Link
                to="/"
                className="inline-flex min-h-11 items-center gap-2.5 rounded-xl font-display text-2xl font-bold tracking-[-0.035em] text-foreground transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span className="home-squircle-icon grid size-9 shrink-0 place-items-center rounded-[12px]">
                  {logoUrl ? (
                    <img
                      src={optimizedMediaUrl(logoUrl, 128)}
                      alt=""
                      width={22}
                      height={22}
                      decoding="async"
                      className="size-5.5 object-contain"
                    />
                  ) : (
                    <ShoppingBag className="size-4 text-primary" aria-hidden="true" />
                  )}
                </span>
                <span>{storeName}</span>
              </Link>

              {settings.site_tagline ? (
                <p className="mt-2 text-sm font-medium text-foreground/85">
                  {String(settings.site_tagline)}
                </p>
              ) : null}

              <p className="mt-2.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
                {settings.site_description
                  ? String(settings.site_description)
                  : "Ekosistem produk digital, jasa seller, Teras & Klip, TerasPPOB 24 jam, serta chat transaksi dalam satu platform terpadu."}
              </p>

              {/* Kontak dukungan bila diisi di pengaturan website */}
              <div className="mt-5 space-y-1 border-t border-border/70 pt-4 text-sm text-muted-foreground">
                {settings.site_support_email ? (
                  <a
                    className="inline-flex min-h-11 w-fit max-w-full items-center rounded-md font-medium text-foreground/85 underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    href={`mailto:${settings.site_support_email}`}
                  >
                    <span className="break-all">{String(settings.site_support_email)}</span>
                  </a>
                ) : null}
                {settings.site_whatsapp ? (
                  <p className="break-words text-xs leading-relaxed">
                    WhatsApp {String(settings.site_whatsapp)}
                  </p>
                ) : null}
                {settings.site_phone ? (
                  <p className="break-words text-xs leading-relaxed">
                    Telepon {String(settings.site_phone)}
                  </p>
                ) : null}
                {settings.site_address ? (
                  <p className="break-words text-xs leading-relaxed">
                    {String(settings.site_address)}
                  </p>
                ) : null}
                {settings.site_operating_hours ? (
                  <p className="pt-1 text-xs leading-relaxed text-muted-foreground">
                    {String(settings.site_operating_hours)}
                  </p>
                ) : null}
                {safeExternalHref(settings.site_help_url) ? (
                  <a
                    href={safeExternalHref(settings.site_help_url)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-1 rounded-md text-xs font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span>Pusat bantuan</span>
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-8 gap-y-8 sm:grid-cols-4">
              <FooterNav label="Produk" location="footer_product" />
              <FooterNav label="Layanan" location="footer_service" />
              <FooterNav label="Akun & bantuan" location="footer_help" />
              <FooterNav label="Kebijakan" location="footer_legal" />
            </div>
          </div>

          {/* Lajur bawah kartu: garis tipis + hak cipta & catatan transaksi */}
          <div className="mt-10 flex flex-col gap-2 border-t border-border/80 pt-6 text-xs leading-relaxed text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <p className="font-medium text-foreground/75">
              © {new Date().getFullYear()} {businessName}
            </p>
            <p className="max-w-lg">
              Periksa detail produk, lingkup jasa, dan ketentuan transaksi sebelum memesan.
            </p>
          </div>
        </div>
      </div>

      {/* Watermark Tipografi Raksasa Terpotong Halus di Dasar Footer (Nexiron signature, strictly decorative) */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none overflow-hidden px-2 pt-3 text-center sm:pt-4"
      >
        <p className="home-footer-watermark mx-auto max-w-[92rem] truncate font-display font-bold">
          {storeName}
        </p>
      </div>
    </footer>
  );
}
