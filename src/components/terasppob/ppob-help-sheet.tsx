import { useEffect, useId, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronDown, ExternalLink, HelpCircle, ShieldCheck, X } from "lucide-react";

const FAQ_ITEMS = [
  {
    q: "Bagaimana cara kerja jaminan Auto-Refund 100%?",
    a: "Jika transaksi pulsa, paket data, token PLN, atau e-wallet gagal permanen dari pihak operator, dana transaksi secara otomatis dikembalikan utuh ke Saldo Ebrystore kamu tanpa perlu mengajukan klaim manual.",
  },
  {
    q: "Di mana saya melihat 20 digit Token PLN atau SN Pulsa?",
    a: "Segera setelah pembayaran berhasil, nomor SN atau 20 digit Token PLN tampil langsung di layar Struk TerasPPOB, tersimpan di menu Riwayat, serta dikirim otomatis ke WhatsApp terdaftar bila aktif.",
  },
  {
    q: "Kenapa beberapa produk PLN atau pulsa tidak tersedia di tengah malam?",
    a: "Beberapa operator memiliki jam cut-off rekonsiliasi harian (biasanya sekitar 23.45 sampai 00.15 WIB). Produk yang sedang cut-off ditandai otomatis agar kamu tidak terlanjur membayar saat provider tutup.",
  },
  {
    q: "Apakah saldo TerasPPOB terpisah dari saldo Ebrystore?",
    a: "Tidak. TerasPPOB menggunakan Saldo Ebrystore yang sama. Saldo hasil Top Up atau Auto-Refund dapat langsung dipakai untuk membeli pulsa, token listrik, maupun produk digital di marketplace Ebrystore.",
  },
] as const;

/**
 * Sheet bantuan ringkas bertema gelap khusus TerasPPOB (tombol `?` di Beranda).
 * Tetap menyediakan tautan keluar ke Pusat Bantuan penuh Ebrystore bila dibutuhkan.
 */
export function PpobHelpSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        onClose();
      }}
      className="teras-sheet-dialog fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-[var(--ppob-bg)] p-0 text-[var(--ppob-text)] sm:m-auto sm:h-fit sm:max-h-[86dvh] sm:w-[min(100dvw-2rem,28rem)] sm:rounded-[28px] sm:border sm:border-[var(--ppob-line-strong)] sm:shadow-[var(--ppob-shadow-shell)]"
    >
      <div className="flex h-full flex-col sm:h-auto sm:max-h-[86dvh]">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--ppob-line)] px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-full bg-[var(--ppob-green-tint)] text-[#0E7C71]">
              <HelpCircle className="size-5" aria-hidden="true" />
            </span>
            <h1 id={titleId} className="font-display text-lg font-bold tracking-tight">
              Bantuan TerasPPOB
            </h1>
          </div>
          <button
            type="button"
            autoFocus
            onClick={() => dialogRef.current?.close()}
            aria-label="Tutup bantuan TerasPPOB"
            className="grid size-10 place-items-center rounded-full text-[var(--ppob-muted)] transition-colors hover:bg-[var(--ppob-hover)] hover:text-[var(--ppob-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain p-4">
          <div className="flex items-center gap-3 rounded-2xl border border-[var(--ppob-select)]/35 bg-[var(--ppob-green-tint)] px-3.5 py-3">
            <ShieldCheck className="size-5 shrink-0 text-[var(--ppob-go-text)]" aria-hidden="true" />
            <p className="text-xs leading-relaxed text-[var(--ppob-text)]">
              Sistem otomatis aktif 24 jam dengan pemantauan status provider dan Auto-Refund 100%.
            </p>
          </div>

          {FAQ_ITEMS.map((item, idx) => (
            <details
              key={item.q}
              open={idx === 0}
              className="ppob-surface-panel group rounded-2xl"
            >
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-left text-[13.5px] font-bold text-[var(--ppob-text)] [&::-webkit-details-marker]:hidden">
                <span>{item.q}</span>
                <ChevronDown
                  className="size-4 shrink-0 text-[var(--ppob-muted)] transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <p className="border-t border-[var(--ppob-line)] px-4 py-3 text-xs leading-relaxed text-[var(--ppob-muted)]">
                {item.a}
              </p>
            </details>
          ))}
        </div>

        <footer className="shrink-0 border-t border-[var(--ppob-line)] bg-[var(--ppob-panel)] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:rounded-b-[28px]">
          <Link
            to="/bantuan"
            onClick={() => dialogRef.current?.close()}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-[var(--ppob-line-strong)] bg-[var(--ppob-card)] px-4 text-xs font-bold text-[var(--ppob-text)] transition-colors hover:border-[#0E7C71]/50 hover:bg-[var(--ppob-green-tint)]/55"
          >
            <span>Buka Pusat Bantuan Ebrystore</span>
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </Link>
        </footer>
      </div>
    </dialog>
  );
}
