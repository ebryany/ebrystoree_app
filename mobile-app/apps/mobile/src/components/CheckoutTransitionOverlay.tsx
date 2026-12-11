import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import Svg, { Circle, G, Line, Path } from "react-native-svg";
import { ArrowRight, ReceiptText, ShieldCheck, X } from "lucide-react-native";
import { create } from "zustand";
import { formatIDR, formatPlnTokenDisplay } from "@ebrystore/shared";

import { useTheme } from "../theme/ThemeProvider";
import { iosGlassStyle } from "../theme/glass";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { playAppSound, unlockWebAudio } from "../services/sounds";
import { hapticSuccess, hapticTick } from "../services/haptics";
import { TerasMark } from "./BrandMarks";

const MASCOT_SUCCESS_IMG = require("../../assets/checkout/mascot-success.jpg");
const MASCOT_GOLD_BG = "#F3C04B";
const STAGE_OBSIDIAN = "#14161A";
const STAGE_SKY = "#38BDF8";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

export type CheckoutFlowKind = "digital_product" | "ppob" | "service";

export interface CheckoutSuccessPayload {
  kind: CheckoutFlowKind;
  orderId: string;
  orderNumber?: string | null;
  itemTitle: string;
  storeName?: string | null;
  amount: number;
  paymentMethodLabel?: string | null;
  ppobTarget?: string | null;
  ppobSn?: string | null;
  headlineTop?: string;
  headlineAccent?: string;
  subtitle?: string;
  primaryLabel?: string;
  onPrimary?: () => void;
  onSecondaryReceipt?: () => void;
}

type TransitionState =
  | { phase: "idle" }
  | { phase: "processing"; title: string; subtitle: string; kind: CheckoutFlowKind }
  | { phase: "success"; payload: CheckoutSuccessPayload };

interface CheckoutTransitionStore {
  state: TransitionState;
  startProcessing: (opts: { title?: string; subtitle?: string; kind?: CheckoutFlowKind }) => void;
  updateProcessing: (subtitle: string, title?: string) => void;
  showSuccess: (payload: CheckoutSuccessPayload) => void;
  close: () => void;
}

export const useCheckoutTransitionStore = create<CheckoutTransitionStore>((set) => ({
  state: { phase: "idle" },
  startProcessing: (opts) => {
    unlockWebAudio();
    set({
      state: {
        phase: "processing",
        title: opts.title ?? "Memproses Pembayaran",
        subtitle: opts.subtitle ?? "Memverifikasi stok & harga dari server...",
        kind: opts.kind ?? "digital_product",
      },
    });
  },
  updateProcessing: (subtitle, title) =>
    set((prev) =>
      prev.state.phase === "processing"
        ? {
            state: {
              ...prev.state,
              subtitle,
              ...(title ? { title } : {}),
            },
          }
        : prev,
    ),
  showSuccess: (payload) =>
    set({
      state: { phase: "success", payload },
    }),
  close: () => set({ state: { phase: "idle" } }),
}));

export function startCheckoutSplash(opts?: {
  title?: string;
  subtitle?: string;
  kind?: CheckoutFlowKind;
}): void {
  useCheckoutTransitionStore.getState().startProcessing(opts ?? {});
}

export function updateCheckoutSplash(subtitle: string, title?: string): void {
  useCheckoutTransitionStore.getState().updateProcessing(subtitle, title);
}

export function showCheckoutSuccessSplash(payload: CheckoutSuccessPayload): void {
  useCheckoutTransitionStore.getState().showSuccess(payload);
}

export function closeCheckoutSplash(): void {
  useCheckoutTransitionStore.getState().close();
}

/**
 * Splash Loading Interaktif -> Layar Sukses Editorial Bermaskot (Split-Wave Gold/Obsidian)
 * dengan animasi centang stroke-drawing 60fps, partikel garis ekspresif, dan sound sukses harmonik.
 */
export function CheckoutTransitionOverlayHost() {
  const state = useCheckoutTransitionStore((s) => s.state);
  const close = useCheckoutTransitionStore((s) => s.close);
  const visible = state.phase !== "idle";

  if (!visible) return null;

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (state.phase === "success") {
          const fn = state.payload.onPrimary;
          close();
          fn?.();
        }
      }}
    >
      {state.phase === "processing" ? (
        <ProcessingSplashStage title={state.title} subtitle={state.subtitle} />
      ) : (
        <SuccessMascotStage payload={state.payload} onClose={close} />
      )}
    </Modal>
  );
}

function ProcessingSplashStage({ title, subtitle }: { title: string; subtitle: string }) {
  const { colors, isDark } = useTheme();
  const spin = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0.95)).current;

  useEffect(() => {
    const spinLoop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 1050,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1.05,
          duration: 720,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.95,
          duration: 720,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    spinLoop.start();
    pulseLoop.start();
    return () => {
      spinLoop.stop();
      pulseLoop.stop();
    };
  }, [spin, pulse]);

  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });

  const backdropColor = isDark ? "rgba(10, 11, 14, 0.94)" : "rgba(255, 255, 255, 0.93)";
  const trackColor = isDark ? "rgba(255, 255, 255, 0.10)" : "rgba(17, 20, 24, 0.08)";
  const arcColor = colors.foreground;

  return (
    <View
      accessibilityViewIsModal
      accessibilityLiveRegion="polite"
      style={[
        styles.procRoot,
        { backgroundColor: backdropColor },
        Platform.OS === "web"
          ? ({ backdropFilter: "blur(24px)", WebkitBackdropFilter: "blur(24px)" } as any)
          : null,
      ]}
    >
      <View style={styles.procCenter}>
        <View style={styles.orbitalWrap}>
          <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ rotate }] }]}>
            <Svg width={96} height={96} viewBox="0 0 96 96">
              <Circle cx={48} cy={48} r={42} stroke={trackColor} strokeWidth={3.5} fill="none" />
              <Circle
                cx={48}
                cy={48}
                r={42}
                stroke={arcColor}
                strokeWidth={3.8}
                strokeLinecap="round"
                strokeDasharray="78 200"
                fill="none"
              />
            </Svg>
          </Animated.View>

          <Animated.View
            style={[
              styles.orbitalCore,
              {
                backgroundColor: colors.primary,
                transform: [{ scale: pulse }],
              },
            ]}
          >
            <TerasMark size={26} color={colors.primaryForeground} />
          </Animated.View>
        </View>

        <Text style={[styles.procTitle, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.procSub, { color: colors.mutedForeground }]}>{subtitle}</Text>
      </View>

      <View style={styles.procFoot}>
        <ShieldCheck size={14} color={colors.mutedForeground} />
        <Text style={[styles.procFootText, { color: colors.mutedForeground }]}>
          Transaksi aman &amp; terverifikasi server Ebrystore
        </Text>
      </View>
    </View>
  );
}

function SuccessMascotStage({
  payload,
  onClose,
}: {
  payload: CheckoutSuccessPayload;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const darkGlass = useMemo(() => iosGlassStyle(true, "floatingDark"), []);
  const [reduceMotion, setReduceMotion] = useState(false);

  const stageOpacity = useRef(new Animated.Value(0)).current;
  const mascotY = useRef(new Animated.Value(44)).current;
  const mascotScale = useRef(new Animated.Value(0.84)).current;
  const mascotFloat = useRef(new Animated.Value(0)).current;
  const checkCircleProg = useRef(new Animated.Value(0)).current;
  const checkTickProg = useRef(new Animated.Value(0)).current;
  const burstScale = useRef(new Animated.Value(0.6)).current;
  const burstOpacity = useRef(new Animated.Value(0)).current;
  const copyOpacity = useRef(new Animated.Value(0)).current;
  const copyShift = useRef(new Animated.Value(20)).current;
  const actionsOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) setReduceMotion(Boolean(v));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    playAppSound("success", { force: false });
    hapticSuccess();

    if (reduceMotion) {
      stageOpacity.setValue(1);
      mascotY.setValue(0);
      mascotScale.setValue(1);
      checkCircleProg.setValue(1);
      checkTickProg.setValue(1);
      copyOpacity.setValue(1);
      copyShift.setValue(0);
      actionsOpacity.setValue(1);
      return;
    }

    stageOpacity.setValue(0);
    mascotY.setValue(44);
    mascotScale.setValue(0.84);
    mascotFloat.setValue(0);
    checkCircleProg.setValue(0);
    checkTickProg.setValue(0);
    burstScale.setValue(0.6);
    burstOpacity.setValue(0);
    copyOpacity.setValue(0);
    copyShift.setValue(20);
    actionsOpacity.setValue(0);

    // 1. Fade stage + mascot spring leap + stroke-draw checkmark lock
    const entrance = Animated.parallel([
      Animated.timing(stageOpacity, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.spring(mascotY, {
        toValue: 0,
        damping: 13,
        stiffness: 170,
        mass: 0.85,
        useNativeDriver: true,
      }),
      Animated.spring(mascotScale, {
        toValue: 1,
        damping: 14,
        stiffness: 185,
        mass: 0.8,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(110),
        Animated.timing(checkCircleProg, {
          toValue: 1,
          duration: 320,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
        Animated.timing(checkTickProg, {
          toValue: 1,
          duration: 240,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
      ]),
      Animated.sequence([
        Animated.delay(340),
        Animated.parallel([
          Animated.timing(burstOpacity, {
            toValue: 0.9,
            duration: 140,
            useNativeDriver: true,
          }),
          Animated.timing(burstScale, {
            toValue: 1.48,
            duration: 520,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
        Animated.timing(burstOpacity, {
          toValue: 0,
          duration: 240,
          useNativeDriver: true,
        }),
      ]),
      Animated.sequence([
        Animated.delay(180),
        Animated.parallel([
          Animated.timing(copyOpacity, {
            toValue: 1,
            duration: 280,
            useNativeDriver: true,
          }),
          Animated.timing(copyShift, {
            toValue: 0,
            duration: 320,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
      ]),
      Animated.sequence([
        Animated.delay(320),
        Animated.timing(actionsOpacity, {
          toValue: 1,
          duration: 240,
          useNativeDriver: true,
        }),
      ]),
    ]);

    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(mascotFloat, {
          toValue: -7,
          duration: 1450,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(mascotFloat, {
          toValue: 0,
          duration: 1450,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );

    entrance.start(() => {
      floatLoop.start();
    });

    return () => {
      entrance.stop();
      floatLoop.stop();
    };
  }, [
    payload.orderId,
    reduceMotion,
    stageOpacity,
    mascotY,
    mascotScale,
    mascotFloat,
    checkCircleProg,
    checkTickProg,
    burstScale,
    burstOpacity,
    copyOpacity,
    copyShift,
    actionsOpacity,
  ]);

  const circleLen = 2 * Math.PI * 24;
  const circleDashOffset = checkCircleProg.interpolate({
    inputRange: [0, 1],
    outputRange: [circleLen, 0],
  });
  const tickLen = 36;
  const tickDashOffset = checkTickProg.interpolate({
    inputRange: [0, 1],
    outputRange: [tickLen, 0],
  });

  const headlineTop =
    payload.headlineTop ??
    (payload.kind === "service"
      ? "Pesanan Jasa"
      : payload.kind === "ppob"
        ? "Transaksi TerasPPOB"
        : "Pembayaran");

  const headlineAccent =
    payload.headlineAccent ??
    (payload.kind === "service" ? "Aktif!" : "Berhasil!");

  const subtitle =
    payload.subtitle ??
    (payload.kind === "ppob"
      ? payload.ppobSn
        ? "Pengisian berhasil! Serial Number / Token resmi sudah siap disalin."
        : "Pembayaran lunas. Sistem sedang menerbitkan SN / Token otomatis ke pesanan & WhatsApp."
      : payload.kind === "service"
        ? "Dana aman di Rekber Ebrystore hingga hasil pengerjaan Anda setujui."
        : "Produk digital sudah masuk ke akunmu dan siap diakses langsung sekarang.");

  const primaryLabel =
    payload.primaryLabel ??
    (payload.kind === "ppob"
      ? "Lihat SN & Struk"
      : payload.kind === "service"
        ? "Buka Ruang Jasa"
        : "Akses Produk");

  const snPreview = payload.ppobSn ? formatPlnTokenDisplay(payload.ppobSn) : null;

  return (
    <Animated.View
      accessibilityViewIsModal
      style={[styles.succRoot, { opacity: stageOpacity }]}
    >
      {/* ZONA ATAS: Kanvas Warm Amber-Gold (#F3C04B) + Maskot Editorial Melompat + Centang 60fps */}
      <View style={[styles.goldZone, { paddingTop: Math.max(insets.top, 14) + 6 }]}>
        <View style={styles.topHeader}>
          <View style={styles.brandChip}>
            <TerasMark size={15} color={STAGE_OBSIDIAN} />
            <Text style={styles.brandChipText}>Teras · Ebrystore</Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup layar sukses"
            hitSlop={8}
            onPress={() => {
              hapticTick();
              const fn = payload.onPrimary;
              onClose();
              fn?.();
            }}
            style={({ pressed }) => [styles.topCloseBtn, pressed && styles.pressed]}
          >
            <X size={18} color={STAGE_OBSIDIAN} strokeWidth={2.4} />
          </Pressable>
        </View>

        <View style={styles.mascotStage}>
          {/* Garis gerak editorial (motion lines) bergaya hand-drawn di sekitar maskot */}
          <Svg
            width="100%"
            height="100%"
            viewBox="0 0 320 260"
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          >
            <G stroke={STAGE_OBSIDIAN} strokeWidth={2.2} strokeLinecap="round" opacity={0.78}>
              <Line x1={38} y1={56} x2={68} y2={38} />
              <Line x1={28} y1={86} x2={52} y2={76} />
              <Line x1={254} y1={42} x2={284} y2={58} />
              <Line x1={264} y1={74} x2={292} y2={84} />
              <Path d="M46 154 Q38 176 48 196" fill="none" />
              <Path d="M268 158 Q276 178 264 196" fill="none" />
            </G>
          </Svg>

          {/* Maskot Editorial Melompat */}
          <Animated.View
            style={[
              styles.mascotWrap,
              {
                transform: [
                  { translateY: Animated.add(mascotY, mascotFloat) },
                  { scale: mascotScale },
                ],
              },
            ]}
          >
            <Image
              source={MASCOT_SUCCESS_IMG}
              style={styles.mascotImg}
              contentFit="contain"
              cachePolicy="memory-disk"
            />
          </Animated.View>

          {/* Lencana Centang SVG Stroke-Drawing 60fps + Ripple Burst */}
          <View style={styles.checkBadgeAnchor} pointerEvents="none">
            <Animated.View
              style={[
                styles.burstRing,
                {
                  opacity: burstOpacity,
                  transform: [{ scale: burstScale }],
                },
              ]}
            />
            <View style={styles.checkBadgeCircle}>
              <Svg width={56} height={56} viewBox="0 0 56 56">
                <AnimatedCircle
                  cx={28}
                  cy={28}
                  r={24}
                  stroke={MASCOT_GOLD_BG}
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeDasharray={`${circleLen} ${circleLen}`}
                  strokeDashoffset={circleDashOffset}
                  fill="none"
                  rotation={-90}
                  origin="28, 28"
                />
                <AnimatedPath
                  d="M17.5 28.5 L24.8 35.5 L39 21.5"
                  stroke="#FFFFFF"
                  strokeWidth={3.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={`${tickLen} ${tickLen}`}
                  strokeDashoffset={tickDashOffset}
                  fill="none"
                />
              </Svg>
            </View>
          </View>
        </View>
      </View>

      {/* KURVA GELOMBANG ORGANIK (Persis Komposisi Gambar Referensi) */}
      <View style={styles.waveWrap} pointerEvents="none">
        <Svg width="100%" height={56} viewBox="0 0 390 56" preserveAspectRatio="none">
          <Path
            d="M0,48 C88,4 162,48 258,24 C324,8 362,2 390,12 L390,56 L0,56 Z"
            fill={STAGE_OBSIDIAN}
          />
        </Svg>
      </View>

      {/* ZONA BAWAH: Obsidian Charcoal (#14161A) + Headline Ekspresif + Mini Struk + Aksi */}
      <View
        style={[
          styles.obsidianZone,
          { paddingBottom: Math.max(insets.bottom, 16) + 8 },
        ]}
      >
        <Animated.View
          style={[
            styles.copyBlock,
            {
              opacity: copyOpacity,
              transform: [{ translateY: copyShift }],
            },
          ]}
        >
          <Text style={styles.headlineTop}>{headlineTop}</Text>
          <Text style={styles.headlineAccent}>{headlineAccent}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>

          {/* Kartu Ringkas Transaksi (Screenshot-Safe) */}
          <View style={[styles.summaryCard, darkGlass]}>
            <View style={styles.summaryTopRow}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text numberOfLines={1} style={styles.summaryItem}>
                  {payload.itemTitle}
                </Text>
                <Text numberOfLines={1} style={styles.summaryMeta}>
                  {payload.ppobTarget
                    ? `${payload.ppobTarget} · ${payload.paymentMethodLabel ?? "TerasPPOB"}`
                    : `${payload.storeName ?? "Ebrystore"} · ${payload.paymentMethodLabel ?? "Saldo Ebrystore"}`}
                </Text>
              </View>
              <Text style={[styles.summaryAmount, TYPOGRAPHY.tabular]}>
                {formatIDR(payload.amount)}
              </Text>
            </View>

            {payload.orderNumber || snPreview ? (
              <View style={styles.summarySubRow}>
                {payload.orderNumber ? (
                  <Text numberOfLines={1} style={styles.summaryOrderNo}>
                    #{payload.orderNumber}
                  </Text>
                ) : null}
                {snPreview ? (
                  <Text numberOfLines={1} style={styles.summarySn}>
                    SN: {snPreview}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        </Animated.View>

        {/* Footer Thumb-Zone: [Lihat Struk] + [Akses Produk ->] */}
        <Animated.View style={[styles.footerRow, { opacity: actionsOpacity }]}>
          {payload.onSecondaryReceipt ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Lihat struk resmi"
              onPress={() => {
                hapticTick();
                const fn = payload.onSecondaryReceipt;
                onClose();
                fn?.();
              }}
              style={({ pressed }) => [styles.receiptBtn, darkGlass, pressed && styles.pressed]}
            >
              <ReceiptText size={16} color="#FFFFFF" strokeWidth={2.1} />
              <Text style={styles.receiptBtnText}>Struk</Text>
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={primaryLabel}
            onPress={() => {
              hapticTick();
              const fn = payload.onPrimary;
              onClose();
              fn?.();
            }}
            style={({ pressed }) => [
              styles.primaryActionWrap,
              pressed && { transform: [{ scale: 0.97 }], opacity: 0.9 },
            ]}
          >
            <Text numberOfLines={1} style={styles.primaryActionLabel}>
              {primaryLabel}
            </Text>
            <View style={styles.arrowTile}>
              <ArrowRight size={20} color={STAGE_OBSIDIAN} strokeWidth={2.6} />
            </View>
          </Pressable>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.78, transform: [{ scale: 0.97 }] },
  procRoot: {
    flex: 1,
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 24,
    paddingVertical: 48,
  },
  procCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  orbitalWrap: {
    width: 96,
    height: 96,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  orbitalCore: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 6,
  },
  procTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 20,
    letterSpacing: -0.35,
    textAlign: "center",
  },
  procSub: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13.5,
    lineHeight: 19,
    textAlign: "center",
    maxWidth: 290,
  },
  procFoot: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  procFootText: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  succRoot: {
    flex: 1,
    backgroundColor: STAGE_OBSIDIAN,
  },
  goldZone: {
    flex: 0.48,
    backgroundColor: MASCOT_GOLD_BG,
    paddingHorizontal: 18,
    justifyContent: "space-between",
  },
  topHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brandChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255, 255, 255, 0.42)",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
  },
  brandChipText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
    color: STAGE_OBSIDIAN,
  },
  topCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.42)",
    alignItems: "center",
    justifyContent: "center",
  },
  mascotStage: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    marginBottom: -12,
  },
  mascotWrap: {
    width: 248,
    height: 248,
    alignItems: "center",
    justifyContent: "center",
  },
  mascotImg: {
    width: "100%",
    height: "100%",
  },
  checkBadgeAnchor: {
    position: "absolute",
    top: 12,
    right: 22,
    width: 60,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
  },
  burstRing: {
    position: "absolute",
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 2.5,
    borderColor: STAGE_OBSIDIAN,
  },
  checkBadgeCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: STAGE_OBSIDIAN,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 14,
    elevation: 8,
  },
  waveWrap: {
    height: 56,
    marginTop: -2,
    backgroundColor: MASCOT_GOLD_BG,
  },
  obsidianZone: {
    flex: 0.52,
    backgroundColor: STAGE_OBSIDIAN,
    paddingHorizontal: 22,
    paddingTop: 6,
    justifyContent: "space-between",
  },
  copyBlock: {
    gap: 2,
  },
  headlineTop: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    color: MASCOT_GOLD_BG,
    letterSpacing: -0.2,
  },
  headlineAccent: {
    fontFamily: FONTS.displayExtra,
    fontSize: 40,
    lineHeight: 44,
    color: MASCOT_GOLD_BG,
    letterSpacing: -1,
  },
  subtitle: {
    marginTop: 8,
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
    color: "rgba(255, 255, 255, 0.80)",
    maxWidth: 340,
  },
  summaryCard: {
    marginTop: 18,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  summaryTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  summaryItem: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
    color: "#FFFFFF",
  },
  summaryMeta: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    color: "rgba(255, 255, 255, 0.68)",
  },
  summaryAmount: {
    fontFamily: FONTS.displayBold,
    fontSize: 16.5,
    color: "#FFFFFF",
  },
  summarySubRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.14)",
    paddingTop: 7,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  summaryOrderNo: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: "rgba(255, 255, 255, 0.62)",
  },
  summarySn: {
    fontFamily: FONTS.monoSemi,
    fontSize: 11.5,
    color: MASCOT_GOLD_BG,
    flexShrink: 1,
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginTop: 16,
  },
  receiptBtn: {
    height: 54,
    paddingHorizontal: 18,
    borderRadius: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  receiptBtnText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
    color: "#FFFFFF",
  },
  primaryActionWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 12,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    borderRadius: 18,
    paddingLeft: 18,
    paddingRight: 5,
    height: 54,
  },
  primaryActionLabel: {
    flex: 1,
    fontFamily: FONTS.displayBold,
    fontSize: 15,
    color: "#FFFFFF",
  },
  arrowTile: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: STAGE_SKY,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: STAGE_SKY,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.32,
    shadowRadius: 10,
    elevation: 6,
  },
});
