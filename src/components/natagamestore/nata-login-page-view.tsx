import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "@/components/icons/lucide-compat";
import {
  getNataBrandPublic,
  getNataMemberState,
} from "@/lib/natagamestore/storefront.functions";
import { DEFAULT_NATA_BRAND_SETTINGS, resolveNataHref } from "@/lib/natagamestore/types";
import { NataMemberAuthPanel } from "./nata-member-modal";
import { NataShell, useNataShell } from "./nata-shell";

function NataLoginPageInner({ brandName }: { brandName: string }) {
  const { lang } = useNataShell();
  const queryClient = useQueryClient();

  const { data: memberData } = useQuery({
    queryKey: ["nata-member-state"],
    queryFn: () => getNataMemberState(),
    staleTime: 60_000,
  });

  const member = memberData?.authenticated ? memberData.member : null;
  const recentOrders = memberData?.recentOrders ?? [];

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
      <a
        href={resolveNataHref("/")}
        className="inline-flex min-h-10 items-center gap-2 text-xs font-semibold text-[var(--nata-muted)] hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>{lang === "en" ? "Back to Storefront" : "Kembali ke Beranda"}</span>
      </a>

      <div className="mt-4">
        <NataMemberAuthPanel
          variant="page"
          active
          brandName={brandName}
          lang={lang}
          member={member}
          recentOrders={recentOrders}
          onAuthChanged={() => {
            void queryClient.invalidateQueries({ queryKey: ["nata-member-state"] });
          }}
        />
      </div>
    </div>
  );
}

/** Halaman penuh Login, Daftar & Profil Member (wajib dipakai di mobile tanpa pop-up). */
export function NataLoginPageView() {
  const { data: brand } = useQuery({
    queryKey: ["nata-brand-public"],
    queryFn: () => getNataBrandPublic(),
    staleTime: 60_000,
  });
  const effectiveBrand = brand ?? DEFAULT_NATA_BRAND_SETTINGS;

  return (
    <NataShell brand={effectiveBrand} activeNav="profile">
      <NataLoginPageInner brandName={effectiveBrand.brand_name} />
    </NataShell>
  );
}
