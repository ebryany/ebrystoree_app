import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaBriefcaseIcon as Briefcase,
  MetaPlusIcon as Plus,
  MetaShieldIcon as ShieldCheck,
} from "@/components/icons/meta-icons";

import { Button } from "@/components/ui/button";
import { AdminLoading } from "@/components/admin/admin-ui";
import { ServiceBriefSheet } from "@/components/ebry/service-brief-sheet";
import { ServiceOfferCard } from "@/components/ebry/service-offer-card";
import { listMyServiceOffers } from "@/lib/service-offers.functions";

export const Route = createFileRoute("/_authenticated/dashboard/jasa-penawaran")({
  head: () => ({
    meta: [
      { title: "Penawaran Jasa & Bantuan Tugas | Ebrystore" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DashboardJasaPenawaranPage,
});

function DashboardJasaPenawaranPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fetchOffers = useServerFn(listMyServiceOffers);
  const [briefOpen, setBriefOpen] = useState(false);

  const { data, isPending, refetch } = useQuery({
    queryKey: ["my-service-offers"],
    queryFn: () => fetchOffers({}),
  });

  const items = data?.items ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-border/80 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
            Penawaran Jasa & Bantuan Tugas
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Ajukan brief gratis, sepakat harga dulu, lalu bayar DP 50% lewat QRIS atau Saldo
            Ebrystore.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => setBriefOpen(true)}
          className="min-h-11 w-fit gap-1.5 rounded-full bg-[#C6F432] px-5 font-semibold text-[#08090A] hover:bg-[#B8E622]"
        >
          <Plus className="size-4" aria-hidden="true" />
          Ajukan Brief Baru
        </Button>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
        <ShieldCheck active className="mt-0.5 size-4 shrink-0 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
        <p className="leading-relaxed">
          Alur standar marketplace: <strong className="text-foreground">1) Kirim Brief Rp0</strong>{" "}
          → <strong className="text-foreground">2) Terima Penawaran & Deal</strong> →{" "}
          <strong className="text-foreground">3) Bayar DP 50% ke Escrow</strong> →{" "}
          <strong className="text-foreground">4) Cek Pratinjau & Revisi</strong> →{" "}
          <strong className="text-foreground">5) Pelunasan 50% & Buka File Final</strong>.
        </p>
      </div>

      {isPending ? (
        <AdminLoading label="Memuat daftar penawaran jasa..." />
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-border bg-card px-6 py-12 text-center">
          <Briefcase className="size-6 text-muted-foreground/60" aria-hidden="true" />
          <h2 className="mt-3 font-display text-base font-semibold text-foreground">
            Belum ada pengajuan jasa
          </h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            Butuh pembuatan proposal, makalah, project website, aplikasi Android, atau jasa seller
            kustom? Ajukan brief terlebih dahulu tanpa biaya di muka.
          </p>
          <Button
            type="button"
            onClick={() => setBriefOpen(true)}
            className="mt-4 min-h-11 rounded-full bg-[#C6F432] px-5 font-semibold text-[#08090A] hover:bg-[#B8E622]"
          >
            Ajukan Brief Gratis
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((offer) => (
            <ServiceOfferCard
              key={offer.id}
              offer={offer}
              role="buyer"
              onUpdated={async () => {
                await queryClient.invalidateQueries({ queryKey: ["my-service-offers"] });
                await refetch();
              }}
              onAcceptedOrder={(orderId) => {
                void navigate({ to: "/dashboard/pesanan/$id", params: { id: orderId } });
              }}
            />
          ))}
        </div>
      )}

      <ServiceBriefSheet
        open={briefOpen}
        onOpenChange={setBriefOpen}
        providerType="platform"
        onCreated={() => {
          void queryClient.invalidateQueries({ queryKey: ["my-service-offers"] });
          void refetch();
        }}
      />
    </div>
  );
}
