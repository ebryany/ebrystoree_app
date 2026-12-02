import { CheckCircle2, CircleAlert, Info, Loader2, TriangleAlert } from "lucide-react";
import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * Wrapper Toaster global bergaya Apple macOS HUD / SaaS:
 * permukaan frosted .apple-notif-surface dengan ikon semantik langsung tanpa kotak halo pastel.
 */
export const toastIcons = {
  success: (
    <CheckCircle2
      className="size-[18px] shrink-0 text-success"
      strokeWidth={2}
      aria-hidden="true"
    />
  ),
  error: (
    <CircleAlert
      className="size-[18px] shrink-0 text-destructive"
      strokeWidth={2}
      aria-hidden="true"
    />
  ),
  warning: (
    <TriangleAlert
      className="size-[18px] shrink-0 text-warning-foreground dark:text-warning"
      strokeWidth={2}
      aria-hidden="true"
    />
  ),
  info: (
    <Info className="size-[18px] shrink-0 text-foreground" strokeWidth={2} aria-hidden="true" />
  ),
  loading: (
    <Loader2
      className="size-[18px] shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
      strokeWidth={2}
      aria-hidden="true"
    />
  ),
};

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      icons={toastIcons}
      toastOptions={{
        classNames: {
          toast:
            "group toast apple-notif-surface group-[.toaster]:!w-[calc(100vw-1.5rem)] sm:group-[.toaster]:!w-[364px] group-[.toaster]:!rounded-[18px] group-[.toaster]:!text-foreground group-[.toaster]:gap-2.5 group-[.toaster]:px-4 group-[.toaster]:py-3",
          title:
            "group-[.toast]:text-[13.5px] group-[.toast]:font-semibold group-[.toast]:leading-snug group-[.toast]:tracking-[-0.01em] group-[.toast]:text-foreground",
          description:
            "group-[.toast]:text-xs group-[.toast]:leading-relaxed group-[.toast]:text-muted-foreground",
          actionButton:
            "group-[.toast]:inline-flex group-[.toast]:min-h-8 group-[.toast]:items-center group-[.toast]:gap-1 group-[.toast]:rounded-full group-[.toast]:bg-foreground group-[.toast]:px-3 group-[.toast]:text-xs group-[.toast]:font-semibold group-[.toast]:text-background dark:group-[.toast]:bg-primary dark:group-[.toast]:text-primary-foreground group-[.toast]:transition-opacity group-[.toast]:hover:opacity-90 group-[.toast]:focus-visible:ring-2 group-[.toast]:focus-visible:ring-ring",
          cancelButton:
            "group-[.toast]:min-h-8 group-[.toast]:rounded-full group-[.toast]:bg-surface group-[.toast]:px-3 group-[.toast]:text-xs group-[.toast]:font-medium group-[.toast]:text-muted-foreground group-[.toast]:hover:text-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
