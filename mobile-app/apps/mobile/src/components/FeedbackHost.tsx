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

  const pillBg = colors.foreground;
  const pillText = colors.background;
  const pillSubtleBorder = isDark ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.12)";
  const actionBg = isDark ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.14)";

  return (
    <View pointerEvents="box-none" style={[styles.pillViewport, { bottom: bottomOffset }]}>
      <Animated.View
        accessibilityLiveRegion="polite"
        accessibilityLabel={pill.label}
        style={[
          styles.actionPill,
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
                  backgroundColor: colors.success,
                  transform: [{ scale: checkScale }],
                },
              ]}
            >
              <Check size={12.5} color={colors.successForeground} strokeWidth={3} />
            </Animated.View>
          ) : (
            <View style={[styles.checkCircle, { backgroundColor: colors.destructive }]}>
              <AlertCircle size={13} color={colors.destructiveForeground} strokeWidth={2.4} />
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
  accent: string;
  iconFg: string;
  round: boolean;
  chip?: string;
  urgent: boolean;
}

function resolveToastVisual(
  toast: ToastItem,
  colors: ReturnType<typeof useTheme>["colors"],
): ToastVisual {
  const tone = toast.badgeTone;
  const isError = toast.kind === "error";
  const base = (() => {
    switch (tone) {
      case "like":
        return { Icon: Heart, accent: colors.notifSocial, round: true, chip: "Sosial" };
      case "follow":
        return { Icon: UserPlus, accent: colors.notifStore, round: true, chip: "Sosial" };
      case "repost":
        return { Icon: Repeat2, accent: colors.success, round: true, chip: "Sosial" };
      case "reply":
        return { Icon: MessageCircle, accent: colors.brandInk, round: true, chip: "Sosial" };
      case "mention":
        return { Icon: AtSign, accent: colors.notifSocial, round: true, chip: "Sosial" };
      case "chat":
        return { Icon: MessageCircle, accent: colors.notifChat, round: false, chip: "Chat" };
      case "order":
        return { Icon: PackageCheck, accent: colors.notifOrder, round: false, chip: "Pesanan" };
      case "payment":
        return { Icon: CreditCard, accent: colors.notifFinance, round: false, chip: "Pembayaran" };
      case "wallet":
        return { Icon: Wallet, accent: colors.notifFinance, round: false, chip: "Saldo" };
      case "store":
        return { Icon: Store, accent: colors.notifStore, round: false, chip: "Toko" };
      case "moderation":
        return { Icon: ShieldAlert, accent: colors.notifAlert, round: false, chip: "Penting" };
      default:
        return toast.kind === "success"
          ? { Icon: CheckCircle2, accent: colors.success, round: true, chip: undefined }
          : { Icon: Bell, accent: colors.brandInk, round: true, chip: undefined };
    }
  })();

  const accent = isError ? colors.destructive : base.accent;
  const iconFg = isError
    ? colors.destructiveForeground
    : accent === colors.brandInk
      ? colors.brandInkForeground
      : accent === colors.success
        ? colors.successForeground
        : colors.background;

  return {
    Icon: isError ? AlertCircle : base.Icon,
    accent,
    iconFg,
    round: base.round,
    chip: toast.categoryLabel ?? base.chip,
    urgent: isError || tone === "moderation",
  };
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
  const { colors } = useTheme();
  const translateY = useRef(new Animated.Value(-90)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const visual = resolveToastVisual(toast, colors);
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
  const a11yLabel = [visual.chip, toast.title, toast.message].filter(Boolean).join(". ");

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
            {
              backgroundColor: colors.card,
              borderColor: visual.urgent ? colors.destructive : colors.borderStrong,
            },
            pressed && styles.pressedSoft,
          ]}
        >
          {visual.urgent ? (
            <View style={[styles.toastAccentBar, { backgroundColor: colors.destructive }]} />
          ) : null}

          <View
            style={[
              styles.toastIcon,
              {
                backgroundColor: visual.accent,
                borderRadius: visual.round ? RADIUS.full : RADIUS.control,
              },
            ]}
          >
            <Icon size={18} color={visual.iconFg} strokeWidth={2.2} />
          </View>

          <View style={styles.toastBody}>
            {visual.chip ? (
              <View style={[styles.toastChip, { backgroundColor: colors.surface }]}>
                <Text style={[styles.toastChipText, { color: colors.mutedForeground }]}>
                  {visual.chip}
                </Text>
              </View>
            ) : null}
            <Text style={[styles.toastTitle, { color: colors.foreground }]} numberOfLines={2}>
              {toast.title}
            </Text>
            {toast.message ? (
              <Text
                style={[styles.toastMessage, { color: colors.mutedForeground }]}
                numberOfLines={4}
              >
                {toast.message}
              </Text>
            ) : null}
            {toast.actionLabel && toast.onAction ? (
              <Text style={[styles.toastAction, { color: colors.brandInk }]}>
                {toast.actionLabel}
              </Text>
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
            style={styles.toastClose}
          >
            <X size={16} color={colors.mutedForeground} />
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
  const { colors } = useTheme();
  const [shown, setShown] = useState<DialogItem | null>(dialog);
  const backdrop = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.94)).current;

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
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              opacity: backdrop,
              transform: [{ scale }],
            },
          ]}
        >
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

          <View style={stacked ? styles.dialogActionsStacked : styles.dialogActions}>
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
                    stacked ? styles.dialogBtnStacked : styles.dialogBtnRow,
                    isCancel
                      ? {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          borderWidth: 1,
                        }
                      : isDestructive
                        ? { backgroundColor: colors.destructive }
                        : { backgroundColor: colors.primary },
                    pressed && styles.dialogBtnPressed,
                  ]}
                >
                  <Text
                    style={{
                      fontFamily: FONTS.bodySemi,
                      fontSize: 14,
                      textAlign: "center",
                      color: isCancel
                        ? colors.foreground
                        : isDestructive
                          ? colors.destructiveForeground
                          : colors.primaryForeground,
                    }}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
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
          topOffset={Math.max(insets.top + 8, 44)}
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
          bottomOffset={Math.max(insets.bottom, 10) + 64}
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
    top: 52,
    left: 12,
    right: 12,
    zIndex: 9999,
    alignItems: "center",
  },
  toastWrap: {
    width: "100%",
    maxWidth: 406,
  },
  toastCard: {
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  toastAccentBar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
  },
  toastIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  toastBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  toastChip: {
    alignSelf: "flex-start",
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: RADIUS.full,
    marginBottom: 2,
  },
  toastChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    lineHeight: 15,
  },
  toastTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
    lineHeight: 18,
  },
  toastMessage: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 17,
  },
  toastAction: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
    marginTop: 2,
  },
  toastClose: {
    width: 28,
    height: 28,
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
    backgroundColor: "rgba(5, 12, 14, 0.54)",
  },
  dialogCard: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    gap: 10,
    shadowColor: "#000000",
    shadowOpacity: 0.2,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  dialogTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17.5,
    lineHeight: 23,
  },
  dialogMessage: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 19,
  },
  dialogActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 8,
  },
  dialogActionsStacked: {
    flexDirection: "column",
    gap: 8,
    marginTop: 8,
  },
  dialogBtn: {
    minHeight: 46,
    borderRadius: RADIUS.control,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  dialogBtnRow: {
    flex: 1,
  },
  dialogBtnStacked: {
    alignSelf: "stretch",
  },
  dialogBtnPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
});
