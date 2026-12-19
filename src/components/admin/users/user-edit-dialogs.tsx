import { useEffect, useId, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  Check,
  Loader2,
  Package,
  Smartphone,
  Wallet,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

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
  ownerAdjustUserBalance,
  ownerUpdateUser,
  type AdminUserEnrichment,
} from "@/lib/admin-user-management.functions";
import {
  computeDigiflazzResellerPricePreview,
  DIGIFLAZZ_RESELLER_DISCOUNT_MODE_LABELS,
  DIGIFLAZZ_RESELLER_DISCOUNT_MODES,
  DIGIFLAZZ_RESELLER_TIER_LABELS,
  DIGIFLAZZ_RESELLER_TIER_PRESETS,
  DIGIFLAZZ_RESELLER_TIERS,
  type DigiflazzResellerDiscountMode,
  type DigiflazzResellerTier,
} from "@/lib/digiflazz";
import { formatRupiah, parseIntSafe } from "@/components/admin/digiflazz/shared";
import { cn, toSafeUiErrorMessage } from "@/lib/utils";

export interface EditableUserTarget {
  userId: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  enrichment: AdminUserEnrichment | null;
}

export interface SampleDigiflazzSku {
  buyer_sku_code: string;
  display_name: string;
  cost_idr: string;
  selling_price_idr: string;
}

const SELECT_CLASS =
  "h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function generateBalanceIdempotencyKey(userId: string): string {
  const prefix = userId.replace(/-/g, "").slice(0, 10);
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Dialog Edit Pengguna khusus Owner (Super Admin):
 * - Profil dasar (nama lengkap, nomor HP/WA)
 * - 2 opsi Reseller: Produk Digital (sinkron ke toko seller aktif) & Produk Digiflazz (tier, skema harga, limit harian)
 * - Alasan perubahan wajib untuk audit log.
 */
export function OwnerEditUserDialog({
  target,
  sampleSku = null,
  focusSection = "all",
  onClose,
  onSaved,
}: {
  target: EditableUserTarget | null;
  sampleSku?: SampleDigiflazzSku | null;
  focusSection?: "all" | "digiflazz";
  onClose: () => void;
  onSaved?: () => void;
}) {
  const qc = useQueryClient();
  const runUpdate = useServerFn(ownerUpdateUser);

  const nameId = useId();
  const phoneId = useId();
  const digNoteId = useId();
  const tierId = useId();
  const modeId = useId();
  const valId = useId();
  const limitId = useId();
  const dfNoteId = useId();
  const reasonId = useId();

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [digitalEnabled, setDigitalEnabled] = useState(false);
  const [digitalNote, setDigitalNote] = useState("");
  const [digiflazzEnabled, setDigiflazzEnabled] = useState(false);
  const [tier, setTier] = useState<DigiflazzResellerTier>("bronze");
  const [discountMode, setDiscountMode] = useState<DigiflazzResellerDiscountMode>("fixed");
  const [discountValue, setDiscountValue] = useState("200");
  const [dailyLimit, setDailyLimit] = useState("0");
  const [digiflazzNote, setDigiflazzNote] = useState("");
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!target) return;
    const e = target.enrichment;
    setFullName(target.fullName ?? "");
    setPhone(target.phone ?? "");
    setDigitalEnabled(Boolean(e?.digital_reseller_enabled));
    setDigitalNote(e?.digital_reseller_note ?? "");
    setDigiflazzEnabled(
      focusSection === "digiflazz" && !e?.digiflazz_reseller_enabled
        ? true
        : Boolean(e?.digiflazz_reseller_enabled),
    );
    setTier(e?.digiflazz_tier ?? "bronze");
    setDiscountMode(e?.digiflazz_discount_mode ?? "fixed");
    setDiscountValue(e?.digiflazz_discount_value ?? "200");
    setDailyLimit(e?.digiflazz_daily_limit_idr ?? "0");
    setDigiflazzNote(e?.digiflazz_note ?? "");
    setReason("");
  }, [target, focusSection]);

  const mutation = useMutation({
    mutationFn: () => {
      if (!target) throw new Error("NO_TARGET");
      const valNum = parseIntSafe(discountValue, 0);
      const limitNum = parseIntSafe(dailyLimit, 0);
      return runUpdate({
        data: {
          targetUserId: target.userId,
          fullName: fullName.trim(),
          phone: phone.trim(),
          digitalResellerEnabled: digitalEnabled,
          digitalResellerNote: digitalNote.trim(),
          digiflazzResellerEnabled: digiflazzEnabled,
          digiflazzTier: tier,
          digiflazzDiscountMode: discountMode,
          digiflazzDiscountValue: valNum,
          digiflazzDailyLimitIdr: limitNum,
          digiflazzNote: digiflazzNote.trim(),
          reason: reason.trim(),
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message);
      void qc.invalidateQueries({ queryKey: ["admin-users"] });
      void qc.invalidateQueries({ queryKey: ["admin-users-enrichment"] });
      void qc.invalidateQueries({ queryKey: ["admin-digiflazz-resellers"] });
      void qc.invalidateQueries({ queryKey: ["admin-digiflazz"] });
      void qc.invalidateQueries({ queryKey: ["admin-audit"] });
      onSaved?.();
      onClose();
    },
    onError: (err) => {
      toast.error(toSafeUiErrorMessage(err, "Gagal menyimpan perubahan pengguna."));
    },
  });

  const applyTierPreset = (nextTier: DigiflazzResellerTier) => {
    setTier(nextTier);
    if (nextTier !== "custom") {
      const preset = DIGIFLAZZ_RESELLER_TIER_PRESETS[nextTier];
      setDiscountMode(preset.discountMode);
      setDiscountValue(String(preset.discountValue));
      setDailyLimit(String(preset.dailyLimitIdr));
    }
  };

  const pricePreview = useMemo(() => {
    if (!sampleSku) return null;
    const retail = parseIntSafe(sampleSku.selling_price_idr, 0);
    const cost = parseIntSafe(sampleSku.cost_idr, 0);
    if (retail <= 0 || cost <= 0) return null;
    return computeDigiflazzResellerPricePreview({
      retailPriceIdr: retail,
      costIdr: cost,
      discountMode,
      discountValue: parseIntSafe(discountValue, 0),
    });
  }, [sampleSku, discountMode, discountValue]);

  const percentInvalid = discountMode === "percent" && parseIntSafe(discountValue, 0) > 100;
  const canSubmit = !mutation.isPending && reason.trim().length >= 5 && !percentInvalid;

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto overscroll-contain">
        <DialogHeader>
          <DialogTitle>
            {focusSection === "digiflazz"
              ? "Kelola Reseller Produk Digiflazz"
              : "Edit Pengguna & Akses Reseller"}
          </DialogTitle>
          <DialogDescription>
            {target
              ? `${target.fullName ?? "(tanpa nama)"} (${target.email ?? target.userId}). Semua perubahan tercatat di audit log.`
              : ""}
          </DialogDescription>
        </DialogHeader>

        {target ? (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmit) mutation.mutate();
            }}
          >
            {/* Profil Dasar */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={nameId}>Nama lengkap</Label>
                <Input
                  id={nameId}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  maxLength={120}
                  placeholder="Nama pengguna"
                  className="min-h-11"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={phoneId}>Nomor HP / WhatsApp</Label>
                <Input
                  id={phoneId}
                  type="text"
                  inputMode="tel"
                  autoCorrect="off"
                  spellCheck={false}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  maxLength={32}
                  placeholder="081234567890"
                  className="min-h-11 font-mono"
                />
              </div>
            </div>

            {/* 2 Opsi Reseller */}
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-foreground">
                Program Reseller (2 opsi terpisah)
              </legend>

              {/* Opsi 1: Reseller Produk Digital */}
              <div
                className={cn(
                  "rounded-xl border-2 p-4 transition-colors",
                  digitalEnabled
                    ? "border-primary bg-surface-selected/60"
                    : "border-border bg-card",
                )}
              >
                <label className="flex cursor-pointer items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-surface text-foreground"
                    >
                      <Package className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">
                        Reseller Produk Digital
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Akses katalog produk digital grosir &amp; harga modal reseller.
                        {target.enrichment?.store_name
                          ? ` Sinkron otomatis ke toko "${target.enrichment.store_name}" (${target.enrichment.store_status ?? "-"}).`
                          : " Pengguna belum memiliki toko seller aktif (status akan tersimpan pada akun)."}
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={digitalEnabled}
                    onChange={(e) => setDigitalEnabled(e.target.checked)}
                    className="mt-1 size-5 shrink-0 accent-primary"
                  />
                </label>

                {digitalEnabled ? (
                  <div className="mt-3 space-y-1.5 border-t border-border/70 pt-3">
                    <Label htmlFor={digNoteId} className="text-xs">
                      Catatan Reseller Produk Digital (opsional)
                    </Label>
                    <Input
                      id={digNoteId}
                      value={digitalNote}
                      onChange={(e) => setDigitalNote(e.target.value)}
                      maxLength={300}
                      placeholder="Contoh: Mitra toko digital prioritas"
                      className="min-h-10 text-sm"
                    />
                  </div>
                ) : null}
              </div>

              {/* Opsi 2: Reseller Produk Digiflazz (PPOB) */}
              <div
                className={cn(
                  "rounded-xl border-2 p-4 transition-colors",
                  digiflazzEnabled
                    ? "border-primary bg-surface-selected/60"
                    : "border-border bg-card",
                )}
              >
                <label className="flex cursor-pointer items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-surface text-foreground"
                    >
                      <Smartphone className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">
                        Reseller Produk Digiflazz (TerasPPOB)
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Harga khusus otomatis di `/terasppob` untuk pulsa, paket data, token PLN,
                        dan e-wallet. Harga selalu dijaga tidak lebih rendah dari modal Digiflazz.
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={digiflazzEnabled}
                    onChange={(e) => setDigiflazzEnabled(e.target.checked)}
                    className="mt-1 size-5 shrink-0 accent-primary"
                  />
                </label>

                {digiflazzEnabled ? (
                  <div className="mt-4 space-y-3 border-t border-border/70 pt-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor={tierId} className="text-xs">
                          Tier Reseller
                        </Label>
                        <select
                          id={tierId}
                          value={tier}
                          onChange={(e) => applyTierPreset(e.target.value as DigiflazzResellerTier)}
                          className={SELECT_CLASS}
                        >
                          {DIGIFLAZZ_RESELLER_TIERS.map((t) => (
                            <option key={t} value={t}>
                              {DIGIFLAZZ_RESELLER_TIER_LABELS[t]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor={modeId} className="text-xs">
                          Skema Harga Khusus
                        </Label>
                        <select
                          id={modeId}
                          value={discountMode}
                          onChange={(e) => {
                            setDiscountMode(e.target.value as DigiflazzResellerDiscountMode);
                            setTier("custom");
                          }}
                          className={SELECT_CLASS}
                        >
                          {DIGIFLAZZ_RESELLER_DISCOUNT_MODES.map((m) => (
                            <option key={m} value={m}>
                              {DIGIFLAZZ_RESELLER_DISCOUNT_MODE_LABELS[m]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor={valId} className="text-xs">
                          {discountMode === "percent"
                            ? "Persentase Diskon (%)"
                            : discountMode === "at_cost_plus"
                              ? "Fee Tambahan di Atas Modal (Rp)"
                              : "Potongan dari Harga Retail (Rp)"}
                        </Label>
                        <Input
                          id={valId}
                          type="text"
                          inputMode="numeric"
                          value={discountValue}
                          onChange={(e) => {
                            setDiscountValue(e.target.value.replace(/[^0-9]/g, ""));
                            setTier("custom");
                          }}
                          placeholder="0"
                          className="min-h-11 font-mono"
                        />
                        {percentInvalid ? (
                          <p className="text-xs text-destructive">Diskon maksimal 100%.</p>
                        ) : null}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor={limitId} className="text-xs">
                          Batas Transaksi Harian (Rp, 0 = tanpa batas)
                        </Label>
                        <Input
                          id={limitId}
                          type="text"
                          inputMode="numeric"
                          value={dailyLimit}
                          onChange={(e) => {
                            setDailyLimit(e.target.value.replace(/[^0-9]/g, ""));
                            setTier("custom");
                          }}
                          placeholder="0"
                          className="min-h-11 font-mono"
                        />
                      </div>
                    </div>

                    {pricePreview && sampleSku ? (
                      <div className="rounded-lg border border-border bg-card px-3.5 py-2.5 text-xs">
                        <p className="font-medium text-foreground">
                          Simulasi pada {sampleSku.display_name} ({sampleSku.buyer_sku_code}):
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums text-muted-foreground">
                          <span>Modal: {formatRupiah(sampleSku.cost_idr)}</span>
                          <span>Retail: {formatRupiah(sampleSku.selling_price_idr)}</span>
                          <span className="font-semibold text-primary">
                            Reseller: {formatRupiah(pricePreview.resellerPriceIdr)}
                          </span>
                          <span className="text-success">
                            Laba Owner: {formatRupiah(pricePreview.ownerProfitIdr)}
                          </span>
                        </div>
                        {pricePreview.flooredByCost ? (
                          <p className="mt-1 text-[11px] text-warning-foreground dark:text-warning">
                            Diskon otomatis ditahan di harga modal agar owner tidak rugi.
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="space-y-1.5">
                      <Label htmlFor={dfNoteId} className="text-xs">
                        Catatan Mitra Reseller Digiflazz (opsional)
                      </Label>
                      <Input
                        id={dfNoteId}
                        value={digiflazzNote}
                        onChange={(e) => setDigiflazzNote(e.target.value)}
                        maxLength={300}
                        placeholder="Contoh: Konter Maju Jaya, grup WA Agen PPOB"
                        className="min-h-10 text-sm"
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            </fieldset>

            {/* Alasan Audit Wajib */}
            <div className="space-y-1.5">
              <Label htmlFor={reasonId}>
                Alasan perubahan (wajib audit, minimal 5 karakter){" "}
                <span aria-hidden="true" className="text-destructive">
                  *
                </span>
              </Label>
              <Input
                id={reasonId}
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={300}
                placeholder="Contoh: Aktivasi paket reseller Digiflazz Gold atas permintaan mitra"
                className="min-h-11"
              />
            </div>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={onClose}
                disabled={mutation.isPending}
              >
                Batal
              </Button>
              <Button type="submit" className="min-h-11 gap-2" disabled={!canSubmit}>
                {mutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : null}
                Simpan Perubahan
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Dialog Edit Saldo Pengguna khusus Owner (Super Admin):
 * - Strict append-only ke `public.credit_ledger` (`adjustment`), anti saldo negatif,
 *   idempotency key otomatis, pratinjau sebelum/sesudah, dan konfirmasi 2-langkah.
 */
export function OwnerAdjustBalanceDialog({
  target,
  onClose,
  onSaved,
}: {
  target: EditableUserTarget | null;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const qc = useQueryClient();
  const runAdjust = useServerFn(ownerAdjustUserBalance);

  const amountId = useId();
  const reasonId = useId();

  const [mode, setMode] = useState<"credit" | "debit" | "set_exact">("credit");
  const [amountRaw, setAmountRaw] = useState("");
  const [reason, setReason] = useState("");
  const [notifyUser, setNotifyUser] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [idemKey, setIdemKey] = useState("");

  useEffect(() => {
    if (!target) return;
    setMode("credit");
    setAmountRaw("");
    setReason("");
    setNotifyUser(true);
    setConfirmOpen(false);
    setIdemKey(generateBalanceIdempotencyKey(target.userId));
  }, [target]);

  const currentBalance = parseIntSafe(target?.enrichment?.balance_idr ?? "0", 0);
  const amountNum = parseIntSafe(amountRaw, 0);

  const preview = useMemo(() => {
    if (!amountRaw.trim()) {
      return { valid: false, nextBalance: currentBalance, delta: 0, error: null as string | null };
    }
    if (amountNum > 100_000_000) {
      return {
        valid: false,
        nextBalance: currentBalance,
        delta: 0,
        error: "Maksimal Rp100.000.000 per penyesuaian manual.",
      };
    }
    if (mode === "credit") {
      if (amountNum <= 0) {
        return { valid: false, nextBalance: currentBalance, delta: 0, error: "Nominal harus lebih dari Rp0." };
      }
      return { valid: true, nextBalance: currentBalance + amountNum, delta: amountNum, error: null };
    }
    if (mode === "debit") {
      if (amountNum <= 0) {
        return { valid: false, nextBalance: currentBalance, delta: 0, error: "Nominal harus lebih dari Rp0." };
      }
      if (amountNum > currentBalance) {
        return {
          valid: false,
          nextBalance: currentBalance,
          delta: -amountNum,
          error: "Pengurangan melebihi saldo pengguna saat ini.",
        };
      }
      return { valid: true, nextBalance: currentBalance - amountNum, delta: -amountNum, error: null };
    }
    // set_exact
    const diff = amountNum - currentBalance;
    if (Math.abs(diff) > 100_000_000) {
      return {
        valid: false,
        nextBalance: currentBalance,
        delta: diff,
        error: "Selisih penyesuaian melebihi batas Rp100.000.000 per aksi.",
      };
    }
    return { valid: true, nextBalance: amountNum, delta: diff, error: null };
  }, [amountRaw, amountNum, mode, currentBalance]);

  const mutation = useMutation({
    mutationFn: () => {
      if (!target) throw new Error("NO_TARGET");
      return runAdjust({
        data: {
          targetUserId: target.userId,
          mode,
          amountIdr: String(amountNum),
          reason: reason.trim(),
          idempotencyKey: idemKey,
          notifyUser,
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        setConfirmOpen(false);
        if (target) setIdemKey(generateBalanceIdempotencyKey(target.userId));
        return;
      }
      toast.success(res.message);
      setConfirmOpen(false);
      void qc.invalidateQueries({ queryKey: ["admin-users"] });
      void qc.invalidateQueries({ queryKey: ["admin-users-enrichment"] });
      void qc.invalidateQueries({ queryKey: ["admin-digiflazz-resellers"] });
      void qc.invalidateQueries({ queryKey: ["admin-digiflazz-reseller-detail"] });
      void qc.invalidateQueries({ queryKey: ["admin-audit"] });
      onSaved?.();
      onClose();
    },
    onError: (err) => {
      toast.error(toSafeUiErrorMessage(err, "Gagal memperbarui saldo pengguna."));
      setConfirmOpen(false);
    },
  });

  const canProceed = preview.valid && reason.trim().length >= 5 && !mutation.isPending;

  return (
    <>
      <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto overscroll-contain">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wallet className="size-4 text-primary" aria-hidden="true" />
              Edit Saldo Ebrystore Pengguna
            </DialogTitle>
            <DialogDescription>
              {target
                ? `${target.fullName ?? "(tanpa nama)"} (${target.email ?? target.userId}). Dicatat sebagai mutasi ledger resmi.`
                : ""}
            </DialogDescription>
          </DialogHeader>

          {target ? (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (canProceed) setConfirmOpen(true);
              }}
            >
              <div className="flex items-center justify-between rounded-xl border border-border bg-surface px-4 py-3">
                <span className="text-xs text-muted-foreground">Saldo Aktif Saat Ini</span>
                <span className="font-display text-lg font-bold tabular-nums text-foreground">
                  {formatRupiah(currentBalance)}
                </span>
              </div>

              {/* 3 Mode Penyesuaian (Native Radio Choice Cards) */}
              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-muted-foreground">
                  Jenis Penyesuaian
                </legend>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { key: "credit", label: "Tambah (+)", desc: "Kredit saldo" },
                      { key: "debit", label: "Kurangi (-)", desc: "Debit saldo" },
                      { key: "set_exact", label: "Atur Tepat", desc: "Target akhir" },
                    ] as const
                  ).map((opt) => {
                    const selected = mode === opt.key;
                    return (
                      <label
                        key={opt.key}
                        className={cn(
                          "flex cursor-pointer flex-col justify-between rounded-xl border-2 border-border/80 bg-card p-2.5 text-left transition-colors focus-within:outline-none focus-within:ring-2 focus-within:ring-ring",
                          "has-[:checked]:border-primary has-[:checked]:bg-surface-selected",
                        )}
                      >
                        <input
                          type="radio"
                          name="owner_balance_mode"
                          value={opt.key}
                          checked={selected}
                          onChange={() => {
                            setMode(opt.key);
                            setIdemKey(generateBalanceIdempotencyKey(target.userId));
                          }}
                          className="sr-only"
                        />
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-foreground">{opt.label}</span>
                          {selected ? (
                            <Check className="size-3.5 text-primary" strokeWidth={3} aria-hidden="true" />
                          ) : null}
                        </div>
                        <span className="mt-0.5 text-[11px] text-muted-foreground">{opt.desc}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="space-y-1.5">
                <Label htmlFor={amountId}>
                  {mode === "set_exact" ? "Saldo Target Akhir (Rp)" : "Nominal Penyesuaian (Rp)"}{" "}
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                </Label>
                <Input
                  id={amountId}
                  type="text"
                  inputMode="numeric"
                  autoCorrect="off"
                  spellCheck={false}
                  value={amountRaw}
                  onChange={(e) => {
                    setAmountRaw(e.target.value.replace(/[^0-9]/g, ""));
                    setIdemKey(generateBalanceIdempotencyKey(target.userId));
                  }}
                  placeholder="Contoh: 50000"
                  className="min-h-11 font-mono text-base font-semibold"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[10_000, 25_000, 50_000, 100_000, 500_000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setAmountRaw(String(preset));
                        setIdemKey(generateBalanceIdempotencyKey(target.userId));
                      }}
                      className="min-h-8 rounded-control border border-border bg-surface px-2.5 font-mono text-xs text-foreground transition-colors hover:border-primary/50"
                    >
                      {formatRupiah(preset)}
                    </button>
                  ))}
                </div>
                {preview.error ? (
                  <p className="flex items-center gap-1.5 text-xs font-medium text-destructive">
                    <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                    {preview.error}
                  </p>
                ) : null}
              </div>

              {/* Pratinjau Saldo Akhir */}
              {amountRaw.trim() && !preview.error ? (
                <div className="rounded-xl border border-border/80 bg-muted/30 px-4 py-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Mutasi Ledger</span>
                    <span
                      className={cn(
                        "font-mono font-semibold tabular-nums",
                        preview.delta > 0
                          ? "text-success"
                          : preview.delta < 0
                            ? "text-destructive"
                            : "text-muted-foreground",
                      )}
                    >
                      {preview.delta > 0
                        ? `+${formatRupiah(preview.delta)}`
                        : preview.delta < 0
                          ? `-${formatRupiah(Math.abs(preview.delta))}`
                          : "Tidak berubah"}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between border-t border-border/60 pt-1.5">
                    <span className="font-medium text-foreground">Saldo Sesudah</span>
                    <span className="font-mono text-sm font-bold tabular-nums text-primary">
                      {formatRupiah(preview.nextBalance)}
                    </span>
                  </div>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor={reasonId}>
                  Alasan penyesuaian (wajib audit, minimal 5 karakter){" "}
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                </Label>
                <Input
                  id={reasonId}
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={300}
                  placeholder="Contoh: Top-up deposit reseller transfer bank BCA"
                  className="min-h-11"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={notifyUser}
                  onChange={(e) => setNotifyUser(e.target.checked)}
                  className="size-4 accent-primary"
                />
                <span>Kirim notifikasi perubahan saldo ke akun pengguna</span>
              </label>

              <DialogFooter className="gap-2">
                <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
                  Batal
                </Button>
                <Button type="submit" className="min-h-11" disabled={!canProceed}>
                  Tinjau &amp; Simpan Saldo
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Konfirmasi penyesuaian saldo pengguna?</AlertDialogTitle>
            <AlertDialogDescription>
              Saldo <strong>{target?.fullName ?? target?.email}</strong> akan berubah dari{" "}
              <strong>{formatRupiah(currentBalance)}</strong> menjadi{" "}
              <strong>{formatRupiah(preview.nextBalance)}</strong> (alasan: {reason.trim()}).
              Mutasi ini langsung dicatat ke <code>credit_ledger</code> dan audit log.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus className="min-h-11">
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={mutation.isPending}
              className={cn(
                "min-h-11",
                preview.delta < 0
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined,
              )}
              onClick={(e) => {
                e.preventDefault();
                mutation.mutate();
              }}
            >
              {mutation.isPending ? "Menyimpan..." : "Ya, Terapkan Saldo"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
