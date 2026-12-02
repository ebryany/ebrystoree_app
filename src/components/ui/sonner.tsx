import { CheckCircle2, CircleAlert, Info, Loader2, TriangleAlert } from "lucide-react";
import { Toaster as Sonner } from "sonner";

import { cn } from "@/lib/utils";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * Wrapper Toaster global untuk seluruh toast status Ebrystore (success/error/warning/info/loading).
 * Mengusung estetika SaaS modern bergaya Apple: permukaan frosted netral (.apple-notif-surface),
 * ikon squircle semantik yang halus, serta lebar responsif aman di layar 320px ke atas.
 */
const iconWrap = "grid size-8 shrink-0 place-items-center rounded-[10px]";

export const toastIcons = {
  success: (
    <span className={cn(iconWrap, "bg-success/12 text-success ring-1 ring-inset ring-success/20")}>
      <CheckCircle2 className="size-4" aria-hidden="true" />
    </span>
  ),
  error: (
    <span
      className={cn(
        iconWrap,
        "bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/18",
      )}
    >
      <CircleAlert className="size-4" aria-hidden="true" />
    </span>
  ),
  warning: (
    <span
      className={cn(
        iconWrap,
        "bg-warning/15 text-warning-foreground ring-1 ring-inset ring-warning/25 dark:text-warning",
      )}
    >
      <TriangleAlert className="size-4" aria-hidden="true" />
    </span>
  ),
  info: (
    <span className={cn(iconWrap, "bg-primary/10 text-primary ring-1 ring-inset ring-primary/18")}>
      <Info className="size-4" aria-hidden="true" />
    </span>
  ),
  loading: (
    <span className={cn(iconWrap, "bg-primary/10 text-primary ring-1 ring-inset ring-primary/18")}>
      <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
    </span>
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
            "group toast apple-notif-surface group-[.toaster]:!w-[calc(100vw-1.5rem)] sm:group-[.toaster]:!w-[372px] group-[.toaster]:!rounded-[18px] group-[.toaster]:!text-foreground group-[.toaster]:gap-3 group-[.toaster]:px-3.5 group-[.toaster]:py-3",
          title:
            "group-[.toast]:text-[13.5px] group-[.toast]:font-semibold group-[.toast]:leading-snug group-[.toast]:text-foreground",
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
