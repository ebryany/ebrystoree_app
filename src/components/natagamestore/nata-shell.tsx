import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  FileText,
  Gamepad2,
  Menu,
  MessageCircle,
  Search,
  ShieldCheck,
  X,
} from "@/components/icons/lucide-compat";
import { safeExternalHref } from "@/lib/utils";
import {
  DEFAULT_NATA_BRAND_SETTINGS,
  normalizeWhatsappNumber,
  resolveNataHref,
  type NataBrandSettings,
} from "@/lib/natagamestore/types";

interface NataShellProps {
  brand?: NataBrandSettings | null;
  children: ReactNode;
  embeddedInEbrystore?: boolean;
  onQuickSearch?: (query: string) => void;
  searchValue?: string;
}

function buildWhatsappUrl(rawPhone: string, brandName: string): string | null {
  const norm = normalizeWhatsappNumber(rawPhone);
  if (!/^08[0-9]{8,12}$/.test(norm)) return null;
  const intl = `62${norm.slice(1)}`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(`Halo CS ${brandName}, saya butuh bantuan transaksi.`)}`;
}

/** Native <dialog> dengan fallback light-dismiss berbasis koordinat pointer (Safari compatible). */
export function NataNativeDialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, [onClose]);

  return (
    <dialog
      ref={ref}
      className="nata-dialog"
      aria-labelledby="nata-dialog-heading"
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--nata-border)] px-5 py-4">
        <h1 id="nata-dialog-heading" className="text-base font-bold text-[var(--nata-text)]">
          {title}
        </h1>
        <form method="dialog">
          <button
            type="submit"
            value="close"
            autoFocus
            aria-label="Tutup dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </form>
      </div>
      <div className="max-h-[72vh] overflow-y-auto px-5 py-4 text-sm leading-relaxed text-[var(--nata-muted)]">
        {children}
      </div>
    </dialog>
  );
}

export function NataShell({
  brand: rawBrand,
  children,
  embeddedInEbrystore = false,
  onQuickSearch,
  searchValue = "",
}: NataShellProps) {
  const brand = rawBrand ?? DEFAULT_NATA_BRAND_SETTINGS;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [legalDialog, setLegalDialog] = useState<"terms" | "privacy" | null>(null);

  const waHref = buildWhatsappUrl(brand.whatsapp_cs, brand.brand_name);
  const igHref = safeExternalHref(brand.instagram_url);
  const ttHref = safeExternalHref(brand.tiktok_url);
  const dcHref = safeExternalHref(brand.discord_url);

  const rootStyle = {
    "--nata-accent": brand.accent_color || "#38BDF8",
    "--nata-gold": brand.secondary_accent || "#F59E0B",
  } as React.CSSProperties;

  const homeHref = resolveNataHref("/");
  const trackHref = resolveNataHref("/lacak");
  const priceHref = resolveNataHref("/daftar-harga");

  return (
    <div className="nata-root flex min-h-dvh flex-col" style={rootStyle}>
      {/* Strip Pengumuman Brand (hanya bila aktif & berisi teks) */}
      {brand.announcement_active && brand.announcement_text.trim() ? (
        <div className="nata-no-print border-b border-[var(--nata-border)] bg-[#0f1623] px-4 py-2 text-center text-xs font-medium text-[var(--nata-muted)]">
          <div className="mx-auto flex max-w-6xl items-center justify-center gap-2">
            <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--nata-emerald)]" />
            <span className="truncate">{brand.announcement_text}</span>
          </div>
        </div>
      ) : null}

      {/* Header Navbar NataGamestore */}
      <header className="nata-no-print sticky top-0 z-40 border-b border-[var(--nata-border)] bg-[#0b0e14]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-3 min-w-0">
            {embeddedInEbrystore ? (
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                title="Kembali ke Ebrystore"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Ebrystore</span>
              </Link>
            ) : null}

            <a
              href={homeHref}
              className="flex items-center gap-2.5 min-w-0 focus-visible:outline-none"
            >
              {brand.logo_dark_url || brand.logo_url ? (
                <img
                  src={brand.logo_dark_url || brand.logo_url}
                  alt={brand.brand_name}
                  className="h-8 w-8 rounded-lg object-cover border border-[var(--nata-border)]"
                />
              ) : (
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-extrabold text-sm"
                  style={{ backgroundColor: "var(--nata-accent)", color: "var(--nata-accent-ink)" }}
                >
                  {brand.brand_name.slice(0, 2).toUpperCase()}
                </span>
              )}
              <div className="min-w-0">
                <span className="nata-display block truncate text-base font-bold leading-tight text-[var(--nata-text)]">
                  {brand.brand_name}
                </span>
                <span className="hidden sm:block truncate text-[11px] text-[var(--nata-muted)]">
                  Top-Up Instan 24 Jam
                </span>
              </div>
            </a>
          </div>

          {/* Search desktop bila handler tersedia */}
          {onQuickSearch ? (
            <div className="hidden md:flex flex-1 max-w-sm items-center">
              <div className="relative w-full">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]" />
                <input
                  type="search"
                  value={searchValue}
                  onChange={(e) => onQuickSearch(e.target.value)}
                  placeholder="Cari game, voucher, pulsa, PLN..."
                  aria-label="Cari game atau layanan"
                  className="nata-input !py-2 !pl-9 !text-sm"
                />
              </div>
            </div>
          ) : null}

          {/* Navigasi Desktop */}
          <nav aria-label="Navigasi utama" className="hidden md:flex items-center gap-1.5">
            <a
              href={homeHref}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-[var(--nata-muted)] hover:bg-[var(--nata-surface)] hover:text-[var(--nata-text)]"
            >
              <Gamepad2 className="h-4 w-4" />
              Top-Up
            </a>
            <a
              href={trackHref}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-[var(--nata-muted)] hover:bg-[var(--nata-surface)] hover:text-[var(--nata-text)]"
            >
              <Search className="h-4 w-4" />
              Lacak Pesanan
            </a>
            <a
              href={priceHref}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-[var(--nata-muted)] hover:bg-[var(--nata-surface)] hover:text-[var(--nata-text)]"
            >
              <FileText className="h-4 w-4" />
              Daftar Harga
            </a>
            {waHref ? (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] px-3 py-2 text-xs font-semibold text-[var(--nata-text)] hover:bg-[var(--nata-surface-2)]"
              >
                <MessageCircle className="h-3.5 w-3.5 text-[var(--nata-emerald)]" />
                Bantuan CS
              </a>
            ) : null}
          </nav>

          {/* Tombol Mobile */}
          <div className="flex items-center gap-2 md:hidden">
            <a
              href={trackHref}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--nata-text)]"
            >
              <Search className="h-3.5 w-3.5" />
              Lacak
            </a>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? "Tutup menu" : "Buka menu"}
              aria-expanded={mobileMenuOpen}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-text)]"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Drawer Mobile */}
        {mobileMenuOpen ? (
          <div className="border-t border-[var(--nata-border)] bg-[var(--nata-surface)] px-4 py-3 md:hidden">
            <div className="flex flex-col gap-1">
              <a
                href={homeHref}
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold text-[var(--nata-text)] hover:bg-[var(--nata-surface-2)]"
              >
                <Gamepad2 className="h-4 w-4 text-[var(--nata-accent)]" />
                Beranda Top-Up
              </a>
              <a
                href={trackHref}
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold text-[var(--nata-text)] hover:bg-[var(--nata-surface-2)]"
              >
                <Search className="h-4 w-4 text-[var(--nata-accent)]" />
                Lacak Pesanan
              </a>
              <a
                href={priceHref}
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold text-[var(--nata-text)] hover:bg-[var(--nata-surface-2)]"
              >
                <FileText className="h-4 w-4 text-[var(--nata-accent)]" />
                Daftar Harga
              </a>
              {waHref ? (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 flex items-center gap-2.5 rounded-lg border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] px-3 py-2.5 text-sm font-semibold text-[var(--nata-text)]"
                >
                  <MessageCircle className="h-4 w-4 text-[var(--nata-emerald)]" />
                  Hubungi CS WhatsApp
                </a>
              ) : null}
            </div>
          </div>
        ) : null}
      </header>

      {/* Konten Utama atau Layar Maintenance Khusus NataGamestore */}
      <main className="flex-1">
        {brand.maintenance_mode ? (
          <div className="mx-auto max-w-xl px-4 py-20 text-center">
            <div className="nata-card p-8">
              <ShieldCheck className="mx-auto h-10 w-10 text-[var(--nata-gold)]" />
              <h1 className="mt-4 text-xl font-bold text-[var(--nata-text)]">
                {brand.brand_name} Sedang Pemeliharaan
              </h1>
              <p className="mt-2 text-sm text-[var(--nata-muted)]">{brand.maintenance_message}</p>
              {waHref ? (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="nata-btn-primary mt-6"
                >
                  <MessageCircle className="h-4 w-4" />
                  Hubungi CS WhatsApp
                </a>
              ) : null}
            </div>
          </div>
        ) : (
          children
        )}
      </main>

      {/* Footer Brand NataGamestore (tanpa dead links) */}
      <footer className="nata-no-print mt-16 border-t border-[var(--nata-border)] bg-[#090c11]">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-2.5">
              <span
                className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-extrabold"
                style={{ backgroundColor: "var(--nata-accent)", color: "var(--nata-accent-ink)" }}
              >
                {brand.brand_name.slice(0, 2).toUpperCase()}
              </span>
              <span className="nata-display text-base font-bold text-[var(--nata-text)]">
                {brand.brand_name}
              </span>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[var(--nata-muted)]">{brand.tagline}</p>
            <p className="mt-2 text-xs text-[var(--nata-subtle)]">{brand.operational_hours}</p>
          </div>

          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--nata-muted)]">
              Navigasi Cepat
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-[var(--nata-muted)]">
              <li>
                <a href={homeHref} className="hover:text-[var(--nata-text)]">
                  Katalog Top-Up Game
                </a>
              </li>
              <li>
                <a href={trackHref} className="hover:text-[var(--nata-text)]">
                  Lacak Pesanan Tanpa Login
                </a>
              </li>
              <li>
                <a href={priceHref} className="hover:text-[var(--nata-text)]">
                  Daftar Harga Real-Time
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--nata-muted)]">
              Bantuan & Legal
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-[var(--nata-muted)]">
              <li>
                <button
                  type="button"
                  onClick={() => setLegalDialog("terms")}
                  className="hover:text-[var(--nata-text)]"
                >
                  Syarat & Ketentuan
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setLegalDialog("privacy")}
                  className="hover:text-[var(--nata-text)]"
                >
                  Kebijakan Privasi
                </button>
              </li>
              {waHref ? (
                <li>
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-[var(--nata-text)]"
                  >
                    WhatsApp CS Resmi
                  </a>
                </li>
              ) : null}
              {brand.support_email ? (
                <li>
                  <a href={`mailto:${brand.support_email}`} className="hover:text-[var(--nata-text)]">
                    {brand.support_email}
                  </a>
                </li>
              ) : null}
              {(igHref || ttHref || dcHref) ? (
                <li className="flex flex-wrap gap-3 pt-1">
                  {igHref ? (
                    <a href={igHref} target="_blank" rel="noopener noreferrer" className="text-xs text-[var(--nata-accent)] hover:underline">
                      Instagram
                    </a>
                  ) : null}
                  {ttHref ? (
                    <a href={ttHref} target="_blank" rel="noopener noreferrer" className="text-xs text-[var(--nata-accent)] hover:underline">
                      TikTok
                    </a>
                  ) : null}
                  {dcHref ? (
                    <a href={dcHref} target="_blank" rel="noopener noreferrer" className="text-xs text-[var(--nata-accent)] hover:underline">
                      Discord
                    </a>
                  ) : null}
                </li>
              ) : null}
            </ul>
          </div>
        </div>

        <div className="border-t border-[var(--nata-border)] px-4 py-4">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 text-xs text-[var(--nata-subtle)]">
            <span>
              © {new Date().getFullYear()} {brand.brand_name} ({brand.domain}). Seluruh hak cipta dilindungi.
            </span>
            <span>Pembayaran QRIS Otomatis · Struk SN Resmi</span>
          </div>
        </div>
      </footer>

      <NataNativeDialog
        open={legalDialog === "terms"}
        onClose={() => setLegalDialog(null)}
        title={`Syarat & Ketentuan ${brand.brand_name}`}
      >
        <div className="whitespace-pre-line">{brand.terms_markdown}</div>
      </NataNativeDialog>

      <NataNativeDialog
        open={legalDialog === "privacy"}
        onClose={() => setLegalDialog(null)}
        title={`Kebijakan Privasi ${brand.brand_name}`}
      >
        <div className="whitespace-pre-line">{brand.privacy_markdown}</div>
      </NataNativeDialog>
    </div>
  );
}
