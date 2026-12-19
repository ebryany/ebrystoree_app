import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Eye, EyeOff, ImageIcon, Loader2, PlugZap } from "@/components/icons/lucide-compat";
import { toast } from "sonner";
import { toSafeUiErrorMessage } from "@/lib/utils";

import { useCan } from "@/components/admin/admin-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  getAiImageAdminStatus,
  saveAiImageConfig,
  testAiImageConnection,
} from "@/lib/ai-product-image.functions";

const DEFAULT_BASE_URL = "https://router.ebrystore.my.id/v1";
const DEFAULT_MODELS_TEXT = [
  "cx/gpt-image-2.6-flare",
  "cx/gpt-image-2.5-flare",
  "cx/gpt-image-2.6-sunburst",
  "cx/gpt-image-2.5-sunburst",
].join("\n");

export function AiImageSettingsPanel() {
  const qc = useQueryClient();
  const canManage = useCan("settings.manage");
  const fetchStatus = useServerFn(getAiImageAdminStatus);
  const saveCfg = useServerFn(saveAiImageConfig);
  const testConn = useServerFn(testAiImageConnection);

  const statusQ = useQuery({
    queryKey: ["admin-ai-image-status"],
    queryFn: () => fetchStatus(),
  });

  const [enabled, setEnabled] = useState(true);
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE_URL);
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [modelsText, setModelsText] = useState(DEFAULT_MODELS_TEXT);
  const [size, setSize] = useState<"1536x1024" | "1024x1024">("1536x1024");
  const [customInstructions, setCustomInstructions] = useState("");
  const [initialized, setInitialized] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [testInfo, setTestInfo] = useState<string | null>(null);

  const baseUrlRef = useRef<HTMLInputElement>(null);
  const apiKeyRef = useRef<HTMLInputElement>(null);
  const modelsRef = useRef<HTMLTextAreaElement>(null);

  const status = statusQ.data && !("forbidden" in statusQ.data && statusQ.data.forbidden)
    ? statusQ.data
    : null;

  useEffect(() => {
    if (!status || initialized) return;
    setEnabled(status.enabled);
    setBaseUrl(status.baseUrl || DEFAULT_BASE_URL);
    setModelsText(
      status.models && status.models.length > 0 ? status.models.join("\n") : DEFAULT_MODELS_TEXT,
    );
    setSize(status.size === "1024x1024" ? "1024x1024" : "1536x1024");
    setCustomInstructions(status.customInstructions ?? "");
    setInitialized(true);
  }, [status, initialized]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const models = modelsText
        .split(/[\n,]+/)
        .map((m) => m.trim())
        .filter(Boolean);
      return saveCfg({
        data: {
          enabled,
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim(),
          models,
          size,
          customInstructions: customInstructions.trim(),
        },
      });
    },
    onSuccess: async (res) => {
      if (!res.ok) {
        setFormError(res.error);
        toast.error(res.error);
        return;
      }
      setFormError(null);
      setApiKey("");
      toast.success("Pengaturan Generator Gambar AI (9Router) tersimpan.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["admin-ai-image-status"] }),
        qc.invalidateQueries({ queryKey: ["admin-ai-image-availability"] }),
      ]);
    },
    onError: (err) =>
      toast.error(toSafeUiErrorMessage(err, "Gagal menyimpan pengaturan Generator Gambar AI.")),
  });

  const testMutation = useMutation({
    mutationFn: () =>
      testConn({
        data: {
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim(),
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        setTestInfo(null);
        toast.error(res.error);
        return;
      }
      const msg = `Koneksi 9Router aktif (${res.baseUrl}, ${res.totalModels} model terdeteksi).`;
      setTestInfo(msg);
      toast.success(msg);
    },
    onError: (err) =>
      toast.error(toSafeUiErrorMessage(err, "Gagal menguji koneksi ke 9Router.")),
  });

  if (statusQ.data && "forbidden" in statusQ.data && statusQ.data.forbidden) {
    return null;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanUrl = baseUrl.trim();
    if (!cleanUrl.startsWith("https://")) {
      setFormError("Base URL 9Router harus diawali https://.");
      baseUrlRef.current?.focus();
      return;
    }
    const parsedModels = modelsText
      .split(/[\n,]+/)
      .map((m) => m.trim())
      .filter(Boolean);
    if (parsedModels.length === 0) {
      setFormError("Isi minimal 1 ID model gambar AI (satu per baris).");
      modelsRef.current?.focus();
      return;
    }
    if (enabled && !apiKey.trim() && !status?.hasApiKey) {
      setFormError("API Key 9Router wajib diisi sebelum mengaktifkan fitur.");
      apiKeyRef.current?.focus();
      return;
    }
    setFormError(null);
    saveMutation.mutate();
  }

  return (
    <section
      aria-labelledby="ai-image-settings-heading"
      className="rounded-xl border border-border bg-card p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div className="flex items-start gap-2.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ImageIcon className="size-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="ai-image-settings-heading" className="text-base font-bold text-foreground">
                Generator Gambar Produk AI (9Router)
              </h2>
              <Badge
                variant={status?.ready && status.enabled ? "default" : "secondary"}
                className={
                  status?.ready && status.enabled
                    ? "border-transparent bg-success/15 text-success hover:bg-success/15"
                    : ""
                }
              >
                {status?.ready && status.enabled
                  ? "Aktif & Siap"
                  : status?.hasApiKey
                    ? "Nonaktif"
                    : "Perlu API Key"}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Menghasilkan poster promo produk otomatis bergaya Ebrystore (Ink-Teal, maskot, fitur,
              dan CTA) lalu langsung menyimpannya ke Storage produk. API key dienkripsi AES-256-GCM.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="ai-image-enabled-switch" className="text-xs text-muted-foreground">
            {enabled ? "Aktif" : "Nonaktif"}
          </Label>
          <Switch
            id="ai-image-enabled-switch"
            checked={enabled}
            disabled={!canManage}
            onCheckedChange={setEnabled}
          />
        </div>
      </div>

      <form className="mt-4 space-y-4" onSubmit={handleSubmit} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ai-image-base-url">Base URL 9Router (HTTPS)</Label>
            <Input
              ref={baseUrlRef}
              id="ai-image-base-url"
              value={baseUrl}
              disabled={!canManage}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={DEFAULT_BASE_URL}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="min-h-11 font-mono text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ai-image-api-key">
              API Key 9Router{" "}
              {status?.apiKeyPreview ? (
                <span className="font-mono text-xs font-normal text-muted-foreground">
                  (tersimpan: {status.apiKeyPreview})
                </span>
              ) : null}
            </Label>
            <div className="relative">
              <Input
                ref={apiKeyRef}
                id="ai-image-api-key"
                type={showKey ? "text" : "password"}
                value={apiKey}
                disabled={!canManage}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  status?.hasApiKey
                    ? "Kosongkan untuk pertahankan key tersimpan"
                    : "Masukkan sk-... dari 9Router"
                }
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="min-h-11 pr-10 font-mono text-xs"
              />
              <button
                type="button"
                aria-label={showKey ? "Sembunyikan API Key" : "Tampilkan API Key"}
                onClick={() => setShowKey((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
              >
                {showKey ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ai-image-models">Urutan prioritas model fallback (1 per baris)</Label>
            <Textarea
              ref={modelsRef}
              id="ai-image-models"
              value={modelsText}
              disabled={!canManage}
              onChange={(e) => setModelsText(e.target.value)}
              rows={4}
              className="font-mono text-xs"
            />
            <p className="text-[11px] text-muted-foreground">
              Jika model pertama sibuk/gagal, sistem otomatis mencoba model berikutnya.
            </p>
          </div>

          <div className="space-y-3">
            <fieldset className="space-y-2 rounded-lg border border-border p-3">
              <legend className="px-1 text-xs font-semibold text-foreground">
                Rasio gambar promo
              </legend>
              <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs">
                <input
                  type="radio"
                  name="ai-image-size"
                  disabled={!canManage}
                  checked={size === "1536x1024"}
                  onChange={() => setSize("1536x1024")}
                  className="size-4 accent-[var(--color-primary)]"
                />
                Lanskap Promo (1536x1024, cocok katalog 4:3)
              </label>
              <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs">
                <input
                  type="radio"
                  name="ai-image-size"
                  disabled={!canManage}
                  checked={size === "1024x1024"}
                  onChange={() => setSize("1024x1024")}
                  className="size-4 accent-[var(--color-primary)]"
                />
                Persegi (1024x1024)
              </label>
            </fieldset>

            <div className="space-y-1">
              <Label htmlFor="ai-image-custom-notes" className="text-xs">
                Instruksi gaya global (opsional)
              </Label>
              <Input
                id="ai-image-custom-notes"
                value={customInstructions}
                disabled={!canManage}
                onChange={(e) => setCustomInstructions(e.target.value)}
                maxLength={600}
                placeholder="Contoh: Pastikan warna hijau teal konsisten dan teks kontras tinggi"
                className="min-h-10 text-xs"
              />
            </div>
          </div>
        </div>

        {testInfo ? (
          <p
            role="status"
            className="flex items-center gap-1.5 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs text-success"
          >
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            <span>{testInfo}</span>
          </p>
        ) : null}

        {formError ? (
          <p role="alert" className="text-xs text-destructive">
            {formError}
          </p>
        ) : null}

        {canManage ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button type="submit" className="min-h-10" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? (
                <>
                  <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                  Menyimpan...
                </>
              ) : (
                "Simpan Pengaturan AI"
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              disabled={testMutation.isPending}
              onClick={() => testMutation.mutate()}
            >
              {testMutation.isPending ? (
                <>
                  <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                  Menguji...
                </>
              ) : (
                <>
                  <PlugZap className="mr-1.5 size-4" aria-hidden="true" />
                  Uji Koneksi 9Router
                </>
              )}
            </Button>
          </div>
        ) : null}
      </form>
    </section>
  );
}
