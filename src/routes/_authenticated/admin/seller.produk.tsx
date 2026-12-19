import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, Eye, PackageSearch, X } from "@/components/icons/lucide-compat";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  EmptyRow,
  ForbiddenState,
  useCan,
} from "@/components/admin/admin-ui";
import { formatDateTime } from "@/components/admin/tx-ui";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { decideProductModeration, listPendingProducts } from "@/lib/admin-seller.functions";
import { formatRupiah } from "@/lib/format";
import { isRenderableImageUrl, toSafeUiErrorMessage } from "@/lib/utils";

const DELIVERY_MODE_LABEL: Record<string, string> = {
  shared: "Berkas bersama",
  unique: "Berkas unik",
  code: "Kode / link",
  account: "Akun digital",
  file: "Berkas digital",
  manual: "Pengiriman manual",
};

export const Route = createFileRoute("/_authenticated/admin/seller/produk")({
  head: () => ({
    meta: [
      { title: "Moderasi Produk | Admin Ebrystore" },
      { name: "description", content: "Antrean moderasi produk yang diajukan seller Ebrystore." },
      { property: "og:title", content: "Moderasi Produk | Admin Ebrystore" },
      { property: "og:description", content: "Setujui atau tolak produk seller Ebrystore." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminProductModeration,
});

function AdminProductModeration() {
  const canView = useCan("products.view");
  const canDecide = useCan("products.update");
  const qc = useQueryClient();
  const [previewProduct, setPreviewProduct] = useState<any | null>(null);
  const [reason, setReason] = useState("");

  const fetchPending = useServerFn(listPendingProducts);
  const decide = useServerFn(decideProductModeration);

  const { data, isPending, error } = useQuery({
    queryKey: ["admin-pending-products"],
    queryFn: () => fetchPending({}),
    enabled: canView,
  });

  useRealtimeRefresh({
    channel: "admin-pending-products",
    tables: ["digital_products"],
    keys: [["admin-pending-products"]],
    enabled: canView,
  });

  const mutation = useMutation({
    mutationFn: (vars: { productId: string; decision: "approve" | "reject" }) =>
      decide({
        data: { productId: vars.productId, decision: vars.decision, reason: reason.trim() },
      }),
    onSuccess: async (res: any) => {
      if (!res?.ok) {
        toast.error(res?.error ?? "Keputusan gagal disimpan.");
        return;
      }
      toast.success("Keputusan moderasi tersimpan.");
      setReason("");
      setPreviewProduct(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["admin-pending-products"] }),
        qc.invalidateQueries({ queryKey: ["admin-sidebar-badges"] }),
        qc.invalidateQueries({ queryKey: ["admin-products"] }),
        qc.invalidateQueries({ queryKey: ["admin-tasks"] }),
        qc.invalidateQueries({ queryKey: ["admin-overview"] }),
      ]);
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Keputusan gagal disimpan.")),
  });

  if (!canView) return <ForbiddenState permission="products.view" />;
  if ((data as any)?.forbidden) return <ForbiddenState permission={(data as any).permission} />;

  const items: any[] = (data as any)?.items ?? [];
  const totalCount: number = Number((data as any)?.total ?? items.length);
  const tooShort = reason.trim().length < 5;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Moderasi Produk"
        crumb="Moderasi Produk"
        description="Produk seller yang menunggu persetujuan sebelum tayang. Periksa deskripsi dan kelengkapan sebelum memutuskan."
      />

      {isPending ? (
        <AdminLoading label="Memuat antrean…" />
      ) : error || (data as any)?.error ? (
        <AdminError message={(data as any)?.error ?? undefined} />
      ) : items.length === 0 ? (
        <EmptyRow message="Tidak ada produk yang menunggu moderasi." />
      ) : (
        <div className="space-y-2.5">
          <p className="text-xs tabular-nums text-muted-foreground">
            {totalCount > items.length
              ? `Menampilkan ${items.length} dari ${totalCount} produk menunggu moderasi.`
              : `${totalCount} produk menunggu moderasi.`}
          </p>
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <ul className="divide-y divide-border">
              {items.map((p: any) => (
                <li key={p.id} className="px-4 py-3.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted">
                      {isRenderableImageUrl(p.thumbnail_url) ? (
                        <img src={p.thumbnail_url} alt="" className="size-full object-cover" />
                      ) : (
                        <PackageSearch className="size-5 text-muted-foreground" aria-hidden="true" />
                      )}
                    </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-foreground">{p.name}</p>
                      {p.categories?.name ? (
                        <Badge variant="outline" className="text-[11px]">
                          {p.categories.name}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                      <span className="font-mono font-semibold text-foreground">
                        {formatRupiah(Number(p.discount_price ?? p.price))}
                      </span>{" "}
                      · {p.stores?.name ?? "Toko tidak diketahui"} · Diajukan{" "}
                      {formatDateTime(p.created_at)}
                    </p>
                    {p.short_description ? (
                      <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                        {p.short_description}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap gap-2">
                    {p.store_id ? (
                      <Button asChild variant="outline" size="sm" className="min-h-11">
                        <Link to="/admin/seller/$id" params={{ id: p.store_id }}>
                          Lihat toko
                        </Link>
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      className="min-h-11 gap-1.5"
                      onClick={() => {
                        setPreviewProduct(p);
                        setReason("");
                      }}
                    >
                      <Eye className="size-4" aria-hidden="true" />
                      {canDecide ? "Pratinjau & Tinjau" : "Pratinjau"}
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
        </div>
      )}

      {/* Slide-over Preview Lengkap & Keputusan Moderasi */}
      <Sheet
        open={previewProduct !== null}
        onOpenChange={(o) => {
          if (!o) {
            setPreviewProduct(null);
            setReason("");
          }
        }}
      >
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
          <SheetHeader className="border-b border-border px-5 py-4 text-left">
            <SheetTitle className="truncate text-base font-bold">
              {previewProduct?.name ?? "Pratinjau Produk"}
            </SheetTitle>
            <SheetDescription className="text-xs">
              {previewProduct?.stores?.name ?? "Toko tidak diketahui"} · Diajukan{" "}
              {previewProduct ? formatDateTime(previewProduct.created_at) : ""}
            </SheetDescription>
          </SheetHeader>

          {previewProduct ? (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              {isRenderableImageUrl(previewProduct.thumbnail_url) ? (
                <div className="overflow-hidden rounded-xl border border-border bg-muted/40">
                  <img
                    src={previewProduct.thumbnail_url}
                    alt={previewProduct.name}
                    className="max-h-56 w-full object-contain"
                  />
                </div>
              ) : null}

              <dl className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface p-3.5 text-xs">
                <div>
                  <dt className="text-muted-foreground">Harga</dt>
                  <dd className="mt-0.5 font-mono text-sm font-bold text-foreground tabular-nums">
                    {formatRupiah(Number(previewProduct.discount_price ?? previewProduct.price))}
                    {previewProduct.discount_price ? (
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground line-through">
                        {formatRupiah(Number(previewProduct.price))}
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Kategori</dt>
                  <dd className="mt-0.5 font-medium text-foreground">
                    {previewProduct.categories?.name ?? "-"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Mode pengiriman</dt>
                  <dd className="mt-0.5 font-medium text-foreground">
                    {DELIVERY_MODE_LABEL[previewProduct.delivery_mode ?? "file"] ??
                      previewProduct.delivery_mode ??
                      "Berkas digital"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Slug</dt>
                  <dd className="mt-0.5 truncate font-mono text-muted-foreground">
                    /{previewProduct.slug}
                  </dd>
                </div>
              </dl>

              {previewProduct.short_description ? (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Ringkasan singkat
                  </p>
                  <p className="mt-1 text-sm text-foreground">{previewProduct.short_description}</p>
                </div>
              ) : null}

              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Deskripsi produk
                </p>
                <div className="mt-1.5 max-h-56 overflow-y-auto rounded-xl border border-border bg-card p-3.5 text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                  {previewProduct.description || "Seller belum mengisi deskripsi lengkap."}
                </div>
              </div>

              {canDecide ? (
                <div className="space-y-3 border-t border-border pt-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="mod-sheet-reason">
                      Alasan keputusan (wajib, minimal 5 karakter)
                    </Label>
                    <Textarea
                      id="mod-sheet-reason"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      rows={3}
                      maxLength={500}
                      placeholder="Contoh: deskripsi lengkap, harga wajar, dan tidak melanggar ketentuan."
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      className="min-h-11 flex-1"
                      disabled={tooShort || mutation.isPending}
                      onClick={() =>
                        mutation.mutate({ productId: previewProduct.id, decision: "approve" })
                      }
                    >
                      <Check className="size-4" aria-hidden="true" />
                      Setujui &amp; tayangkan
                    </Button>
                    <Button
                      variant="destructive"
                      className="min-h-11 flex-1"
                      disabled={tooShort || mutation.isPending}
                      onClick={() =>
                        mutation.mutate({ productId: previewProduct.id, decision: "reject" })
                      }
                    >
                      <X className="size-4" aria-hidden="true" />
                      Tolak
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
