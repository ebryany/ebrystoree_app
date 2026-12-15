import { cn } from "@/lib/utils";

/**
 * Lapisan loading layar penuh (redup + cincin berputar) saat berpindah layar
 * atau saat transaksi sedang diproses. Selalu menyertakan teks status untuk pembaca layar.
 */
export function PpobLoadingOverlay({
  show,
  label,
  className,
}: {
  show: boolean;
  label: string;
  className?: string;
}) {
  if (!show) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "ppob-loading fixed inset-0 z-[70] grid place-items-center bg-[#0F172A]/25",
        className,
      )}
    >
      <div className="grid size-[74px] place-items-center rounded-[22px] border border-white/90 bg-white/92 shadow-[0_14px_36px_rgba(15,23,42,0.14)]">
        <span className="ppob-spinner" aria-hidden="true" />
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
