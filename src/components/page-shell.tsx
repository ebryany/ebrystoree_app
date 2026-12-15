import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { MobileBottomNav } from "@/components/ebry/mobile-bottom-nav";
import { cn } from "@/lib/utils";

export function PageShell({
  children,
  tone = "default",
}: {
  children: ReactNode;
  /** `ppob`: aplikasi mandiri bertema terang (Light iOS 18 Liquid Glass) untuk TerasPPOB (bebas header/footer marketplace di mobile & desktop). */
  tone?: "default" | "ppob";
}) {
  const isPpob = tone === "ppob";
  return (
    <div
      className={cn(
        "flex min-h-screen min-w-0 flex-col",
        isPpob && "ppob-app ppob-canvas-pattern",
      )}
    >
      <a
        href="#konten-utama"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground"
      >
        Lewati ke konten utama
      </a>
      {isPpob ? null : <SiteHeader />}
      <main id="konten-utama" className="min-w-0 flex-1">
        {children}
      </main>
      {isPpob ? null : <SiteFooter />}
      <MobileBottomNav />
    </div>
  );
}
