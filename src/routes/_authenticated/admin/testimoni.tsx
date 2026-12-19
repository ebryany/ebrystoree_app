import { useMemo, useState, type FormEvent } from "react";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BadgeCheck,
  Calendar,
  ExternalLink,
  Eye,
  EyeOff,
  ImageIcon,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  ForbiddenState,
  useCan,
} from "@/components/admin/admin-ui";
import { ImageUploader } from "@/components/admin/image-uploader";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  formatProofDateId,
  MAX_TESTIMONIAL_PROOFS,
  TESTIMONIAL_CATEGORY_META,
  TESTIMONIAL_CATEGORY_VALUES,
  TESTIMONIAL_CHANNEL_META,
  TESTIMONIAL_CHANNEL_VALUES,
  type TestimonialCategory,
  type TestimonialChannel,
  type TestimonialProofRecord,
} from "@/lib/testimonial-proofs";
import {
  deleteTestimonialProof,
  listAdminTestimonialProofs,
  saveTestimonialProof,
  toggleTestimonialProof,
  uploadTestimonialProofImage,
} from "@/lib/testimonial-proofs.functions";
import { cn, optimizedMediaUrl, toSafeUiErrorMessage } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/testimoni")({
  head: () => ({
    meta: [
      { title: "Bukti Testimoni Ebrystore | Admin" },
      {
        name: "description",
        content: "Kelola bukti transaksi dan screenshot testimoni resmi untuk Halaman Home.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminTestimoniPage,
});

type FormState = {
  id?: string;
  customerName: string;
  customerRole: string;
  productName: string;
  category: TestimonialCategory;
  channel: TestimonialChannel;
  rating: number;
  quote: string;
  imageUrl: string;
  proofDate: string;
  isFeatured: boolean;
  isActive: boolean;
  sortOrder: string;
};

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function createEmptyForm(nextOrder = 0): FormState {
  return {
    customerName: "",
    customerRole: "",
    productName: "",
    category: "produk",
    channel: "whatsapp",
    rating: 5,
    quote: "",
    imageUrl: "",
    proofDate: todayIsoDate(),
    isFeatured: false,
    isActive: true,
    sortOrder: String(nextOrder),
  };
}

function recordToForm(row: TestimonialProofRecord): FormState {
  return {
    id: row.id,
    customerName: row.customer_name,
    customerRole: row.customer_role,
    productName: row.product_name,
    category: row.category,
    channel: row.channel,
    rating: row.rating,
    quote: row.quote,
    imageUrl: row.image_url,
    proofDate: row.proof_date,
    isFeatured: row.is_featured,
    isActive: row.is_active,
    sortOrder: String(row.sort_order),
  };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("File gambar tidak dapat dibaca."));
    reader.readAsDataURL(file);
  });
}

function AdminTestimoniPage() {
  const qc = useQueryClient();
  const canView = useCan("settings.website.view");
  const canUpdate = useCan("settings.website.update");

  const fetchItems = useServerFn(listAdminTestimonialProofs);
  const uploadImage = useServerFn(uploadTestimonialProofImage);
  const save = useServerFn(saveTestimonialProof);
  const toggle = useServerFn(toggleTestimonialProof);
  const remove = useServerFn(deleteTestimonialProof);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"all" | TestimonialCategory>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "hidden">("all");
  const [form, setForm] = useState<FormState | null>(null);
  const [uploading, setUploading] = useState(false);
  const [previewItem, setPreviewItem] = useState<TestimonialProofRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TestimonialProofRecord | null>(null);

  const query = useQuery({
    queryKey: ["admin-testimonial-proofs"],
    queryFn: () => fetchItems({}),
    enabled: canView,
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["admin-testimonial-proofs"] });
    void qc.invalidateQueries({ queryKey: ["home-testimonial-proofs"] });
  };

  const saveMutation = useMutation({
    mutationFn: (payload: FormState) => {
      const parsedOrder = Number(payload.sortOrder);
      return save({
        data: {
          id: payload.id,
          customerName: payload.customerName.trim(),
          customerRole: payload.customerRole.trim(),
          productName: payload.productName.trim(),
          category: payload.category,
          channel: payload.channel,
          rating: payload.rating,
          quote: payload.quote.trim(),
          imageUrl: payload.imageUrl.trim(),
          proofDate: payload.proofDate.trim(),
          isFeatured: payload.isFeatured,
          isActive: payload.isActive,
          sortOrder: Number.isFinite(parsedOrder) && parsedOrder >= 0 ? Math.round(parsedOrder) : 0,
        },
      });
    },
    onSuccess: (res: any) => {
      if (res?.forbidden) return toast.error("Anda tidak memiliki izin untuk mengubah testimoni.");
      if (!res?.ok) return toast.error(res?.error ?? "Bukti testimoni gagal disimpan.");
      toast.success(res.message ?? "Bukti testimoni berhasil disimpan.");
      setForm(null);
      invalidate();
    },
    onError: (e: any) =>
      toast.error(toSafeUiErrorMessage(e, "Bukti testimoni gagal disimpan.")),
  });

  const toggleMutation = useMutation({
    mutationFn: (payload: { id: string; field: "isActive" | "isFeatured"; value: boolean }) =>
      toggle({ data: payload }),
    onSuccess: (res: any) => {
      if (res?.forbidden) return toast.error("Anda tidak memiliki izin untuk mengubah testimoni.");
      if (!res?.ok) return toast.error(res?.error ?? "Status bukti testimoni gagal diperbarui.");
      toast.success("Status bukti testimoni diperbarui.");
      invalidate();
    },
    onError: (e: any) =>
      toast.error(toSafeUiErrorMessage(e, "Status bukti testimoni gagal diperbarui.")),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: (res: any) => {
      if (res?.forbidden) return toast.error("Anda tidak memiliki izin untuk menghapus testimoni.");
      if (!res?.ok) return toast.error(res?.error ?? "Bukti testimoni gagal dihapus.");
      toast.success(res.message ?? "Bukti testimoni dihapus.");
      setDeleteTarget(null);
      invalidate();
    },
    onError: (e: any) =>
      toast.error(toSafeUiErrorMessage(e, "Bukti testimoni gagal dihapus.")),
  });

  const rawData = query.data as
    | { forbidden?: true; permission?: string; items?: TestimonialProofRecord[]; error?: string | null }
    | undefined;
  const items = useMemo(() => rawData?.items ?? [], [rawData?.items]);

  const activeCount = useMemo(() => items.filter((i) => i.is_active).length, [items]);
  const featuredCount = useMemo(
    () => items.filter((i) => i.is_active && i.is_featured).length,
    [items],
  );

  const visibleItems = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
      if (statusFilter === "active" && !item.is_active) return false;
      if (statusFilter === "hidden" && item.is_active) return false;
      if (!term) return true;
      return [item.customer_name, item.customer_role, item.product_name, item.quote]
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
  }, [items, categoryFilter, statusFilter, search]);

  if (!canView || rawData?.forbidden) {
    return <ForbiddenState permission={rawData?.permission ?? "settings.website.view"} />;
  }

  async function handleRemoteUpload(file: File): Promise<string> {
    const base64 = await fileToBase64(file);
    const res = (await uploadImage({
      data: { name: file.name, data: base64 },
    })) as { forbidden?: true; ok?: boolean; url?: string; error?: string };
    if (res?.forbidden) throw new Error("Anda tidak memiliki izin mengunggah bukti testimoni.");
    if (!res?.ok || !res.url) throw new Error(res?.error ?? "Unggahan gambar gagal.");
    return res.url;
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    if (!form.imageUrl.trim()) {
      toast.error("Unggah gambar bukti testimoni terlebih dahulu.");
      return;
    }
    if (form.customerName.trim().length < 2) {
      toast.error("Nama pelanggan minimal 2 karakter.");
      return;
    }
    if (form.productName.trim().length < 2) {
      toast.error("Nama produk atau layanan minimal 2 karakter.");
      return;
    }
    saveMutation.mutate(form);
  }

  const nextDefaultOrder =
    items.length > 0 ? Math.max(...items.map((item) => item.sort_order)) + 1 : 0;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Bukti Testimoni Ebrystore"
        description="Unggah tangkapan layar chat pelanggan, bukti transaksi, dan ulasan terverifikasi yang ditampilkan langsung di Halaman Home."
        crumb="Bukti Testimoni"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm" className="min-h-10 rounded-lg">
              <a href={getPublicWebsiteHref("/")} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="mr-1.5 size-4" aria-hidden="true" />
                Lihat Home
              </a>
            </Button>
            {canUpdate ? (
              <Button
                size="sm"
                className="min-h-10 rounded-lg"
                disabled={items.length >= MAX_TESTIMONIAL_PROOFS}
                onClick={() => setForm(createEmptyForm(nextDefaultOrder))}
              >
                <Plus className="mr-1.5 size-4" aria-hidden="true" />
                Tambah Bukti
              </Button>
            ) : null}
          </div>
        }
      />

      {/* Ringkasan metrik */}
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <dt className="text-xs font-medium text-muted-foreground">Total Bukti Tersimpan</dt>
          <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-foreground">
            {items.length}
            <span className="text-sm font-normal text-muted-foreground">
              {" "}
              / {MAX_TESTIMONIAL_PROOFS}
            </span>
          </dd>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <dt className="text-xs font-medium text-muted-foreground">Tayang di Halaman Home</dt>
          <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-success">
            {activeCount}
          </dd>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <dt className="text-xs font-medium text-muted-foreground">Disorot (Pilihan Utama)</dt>
          <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-foreground">
            {featuredCount}
          </dd>
        </div>
      </dl>

      {/* Filter & pencarian */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "all", label: "Semua" },
              ...TESTIMONIAL_CATEGORY_VALUES.map((k) => ({
                key: k,
                label: TESTIMONIAL_CATEGORY_META[k].label,
              })),
            ] as const
          ).map((tab) => {
            const active = categoryFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={active}
                onClick={() => setCategoryFilter(tab.key)}
                className={cn(
                  "min-h-9 rounded-lg px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "bg-surface text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Select
            value={statusFilter}
            onValueChange={(val) => setStatusFilter(val as "all" | "active" | "hidden")}
          >
            <SelectTrigger className="min-h-10 w-full sm:w-36" aria-label="Filter status tayang">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua status</SelectItem>
              <SelectItem value="active">Tayang di Home</SelectItem>
              <SelectItem value="hidden">Disembunyikan</SelectItem>
            </SelectContent>
          </Select>

          <label className="relative block sm:w-64">
            <span className="sr-only">Cari bukti testimoni</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, produk, kutipan..."
              className="min-h-10 pl-9 pr-8"
            />
            {search ? (
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => setSearch("")}
                className="absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </label>
        </div>
      </div>

      {/* Daftar bukti testimoni */}
      {query.isPending ? (
        <AdminLoading label="Memuat bukti testimoni..." />
      ) : query.error || rawData?.error ? (
        <AdminError message={rawData?.error ?? "Bukti testimoni tidak dapat dimuat."} />
      ) : visibleItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-surface text-muted-foreground">
            <ImageIcon className="size-6" aria-hidden="true" />
          </span>
          <h2 className="mt-3 font-display text-base font-semibold text-foreground">
            {items.length === 0
              ? "Belum ada bukti testimoni Ebrystore"
              : "Tidak ada bukti testimoni yang cocok"}
          </h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            {items.length === 0
              ? "Unggah screenshot chat pembeli atau bukti transaksi sukses agar otomatis tampil di Halaman Home."
              : "Ubah kata kunci pencarian atau pilih kategori lain."}
          </p>
          {items.length === 0 && canUpdate ? (
            <Button
              className="mt-4 min-h-10 rounded-lg"
              onClick={() => setForm(createEmptyForm(0))}
            >
              <Plus className="mr-1.5 size-4" aria-hidden="true" />
              Tambah Bukti Pertama
            </Button>
          ) : null}
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleItems.map((item) => (
            <li
              key={item.id}
              className={cn(
                "flex flex-col overflow-hidden rounded-2xl border bg-card transition-colors",
                item.is_active ? "border-border" : "border-border/60 opacity-75",
              )}
            >
              {/* Pratinjau screenshot */}
              <button
                type="button"
                onClick={() => setPreviewItem(item)}
                className="group relative aspect-[4/3] w-full overflow-hidden bg-surface text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <img
                  src={optimizedMediaUrl(item.image_url, 640)}
                  alt={`Bukti testimoni ${item.customer_name} untuk ${item.product_name}`}
                  loading="lazy"
                  className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none"
                />
                <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-center justify-between gap-1.5">
                  <Badge
                    variant="secondary"
                    className="border border-border/60 bg-background/90 text-[11px] font-semibold text-foreground backdrop-blur-sm"
                  >
                    {TESTIMONIAL_CHANNEL_META[item.channel].label}
                  </Badge>
                  <div className="flex items-center gap-1">
                    {item.is_featured ? (
                      <Badge className="bg-aurora text-[10.5px] font-semibold text-aurora-foreground">
                        <Star className="mr-1 size-3 fill-current" aria-hidden="true" />
                        Pilihan
                      </Badge>
                    ) : null}
                    <Badge variant={item.is_active ? "default" : "outline"} className="text-[10.5px]">
                      {item.is_active ? "Tayang" : "Draf"}
                    </Badge>
                  </div>
                </div>
              </button>

              {/* Detail bukti */}
              <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-0.5" aria-label={`Rating ${item.rating} dari 5`}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star
                          key={star}
                          className={cn(
                            "size-3.5",
                            star <= item.rating
                              ? "fill-aurora text-aurora"
                              : "text-muted-foreground/30",
                          )}
                          aria-hidden="true"
                        />
                      ))}
                    </span>
                    <span className="text-[11px] font-medium text-muted-foreground">
                      {TESTIMONIAL_CATEGORY_META[item.category].shortLabel}
                      {item.proof_date ? ` · ${formatProofDateId(item.proof_date)}` : ""}
                    </span>
                  </div>

                  <div>
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                      <span className="truncate">{item.customer_name}</span>
                      <BadgeCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {item.product_name}
                      {item.customer_role ? ` · ${item.customer_role}` : ""}
                    </p>
                  </div>

                  {item.quote ? (
                    <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      "{item.quote}"
                    </p>
                  ) : null}
                </div>

                {/* Tombol aksi cepat */}
                {canUpdate ? (
                  <div className="flex items-center justify-between gap-1.5 border-t border-border/70 pt-3">
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant={item.is_featured ? "secondary" : "ghost"}
                        className="min-h-9 px-2.5 text-xs"
                        disabled={toggleMutation.isPending}
                        onClick={() =>
                          toggleMutation.mutate({
                            id: item.id,
                            field: "isFeatured",
                            value: !item.is_featured,
                          })
                        }
                        title={item.is_featured ? "Hapus dari sorotan" : "Sorot di posisi awal"}
                      >
                        <Star
                          className={cn(
                            "size-3.5",
                            item.is_featured && "fill-aurora text-aurora",
                          )}
                          aria-hidden="true"
                        />
                        <span className="sr-only">Sorot</span>
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-9 px-2.5 text-xs"
                        disabled={toggleMutation.isPending}
                        onClick={() =>
                          toggleMutation.mutate({
                            id: item.id,
                            field: "isActive",
                            value: !item.is_active,
                          })
                        }
                        title={item.is_active ? "Sembunyikan dari Home" : "Tampilkan di Home"}
                      >
                        {item.is_active ? (
                          <EyeOff className="size-3.5" aria-hidden="true" />
                        ) : (
                          <Eye className="size-3.5" aria-hidden="true" />
                        )}
                        <span className="ml-1">{item.is_active ? "Sembunyikan" : "Tayangkan"}</span>
                      </Button>
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-9 px-2.5"
                        onClick={() => setForm(recordToForm(item))}
                        aria-label={`Edit bukti ${item.customer_name}`}
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-9 px-2.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => setDeleteTarget(item)}
                        aria-label={`Hapus bukti ${item.customer_name}`}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Dialog Tambah / Edit Bukti Testimoni */}
      <Dialog
        open={Boolean(form)}
        onOpenChange={(open) => {
          if (!open && !uploading && !saveMutation.isPending) setForm(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display">
              {form?.id ? "Edit Bukti Testimoni" : "Tambah Bukti Testimoni Ebrystore"}
            </DialogTitle>
            <DialogDescription>
              Unggah gambar screenshot asli (chat WA, struk transaksi, atau ulasan) lalu lengkapi
              ringkasannya untuk ditampilkan di Halaman Home.
            </DialogDescription>
          </DialogHeader>

          {form ? (
            <form className="space-y-4" onSubmit={handleFormSubmit}>
              <ImageUploader
                value={form.imageUrl}
                onChange={(url) => setForm((prev) => (prev ? { ...prev, imageUrl: url } : prev))}
                folder="testimonials/proofs"
                label="Gambar bukti testimoni (Wajib)"
                hint="Format JPG, PNG, WEBP, atau AVIF maksimal 3 MB. Metadata EXIF/GPS otomatis dihapus server."
                uploadRemote={handleRemoteUpload}
                onBusyChange={setUploading}
                disabled={saveMutation.isPending}
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="tp-customer">Nama pelanggan *</Label>
                  <Input
                    id="tp-customer"
                    value={form.customerName}
                    onChange={(e) =>
                      setForm((prev) => (prev ? { ...prev, customerName: e.target.value } : prev))
                    }
                    placeholder="Contoh: Rizky Pratama atau Aulia S."
                    maxLength={60}
                    required
                    className="min-h-10"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tp-role">Keterangan pelanggan (opsional)</Label>
                  <Input
                    id="tp-role"
                    value={form.customerRole}
                    onChange={(e) =>
                      setForm((prev) => (prev ? { ...prev, customerRole: e.target.value } : prev))
                    }
                    placeholder="Contoh: Pembeli Terverifikasi / Mahasiswa"
                    maxLength={60}
                    className="min-h-10"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="tp-product">Produk atau layanan *</Label>
                  <Input
                    id="tp-product"
                    value={form.productName}
                    onChange={(e) =>
                      setForm((prev) => (prev ? { ...prev, productName: e.target.value } : prev))
                    }
                    placeholder="Contoh: CapCut Pro 1 Bulan / Jasa Website"
                    maxLength={80}
                    required
                    className="min-h-10"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tp-date">Tanggal bukti</Label>
                  <div className="relative">
                    <Calendar
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      id="tp-date"
                      type="date"
                      value={form.proofDate}
                      onChange={(e) =>
                        setForm((prev) => (prev ? { ...prev, proofDate: e.target.value } : prev))
                      }
                      className="min-h-10 pl-9"
                    />
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="tp-category">Kategori</Label>
                  <Select
                    value={form.category}
                    onValueChange={(value) =>
                      setForm((prev) =>
                        prev ? { ...prev, category: value as TestimonialCategory } : prev,
                      )
                    }
                  >
                    <SelectTrigger id="tp-category" className="min-h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TESTIMONIAL_CATEGORY_VALUES.map((k) => (
                        <SelectItem key={k} value={k}>
                          {TESTIMONIAL_CATEGORY_META[k].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tp-channel">Sumber bukti</Label>
                  <Select
                    value={form.channel}
                    onValueChange={(value) =>
                      setForm((prev) =>
                        prev ? { ...prev, channel: value as TestimonialChannel } : prev,
                      )
                    }
                  >
                    <SelectTrigger id="tp-channel" className="min-h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TESTIMONIAL_CHANNEL_VALUES.map((k) => (
                        <SelectItem key={k} value={k}>
                          {TESTIMONIAL_CHANNEL_META[k].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tp-order">Urutan tampil</Label>
                  <Input
                    id="tp-order"
                    type="number"
                    min={0}
                    max={9999}
                    value={form.sortOrder}
                    onChange={(e) =>
                      setForm((prev) => (prev ? { ...prev, sortOrder: e.target.value } : prev))
                    }
                    className="min-h-10 tabular-nums"
                  />
                </div>
              </div>

              {/* Pemilih rating bintang */}
              <div className="space-y-1.5">
                <Label>Rating kepuasan</Label>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((score) => (
                    <button
                      key={score}
                      type="button"
                      onClick={() =>
                        setForm((prev) => (prev ? { ...prev, rating: score } : prev))
                      }
                      aria-label={`Beri rating ${score} bintang`}
                      aria-pressed={form.rating === score}
                      className="grid size-10 place-items-center rounded-lg border border-border bg-card transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Star
                        className={cn(
                          "size-5",
                          score <= form.rating
                            ? "fill-aurora text-aurora"
                            : "text-muted-foreground/35",
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                  <span className="ml-2 text-xs font-semibold tabular-nums text-muted-foreground">
                    {form.rating} / 5
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="tp-quote">Kutipan atau catatan singkat (opsional)</Label>
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    {form.quote.length}/280
                  </span>
                </div>
                <Textarea
                  id="tp-quote"
                  value={form.quote}
                  onChange={(e) =>
                    setForm((prev) => (prev ? { ...prev, quote: e.target.value } : prev))
                  }
                  rows={3}
                  maxLength={280}
                  placeholder="Contoh: Proses cepat banget, 2 menit langsung masuk dan akun aktif lancar."
                />
              </div>

              <div className="grid gap-3 rounded-xl border border-border bg-surface/50 p-3.5 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span>
                    <span className="block text-xs font-semibold text-foreground">
                      Tayang di Halaman Home
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      Nonaktifkan jika masih berupa draf.
                    </span>
                  </span>
                  <Switch
                    checked={form.isActive}
                    onCheckedChange={(checked) =>
                      setForm((prev) => (prev ? { ...prev, isActive: checked } : prev))
                    }
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span>
                    <span className="block text-xs font-semibold text-foreground">
                      Sorot sebagai Pilihan
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      Tampil paling depan dengan lencana Pilihan.
                    </span>
                  </span>
                  <Switch
                    checked={form.isFeatured}
                    onCheckedChange={(checked) =>
                      setForm((prev) => (prev ? { ...prev, isFeatured: checked } : prev))
                    }
                  />
                </label>
              </div>

              <DialogFooter className="gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={uploading || saveMutation.isPending}
                  onClick={() => setForm(null)}
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  disabled={uploading || saveMutation.isPending || !form.imageUrl.trim()}
                >
                  {saveMutation.isPending
                    ? "Menyimpan..."
                    : form.id
                      ? "Simpan perubahan"
                      : "Terbitkan bukti"}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Pratinjau penuh screenshot di admin */}
      <Dialog open={Boolean(previewItem)} onOpenChange={(open) => !open && setPreviewItem(null)}>
        <DialogContent className="max-w-3xl">
          {previewItem ? (
            <>
              <DialogHeader>
                <DialogTitle className="font-display">
                  {previewItem.customer_name} ({previewItem.product_name})
                </DialogTitle>
                <DialogDescription>
                  {TESTIMONIAL_CHANNEL_META[previewItem.channel].label} ·{" "}
                  {TESTIMONIAL_CATEGORY_META[previewItem.category].label}
                  {previewItem.proof_date ? ` · ${formatProofDateId(previewItem.proof_date)}` : ""}
                </DialogDescription>
              </DialogHeader>
              <div className="overflow-hidden rounded-xl bg-surface">
                <img
                  src={previewItem.image_url}
                  alt={`Pratinjau bukti ${previewItem.customer_name}`}
                  className="max-h-[70dvh] w-full object-contain"
                />
              </div>
              {previewItem.quote ? (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  "{previewItem.quote}"
                </p>
              ) : null}
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Konfirmasi hapus */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus bukti testimoni ini?</AlertDialogTitle>
            <AlertDialogDescription>
              Bukti testimoni dari <strong>{deleteTarget?.customer_name}</strong> untuk{" "}
              <strong>{deleteTarget?.product_name}</strong> akan dihapus dari Halaman Home dan file
              gambarnya dibersihkan bila tidak dipakai item lain.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Batal</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
              }}
            >
              {deleteMutation.isPending ? "Menghapus..." : "Ya, hapus"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
