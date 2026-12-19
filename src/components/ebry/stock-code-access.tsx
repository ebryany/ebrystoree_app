import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, Eye, EyeOff, KeyRound, Loader2, RefreshCw } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { getMyStockCode } from "@/lib/orders.functions";
import { stockCodeUrl } from "@/lib/digital-receipt";
import { decodeAccount } from "@/lib/account-stock";
import { cn } from "@/lib/utils";

function CopyField({
  label,
  value,
  secret = false,
}: {
  label: string;
  value: string;
  secret?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState(!secret);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Gagal menyalin. Tahan teks lalu salin manual.");
    }
  }

  return (
    <div>
      <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
      <div className="mt-1 flex items-center gap-1 rounded-xl border border-border/80 bg-background pl-3">
        <span className="min-w-0 flex-1 select-all whitespace-pre-wrap break-all py-2 font-mono text-[13px] font-medium text-foreground">
          {shown ? value : "•".repeat(Math.min(12, value.length))}
        </span>
        {secret ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-10 shrink-0 rounded-lg"
            aria-label={shown ? `Sembunyikan ${label}` : `Tampilkan ${label}`}
            onClick={() => setShown((s) => !s)}
          >
            {shown ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
          </Button>
        ) : null}
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-10 shrink-0 rounded-lg"
          aria-label={`Salin ${label}`}
          onClick={() => void copy()}
        >
          {copied ? (
            <Check className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          ) : (
            <Copy className="size-4" aria-hidden="true" />
          )}
        </Button>
      </div>
    </div>
  );
}

export function StockCodeAccess({
  entitlementId,
  locked,
  autoReveal = false,
  embedded = false,
  itemTitle,
}: {
  entitlementId: string;
  locked: boolean;
  autoReveal?: boolean;
  embedded?: boolean;
  itemTitle?: string | null;
}) {
  const fetchCode = useServerFn(getMyStockCode);
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const autoTriggeredRef = useRef(false);

  const reveal = useCallback(async () => {
    setBusy(true);
    setCode(null);
    setFailure(null);
    try {
      const result = await fetchCode({ data: { entitlementId } });
      if (!result.ok) {
        setFailure(result.error);
        return;
      }
      setCode(result.code);
    } catch {
      setFailure("Produk gagal dimuat. Coba kembali.");
    } finally {
      setBusy(false);
    }
  }, [entitlementId, fetchCode]);

  useEffect(() => {
    if (!autoReveal || locked || autoTriggeredRef.current) return;
    autoTriggeredRef.current = true;
    void reveal();
  }, [autoReveal, locked, reveal]);

  const visibleCode = locked ? null : code;
  const account = visibleCode ? decodeAccount(visibleCode) : null;
  const url = visibleCode && !account ? stockCodeUrl(visibleCode) : null;

  return (
    <div className="space-y-2.5">
      {visibleCode ? null : autoReveal && busy ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-border/75 bg-muted/35 px-3.5 py-3 text-xs text-muted-foreground"
        >
          <Loader2 className="size-3.5 shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
          <span>Memuat data produk Anda...</span>
        </div>
      ) : autoReveal && failure ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-destructive/30 bg-destructive/5 px-3.5 py-2.5">
          <p className="text-xs text-destructive" role="alert">
            {failure}
          </p>
          <button
            type="button"
            disabled={busy || locked}
            onClick={() => void reveal()}
            className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-semibold text-foreground hover:bg-muted"
          >
            <RefreshCw className="size-3" aria-hidden="true" />
            <span>Muat</span>
          </button>
        </div>
      ) : (
        <Button
          variant={embedded ? "outline" : "default"}
          className="min-h-11 w-full rounded-xl"
          disabled={busy || locked}
          onClick={() => void reveal()}
        >
          {busy ? "Memuat..." : "Lihat produk"}
        </Button>
      )}

      {!autoReveal && failure ? (
        <p className="text-sm text-destructive" role="alert">
          {failure}
        </p>
      ) : null}

      {account ? (
        <div
          className={cn(
            "space-y-2.5 rounded-2xl border p-3.5",
            embedded
              ? "border-emerald-600/25 bg-emerald-500/[0.04] dark:border-emerald-500/25 dark:bg-emerald-500/[0.06]"
              : "border-border",
          )}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <KeyRound className="size-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <span>{itemTitle ? `Data Akun · ${itemTitle}` : "Akun Anda"}</span>
          </div>
          <CopyField label="Email / username" value={account.login} />
          <CopyField label="Password" value={account.password} secret />
          {account.note ? (
            <p className="whitespace-pre-wrap rounded-xl bg-muted/70 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              {account.note}
            </p>
          ) : null}
          {!embedded ? (
            <p className="text-xs text-muted-foreground">
              Jangan bagikan akun ini. Konfirmasikan penerimaan melalui detail pesanan setelah berhasil
              masuk.
            </p>
          ) : null}
        </div>
      ) : visibleCode ? (
        <div
          className={cn(
            "space-y-2.5 rounded-2xl border p-3.5",
            embedded
              ? "border-emerald-600/25 bg-emerald-500/[0.04] dark:border-emerald-500/25 dark:bg-emerald-500/[0.06]"
              : "border-border",
          )}
        >
          {itemTitle ? (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <KeyRound className="size-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <span>{itemTitle}</span>
            </div>
          ) : null}
          <CopyField label="Kode/link produk Anda" value={visibleCode} />
          {url ? (
            <Button asChild variant="outline" className="min-h-10 w-full rounded-xl">
              <a href={url} target="_blank" rel="noopener noreferrer">
                Buka link produk
              </a>
            </Button>
          ) : null}
          {!embedded ? (
            <p className="text-xs text-muted-foreground">
              Jangan bagikan kode/link ini. Konfirmasikan penerimaan melalui detail pesanan setelah
              memeriksa produk.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
