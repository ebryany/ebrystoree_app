import type { RefObject } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  History,
  Loader2,
  Smartphone,
  X,
  Zap,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DetectedCarrier, PpobGroupSpec } from "@/lib/terasppob";
import { cn } from "@/lib/utils";

export interface PlnVerifiedInfo {
  customerNo: string;
  name: string;
  segmentPower: string;
}

interface PpobTargetCardProps {
  spec: PpobGroupSpec;
  inputId: string;
  hintId: string;
  errorId: string;
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  normalizedTarget: string;
  touched: boolean;
  error: string | null;
  detectedCarrier: DetectedCarrier | null;
  recentTargets: string[];
  serviceActive: boolean;
  plnChecking: boolean;
  plnInfo: PlnVerifiedInfo | null;
  plnError: string | null;
  onChange: (raw: string) => void;
  onBlur: () => void;
  onClear: () => void;
  onPaste: () => void;
  onSelectRecent: (val: string) => void;
  onPlnInquiry: () => void;
}

export function PpobTargetCard({
  spec,
  inputId,
  hintId,
  errorId,
  inputRef,
  value,
  normalizedTarget,
  touched,
  error,
  detectedCarrier,
  recentTargets,
  serviceActive,
  plnChecking,
  plnInfo,
  plnError,
  onChange,
  onBlur,
  onClear,
  onPaste,
  onSelectRecent,
  onPlnInquiry,
}: PpobTargetCardProps) {
  const showError = touched && Boolean(error);
  const describedByIds = [hintId, showError ? errorId : null].filter(Boolean).join(" ");

  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-[var(--elev-1)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground"
          >
            1
          </span>
          <Label htmlFor={inputId} className="text-sm font-semibold text-foreground">
            {spec.targetLabel} <span aria-hidden="true" className="text-destructive">*</span>
          </Label>
        </div>

        {detectedCarrier ? (
          <Badge
            variant="outline"
            className="gap-1.5 border-primary/35 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary"
          >
            <Smartphone className="size-3.5" aria-hidden="true" />
            {detectedCarrier.label}
          </Badge>
        ) : null}
      </div>

      {/* Petunjuk format diletakkan di atas input agar tidak tertutup keyboard mobile / autofill */}
      <p id={hintId} className="mt-1.5 text-xs text-muted-foreground">
        {spec.targetHint}
      </p>

      <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Input
            ref={inputRef}
            id={inputId}
            name="customer_no"
            type="text"
            inputMode={spec.inputMode}
            autoComplete={spec.autoComplete}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="done"
            required
            value={value}
            aria-invalid={showError ? "true" : "false"}
            aria-describedby={describedByIds}
            onChange={(e) => onChange(e.target.value)}
            onBlur={onBlur}
            placeholder={spec.targetPlaceholder}
            className={cn(
              "min-h-[52px] rounded-xl bg-surface pr-24 font-mono text-lg font-semibold tracking-wider transition-colors focus-visible:bg-card",
              showError && "border-destructive bg-destructive/5",
            )}
          />

          <div className="absolute inset-y-0 right-1.5 flex items-center gap-1">
            {value ? (
              <button
                type="button"
                aria-label="Hapus nomor tujuan"
                onClick={onClear}
                className="inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onPaste}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ClipboardPaste className="size-3.5" aria-hidden="true" />
                Tempel
              </button>
            )}
          </div>
        </div>

        {spec.supportsPlnInquiry ? (
          <Button
            type="button"
            variant="outline"
            disabled={plnChecking || !serviceActive || normalizedTarget.length < 11}
            onClick={onPlnInquiry}
            className="min-h-[52px] shrink-0 gap-2 rounded-xl px-4 font-semibold"
          >
            {plnChecking ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Zap className="size-4 text-primary" aria-hidden="true" />
            )}
            Cek ID PLN
          </Button>
        ) : null}
      </div>

      {showError ? (
        <p
          id={errorId}
          className="mt-2 flex items-center gap-1.5 text-xs font-medium text-destructive"
        >
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}

      {/* Nomor Terakhir (tersimpan aman per sesi akun) */}
      {recentTargets.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <History className="size-3" aria-hidden="true" />
            Terakhir:
          </span>
          {recentTargets.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => onSelectRecent(item)}
              className="min-h-7 rounded-full border border-border bg-surface px-2.5 font-mono text-xs text-foreground transition-colors hover:border-primary/50 hover:bg-surface-selected focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {item}
            </button>
          ))}
        </div>
      ) : null}

      {/* Hasil Cek Pelanggan PLN */}
      {plnInfo ? (
        <div
          role="status"
          className="mt-3.5 flex items-center justify-between gap-3 rounded-xl border border-success/35 bg-success/10 px-4 py-3 text-xs"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{plnInfo.name}</p>
              <p className="font-mono text-muted-foreground">
                ID {plnInfo.customerNo}
                {plnInfo.segmentPower ? ` · ${plnInfo.segmentPower}` : ""}
              </p>
            </div>
          </div>
          <Badge variant="outline" className="shrink-0 border-success/40 text-[11px] text-success">
            Terverifikasi
          </Badge>
        </div>
      ) : null}

      {plnError ? (
        <p
          role="status"
          className="mt-3 rounded-xl border border-warning/40 bg-warning/15 px-3.5 py-2.5 text-xs text-warning-foreground dark:text-warning"
        >
          {plnError}
        </p>
      ) : null}
    </section>
  );
}
