import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "@/components/icons/lucide-compat";

import { useSession } from "@/hooks/use-session";
import { useSiteNav, useWebsiteSettings } from "@/hooks/use-website-settings";
import { isRenderableImageUrl, optimizedMediaUrl, safeExternalHref } from "@/lib/utils";
import { EbryBrandMark } from "@/components/ebry/ebry-logo";
import type { NavLocation } from "@/lib/website-settings";

function FooterNav({ label, location }: { label: string; location: NavLocation }) {
  const { user } = useSession();
  const items = useSiteNav(location, Boolean(user));
  if (!items.length) return null;
  return (
    <nav aria-label={label} className="min-w-0">
      <h2 className="text-xs font-semibold tracking-[0.04em] text-muted-foreground">{label}</h2>
      <ul className="mt-3 space-y-0.5 text-sm">
        {items.map((item) => (
          <li key={`${item.url}-${item.label}`}>
            <Link
              to={item.url as string}
              target={item.open_in_new_tab ? "_blank" : undefined}
              rel={item.open_in_new_tab ? "noopener noreferrer" : undefined}
              className="group inline-flex min-h-10 w-fit max-w-full items-center gap-1 rounded-md py-1.5 text-foreground/85 transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
 * Footer arsitektural minimalis Ebrystore:
 * menapak rata pada kanvas tanpa kartu mengambang maupun watermark dekoratif.
 */
export function SiteFooter() {
  const settings = useWebsiteSettings();
  const storeName = String(settings.store_name ?? "Ebrystore");
  const businessName = String(settings.site_business_name ?? "Ebrystore");
  const logoUrl = isRenderableImageUrl(settings.site_logo_url)
    ? String(settings.site_logo_url)
    : null;

  return (
    <footer className="pb-safe border-t border-border bg-background pb-16 pt-12 text-foreground sm:pt-14 lg:pb-12">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 2xl:max-w-[88rem]">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,2fr)] lg:gap-16">
          <div className="min-w-0">
            <Link
              to="/"
              className="inline-flex min-h-11 items-center gap-2.5 rounded-lg font-display text-lg font-bold tracking-[-0.03em] text-foreground transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {logoUrl ? (
                <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-surface">
                  <img
                    src={optimizedMediaUrl(logoUrl, 128)}
                    alt=""
                    width={20}
                    height={20}
                    decoding="async"
                    className="size-5 object-contain"
                  />
                </span>
              ) : (
                <EbryBrandMark className="size-8 shrink-0" />
              )}
              <span>{storeName}</span>
            </Link>

            {settings.site_tagline ? (
              <p className="mt-2.5 text-sm font-medium text-foreground/85">
                {String(settings.site_tagline)}
              </p>
            ) : null}

            <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
              {settings.site_description
                ? String(settings.site_description)
                : "Satu ruang untuk konten Teras & Klip, produk digital siap unduh, jasa seller ber-escrow, TerasPPOB 24 jam, dan chat toko."}
            </p>

            {(settings.site_support_email ||
              settings.site_whatsapp ||
              settings.site_phone ||
              settings.site_address ||
              settings.site_operating_hours ||
              safeExternalHref(settings.site_help_url)) ? (
              <div className="mt-5 space-y-1 border-t border-border pt-4 text-sm text-muted-foreground">
                {settings.site_support_email ? (
                  <a
                    className="inline-flex min-h-10 w-fit max-w-full items-center rounded-md font-medium text-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
                    className="inline-flex min-h-10 items-center gap-1 rounded-md text-xs font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span>Pusat bantuan</span>
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-x-8 gap-y-8 sm:grid-cols-4">
            <FooterNav label="Produk" location="footer_product" />
            <FooterNav label="Layanan" location="footer_service" />
            <FooterNav label="Akun & bantuan" location="footer_help" />
            <FooterNav label="Kebijakan" location="footer_legal" />
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-2 border-t border-border pt-6 text-xs leading-relaxed text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p className="font-medium text-foreground/80">
            © {new Date().getFullYear()} {businessName}
          </p>
          <p className="max-w-lg">
            Periksa detail produk, lingkup jasa, dan ketentuan transaksi sebelum memesan.
          </p>
        </div>
      </div>
    </footer>
  );
}
