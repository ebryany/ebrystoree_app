import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { create } from "zustand";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AlertCircle,
  AtSign,
  Bell,
  Check,
  CheckCircle2,
  CreditCard,
  Heart,
  MessageCircle,
  PackageCheck,
  Repeat2,
  ShieldAlert,
  Store,
  UserPlus,
  Wallet,
  X,
} from "lucide-react-native";
import { playAppSound } from "../services/sounds";
import { hapticTick } from "../services/haptics";
import { useTheme } from "../theme/ThemeProvider";
import { iosGlassStyle } from "../theme/glass";
import { FONTS, RADIUS } from "../theme/tokens";

export type ToastKind = "success" | "error" | "info";
export type ActionPillPhase = "loading" | "success" | "error";

export interface AlertButtonOption {
  text?: string;
  onPress?: () => void;
  style?: "default" | "cancel" | "destructive";
}

export type ToastBadgeTone =
  | "like"
  | "reply"
  | "follow"
  | "repost"
  | "mention"
  | "chat"
  | "order"
  | "payment"
  | "wallet"
  | "store"
  | "moderation"
  | "info";

interface ToastItem {
  id: string;
  title: string;
  message?: string;
  kind: ToastKind;
  badgeTone?: ToastBadgeTone;
  categoryLabel?: string;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface ActionPillItem {
  id: string;
  phase: ActionPillPhase;
  label: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface DialogItem {
  title: string;
  message?: string;
  buttons: AlertButtonOption[];
}

interface FeedbackState {
  toast: ToastItem | null;
  actionPill: ActionPillItem | null;
  dialog: DialogItem | null;
  pushToast: (item: Omit<ToastItem, "id">) => void;
  dismissToast: () => void;
  setActionPill: (item: ActionPillItem | null) => void;
  openDialog: (dialog: DialogItem) => void;
  closeDialog: () => void;
}

let actionPillAutoDismissTimer: ReturnType<typeof setTimeout> | null = null;
let flashTransitionTimer: ReturnType<typeof setTimeout> | null = null;

function clearActionPillTimers() {
  if (actionPillAutoDismissTimer) {
    clearTimeout(actionPillAutoDismissTimer);
    actionPillAutoDismissTimer = null;
  }
  if (flashTransitionTimer) {
    clearTimeout(flashTransitionTimer);
    flashTransitionTimer = null;
  }
}

export const useFeedbackStore = create<FeedbackState>((set) => ({
  toast: null,
  actionPill: null,
  dialog: null,
  pushToast: (item) =>
    set({
      toast: {
        ...item,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      },
    }),
  dismissToast: () => set({ toast: null }),
  setActionPill: (actionPill) => set({ actionPill }),
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),
}));

function inferToastKind(title: string): ToastKind {
  const t = title.toLowerCase();
  if (
    t.includes("gagal") ||
    t.includes("error") ||
    t.includes("ditolak") ||
    t.includes("tidak ") ||
    t.includes("belum ") ||
    t.includes("izin ") ||
    t.includes("ukuran ")
  ) {
    return "error";
  }
  if (
    t.includes("berhasil") ||
    t.includes("disalin") ||
    t.includes("terkirim") ||
    t.includes("disimpan") ||
    t.includes("ditambahkan") ||
    t.includes("diterima") ||
    t.includes("selesai") ||
    t.includes("masuk") ||
    t.includes("diperbarui") ||
    t.includes("diarsipkan")
  ) {
    return "success";
  }
  return "info";
}

export function showToast(opts: {
  title: string;
  message?: string;
  kind?: ToastKind;
  badgeTone?: ToastBadgeTone;
  categoryLabel?: string;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
  silent?: boolean;
}): void {
  const resolvedKind = opts.kind ?? inferToastKind(opts.title);
  if (!opts.silent) {
    if (resolvedKind === "error") playAppSound("error");
    else if (resolvedKind === "success") playAppSound("tick");
    else playAppSound("notification", { volume: 0.6 });
  }
  useFeedbackStore.getState().pushToast({
    title: opts.title,
    message: opts.message,
    kind: resolvedKind,
    badgeTone: opts.badgeTone,
    categoryLabel: opts.categoryLabel,
    durationMs: opts.durationMs,
    actionLabel: opts.actionLabel,
    onAction: opts.onAction,
  });
}

/**
 * Menampilkan pil melayang ala Threads (loading spinner) saat aksi dimulai.
 * Panggil `completeActionPill` atau `failActionPill` saat aksi selesai.
 */
export function startActionPill(label: string): string {
  clearActionPillTimers();
  const id = `ap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  useFeedbackStore.getState().setActionPill({ id, phase: "loading", label });
  return id;
}

/** Mengubah pil loading menjadi checklist animasi ala Threads disertai suara halus tanpa getar. */
export function completeActionPill(
  id: string | null,
  label: string,
  opts?: { actionLabel?: string; onAction?: () => void; durationMs?: number; silent?: boolean },
): void {
  clearActionPillTimers();
  const current = useFeedbackStore.getState().actionPill;
  if (id && current && current.id !== id) return;
  const resolvedId = id ?? `ap-${Date.now()}`;
  if (!opts?.silent) playAppSound("tick");
  useFeedbackStore.getState().setActionPill({
    id: resolvedId,
    phase: "success",
    label,
    actionLabel: opts?.actionLabel,
    onAction: opts?.onAction,
  });
  const duration = opts?.durationMs ?? (opts?.actionLabel ? 3000 : 2100);
  actionPillAutoDismissTimer = setTimeout(() => {
    const active = useFeedbackStore.getState().actionPill;
    if (active?.id === resolvedId) {
      useFeedbackStore.getState().setActionPill(null);
    }
  }, duration);
}

/** Mengubah pil loading menjadi status gagal disertai suara error halus tanpa getar. */
export function failActionPill(id: string | null, label: string): void {
  clearActionPillTimers();
  const current = useFeedbackStore.getState().actionPill;
  if (id && current && current.id !== id) return;
  const resolvedId = id ?? `ap-${Date.now()}`;
  playAppSound("error");
  useFeedbackStore.getState().setActionPill({
    id: resolvedId,
    phase: "error",
    label,
  });
  actionPillAutoDismissTimer = setTimeout(() => {
    const active = useFeedbackStore.getState().actionPill;
    if (active?.id === resolvedId) {
      useFeedbackStore.getState().setActionPill(null);
    }
  }, 3200);
}

/**
 * Untuk aksi instan (tambah keranjang, salin, hapus lokal, bookmark):
 * Menampilkan kilas spinner ala Threads (240ms) lalu berubah mulus menjadi checklist.
 */
export function flashCheckPill(
  doneLabel: string,
  opts?: {
    loadingLabel?: string;
    actionLabel?: string;
    onAction?: () => void;
    durationMs?: number;
  },
): void {
  const id = startActionPill(opts?.loadingLabel ?? "Memproses...");
  flashTransitionTimer = setTimeout(() => {
    completeActionPill(id, doneLabel, {
      actionLabel: opts?.actionLabel,
      onAction: opts?.onAction,
      durationMs: opts?.durationMs,
    });
  }, 240);
}

export function dismissActionPill(): void {
  clearActionPillTimers();
  useFeedbackStore.getState().setActionPill(null);
}

export function confirmDialog(opts: {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
}): void {
  useFeedbackStore.getState().openDialog({
    title: opts.title,
    message: opts.message,
    buttons: [
      { text: opts.cancelLabel ?? "Batal", style: "cancel" },
      {
        text: opts.confirmLabel ?? "Lanjutkan",
        style: opts.destructive ? "destructive" : "default",
        onPress: opts.onConfirm,
      },
    ],
  });
}

/**
 * Pengganti lintas-platform 1:1 untuk `Alert.alert(title, message?, buttons?)`.
 */
export function appAlert(
  title: string,
  message?: string,
  buttons?: AlertButtonOption[],
): void {
  if (buttons && buttons.length >= 2) {
    useFeedbackStore.getState().openDialog({
      title,
      message,
      buttons,
    });
    return;
  }

  const singleCallback = buttons?.[0]?.onPress;
  showToast({
    title,
    message,
    kind: inferToastKind(title),
    ...(singleCallback
      ? {
          actionLabel: buttons?.[0]?.text ?? "OK",
          onAction: singleCallback,
        }
      : {}),
  });
}


type ReduceMotionRef = React.MutableRefObject<boolean>;

function useReduceMotionRef(): ReduceMotionRef {
  const ref = useRef(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) ref.current = Boolean(v);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (v) => {
      ref.current = Boolean(v);
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return ref;
}

const PILL_EXIT_MS = 170;
const TOAST_EXIT_MS = 190;
const TOAST_DEFAULT_MS = 3600;
const TOAST_URGENT_MS = 4800;

function ThreadsActionPillView({
  pill,
  isDark,
  closing,
  bottomOffset,
  reduceMotionRef,
  onDismiss,
  onExited,
}: {
  pill: ActionPillItem;
  isDark: boolean;
  closing: boolean;
  bottomOffset: number;
  reduceMotionRef: ReduceMotionRef;
  onDismiss: () => void;
  onExited: () => void;
}) {
  const { colors } = useTheme();
  const slideAnim = useRef(new Animated.Value(18)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const checkScale = useRef(new Animated.Value(0.5)).current;

  useEffect(() => {
    slideAnim.setValue(18);
    opacityAnim.setValue(0);
    const reduce = reduceMotionRef.current;
    Animated.parallel([
      reduce
        ? Animated.timing(slideAnim, { toValue: 0, duration: 0, useNativeDriver: true })
        : Animated.spring(slideAnim, {
            toValue: 0,
            damping: 18,
            stiffness: 240,
            mass: 0.7,
            useNativeDriver: true,
          }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: reduce ? 0 : 160,
        useNativeDriver: true,
      }),
    ]).start();
  }, [pill.id, opacityAnim, slideAnim, reduceMotionRef]);

  useEffect(() => {
    if (!closing) return;
    const reduce = reduceMotionRef.current;
    const anim = Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: 16,
        duration: reduce ? 0 : PILL_EXIT_MS,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 0,
        duration: reduce ? 0 : PILL_EXIT_MS,
        useNativeDriver: true,
      }),
    ]);
    anim.start(({ finished }) => {
      if (finished) onExited();
    });
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing]);

  useEffect(() => {
    if (pill.phase === "success") {
      checkScale.setValue(0.45);
      Animated.spring(checkScale, {
        toValue: 1,
        friction: 5,
        tension: 190,
        useNativeDriver: true,
      }).start();
    }
  }, [pill.phase, pill.id, checkScale]);

  const pillGlass = useMemo(() => iosGlassStyle(true, "floatingDark"), []);
  const pillBg = isDark ? "rgba(26, 29, 36, 0.92)" : "rgba(17, 20, 24, 0.90)";
  const pillText = "#F8FAFC";
  const pillSubtleBorder = "rgba(255, 255, 255, 0.16)";
  const actionBg = "rgba(255, 255, 255, 0.16)";

  return (
    <View pointerEvents="box-none" style={[styles.pillViewport, { bottom: bottomOffset }]}>
      <Animated.View
        accessibilityLiveRegion="polite"
        accessibilityLabel={pill.label}
        style={[
          styles.actionPill,
          pillGlass,
          {
            backgroundColor: pillBg,
            borderColor: pillSubtleBorder,
            opacity: opacityAnim,
            transform: [{ translateY: slideAnim }],
          },
        ]}
      >
        <View style={styles.pillGlyphWrap}>
          {pill.phase === "loading" ? (
            <ActivityIndicator size="small" color={pillText} />
          ) : pill.phase === "success" ? (
            <Animated.View
              style={[
                styles.checkCircle,
                {
                  backgroundColor: "#FFFFFF",
                  transform: [{ scale: checkScale }],
                },
              ]}
            >
              <Check size={12.5} color="#111418" strokeWidth={3.1} />
            </Animated.View>
          ) : (
            <View style={[styles.checkCircle, { backgroundColor: "#EF4444" }]}>
              <AlertCircle size={12.5} color="#FFFFFF" strokeWidth={2.6} />
            </View>
          )}
        </View>

        <Text style={[styles.pillLabel, { color: pillText }]} numberOfLines={2}>
          {pill.label}
        </Text>

        {pill.actionLabel && pill.onAction ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={pill.actionLabel}
            hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
            onPress={() => {
              const fn = pill.onAction;
              onDismiss();
              fn?.();
            }}
            style={({ pressed }) => [
              styles.pillActionBtn,
              { backgroundColor: actionBg },
              pressed && styles.pressedSoft,
            ]}
          >
            <Text style={[styles.pillActionText, { color: pillText }]}>{pill.actionLabel}</Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}

interface ToastVisual {
  Icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
  tintBg: string;
  iconColor: string;
  urgent: boolean;
}

function resolveToastVisual(
  toast: ToastItem,
  colors: ReturnType<typeof useTheme>["colors"],
  isDark: boolean,
): ToastVisual {
  const tone = toast.badgeTone;
  const isError = toast.kind === "error";
  const monoBg = colors.primary;
  const monoFg = colors.primaryForeground;

  if (isError || tone === "moderation") {
    return {
      Icon: tone === "moderation" ? ShieldAlert : AlertCircle,
      tintBg: isDark ? "#EF4444" : "#DC2626",
      iconColor: "#FFFFFF",
      urgent: true,
    };
  }

  switch (tone) {
    case "like":
      return {
        Icon: Heart,
        tintBg: "#E11D48",
        iconColor: "#FFFFFF",
        urgent: false,
      };
    case "mention":
      return { Icon: AtSign, tintBg: monoBg, iconColor: monoFg, urgent: false };
    case "follow":
      return { Icon: UserPlus, tintBg: monoBg, iconColor: monoFg, urgent: false };
    case "store":
      return { Icon: Store, tintBg: monoBg, iconColor: monoFg, urgent: false };
    case "repost":
      return { Icon: Repeat2, tintBg: monoBg, iconColor: monoFg, urgent: false };
    case "payment":
      return { Icon: CreditCard, tintBg: monoBg, iconColor: monoFg, urgent: false };
    case "wallet":
      return { Icon: Wallet, tintBg: monoBg, iconColor: monoFg, urgent: false };
    case "order":
      return { Icon: PackageCheck, tintBg: monoBg, iconColor: monoFg, urgent: false };
    case "reply":
    case "chat":
      return { Icon: MessageCircle, tintBg: monoBg, iconColor: monoFg, urgent: false };
    default:
      if (toast.kind === "success") {
        return {
          Icon: CheckCircle2,
          tintBg: monoBg,
          iconColor: monoFg,
          urgent: false,
        };
      }
      return {
        Icon: Bell,
        tintBg: monoBg,
        iconColor: monoFg,
        urgent: false,
      };
  }
}

function ToastCard({
  toast,
  closing,
  topOffset,
  reduceMotionRef,
  onExited,
}: {
  toast: ToastItem;
  closing: boolean;
  topOffset: number;
  reduceMotionRef: ReduceMotionRef;
  onExited: () => void;
}) {
  const { colors, isDark } = useTheme();
  const translateY = useRef(new Animated.Value(-84)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const visual = resolveToastVisual(toast, colors, isDark);
  const duration = toast.durationMs ?? (visual.urgent ? TOAST_URGENT_MS : TOAST_DEFAULT_MS);

  const requestDismiss = useCallback(() => {
    const store = useFeedbackStore.getState();
    if (store.toast?.id === toast.id) store.dismissToast();
  }, [toast.id]);
  const requestDismissRef = useRef(requestDismiss);
  requestDismissRef.current = requestDismiss;

  useEffect(() => {
    const reduce = reduceMotionRef.current;
    translateY.setValue(-90);
    opacity.setValue(0);
    dragY.setValue(0);
    Animated.parallel([
      reduce
        ? Animated.timing(translateY, { toValue: 0, duration: 0, useNativeDriver: true })
        : Animated.spring(translateY, {
            toValue: 0,
            damping: 18,
            stiffness: 220,
            mass: 0.8,
            useNativeDriver: true,
          }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: reduce ? 0 : 170,
        useNativeDriver: true,
      }),
    ]).start();
    if (Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(
        toast.message ? `${toast.title}. ${toast.message}` : toast.title,
      );
    }
    const timer = setTimeout(() => requestDismissRef.current(), duration);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast.id]);

  useEffect(() => {
    if (!closing) return;
    const reduce = reduceMotionRef.current;
    const anim = Animated.parallel([
      Animated.timing(translateY, {
        toValue: -120,
        duration: reduce ? 0 : TOAST_EXIT_MS,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: reduce ? 0 : TOAST_EXIT_MS,
        useNativeDriver: true,
      }),
    ]);
    anim.start(({ finished }) => {
      if (finished) onExited();
    });
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) =>
          g.dy < -6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_e, g) => {
          dragY.setValue(Math.min(0, g.dy));
        },
        onPanResponderRelease: (_e, g) => {
          if (g.dy < -28 || g.vy < -0.6) {
            requestDismissRef.current();
            return;
          }
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [dragY],
  );

  const { Icon } = visual;
  const a11yLabel = [toast.title, toast.message].filter(Boolean).join(". ");
  const toastGlass = useMemo(() => iosGlassStyle(isDark, "dock"), [isDark]);

  return (
    <View pointerEvents="box-none" style={[styles.toastViewport, { top: topOffset }]}>
      <Animated.View
        {...panResponder.panHandlers}
        style={[
          styles.toastWrap,
          { opacity, transform: [{ translateY: Animated.add(translateY, dragY) }] },
        ]}
      >
        <Pressable
          accessibilityRole={toast.onAction ? "button" : "alert"}
          accessibilityLabel={a11yLabel}
          accessibilityLiveRegion="polite"
          onPress={() => {
            const fn = toast.onAction;
            requestDismiss();
            fn?.();
          }}
          style={({ pressed }) => [
            styles.toastCard,
            toastGlass,
            pressed && styles.pressedSoft,
          ]}
        >
          {/* Ikon orb monokrom iOS bersih */}
          <View style={[styles.toastIcon, { backgroundColor: visual.tintBg }]}>
            <Icon size={15} color={visual.iconColor} strokeWidth={2.3} />
          </View>

          <View style={styles.toastBody}>
            <Text style={[styles.toastTitle, { color: colors.foreground }]} numberOfLines={2}>
              {toast.title}
            </Text>
            {toast.message ? (
              <Text
                style={[styles.toastMessage, { color: colors.mutedForeground }]}
                numberOfLines={3}
              >
                {toast.message}
              </Text>
            ) : null}
            {toast.actionLabel && toast.onAction ? (
              <View style={[styles.toastActionPill, { backgroundColor: colors.primary }]}>
                <Text style={[styles.toastAction, { color: colors.primaryForeground }]}>
                  {toast.actionLabel}
                </Text>
              </View>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup notifikasi"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={(e) => {
              e.stopPropagation();
              requestDismiss();
            }}
            style={({ pressed }) => [
              styles.toastClose,
              pressed && { backgroundColor: colors.surface },
            ]}
          >
            <X size={14} color={colors.mutedForeground} strokeWidth={2.1} />
          </Pressable>
        </Pressable>
      </Animated.View>
    </View>
  );
}

function AppDialog({
  dialog,
  onClose,
  reduceMotionRef,
}: {
  dialog: DialogItem | null;
  onClose: () => void;
  reduceMotionRef: ReduceMotionRef;
}) {
  const { colors, isDark } = useTheme();
  const dialogGlass = useMemo(() => iosGlassStyle(isDark, "dock"), [isDark]);
  const [shown, setShown] = useState<DialogItem | null>(dialog);
  const backdrop = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.95)).current;

  useEffect(() => {
    if (Platform.OS !== "web" || !dialog) return;
    const win = globalThis as any;
    const onKey = (e: any) => {
      if (e.key === "Escape") onClose();
    };
    win.addEventListener?.("keydown", onKey);
    return () => win.removeEventListener?.("keydown", onKey);
  }, [dialog, onClose]);

  useEffect(() => {
    const reduce = reduceMotionRef.current;
    if (dialog) {
      setShown(dialog);
      backdrop.setValue(0);
      scale.setValue(reduce ? 1 : 0.94);
      hapticTick();
      Animated.parallel([
        Animated.timing(backdrop, {
          toValue: 1,
          duration: reduce ? 0 : 160,
          useNativeDriver: true,
        }),
        reduce
          ? Animated.timing(scale, { toValue: 1, duration: 0, useNativeDriver: true })
          : Animated.spring(scale, {
              toValue: 1,
              damping: 18,
              stiffness: 260,
              mass: 0.8,
              useNativeDriver: true,
            }),
      ]).start();
      return;
    }
    if (!shown) return;
    const anim = Animated.parallel([
      Animated.timing(backdrop, {
        toValue: 0,
        duration: reduce ? 0 : 140,
        useNativeDriver: true,
      }),
      Animated.timing(scale, {
        toValue: 0.96,
        duration: reduce ? 0 : 140,
        useNativeDriver: true,
      }),
    ]);
    anim.start(({ finished }) => {
      if (finished) setShown(null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialog]);

  if (!shown) return null;

  const stacked = shown.buttons.length > 2;
  const cancelBg = isDark ? "rgba(255,255,255,0.08)" : "#F2F4F7";
  const primaryBg = isDark ? "#F5F5F7" : "#111418";
  const primaryFg = isDark ? "#0A0B0E" : "#FFFFFF";
  const dangerBg = isDark ? "rgba(248, 113, 113, 0.16)" : "#FEF2F2";
  const dangerBorder = isDark ? "rgba(248, 113, 113, 0.30)" : "#FECACA";
  const dangerFg = isDark ? "#FCA5A5" : "#DC2626";
  const listSurfaceBg = isDark ? "rgba(255,255,255,0.05)" : "#F7F8FA";

  const nonCancelButtons = shown.buttons.filter((b) => b.style !== "cancel");
  const cancelButtons = shown.buttons.filter((b) => b.style === "cancel");

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.dialogOverlay}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.dialogBackdrop, { opacity: backdrop }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup dialog"
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.dialogCard,
            dialogGlass,
            {
              opacity: backdrop,
              transform: [{ scale }],
            },
          ]}
        >
          <View style={styles.dialogCopyWrap}>
            <Text
              accessibilityRole="header"
              style={[styles.dialogTitle, { color: colors.foreground }]}
            >
              {shown.title}
            </Text>
            {shown.message ? (
              <Text style={[styles.dialogMessage, { color: colors.mutedForeground }]}>
                {shown.message}
              </Text>
            ) : null}
          </View>

          {stacked ? (
            /* Mode Action List rapi ala iOS / Threads saat opsi > 2 (bukan deretan pil hitam raksasa) */
            <View style={styles.dialogListWrap}>
              <View
                style={[
                  styles.dialogListGroup,
                  { backgroundColor: listSurfaceBg, borderColor: colors.border },
                ]}
              >
                {nonCancelButtons.map((btn, idx) => {
                  const isDestructive = btn.style === "destructive";
                  const label = btn.text ?? "OK";
                  return (
                    <Pressable
                      key={`${label}-${idx}`}
                      accessibilityRole="button"
                      accessibilityLabel={label}
                      onPress={() => {
                        hapticTick();
                        onClose();
                        btn.onPress?.();
                      }}
                      style={({ pressed }) => [
                        styles.dialogListItem,
                        idx > 0 && {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: colors.border,
                        },
                        pressed && { opacity: 0.7 },
                      ]}
                    >
                      <Text
                        style={[
                          styles.dialogListItemText,
                          { color: isDestructive ? dangerFg : colors.foreground },
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {cancelButtons.map((btn, idx) => {
                const label = btn.text ?? "Batal";
                return (
                  <Pressable
                    key={`cancel-${label}-${idx}`}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    onPress={() => {
                      hapticTick();
                      onClose();
                      btn.onPress?.();
                    }}
                    style={({ pressed }) => [
                      styles.dialogCancelBar,
                      { backgroundColor: cancelBg },
                      pressed && styles.dialogBtnPressed,
                    ]}
                  >
                    <Text style={[styles.dialogCancelBarText, { color: colors.foreground }]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <View style={styles.dialogActions}>
              {shown.buttons.map((btn, idx) => {
                const isCancel = btn.style === "cancel";
                const isDestructive = btn.style === "destructive";
                const label = btn.text ?? "OK";
                return (
                  <Pressable
                    key={`${label}-${idx}`}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    onPress={() => {
                      hapticTick();
                      onClose();
                      btn.onPress?.();
                    }}
                    style={({ pressed }) => [
                      styles.dialogBtn,
                      styles.dialogBtnRow,
                      isCancel
                        ? { backgroundColor: cancelBg }
                        : isDestructive
                          ? {
                              backgroundColor: dangerBg,
                              borderWidth: 1,
                              borderColor: dangerBorder,
                            }
                          : { backgroundColor: primaryBg },
                      pressed && styles.dialogBtnPressed,
                    ]}
                  >
                    <Text
                      style={{
                        fontFamily: isDestructive || !isCancel ? FONTS.bodyBold : FONTS.bodySemi,
                        fontSize: 13.5,
                        textAlign: "center",
                        color: isCancel
                          ? colors.foreground
                          : isDestructive
                            ? dangerFg
                            : primaryFg,
                      }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

export function FeedbackHost() {
  const { isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useFeedbackStore((s) => s.toast);
  const actionPill = useFeedbackStore((s) => s.actionPill);
  const dialog = useFeedbackStore((s) => s.dialog);
  const closeDialog = useFeedbackStore((s) => s.closeDialog);
  const reduceMotionRef = useReduceMotionRef();

  // Simpan item terakhir agar animasi keluar tetap punya data setelah store dikosongkan.
  const [shownToast, setShownToast] = useState<ToastItem | null>(null);
  const [shownPill, setShownPill] = useState<ActionPillItem | null>(null);

  useEffect(() => {
    if (toast) setShownToast(toast);
  }, [toast]);
  useEffect(() => {
    if (actionPill) setShownPill(actionPill);
  }, [actionPill]);

  const toastToRender = toast ?? shownToast;
  const pillToRender = actionPill ?? shownPill;

  return (
    <>
      {toastToRender ? (
        <ToastCard
          key={toastToRender.id}
          toast={toastToRender}
          closing={toast == null}
          topOffset={Math.max(insets.top + 10, 14)}
          reduceMotionRef={reduceMotionRef}
          onExited={() =>
            setShownToast((cur) => (cur?.id === toastToRender.id ? null : cur))
          }
        />
      ) : null}

      {pillToRender ? (
        <ThreadsActionPillView
          key={pillToRender.id}
          pill={pillToRender}
          isDark={isDark}
          closing={actionPill == null}
          bottomOffset={Math.max(insets.bottom, 10) + 84}
          reduceMotionRef={reduceMotionRef}
          onDismiss={dismissActionPill}
          onExited={() =>
            setShownPill((cur) => (cur?.id === pillToRender.id ? null : cur))
          }
        />
      ) : null}

      <AppDialog dialog={dialog} onClose={closeDialog} reduceMotionRef={reduceMotionRef} />
    </>
  );
}

const styles = StyleSheet.create({
  pressedSoft: { opacity: 0.86 },
  toastViewport: {
    position: "absolute",
    top: 14,
    left: 14,
    right: 14,
    zIndex: 9999,
    alignItems: "center",
  },
  toastWrap: {
    width: "100%",
    maxWidth: 398,
  },
  toastCard: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    borderWidth: 1,
    borderRadius: 22,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  toastShadowLight: {
    ...Platform.select({
      ios: {
        shadowColor: "#0F172A",
        shadowOpacity: 0.11,
        shadowRadius: 20,
        shadowOffset: { width: 0, height: 8 },
      },
      android: { elevation: 8 },
      web: {
        boxShadow: "0px 12px 32px rgba(15, 23, 42, 0.12)",
      } as any,
      default: {},
    }),
  },
  toastShadowDark: {
    ...Platform.select({
      ios: {
        shadowColor: "#000000",
        shadowOpacity: 0.42,
        shadowRadius: 22,
        shadowOffset: { width: 0, height: 10 },
      },
      android: { elevation: 10 },
      web: {
        boxShadow: "0px 14px 36px rgba(0, 0, 0, 0.48)",
      } as any,
      default: {},
    }),
  },
  toastIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  toastBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  toastTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    lineHeight: 18,
    letterSpacing: -0.1,
  },
  toastMessage: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  toastActionPill: {
    alignSelf: "flex-start",
    marginTop: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
  },
  toastAction: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  toastClose: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: -2,
    marginRight: -4,
  },
  pillViewport: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 9998,
    alignItems: "center",
  },
  actionPill: {
    maxWidth: 380,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: "#000000",
    shadowOpacity: 0.22,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  pillGlyphWrap: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  checkCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  pillLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    lineHeight: 18,
    flexShrink: 1,
  },
  pillActionBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    marginLeft: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  pillActionText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
  },
  dialogOverlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  dialogBackdrop: {
    backgroundColor: "rgba(8, 10, 14, 0.44)",
  },
  dialogCard: {
    width: "100%",
    maxWidth: 336,
    borderRadius: 22,
    padding: 20,
    gap: 16,
  },
  dialogCopyWrap: {
    gap: 6,
    paddingHorizontal: 2,
  },
  dialogTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17.5,
    lineHeight: 23,
    letterSpacing: -0.3,
  },
  dialogMessage: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
  },
  dialogActions: {
    flexDirection: "row",
    gap: 9,
  },
  dialogListWrap: {
    gap: 8,
  },
  dialogListGroup: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  dialogListItem: {
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 11,
    justifyContent: "center",
  },
  dialogListItemText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
    textAlign: "center",
  },
  dialogCancelBar: {
    height: 44,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  dialogCancelBarText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  dialogBtn: {
    height: 44,
    borderRadius: 13,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  dialogBtnRow: {
    flex: 1,
  },
  dialogBtnPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.985 }],
  },
});
