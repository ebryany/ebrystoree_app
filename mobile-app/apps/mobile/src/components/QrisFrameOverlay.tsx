import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  AppState,
  Easing,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Svg, { Path } from "react-native-svg";

import { hapticSuccess } from "../services/haptics";
import { playAppSound } from "../services/sounds";
import { FONTS } from "../theme/tokens";

export type MobileQrisPaidPhase = "idle" | "verifying" | "confirmed";

/**
 * Memicu pengecekan status QRIS segera ketika pengguna kembali dari aplikasi e-wallet / m-banking
 * (AppState "active" di Android/iOS, serta visibilitychange/focus di Expo Web).
 */
export function useForegroundResumeCheck(
  enabled: boolean,
  onCheck: () => void,
  minGapMs = 3500,
) {
  const onCheckRef = useRef(onCheck);
  const lastRunRef = useRef(0);
  onCheckRef.current = onCheck;

  useEffect(() => {
    if (!enabled) return;
    const maybeRun = () => {
      const now = Date.now();
      if (now - lastRunRef.current < minGapMs) return;
      lastRunRef.current = now;
      onCheckRef.current();
    };

    const appSub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") maybeRun();
    });

    if (Platform.OS === "web") {
      const g = globalThis as unknown as {
        document?: {
          visibilityState?: string;
          addEventListener?: (ev: string, fn: () => void) => void;
          removeEventListener?: (ev: string, fn: () => void) => void;
        };
        window?: {
          addEventListener?: (ev: string, fn: () => void) => void;
          removeEventListener?: (ev: string, fn: () => void) => void;
        };
      };
      const onVis = () => {
        if (g.document?.visibilityState === "visible") maybeRun();
      };
      g.document?.addEventListener?.("visibilitychange", onVis);
      g.window?.addEventListener?.("focus", maybeRun);
      return () => {
        appSub.remove();
        g.document?.removeEventListener?.("visibilitychange", onVis);
        g.window?.removeEventListener?.("focus", maybeRun);
      };
    }

    return () => {
      appSub.remove();
    };
  }, [enabled, minGapMs]);
}

/**
 * Orkestrator animasi QRIS lunas di dalam frame (single-fire):
 * QRIS hilang -> loading spinner (~520ms) -> centang hijau #16A34A di tengah frame (~1120ms) -> lanjut struk.
 */
export function useMobileQrisPaidSequence({
  onComplete,
  verifyMs = 520,
  confirmMs = 1120,
}: {
  onComplete: () => void;
  verifyMs?: number;
  confirmMs?: number;
}) {
  const [phase, setPhase] = useState<MobileQrisPaidPhase>("idle");
  const triggeredRef = useRef(false);
  const reduceMotionRef = useRef(false);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) reduceMotionRef.current = v;
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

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
    setPhase("verifying");

    const vDelay = reduceMotionRef.current ? 200 : verifyMs;
    const cDelay = reduceMotionRef.current ? 650 : confirmMs;

    const t1 = setTimeout(() => {
      setPhase("confirmed");
      hapticSuccess();
      playAppSound("success");
      const t2 = setTimeout(() => {
        onCompleteRef.current();
      }, cDelay);
      timersRef.current.push(t2);
    }, vDelay);
    timersRef.current.push(t1);
    return true;
  }, [confirmMs, verifyMs]);

  return { phase, trigger, reset };
}

/**
 * Overlay putih bersih di tengah kotak QRIS:
 * - verifying: spinner hijau halus + teks verifikasi
 * - confirmed: lingkaran hijau #16A34A beranimasi spring + centang putih + teks lunas
 */
export function QrisFrameStatusOverlay({
  phase,
  verifyingLabel = "Pembayaran terdeteksi...",
  confirmedTitle = "Pembayaran Diterima",
  confirmedSubtitle = "Menyiapkan struk lunas...",
}: {
  phase: MobileQrisPaidPhase;
  verifyingLabel?: string;
  confirmedTitle?: string;
  confirmedSubtitle?: string;
}) {
  const overlayOpacity = useRef(new Animated.Value(0)).current;
  const badgeScale = useRef(new Animated.Value(0.5)).current;
  const haloScale = useRef(new Animated.Value(0.75)).current;
  const haloOpacity = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    if (phase === "idle") {
      overlayOpacity.setValue(0);
      return;
    }
    Animated.timing(overlayOpacity, {
      toValue: 1,
      duration: 210,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();

    if (phase === "confirmed") {
      badgeScale.setValue(0.5);
      haloScale.setValue(0.75);
      haloOpacity.setValue(0.55);
      Animated.parallel([
        Animated.spring(badgeScale, {
          toValue: 1,
          friction: 5.5,
          tension: 165,
          useNativeDriver: true,
        }),
        Animated.timing(haloScale, {
          toValue: 1.45,
          duration: 600,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(haloOpacity, {
          toValue: 0,
          duration: 600,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [phase, overlayOpacity, badgeScale, haloScale, haloOpacity]);

  if (phase === "idle") return null;

  return (
    <Animated.View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.overlay, { opacity: overlayOpacity }]}
    >
      {phase === "verifying" ? (
        <>
          <View style={styles.spinnerRing}>
            <ActivityIndicator size="large" color="#16A34A" />
          </View>
          <Text style={styles.title}>{verifyingLabel}</Text>
          <Text style={styles.subMuted}>Mengonfirmasi otomatis</Text>
        </>
      ) : (
        <>
          <View style={styles.checkWrap}>
            <Animated.View
              style={[
                styles.halo,
                {
                  opacity: haloOpacity,
                  transform: [{ scale: haloScale }],
                },
              ]}
            />
            <Animated.View style={[styles.badge, { transform: [{ scale: badgeScale }] }]}>
              <Svg width={34} height={34} viewBox="0 0 32 32" fill="none">
                <Path
                  d="M7.5 16.5L13.5 22.5L24.5 10.5"
                  stroke="#FFFFFF"
                  strokeWidth={3.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </Animated.View>
          </View>
          <Text style={styles.title}>{confirmedTitle}</Text>
          <Text style={styles.subSuccess}>{confirmedSubtitle}</Text>
        </>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    zIndex: 10,
  },
  spinnerRing: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: "rgba(22, 163, 74, 0.09)",
    alignItems: "center",
    justifyContent: "center",
  },
  checkWrap: {
    width: 68,
    height: 68,
    alignItems: "center",
    justifyContent: "center",
  },
  halo: {
    position: "absolute",
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: "rgba(22, 163, 74, 0.28)",
  },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#16A34A",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#16A34A",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.34,
    shadowRadius: 14,
    elevation: 6,
  },
  title: {
    marginTop: 14,
    fontFamily: FONTS.displayBold,
    fontSize: 15,
    color: "#111827",
    textAlign: "center",
  },
  subMuted: {
    marginTop: 3,
    fontFamily: FONTS.body,
    fontSize: 12,
    color: "#6B7280",
    textAlign: "center",
  },
  subSuccess: {
    marginTop: 3,
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    color: "#15803D",
    textAlign: "center",
  },
});
