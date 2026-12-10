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
    <section className="w-full min-w-0 lg:rounded-xl lg:border lg:border-border lg:bg-card lg:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={inputId} className="text-sm font-semibold text-foreground">
          {spec.targetLabel} <span aria-hidden="true" className="text-destructive">*</span>
        </Label>

        {detectedCarrier ? (
          <Badge
            variant="outline"
            className="gap-1.5 rounded-control border-primary/35 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary"
          >
            <Smartphone className="size-3.5" aria-hidden="true" />
            {detectedCarrier.label}
          </Badge>
        ) : null}
      </div>

      {/* Petunjuk format diletakkan di atas input agar tidak tertutup keyboard mobile / autofill */}
      <p id={hintId} className="mt-1 text-[11px] leading-snug text-muted-foreground sm:text-xs">
        {spec.targetHint}
      </p>

      <div className="mt-2.5 flex min-w-0 flex-col gap-2.5 sm:flex-row">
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
              "min-h-[50px] rounded-xl bg-card pr-[5.5rem] font-mono text-base font-semibold tracking-wide transition-colors focus-visible:bg-card [&:-webkit-autofill]:shadow-[inset_0_0_0_1000px_var(--card)] [&:-webkit-autofill]:[-webkit-text-fill-color:var(--foreground)] sm:min-h-[52px] sm:pr-24 sm:text-lg sm:tracking-wider lg:bg-surface",
              showError && "border-destructive bg-destructive/5",
            )}
          />

          <div className="absolute inset-y-0 right-1.5 flex items-center gap-1">
            {value ? (
              <button
                type="button"
                aria-label="Hapus nomor tujuan"
                onClick={onClear}
                className="inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onPaste}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:border-foreground/30 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:bg-card"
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
            className="min-h-11 shrink-0 gap-2 rounded-xl bg-card px-4 font-semibold sm:min-h-[52px] lg:bg-transparent"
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

      {/* Nomor Terakhir (1 baris geser horizontal di mobile, tersimpan aman per sesi akun) */}
      {recentTargets.length > 0 ? (
        <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap">
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <History className="size-3" aria-hidden="true" />
            Terakhir:
          </span>
          {recentTargets.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => onSelectRecent(item)}
              className="min-h-10 shrink-0 rounded-control border border-border bg-card px-3 font-mono text-xs text-foreground transition-colors hover:border-primary/50 hover:bg-surface-selected focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-9 lg:bg-surface"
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
          className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-success/35 bg-success/10 px-3.5 py-2.5 text-xs sm:px-4 sm:py-3"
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
