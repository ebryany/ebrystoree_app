import { Toaster as Sonner } from "sonner";
import {
  MetaCheckCircleIcon,
  MetaInfoIcon,
  MetaSpinnerIcon,
  MetaWarningIcon,
  MetaWarningTriangleIcon,
} from "@/components/icons/meta-icons";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * Wrapper Toaster global bergaya Dark Precision SaaS:
 * permukaan 1px hairline .apple-notif-surface dengan ikon Meta dual-state langsung tanpa halo pastel.
 */
export const toastIcons = {
  success: (
    <MetaCheckCircleIcon
      active
      className="size-[18px] shrink-0 text-[#3B6300] dark:text-[#C6F432]"
      aria-hidden="true"
    />
  ),
  error: (
    <MetaWarningIcon
      active
      className="size-[18px] shrink-0 text-destructive"
      aria-hidden="true"
    />
  ),
  warning: (
    <MetaWarningTriangleIcon
      active
      className="size-[18px] shrink-0 text-warning-foreground dark:text-warning"
      aria-hidden="true"
    />
  ),
  info: (
    <MetaInfoIcon
      active
      className="size-[18px] shrink-0 text-[#0A0A0B] dark:text-[#EDEDEF]"
      aria-hidden="true"
    />
  ),
  loading: (
    <MetaSpinnerIcon
      className="size-[18px] shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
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
            "group toast apple-notif-surface group-[.toaster]:!w-[calc(100vw-1.5rem)] sm:group-[.toaster]:!w-[364px] group-[.toaster]:!rounded-2xl group-[.toaster]:!text-[#0A0A0B] dark:group-[.toaster]:!text-[#EDEDEF] group-[.toaster]:gap-2.5 group-[.toaster]:px-4 group-[.toaster]:py-3",
          title:
            "group-[.toast]:text-[13.5px] group-[.toast]:font-semibold group-[.toast]:leading-snug group-[.toast]:tracking-[-0.01em] group-[.toast]:text-[#0A0A0B] dark:group-[.toast]:text-[#EDEDEF]",
          description:
            "group-[.toast]:text-xs group-[.toast]:leading-relaxed group-[.toast]:text-[#5B5E66] dark:group-[.toast]:text-[#8A8F98]",
          actionButton:
            "group-[.toast]:inline-flex group-[.toast]:min-h-8 group-[.toast]:items-center group-[.toast]:gap-1 group-[.toast]:rounded-full group-[.toast]:bg-[#0A0A0B] group-[.toast]:px-3 group-[.toast]:text-xs group-[.toast]:font-semibold group-[.toast]:text-[#FBFBFA] dark:group-[.toast]:bg-[#C6F432] dark:group-[.toast]:text-[#08090A] group-[.toast]:transition-opacity group-[.toast]:hover:opacity-90 group-[.toast]:focus-visible:ring-2 group-[.toast]:focus-visible:ring-ring",
          cancelButton:
            "group-[.toast]:min-h-8 group-[.toast]:rounded-full group-[.toast]:bg-[#F4F4F2] group-[.toast]:px-3 group-[.toast]:text-xs group-[.toast]:font-medium group-[.toast]:text-[#5B5E66] group-[.toast]:hover:text-[#0A0A0B] dark:group-[.toast]:bg-[#18191C] dark:group-[.toast]:text-[#8A8F98] dark:group-[.toast]:hover:text-[#EDEDEF]",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
