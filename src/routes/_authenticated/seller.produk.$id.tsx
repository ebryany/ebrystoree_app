import { useEffect, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  CheckCircle2,
  Lock,
  Package,
  Trash2,
  UploadCloud,
  Code,
  AlertTriangle,
  KeyRound,
} from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  SellerAlertBanner,
  SellerField,
  SellerPageHeader,
  SellerSectionCard,
} from "@/components/seller/seller-ui";
import { StatusPill } from "@/components/ebry/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { ProductVariantEditor } from "@/components/product/variant-editor";
import { StockInput } from "@/components/product/stock-input";
import { decodeAccount } from "@/lib/account-stock";
import type { DeliveryChoice } from "@/lib/product-files.functions";
import {
  archiveMyProduct,
  getMyProduct,
  saveMyProduct,
  submitMyProduct,
} from "@/lib/seller.functions";
import {
  listMyProductFiles,
  createMyFileUpload,
  registerMyFile,
  setMyFileActive,
  deleteMyFile,
  setMyDeliveryMode,
  ingestMyStockCodes,
  listMyStockCodes,
} from "@/lib/seller-files.functions";

export const Route = createFileRoute("/_authenticated/seller/produk/$id")({
  head: () => ({
    meta: [
      { title: "Kelola Produk | Ebrystore" },
      { name: "description", content: "Kelola produk digital toko Anda." },
      { property: "og:title", content: "Kelola Produk | Ebrystore" },
      { property: "og:description", content: "Kelola produk toko Anda." },
      { property: "og:type", content: "website" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: EditProduct,
});

function formatSize(bytes: number | null | undefined): string {
  if (!bytes) return "-";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function EditProduct() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fetchProduct = useServerFn(getMyProduct);
  const save = useServerFn(saveMyProduct);
  const submit = useServerFn(submitMyProduct);
  const archive = useServerFn(archiveMyProduct);

  const { data, isPending: isLoading } = useQuery({
    queryKey: ["my-product", id],
    queryFn: () => fetchProduct({ data: { productId: id } }),
  });
  const product = (data as any)?.product as any;

  const [name, setName] = useState("");
  const [shortDescription, setShortDesc] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [discountPrice, setDiscountPrice] = useState("");
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);

  useEffect(() => {
    if (!product) return;
    setName(product.name ?? "");
    setShortDesc(product.short_description ?? "");
    setDescription(product.description ?? "");
    setPrice(String(product.price ?? ""));
    setDiscountPrice(product.discount_price != null ? String(product.discount_price) : "");
    setThumbnailUrl(product.thumbnail_url ?? "");
  }, [product]);

  const saveMutation = useMutation({
    mutationFn: async () =>
      save({
        data: {
          id,
          name: name.trim(),
          shortDescription: shortDescription.trim() || undefined,
          description: description.trim() || undefined,
          price: Number(price) || 0,
          discountPrice: discountPrice ? Number(discountPrice) : undefined,
          thumbnailUrl: thumbnailUrl.trim() || undefined,
        },
      }),
    onSuccess: async (res: any) => {
      if (!res?.ok) return toast.error(res?.error ?? "Gagal menyimpan.");
      toast.success("Produk disimpan.");
      await queryClient.invalidateQueries({ queryKey: ["my-product", id] });
      await queryClient.invalidateQueries({ queryKey: ["my-store-products"] });
    },
    onError: () => toast.error("Gagal menyimpan produk."),
  });

  const submitMutation = useMutation({
    mutationFn: async () => submit({ data: { productId: id } }),
    onSuccess: async (res: any) => {
      if (!res?.ok) return toast.error(res?.error ?? "Gagal mengajukan.");
      toast.success("Produk diajukan untuk moderasi.");
      await queryClient.invalidateQueries({ queryKey: ["my-product", id] });
      await queryClient.invalidateQueries({ queryKey: ["my-store-products"] });
    },
  });

  const archiveMutation = useMutation({
    mutationFn: async () => archive({ data: { productId: id } }),
    onSuccess: async (res: any) => {
      if (!res?.ok) return toast.error(res?.error ?? "Gagal menghapus.");
      toast.success("Produk diarsipkan dari katalog.");
      setConfirmArchiveOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["my-store-products"] });
      navigate({ to: "/seller/produk" });
    },
  });

  if (isLoading) {
    return (
      <div className="border-y border-border/80 py-10 text-center text-sm text-muted-foreground">
        Memuat produk...
      </div>
    );
  }

  if (!product) {
    return (
      <div className="border-y border-border/80 py-10 text-center text-sm text-muted-foreground">
        Produk tidak ditemukan.
      </div>
    );
  }

  const modLabel =
    product.moderation_status === "approved"
      ? "Disetujui"
      : product.moderation_status === "rejected"
        ? "Ditolak"
        : "Menunggu moderasi";

  return (
    <div className="space-y-8">
      <SellerPageHeader
        title={product.name || "Kelola Produk"}
        description="Perbarui informasi katalog, variasi, serta file atau stok kode pengiriman produk digital."
        backTo="/seller/produk"
        backLabel="Kembali ke daftar produk"
        badge={<StatusPill value={product.moderation_status} kind="raw" label={modLabel} />}
      />

      {product.moderation_status === "rejected" && product.moderation_note ? (
        <SellerAlertBanner tone="danger" title="Produk ditolak moderasi">
          {product.moderation_note}
        </SellerAlertBanner>
      ) : null}

      {product.moderation_status === "pending" ? (
        <SellerAlertBanner tone="warning" title="Menunggu moderasi admin">
          Produk belum tayang di katalog publik sampai disetujui oleh tim moderator.
        </SellerAlertBanner>
      ) : null}

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim().length < 3) return toast.error("Nama produk minimal 3 karakter.");
          saveMutation.mutate();
        }}
      >
        <SellerSectionCard
          title="Detail & harga produk"
          headingId="edit-product-heading"
          footer={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                className="min-h-11 rounded-lg"
                disabled={saveMutation.isPending}
              >
                {saveMutation.isPending ? "Menyimpan..." : "Simpan perubahan"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 rounded-lg"
                disabled={submitMutation.isPending || product.status === "archived"}
                onClick={() => submitMutation.mutate()}
              >
                Ajukan moderasi
              </Button>
              <Button
                type="button"
                variant="outline"
                className="ml-auto min-h-11 rounded-lg text-destructive hover:bg-destructive/10 hover:text-destructive"
                disabled={archiveMutation.isPending}
                onClick={() => setConfirmArchiveOpen(true)}
              >
                Hapus produk
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <SellerField
              id="p-name"
              label="Nama produk"
              required
              counter={`${name.length}/160`}
              hint="Minimal 3 karakter, maksimal 160 karakter."
            >
              <Input
                id="p-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={160}
                required
                className="seller-field-control min-h-11"
              />
            </SellerField>

            <SellerField
              id="p-short"
              label="Deskripsi singkat"
              counter={`${shortDescription.length}/300`}
            >
              <Input
                id="p-short"
                value={shortDescription}
                onChange={(e) => setShortDesc(e.target.value)}
                maxLength={300}
                className="min-h-11"
              />
            </SellerField>

            <SellerField
              id="p-desc"
              label="Deskripsi lengkap"
              counter={`${description.length}/5000`}
            >
              <Textarea
                id="p-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={5}
                maxLength={5000}
              />
            </SellerField>

            <div className="grid gap-4 sm:grid-cols-2">
              <SellerField id="p-price" label="Harga (Rp)" required>
                <Input
                  id="p-price"
                  value={price}
                  onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))}
                  inputMode="numeric"
                  className="min-h-11 tabular-nums"
                />
              </SellerField>
              <SellerField id="p-disc" label="Harga diskon (Rp)">
                <Input
                  id="p-disc"
                  value={discountPrice}
                  onChange={(e) => setDiscountPrice(e.target.value.replace(/\D/g, ""))}
                  inputMode="numeric"
                  className="min-h-11 tabular-nums"
                />
              </SellerField>
            </div>

            <SellerField id="p-thumb" label="URL gambar">
              <Input
                id="p-thumb"
                value={thumbnailUrl}
                onChange={(e) => setThumbnailUrl(e.target.value)}
                maxLength={500}
                className="min-h-11"
              />
            </SellerField>
          </div>
        </SellerSectionCard>
      </form>

      <AlertDialog open={confirmArchiveOpen} onOpenChange={setConfirmArchiveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Arsipkan produk ini?</AlertDialogTitle>
            <AlertDialogDescription>
              Produk akan disembunyikan dari katalog publik dan tidak dapat dibeli lagi. Pembeli
              lama tetap mempertahankan akses sesuai aturan sebelumnya.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Batal</AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={archiveMutation.isPending}
              onClick={() => archiveMutation.mutate()}
            >
              {archiveMutation.isPending ? "Menghapus..." : "Ya, arsipkan"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ProductVariantEditor
        productId={id}
        deliveryMode={product.delivery_mode}
        moderationNotice
        onSaved={() => {
          void queryClient.invalidateQueries({ queryKey: ["my-product", id] });
          void queryClient.invalidateQueries({ queryKey: ["my-store-products"] });
        }}
      />

      <SellerFilesSection productId={id} />
    </div>
  );
}

/* ========================= Section File & Pengiriman ========================= */

function SellerFilesSection({ productId }: { productId: string }) {
  const qc = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [version, setVersion] = useState("v1");
  const [busy, setBusy] = useState(false);
  const [deleteFileTarget, setDeleteFileTarget] = useState<{ id: string; name: string } | null>(
    null,
  );

  const fetchFiles = useServerFn(listMyProductFiles);
  const prepare = useServerFn(createMyFileUpload);
  const register = useServerFn(registerMyFile);
  const toggle = useServerFn(setMyFileActive);
  const remove = useServerFn(deleteMyFile);
  const setMode = useServerFn(setMyDeliveryMode);
  const ingestCodes = useServerFn(ingestMyStockCodes);
  const fetchCodes = useServerFn(listMyStockCodes);

  const { data, isPending } = useQuery({
    queryKey: ["my-product-files", productId],
    queryFn: () => fetchFiles({ data: { productId } }),
  });

  const codesQuery = useQuery({
    queryKey: ["my-stock-codes", productId],
    queryFn: () => fetchCodes({ data: { productId } }),
    enabled: ["code", "account"].includes((data as any)?.deliveryMode),
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["my-product-files", productId] });
    void qc.invalidateQueries({ queryKey: ["my-stock-codes", productId] });
    void qc.invalidateQueries({ queryKey: ["my-store-products"] });
    // Mode kirim memengaruhi editor variasi di atas.
    void qc.invalidateQueries({ queryKey: ["my-product", productId] });
  };

  const deliveryMode: DeliveryChoice = (data as any)?.deliveryMode ?? "shared";
  const isStockCode = deliveryMode === "code" || deliveryMode === "account";
  const availableStock: number = Number((data as any)?.availableStock ?? 0);
  const forbidden = (data as any)?.forbidden === true;

  const modeMutation = useMutation({
    mutationFn: (mode: DeliveryChoice) => setMode({ data: { productId, mode } }),
    onSuccess: (res: any) => {
      if (!res.ok) return toast.error(res.message);
      toast.success(res.message);
      invalidate();
    },
  });

  const toggleMutation = useMutation({
    mutationFn: (payload: { fileId: string; isActive: boolean }) => toggle({ data: payload }),
    onSuccess: (res: any) => {
      if (!res.ok) return toast.error(res.message);
      toast.success(res.message);
      invalidate();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (fileId: string) => remove({ data: { fileId } }),
    onSuccess: (res: any) => {
      if (!res.ok) return toast.error(res.message);
      toast.success(res.message);
      invalidate();
    },
  });

  const codesMutation = useMutation({
    mutationFn: (codes: string[]) => ingestCodes({ data: { productId, codes } }),
  });

  async function addStock(codes: string[]): Promise<boolean> {
    try {
      const res: any = await codesMutation.mutateAsync(codes);
      if (!res.ok) {
        toast.error(res.message);
        return false;
      }
      toast.success(res.message);
      invalidate();
      return true;
    } catch {
      toast.error("Gagal menyimpan stok.");
      return false;
    }
  }

  async function handleUpload() {
    const files = Array.from(fileInput.current?.files ?? []);
    if (files.length === 0) return toast.error("Pilih berkas terlebih dahulu.");
    if (version.trim().length < 1) return toast.error("Versi wajib diisi.");

    setBusy(true);
    try {
      let success = 0;
      for (const file of files) {
        const prep: any = await prepare({
          data: { productId, filename: file.name, sizeBytes: file.size },
        });
        if (!prep.ok) {
          toast.error(`${file.name}: ${prep.message}`);
          continue;
        }

        const { error } = await supabase.storage
          .from(prep.bucket)
          .uploadToSignedUrl(prep.path, prep.token, file);
        if (error) {
          toast.error(`${file.name}: unggahan gagal.`);
          continue;
        }

        const res: any = await register({
          data: {
            productId,
            path: prep.path,
            originalName: file.name,
            mimeType: file.type || null,
            sizeBytes: file.size,
            version: version.trim(),
            makeActive: true,
          },
        });
        if (!res.ok) {
          toast.error(`${file.name}: ${res.message}`);
          continue;
        }
        success += 1;
      }
      if (success > 0) toast.success(`${success} berkas tersimpan.`);
      if (fileInput.current) fileInput.current.value = "";
      invalidate();
    } finally {
      setBusy(false);
    }
  }

  if (forbidden) return null;

  const items: any[] = (data as any)?.items ?? [];
  const codeItems: any[] = (codesQuery.data as any)?.items ?? [];

  return (
    <SellerSectionCard
      title="File & Pengiriman"
      description="Pilih metode pengiriman produk digital lalu kelola berkas atau stok kode aktif."
      headingId="seller-files-heading"
    >
      <div className="space-y-6">
        <div className="border-l-2 border-warning py-1 pl-3 text-xs text-muted-foreground">
          <AlertTriangle
            className="mr-1 inline-block size-3.5 text-warning-foreground"
            aria-hidden="true"
          />
          Menambah, menghapus, atau mengubah file akan me-reset status moderasi ke{" "}
          <strong className="text-foreground">pending</strong>. Produk tidak tayang sampai disetujui
          kembali.
        </div>

        {/* Mode pengiriman */}
        <div className="space-y-3 border-y border-border/80 py-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-foreground">Mode pengiriman</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {deliveryMode === "shared" &&
                  "Berkas bersama: semua pembeli mengunduh berkas versi aktif yang sama."}
                {deliveryMode === "unique" &&
                  "Stok unik: setiap pembeli mendapat satu berkas berbeda. Produk habis saat stok nol."}
                {deliveryMode === "code" &&
                  "Kode/link: setiap pembeli mendapat satu kode unik (serial key, voucher, dll)."}
                {deliveryMode === "account" &&
                  "Akun: setiap pembeli mendapat satu akun (email + password) yang tinggal disalin."}
              </p>
            </div>
            {(deliveryMode === "unique" || isStockCode) && (
              <Badge
                variant={availableStock > 0 ? "secondary" : "destructive"}
                className="shrink-0 gap-1"
              >
                <Package className="size-3" aria-hidden="true" />
                Stok {availableStock}
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              className="min-h-10 rounded-lg"
              variant={deliveryMode === "shared" ? "default" : "outline"}
              disabled={modeMutation.isPending}
              onClick={() => modeMutation.mutate("shared")}
            >
              Berkas bersama
            </Button>
            <Button
              size="sm"
              className="min-h-10 rounded-lg"
              variant={deliveryMode === "unique" ? "default" : "outline"}
              disabled={modeMutation.isPending}
              onClick={() => modeMutation.mutate("unique")}
            >
              Stok unik
            </Button>
            <Button
              size="sm"
              className="min-h-10 rounded-lg"
              variant={deliveryMode === "code" ? "default" : "outline"}
              disabled={modeMutation.isPending}
              onClick={() => modeMutation.mutate("code")}
            >
              <Code className="mr-1 size-3.5" aria-hidden="true" />
              Kode/Link
            </Button>
            <Button
              size="sm"
              className="min-h-10 rounded-lg"
              variant={deliveryMode === "account" ? "default" : "outline"}
              disabled={modeMutation.isPending}
              onClick={() => modeMutation.mutate("account")}
            >
              <KeyRound className="mr-1 size-3.5" aria-hidden="true" />
              Akun
            </Button>
          </div>
        </div>

        {/* Upload file (shared & unique) */}
        {!isStockCode && (
          <div className="space-y-3 border-b border-border/80 pb-6">
            <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
              <div className="space-y-1.5">
                <Label htmlFor="seller-file">Berkas produk</Label>
                <Input
                  id="seller-file"
                  type="file"
                  multiple={deliveryMode === "unique"}
                  ref={fileInput}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="seller-version">Versi</Label>
                <Input
                  id="seller-version"
                  value={version}
                  maxLength={40}
                  onChange={(e) => setVersion(e.target.value)}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {deliveryMode === "unique"
                ? "Setiap berkas yang diunggah menjadi satu slot stok. Pilih banyak berkas sekaligus untuk menambah stok."
                : "Berkas disimpan di bucket privat dan hanya dapat diunduh lewat tautan bertanda tangan milik pembeli."}
            </p>
            <Button
              onClick={handleUpload}
              disabled={busy}
              size="sm"
              className="min-h-11 rounded-lg"
            >
              <UploadCloud className="mr-1 size-4" aria-hidden="true" />
              {busy
                ? "Mengunggah…"
                : deliveryMode === "unique"
                  ? "Unggah & tambah stok"
                  : "Unggah & jadikan versi aktif"}
            </Button>
          </div>
        )}

        {/* Daftar file */}
        {!isStockCode && (
          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold text-foreground">
              {deliveryMode === "unique" ? "Daftar stok berkas" : "Histori versi"}
            </h3>
            {isPending ? (
              <p className="text-sm text-muted-foreground">Memuat…</p>
            ) : items.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Belum ada berkas. Produk belum dapat dikirim ke pembeli.
              </p>
            ) : (
              <ul className="divide-y divide-border/80 border-y border-border/80">
                {items.map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {f.original_name}
                      </p>
                      <p className="text-xs tabular-nums text-muted-foreground">
                        {f.version} · {formatSize(f.size_bytes)} ·{" "}
                        {new Date(f.created_at).toLocaleDateString("id-ID")}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {f.assigned_entitlement_id ? (
                        <Badge variant="outline">
                          <Lock className="mr-1 size-3" aria-hidden="true" />
                          Milik pembeli
                        </Badge>
                      ) : deliveryMode === "unique" ? (
                        f.is_active ? (
                          <>
                            <Badge variant="secondary">Tersedia</Badge>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                toggleMutation.mutate({ fileId: f.id, isActive: false })
                              }
                            >
                              Nonaktifkan
                            </Button>
                          </>
                        ) : (
                          <>
                            <Badge variant="outline">Nonaktif</Badge>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                toggleMutation.mutate({ fileId: f.id, isActive: true })
                              }
                            >
                              Jadikan stok
                            </Button>
                          </>
                        )
                      ) : f.is_active ? (
                        <Badge>
                          <CheckCircle2 className="mr-1 size-3" aria-hidden="true" />
                          Aktif
                        </Badge>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => toggleMutation.mutate({ fileId: f.id, isActive: true })}
                        >
                          Aktifkan
                        </Button>
                      )}
                      {f.assigned_entitlement_id ? null : (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-11"
                          aria-label={`Hapus ${f.original_name}`}
                          onClick={() => setDeleteFileTarget({ id: f.id, name: f.original_name })}
                        >
                          <Trash2 className="size-4 text-destructive" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <AlertDialog
              open={Boolean(deleteFileTarget)}
              onOpenChange={(open) => {
                if (!open) setDeleteFileTarget(null);
              }}
            >
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Hapus berkas ini?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Berkas <strong className="text-foreground">{deleteFileTarget?.name}</strong>{" "}
                    akan dihapus dari daftar pengiriman produk ini.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel className="min-h-11">Batal</AlertDialogCancel>
                  <AlertDialogAction
                    className="min-h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    disabled={deleteMutation.isPending}
                    onClick={() => {
                      if (!deleteFileTarget) return;
                      deleteMutation.mutate(deleteFileTarget.id);
                      setDeleteFileTarget(null);
                    }}
                  >
                    Hapus berkas
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        )}

        {/* Input stock codes (mode code) */}
        {isStockCode && (
          <div className="space-y-5">
            <StockInput
              key={deliveryMode}
              kind={deliveryMode === "account" ? "account" : "code"}
              pending={codesMutation.isPending}
              onSubmit={addStock}
            />

            <div className="space-y-2.5 border-t border-border/80 pt-5">
              <h3 className="text-sm font-semibold text-foreground">
                {deliveryMode === "account" ? "Daftar akun" : "Daftar kode"} ({codeItems.length})
              </h3>
              {codesQuery.isPending ? (
                <p className="text-sm text-muted-foreground">Memuat…</p>
              ) : codeItems.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Belum ada stok. Tambahkan stok agar produk bisa dibeli.
                </p>
              ) : (
                <div className="max-h-60 overflow-y-auto border-y border-border/80">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-surface">
                      <tr className="border-b border-border/80">
                        <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                          {deliveryMode === "account" ? "Login" : "Kode"}
                        </th>
                        <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                          Status
                        </th>
                        <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                          Ditambahkan
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {codeItems.map((c: any) => (
                        <tr key={c.id}>
                          <td className="max-w-[16rem] truncate px-3 py-2 font-mono text-foreground">
                            {decodeAccount(c.code)?.login ?? c.code}
                          </td>
                          <td className="px-3 py-2">
                            <Badge
                              variant={c.status === "available" ? "secondary" : "outline"}
                              className="text-[10px]"
                            >
                              {c.status === "available"
                                ? "Tersedia"
                                : c.status === "assigned"
                                  ? "Terjual"
                                  : c.status}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 tabular-nums text-muted-foreground">
                            {new Date(c.created_at).toLocaleDateString("id-ID")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </SellerSectionCard>
  );
}
