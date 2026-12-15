import { useCallback, useEffect, useId, useRef, useState } from "react";

import { useNotificationSound } from "@/hooks/use-notification-sound";
import { supabase } from "@/integrations/supabase/client";

export type QrisPaidPhase = "idle" | "verifying" | "confirmed";

/**
 * Deteksi otomatis pembayaran QRIS berlapis (Website):
 * 1. Supabase Realtime langsung ke baris `payments` / `credit_topups` (`id=eq.<uuid>`) untuk webhook <1 dtk.
 * 2. Cek otomatis saat pengguna kembali ke tab browser (`visibilitychange` / `focus`) setelah scan e-wallet.
 */
export function useQrisAutoDetect({
  table,
  recordId,
  enabled,
  onCheckNow,
  onDetectedPaid,
  minFocusGapMs = 3500,
}: {
  table: "payments" | "credit_topups";
  recordId: string | null | undefined;
  enabled: boolean;
  onCheckNow: () => void | Promise<void>;
  onDetectedPaid: () => void;
  minFocusGapMs?: number;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const checkRef = useRef(onCheckNow);
  const paidRef = useRef(onDetectedPaid);
  const lastFocusCheckRef = useRef(0);
  checkRef.current = onCheckNow;
  paidRef.current = onDetectedPaid;

  // Lapis 1: Supabase Realtime langsung pada baris payment/topup aktif
  useEffect(() => {
    if (!enabled || !recordId || typeof window === "undefined") return;
    const channelName = `qris-${table}-${recordId}-${uid}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table,
          filter: `id=eq.${recordId}`,
        },
        (payload) => {
          const nextStatus = (payload.new as { status?: string } | null)?.status;
          if (nextStatus === "paid") {
            paidRef.current();
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [enabled, recordId, table, uid]);

  // Lapis 2: Cek segera saat pengguna kembali dari aplikasi GoPay/DANA/OVO/m-Banking
  useEffect(() => {
    if (!enabled || !recordId || typeof window === "undefined") return;
    const runFocusCheck = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastFocusCheckRef.current < minFocusGapMs) return;
      lastFocusCheckRef.current = now;
      void checkRef.current();
    };
    document.addEventListener("visibilitychange", runFocusCheck);
    window.addEventListener("focus", runFocusCheck);
    return () => {
      document.removeEventListener("visibilitychange", runFocusCheck);
      window.removeEventListener("focus", runFocusCheck);
    };
  }, [enabled, minFocusGapMs, recordId]);
}

/**
 * Orkestrator sekuens animasi lunas di tengah frame QRIS (single-fire):
 * QRIS hilang -> spinner loading (~500ms) -> centang hijau (#16A34A) (~1100ms) -> lanjut struk/status lunas.
 */
export function useQrisPaidSequence({
  onStart,
  onComplete,
  verifyMs = 520,
  confirmMs = 1120,
}: {
  onStart?: () => void;
  onComplete: () => void | Promise<void>;
  verifyMs?: number;
  confirmMs?: number;
}) {
  const [phase, setPhase] = useState<QrisPaidPhase>("idle");
  const triggeredRef = useRef(false);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const onStartRef = useRef(onStart);
  const onCompleteRef = useRef(onComplete);
  const { play: playSound } = useNotificationSound();
  const playSoundRef = useRef(playSound);

  onStartRef.current = onStart;
  onCompleteRef.current = onComplete;
  playSoundRef.current = playSound;

  const clearTimers = useCallback(() => {
    for (const t of timersRef.current) clearTimeout(t);
    timersRef.current = [];
  }, []);

  const reset = useCallback(() => {
    clearTimers();
    triggeredRef.current = false;
    setPhase("idle");
  }, [clearTimers]);

  useEffect(() => clearTimers, [clearTimers]);

  const trigger = useCallback(() => {
    if (triggeredRef.current) return false;
    triggeredRef.current = true;
    onStartRef.current?.();
    setPhase("verifying");

    const reduceMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const vDelay = reduceMotion ? 180 : verifyMs;
    const cDelay = reduceMotion ? 650 : confirmMs;

    const t1 = setTimeout(() => {
      setPhase("confirmed");
      playSoundRef.current();
      const t2 = setTimeout(() => {
        void onCompleteRef.current();
      }, cDelay);
      timersRef.current.push(t2);
    }, vDelay);
    timersRef.current.push(t1);
    return true;
  }, [confirmMs, verifyMs]);

  return { phase, trigger, reset };
}

/**
 * Overlay transisi tepat di tengah kotak putih QRIS saat pembayaran terdeteksi otomatis.
 * Menggantikan tampilan QR dengan spinner verifikasi lalu ikon centang hijau (#16A34A).
 */
export function QrisFrameStatusOverlay({
  phase,
  verifyingLabel = "Pembayaran terdeteksi...",
  confirmedTitle = "Pembayaran Diterima",
  confirmedSubtitle = "Menyiapkan struk lunas...",
}: {
  phase: QrisPaidPhase;
  verifyingLabel?: string;
  confirmedTitle?: string;
  confirmedSubtitle?: string;
}) {
  if (phase === "idle") return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="ebry-qris-overlay absolute inset-0 z-10 flex flex-col items-center justify-center rounded-xl bg-white px-4 text-center"
    >
      {phase === "verifying" ? (
        <>
          <span className="ebry-qris-spinner" aria-hidden="true" />
          <p className="mt-4 font-display text-sm font-bold text-[#111827]">{verifyingLabel}</p>
          <p className="mt-1 text-xs text-[#6B7280]">Mengonfirmasi transaksi otomatis</p>
        </>
      ) : (
        <>
          <div className="relative flex size-16 items-center justify-center">
            <span
              aria-hidden="true"
              className="ebry-qris-check-ring absolute inset-0 rounded-full bg-[#16A34A]/25"
            />
            <span className="ebry-qris-check-badge relative flex size-16 items-center justify-center rounded-full bg-[#16A34A] shadow-[0_10px_24px_-8px_rgba(22,163,74,0.55)]">
              <svg
                viewBox="0 0 32 32"
                className="size-8"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M7.5 16.5L13.5 22.5L24.5 10.5"
                  stroke="#FFFFFF"
                  strokeWidth="3.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="ebry-qris-check-path"
                />
              </svg>
            </span>
          </div>
          <p className="mt-3.5 font-display text-[15px] font-bold tracking-tight text-[#111827]">
            {confirmedTitle}
          </p>
          <p className="mt-0.5 text-xs font-medium text-[#15803D]">{confirmedSubtitle}</p>
        </>
      )}
    </div>
  );
}
