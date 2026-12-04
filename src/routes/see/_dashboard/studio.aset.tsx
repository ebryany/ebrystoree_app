import { useRef, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileAudio, Film, Image as ImageIcon, Loader2, Search, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";

import { AdminError, useCan } from "@/components/admin/admin-ui";
import {
  EmptyWell,
  LoadingPanels,
  Reveal,
  SectionCard,
  StatusPill,
} from "@/components/growth/primitives";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  deletePromoAsset,
  listPromoAssets,
  uploadPromoAsset,
  type PromoAssetDTO,
} from "@/lib/promo-studio.functions";
import { formatFileSize, type PromoAssetOrientation } from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/aset")({
  component: PromoMediaLibraryPage,
});

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result ?? "");
      const idx = raw.indexOf(",");
      resolve(idx >= 0 ? raw.slice(idx + 1) : raw);
    };
    reader.onerror = () => reject(new Error("Gagal membaca berkas lokal."));
    reader.readAsDataURL(file);
  });
}

function PromoMediaLibraryPage() {
  const queryClient = useQueryClient();
  const canCreate = useCan("promo.create");
  const fetchAssets = useServerFn(listPromoAssets);
  const uploadFn = useServerFn(uploadPromoAsset);
  const deleteFn = useServerFn(deletePromoAsset);

  const [kindFilter, setKindFilter] = useState<"all" | "video" | "image" | "audio">("all");
  const [orientationFilter, setOrientationFilter] = useState<
    "all" | "vertical" | "square" | "portrait" | "landscape" | "audio"
  >("all");
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<PromoAssetDTO | null>(null);

  // Upload form state
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [orientation, setOrientation] = useState<PromoAssetOrientation>("vertical");
  const [licenseType, setLicenseType] = useState("Aset internal Ebrystore");
  const [attribution, setAttribution] = useState("");
  const [isAiGenerated, setIsAiGenerated] = useState(false);

  const { data, isPending, error } = useQuery({
    queryKey: ["promo-assets", kindFilter, orientationFilter, search.trim()],
    queryFn: () =>
      fetchAssets({
        data: {
          kind: kindFilter,
          orientation: orientationFilter,
          q: search.trim() || undefined,
        },
      }),
    staleTime: 20_000,
  });

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFile) throw new Error("Pilih berkas media terlebih dahulu.");
      if (selectedFile.size > 15 * 1024 * 1024) {
        throw new Error("Ukuran unggahan langsung maksimal 15 MB.");
      }
      const base64Data = await readFileAsBase64(selectedFile);
      return uploadFn({
        data: {
          title: title.trim() || selectedFile.name.replace(/\.[^.]+$/, ""),
          base64Data,
          orientation,
          license_type: licenseType.trim(),
          creator_attribution: attribution.trim() || undefined,
          is_ai_generated: isAiGenerated,
          tags: [],
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Aset lolos verifikasi magic bytes dan tersimpan di storage privat.");
      setSelectedFile(null);
      setTitle("");
      setAttribution("");
      setIsAiGenerated(false);
      if (fileRef.current) fileRef.current.value = "";
      void queryClient.invalidateQueries({ queryKey: ["promo-assets"] });
      void queryClient.invalidateQueries({ queryKey: ["promo-studio-summary"] });
    },
    onError: (err: Error) => toast.error(err.message || "Gagal mengunggah aset."),
  });

  const deleteMutation = useMutation({
    mutationFn: (assetId: string) => deleteFn({ data: { assetId } }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Aset dihapus dari pustaka dan storage privat.");
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["promo-assets"] });
      void queryClient.invalidateQueries({ queryKey: ["promo-studio-summary"] });
    },
  });

  if (isPending) return <LoadingPanels cards={3} />;
  if (error || !data || data.forbidden) {
    return <AdminError message="Pustaka Media tidak dapat dimuat." />;
  }

  function handleUploadSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canCreate) return;
    uploadMutation.mutate();
  }

  return (
    <Reveal>
      <div className="space-y-6">
        {!data.schemaReady ? (
          <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-warning-foreground dark:text-warning">
            Tabel `promo_assets` dan bucket `promo-assets` memerlukan migrasi `20261205010000_promo_studio_foundation.sql`.
          </div>
        ) : null}

        {canCreate ? (
          <SectionCard
            title="Unggah aset ke storage privat"
            description="Setiap berkas diperiksa magic bytes biner (MP4, WebM, PNG, JPG, WebP, MP3, WAV, OGG), di-hash SHA-256 anti duplikat, dan mewajibkan keterangan lisensi (OWASP ASVS V5)."
          >
            <form onSubmit={handleUploadSubmit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="asset-file">Berkas media (maks 15 MB)</Label>
                <Input
                  ref={fileRef}
                  id="asset-file"
                  type="file"
                  accept="video/mp4,video/webm,image/png,image/jpeg,image/webp,audio/mpeg,audio/wav,audio/ogg"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setSelectedFile(f);
                    if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ""));
                  }}
                  className="min-h-11 text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="asset-title">Judul aset</Label>
                <Input
                  id="asset-title"
                  placeholder="Mockup template CV"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="min-h-11 text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="asset-orient">Orientasi</Label>
                <Select
                  value={orientation}
                  onValueChange={(v) => setOrientation(v as PromoAssetOrientation)}
                >
                  <SelectTrigger id="asset-orient" className="min-h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="vertical">Vertikal (9:16)</SelectItem>
                    <SelectItem value="portrait">Potret (4:5)</SelectItem>
                    <SelectItem value="square">Persegi (1:1)</SelectItem>
                    <SelectItem value="landscape">Lanskap (16:9)</SelectItem>
                    <SelectItem value="audio">Audio saja</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="asset-license">Bukti / jenis lisensi (wajib)</Label>
                <Input
                  id="asset-license"
                  required
                  value={licenseType}
                  onChange={(e) => setLicenseType(e.target.value)}
                  placeholder="Contoh: Aset internal Ebrystore / Lisensi komersial Epidemic Sound"
                  className="min-h-11 text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="asset-attr">Atribusi kreator (opsional)</Label>
                <Input
                  id="asset-attr"
                  value={attribution}
                  onChange={(e) => setAttribution(e.target.value)}
                  placeholder="Nama kreator bila diminta lisensi"
                  className="min-h-11 text-base sm:text-sm"
                />
              </div>

              <div className="flex flex-col justify-end gap-2">
                <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs text-foreground">
                  <input
                    type="checkbox"
                    checked={isAiGenerated}
                    onChange={(e) => setIsAiGenerated(e.target.checked)}
                    className="size-4 rounded border-border accent-primary"
                  />
                  <span>Aset generatif AI (kunci label AI)</span>
                </label>
                <Button
                  type="submit"
                  disabled={!selectedFile || uploadMutation.isPending}
                  className="min-h-11 gap-2 font-semibold"
                >
                  {uploadMutation.isPending ? (
                    <>
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      Memverifikasi &amp; unggah...
                    </>
                  ) : (
                    <>
                      <Upload className="size-4" aria-hidden="true" />
                      Simpan ke Pustaka
                    </>
                  )}
                </Button>
              </div>
            </form>
          </SectionCard>
        ) : null}

        <SectionCard
          title={`Daftar aset pustaka (${data.items.length})`}
          description="Seluruh pratinjau dilayani melalui signed URL privat berumur 10 menit."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari judul aset..."
                  aria-label="Cari aset pustaka"
                  className="min-h-10 w-52 pl-9 text-base sm:text-sm"
                />
              </div>
              <Select
                value={kindFilter}
                onValueChange={(v) => setKindFilter(v as typeof kindFilter)}
              >
                <SelectTrigger className="min-h-10 w-32" aria-label="Filter tipe media">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua tipe</SelectItem>
                  <SelectItem value="video">Video</SelectItem>
                  <SelectItem value="image">Gambar</SelectItem>
                  <SelectItem value="audio">Audio</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={orientationFilter}
                onValueChange={(v) => setOrientationFilter(v as typeof orientationFilter)}
              >
                <SelectTrigger className="min-h-10 w-36" aria-label="Filter orientasi">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua rasio</SelectItem>
                  <SelectItem value="vertical">Vertikal 9:16</SelectItem>
                  <SelectItem value="portrait">Potret 4:5</SelectItem>
                  <SelectItem value="square">Persegi 1:1</SelectItem>
                  <SelectItem value="landscape">Lanskap 16:9</SelectItem>
                  <SelectItem value="audio">Audio</SelectItem>
                </SelectContent>
              </Select>
            </div>
          }
        >
          {data.items.length === 0 ? (
            <EmptyWell>
              Belum ada aset media di pustaka. Unggah berkas di atas atau simpan footage bebas
              royalti dari halaman Stok Video.
            </EmptyWell>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.items.map((item) => (
                <article
                  key={item.id}
                  className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface/40"
                >
                  <div className="relative aspect-video w-full overflow-hidden border-b border-border bg-zinc-950">
                    {item.asset_kind === "image" && item.signedUrl ? (
                      <img
                        src={item.signedUrl}
                        alt={item.title}
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    ) : item.asset_kind === "video" && item.signedUrl ? (
                      <video
                        src={item.signedUrl}
                        controls
                        preload="metadata"
                        muted
                        className="size-full object-cover"
                      />
                    ) : (
                      <div className="grid size-full place-items-center text-muted-foreground">
                        {item.asset_kind === "audio" ? (
                          <FileAudio className="size-8" aria-hidden="true" />
                        ) : item.asset_kind === "video" ? (
                          <Film className="size-8" aria-hidden="true" />
                        ) : (
                          <ImageIcon className="size-8" aria-hidden="true" />
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col gap-2 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="line-clamp-2 text-sm font-semibold text-foreground">
                        {item.title}
                      </h3>
                      <StatusPill
                        tone={item.license_status === "cleared" ? "success" : "warning"}
                      >
                        {item.license_status === "cleared" ? "Lisensi jelas" : "Tinjau"}
                      </StatusPill>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {item.source_provider.toUpperCase()} · {item.orientation} ·{" "}
                      <span className="tabular-nums">{formatFileSize(item.size_bytes)}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">Lisensi: {item.license_type}</p>
                    {item.creator_attribution ? (
                      <p className="text-[11px] text-muted-foreground">{item.creator_attribution}</p>
                    ) : null}
                    <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                      {item.is_ai_generated ? (
                        <StatusPill tone="accent">Label AI wajib</StatusPill>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Non-AI</span>
                      )}
                      {canCreate ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="min-h-9 gap-1 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => setDeleteTarget(item)}
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          Hapus
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </SectionCard>

        <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Hapus aset dari pustaka?</AlertDialogTitle>
              <AlertDialogDescription>
                Berkas &ldquo;{deleteTarget?.title}&rdquo; akan dihapus permanen dari bucket privat
                `promo-assets` dan catatan metadata.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Batal</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Hapus permanen
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </Reveal>
  );
}
