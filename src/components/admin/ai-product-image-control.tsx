import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  ImageIcon,
  Loader2,
  RefreshCw,
  Settings,
  Square,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminLoading, EmptyRow } from "@/components/admin/admin-ui";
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
  generateAndApplyProductImage,
  generateProductImageDraft,
  getAiImageAvailability,
  listMissingProductImages,
  type MissingProductImageItem,
} from "@/lib/ai-product-image.functions";
import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

/* ============================== KONTROL SATUAN (DI MODAL PRODUK) ============================== */

export function AiProductImageAction({
  name,
  categoryName,
  shortDescription,
  description,
  planLabel,
  sellingPriceIdr,
  originalPriceIdr,
  mode,
  hasExistingImage,
  disabled,
  onGenerated,
  onBusyChange,
}: {
  name: string;
  categoryName?: string | null;
  shortDescription?: string | null;
  description?: string | null;
  planLabel?: string | null;
  sellingPriceIdr?: number | null;
  originalPriceIdr?: number | null;
  mode: "platform" | "reseller";
  hasExistingImage: boolean;
  disabled?: boolean;
  onGenerated: (url: string) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const checkAvailability = useServerFn(getAiImageAvailability);
  const runGenerate = useServerFn(generateProductImageDraft);
  const [showNotes, setShowNotes] = useState(false);
  const [extraNotes, setExtraNotes] = useState("");
  const [lastMeta, setLastMeta] = useState<{ model: string; seconds: string } | null>(null);

  const availQ = useQuery({
    queryKey: ["admin-ai-image-availability"],
    queryFn: () => checkAvailability(),
    staleTime: 30_000,
  });

  const mutation = useMutation({
    mutationFn: () =>
      runGenerate({
        data: {
          name: name.trim(),
          categoryName: categoryName || null,
          shortDescription: shortDescription || null,
          description: description || null,
          planLabel: planLabel || null,
          sellingPriceIdr:
            mode === "platform" && sellingPriceIdr && sellingPriceIdr > 0
              ? Math.round(sellingPriceIdr)
              : null,
          originalPriceIdr:
            mode === "platform" &&
            originalPriceIdr &&
            sellingPriceIdr &&
            originalPriceIdr > sellingPriceIdr
              ? Math.round(originalPriceIdr)
              : null,
          mode,
          extraInstructions: extraNotes.trim() || undefined,
        },
      }),
    onMutate: () => onBusyChange?.(true),
    onSettled: () => onBusyChange?.(false),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      onGenerated(res.url);
      const seconds = (res.durationMs / 1000).toFixed(1);
      setLastMeta({ model: res.modelUsed, seconds });
      toast.success(
        `Gambar promo AI berhasil dibuat (${res.modelUsed}) dan langsung terpasang ke form.`,
      );
    },
    onError: () => toast.error("Gagal membuat gambar produk AI."),
  });

  const avail = availQ.data;
  if (avail && !avail.allowed) return null;

  const isReady = Boolean(avail?.ready);
  const canClick = !disabled && !mutation.isPending && name.trim().length >= 2;

  return (
    <div className="space-y-2.5 rounded-xl border border-primary/25 bg-primary/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <ImageIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>Buat Poster Produk Otomatis dengan AI (9Router)</span>
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {mode === "reseller"
              ? "Mode white-label: gaya Ebrystore tanpa nominal harga tetap agar cocok untuk semua toko reseller."
              : "Mengikuti template promo Ebrystore (header, 5 fitur, maskot, dan bar harga otomatis)."}
          </p>
        </div>

        {availQ.isPending ? (
          <span className="text-[11px] text-muted-foreground">Memeriksa AI...</span>
        ) : !isReady ? (
          <Button asChild type="button" size="sm" variant="outline" className="min-h-9 text-xs">
            <Link to="/admin/settings/website">
              <Settings className="mr-1.5 size-3.5" aria-hidden="true" />
              Atur 9Router AI
            </Link>
          </Button>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="min-h-9 px-2 text-xs text-muted-foreground"
              disabled={mutation.isPending}
              onClick={() => setShowNotes((v) => !v)}
            >
              {showNotes ? "Tutup catatan" : "+ Catatan"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={hasExistingImage ? "outline" : "default"}
              className="min-h-9 text-xs"
              disabled={!canClick}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                  Membuat gambar...
                </>
              ) : hasExistingImage ? (
                <>
                  <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
                  Regenerate AI
                </>
              ) : (
                <>
                  <ImageIcon className="mr-1.5 size-3.5" aria-hidden="true" />
                  Generate Gambar AI
                </>
              )}
            </Button>
          </div>
        )}
      </div>

      {showNotes && isReady ? (
        <div className="space-y-1">
          <Label htmlFor={`ai-extra-${mode}`} className="text-[11px] text-muted-foreground">
            Arahan khusus tambahan untuk generate kali ini (opsional)
          </Label>
          <Input
            id={`ai-extra-${mode}`}
            value={extraNotes}
            onChange={(e) => setExtraNotes(e.target.value)}
            maxLength={400}
            placeholder="Contoh: Fokus ikon video editing, tampilkan badge 30 Hari"
            className="min-h-9 bg-background text-xs"
          />
        </div>
      ) : null}

      {name.trim().length < 2 && isReady ? (
        <p className="text-[11px] text-muted-foreground">
          Isi nama produk minimal 2 karakter terlebih dahulu agar AI dapat menyesuaikan desainnya.
        </p>
      ) : null}

      {lastMeta ? (
        <p className="text-[11px] text-success tabular-nums">
          Selesai dalam {lastMeta.seconds} dtk memakai model {lastMeta.model}. Klik Simpan untuk
          menerapkan perubahan produk.
        </p>
      ) : null}
    </div>
  );
}

/* ============================== DIALOG AUTO-GENERATE MASSAL ============================== */

type RowProgress = {
  state: "idle" | "running" | "done" | "error";
  url?: string;
  model?: string;
  error?: string;
};

const MAX_BATCH = 10;

export function BulkAiImageDialog({
  scope,
  open,
  onOpenChange,
  onCompleted,
}: {
  scope: "platform" | "reseller";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted: () => void;
}) {
  const checkAvailability = useServerFn(getAiImageAvailability);
  const fetchMissing = useServerFn(listMissingProductImages);
  const runApply = useServerFn(generateAndApplyProductImage);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [extraNotes, setExtraNotes] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<Record<string, RowProgress>>({});
  const stopRef = useRef(false);

  const availQ = useQuery({
    queryKey: ["admin-ai-image-availability"],
    enabled: open,
    queryFn: () => checkAvailability(),
  });

  const missingQ = useQuery({
    queryKey: ["admin-ai-missing-images", scope],
    enabled: open,
    queryFn: () => fetchMissing({ data: { scope, limit: 50 } }),
  });

  const items: MissingProductImageItem[] =
    missingQ.data && missingQ.data.ok ? missingQ.data.items : [];

  useEffect(() => {
    if (!open) {
      stopRef.current = true;
      setRunning(false);
      setSelectedIds([]);
      setProgress({});
    }
  }, [open]);

  function toggleItem(id: string) {
    if (running) return;
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= MAX_BATCH) {
        toast.info(`Maksimal ${MAX_BATCH} produk per sesi agar tidak melewati batas kuota.`);
        return prev;
      }
      return [...prev, id];
    });
  }

  function selectTopBatch() {
    if (running) return;
    setSelectedIds(items.slice(0, MAX_BATCH).map((i) => i.id));
  }

  async function startBatch() {
    if (running || selectedIds.length === 0) return;
    stopRef.current = false;
    setRunning(true);

    const initialMap: Record<string, RowProgress> = {};
    for (const id of selectedIds) initialMap[id] = { state: "idle" };
    setProgress(initialMap);

    let doneCount = 0;
    let failCount = 0;

    for (const id of selectedIds) {
      if (stopRef.current) break;
      const item = items.find((i) => i.id === id);
      if (!item) continue;

      setProgress((prev) => ({ ...prev, [id]: { state: "running" } }));
      try {
        const res = await runApply({
          data:
            item.target === "platform_product"
              ? {
                  target: "platform_product",
                  productId: item.id,
                  extraInstructions: extraNotes.trim() || undefined,
                }
              : {
                  target: "reseller_catalog",
                  lhieProductId: item.id,
                  extraInstructions: extraNotes.trim() || undefined,
                },
        });
        if (res.ok) {
          doneCount += 1;
          setProgress((prev) => ({
            ...prev,
            [id]: { state: "done", url: res.url, model: res.modelUsed },
          }));
        } else {
          failCount += 1;
          setProgress((prev) => ({
            ...prev,
            [id]: { state: "error", error: res.error },
          }));
        }
      } catch {
        failCount += 1;
        setProgress((prev) => ({
          ...prev,
          [id]: { state: "error", error: "Gagal menghubungi server." },
        }));
      }
    }

    setRunning(false);
    if (doneCount > 0) {
      toast.success(
        `${doneCount} gambar promo AI berhasil dibuat dan langsung diterapkan ke produk${failCount > 0 ? ` (${failCount} gagal)` : ""}.`,
      );
      onCompleted();
    } else if (failCount > 0) {
      toast.error("Seluruh proses generate gambar gagal. Periksa pengaturan 9Router AI.");
    }
  }

  const isReady = Boolean(availQ.data?.ready);
  const doneTotal = Object.values(progress).filter((p) => p.state === "done").length;

  return (
    <Dialog open={open} onOpenChange={(next) => (!running ? onOpenChange(next) : undefined)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {scope === "platform"
              ? "Auto-Generate Gambar AI Massal (Produk Platform Store)"
              : "Auto-Generate Gambar AI Massal (Katalog Reseller)"}
          </DialogTitle>
          <DialogDescription>
            Pilih produk yang belum memiliki gambar sampul. Setiap gambar dihasilkan oleh 9Router
            AI, dikompres ke WebP, lalu otomatis disimpan dan langsung tayang di produk.
          </DialogDescription>
        </DialogHeader>

        {!availQ.isPending && !isReady ? (
          <div className="space-y-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
            <p className="font-semibold text-foreground">Generator Gambar AI belum aktif</p>
            <p className="text-xs text-muted-foreground">
              Simpan dan aktifkan API Key 9Router terlebih dahulu di Pengaturan Website (bagian
              Branding).
            </p>
            <Button asChild size="sm" variant="outline" className="min-h-10">
              <Link to="/admin/settings/website" onClick={() => onOpenChange(false)}>
                <Settings className="mr-1.5 size-4" aria-hidden="true" />
                Buka Pengaturan AI
              </Link>
            </Button>
          </div>
        ) : missingQ.isPending ? (
          <AdminLoading label="Mencari produk yang belum bergambar..." />
        ) : items.length === 0 ? (
          <EmptyRow message="Semua produk pada cakupan ini sudah memiliki gambar sampul." />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                Ditemukan <strong className="tabular-nums text-foreground">{items.length}</strong>{" "}
                produk tanpa gambar · dipilih{" "}
                <strong className="tabular-nums text-foreground">
                  {selectedIds.length}/{MAX_BATCH}
                </strong>
                {doneTotal > 0 ? ` · selesai ${doneTotal}` : ""}
              </p>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-8 text-xs"
                  disabled={running}
                  onClick={selectTopBatch}
                >
                  Pilih {Math.min(items.length, MAX_BATCH)} pertama
                </Button>
                {selectedIds.length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-8 text-xs"
                    disabled={running}
                    onClick={() => setSelectedIds([])}
                  >
                    Kosongkan
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bulk-ai-notes" className="text-xs">
                Arahan gaya tambahan untuk batch ini (opsional)
              </Label>
              <Input
                id="bulk-ai-notes"
                value={extraNotes}
                disabled={running}
                onChange={(e) => setExtraNotes(e.target.value)}
                maxLength={400}
                placeholder="Contoh: Pastikan latar mint cerah dan teks jelas terbaca"
                className="min-h-10 text-xs"
              />
            </div>

            <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-card">
              {items.map((item) => {
                const checked = selectedIds.includes(item.id);
                const st = progress[item.id];
                return (
                  <li
                    key={item.id}
                    className={cn(
                      "flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs",
                      checked && "bg-primary/5",
                    )}
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={running}
                        onChange={() => toggleItem(item.id)}
                        className="size-4 shrink-0 accent-[var(--color-primary)]"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-foreground">
                          {item.name}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {item.subtitle}
                          {item.priceIdr ? ` · ${formatRupiah(item.priceIdr)}` : ""}
                        </span>
                        {st?.state === "error" && st.error ? (
                          <span className="mt-0.5 block text-[11px] text-destructive">
                            {st.error}
                          </span>
                        ) : null}
                      </span>
                    </label>

                    <div className="flex shrink-0 items-center gap-2">
                      {st?.state === "running" ? (
                        <Badge variant="outline" className="gap-1 text-[11px]">
                          <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                          Membuat...
                        </Badge>
                      ) : st?.state === "done" && st.url ? (
                        <a
                          href={st.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1.5 rounded-md border border-success/40 bg-success/10 px-2 py-1 text-[11px] font-medium text-success"
                        >
                          <img
                            src={st.url}
                            alt=""
                            className="size-7 rounded object-cover"
                            loading="lazy"
                          />
                          <CheckCircle2 className="size-3.5" aria-hidden="true" />
                          <span>Terpasang</span>
                          <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                      ) : st?.state === "error" ? (
                        <Badge variant="destructive" className="gap-1 text-[11px]">
                          <AlertCircle className="size-3" aria-hidden="true" />
                          Gagal
                        </Badge>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <DialogFooter className="gap-2">
          {running ? (
            <Button
              type="button"
              variant="destructive"
              className="min-h-11"
              onClick={() => {
                stopRef.current = true;
              }}
            >
              <Square className="mr-1.5 size-3.5" aria-hidden="true" />
              Hentikan setelah item ini
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => onOpenChange(false)}
              >
                Tutup
              </Button>
              {isReady && items.length > 0 ? (
                <Button
                  type="button"
                  className="min-h-11"
                  disabled={selectedIds.length === 0}
                  onClick={() => void startBatch()}
                >
                  <ImageIcon className="mr-1.5 size-4" aria-hidden="true" />
                  Generate & Terapkan ({selectedIds.length} produk)
                </Button>
              ) : null}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
