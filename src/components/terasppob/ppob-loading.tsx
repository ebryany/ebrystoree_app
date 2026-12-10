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
        "ppob-loading fixed inset-0 z-[70] grid place-items-center bg-black/55",
        className,
      )}
    >
      <span className="ppob-spinner" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
