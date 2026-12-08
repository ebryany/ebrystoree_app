import React, { useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { create } from "zustand";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  Heart,
  Info,
  MessageCircle,
  PackageCheck,
  Repeat2,
  UserPlus,
  Wallet,
  X,
} from "lucide-react-native";
import { playAppSound } from "../services/sounds";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING } from "../theme/tokens";

export type ToastKind = "success" | "error" | "info";
export type ActionPillPhase = "loading" | "success" | "error";

export interface AlertButtonOption {
  text?: string;
  onPress?: () => void;
  style?: "default" | "cancel" | "destructive";
}

export type ToastBadgeTone = "like" | "reply" | "follow" | "repost" | "chat" | "order" | "wallet" | "info";

interface ToastItem {
  id: string;
  title: string;
  message?: string;
  kind: ToastKind;
  badgeTone?: ToastBadgeTone;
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

function ThreadsActionPillView({
  pill,
  isDark,
  onDismiss,
}: {
  pill: ActionPillItem;
  isDark: boolean;
  onDismiss: () => void;
}) {
  const slideAnim = useRef(new Animated.Value(18)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const checkScale = useRef(new Animated.Value(0.5)).current;

  useEffect(() => {
    slideAnim.setValue(18);
    opacityAnim.setValue(0);
    Animated.parallel([
      Animated.spring(slideAnim, {
        toValue: 0,
        damping: 18,
        stiffness: 240,
        mass: 0.7,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 160,
        useNativeDriver: true,
      }),
    ]).start();
  }, [pill.id, opacityAnim, slideAnim]);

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

  const pillBg = isDark ? "#F5F5F5" : "#111111";
  const pillText = isDark ? "#0A0A0A" : "#FFFFFF";
  const pillSubtleBorder = isDark ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.12)";
  const actionBg = isDark ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.14)";

  return (
    <View pointerEvents="box-none" style={styles.pillViewport}>
      <Animated.View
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
                  backgroundColor: "#16A34A",
                  transform: [{ scale: checkScale }],
                },
              ]}
            >
              <Check size={12.5} color="#FFFFFF" strokeWidth={3} />
            </Animated.View>
          ) : (
            <View style={[styles.checkCircle, { backgroundColor: "#DC2626" }]}>
              <AlertCircle size={13} color="#FFFFFF" strokeWidth={2.4} />
            </View>
          )}
        </View>

        <Text style={[styles.pillLabel, { color: pillText }]} numberOfLines={2}>
          {pill.label}
        </Text>

        {pill.actionLabel && pill.onAction ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              const fn = pill.onAction;
              onDismiss();
              fn?.();
            }}
            style={[styles.pillActionBtn, { backgroundColor: actionBg }]}
          >
            <Text style={[styles.pillActionText, { color: pillText }]}>
              {pill.actionLabel}
            </Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}

export function FeedbackHost() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useFeedbackStore((s) => s.toast);
  const actionPill = useFeedbackStore((s) => s.actionPill);
  const dialog = useFeedbackStore((s) => s.dialog);
  const dismissToast = useFeedbackStore((s) => s.dismissToast);
  const closeDialog = useFeedbackStore((s) => s.closeDialog);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      dismissToast();
    }, 3600);
    return () => clearTimeout(timer);
  }, [toast, dismissToast]);

  const accentColor =
    toast?.kind === "error"
      ? colors.destructive
      : toast?.kind === "success"
        ? colors.success
        : colors.foreground;

  return (
    <>
      {toast ? (
        <View
          pointerEvents="box-none"
          style={[styles.toastViewport, { top: Math.max(insets.top + 8, 44) }]}
        >
          <Pressable
            onPress={() => {
              const fn = toast.onAction;
              dismissToast();
              fn?.();
            }}
            style={[
              styles.toastCard,
              {
                backgroundColor: isDark ? "#1C1D21" : "#FFFFFF",
                borderColor:
                  toast.kind === "error"
                    ? colors.destructive
                    : isDark
                      ? "rgba(255,255,255,0.12)"
                      : "rgba(15,23,42,0.10)",
              },
            ]}
          >
            {(() => {
              const tone = toast.badgeTone;
              const badgeBg =
                toast.kind === "error"
                  ? "#DC2626"
                  : tone === "like"
                    ? "#F43F5E"
                    : tone === "follow"
                      ? "#7C3AED"
                      : tone === "repost" || tone === "order"
                        ? "#16A34A"
                        : tone === "wallet"
                          ? "#10B981"
                          : tone === "reply" || tone === "chat"
                            ? "#1877F2"
                            : toast.kind === "success"
                              ? "#16A34A"
                              : "#1877F2";
              const IconComp =
                toast.kind === "error"
                  ? AlertCircle
                  : tone === "like"
                    ? Heart
                    : tone === "follow"
                      ? UserPlus
                      : tone === "repost"
                        ? Repeat2
                        : tone === "reply" || tone === "chat"
                          ? MessageCircle
                          : tone === "order"
                            ? PackageCheck
                            : tone === "wallet"
                              ? Wallet
                              : toast.kind === "success"
                                ? CheckCircle2
                                : Bell;
              return (
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 19,
                    backgroundColor: badgeBg,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <IconComp size={18} color="#FFFFFF" strokeWidth={2.2} />
                </View>
              );
            })()}

            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.toastTitle, { color: colors.foreground }]} numberOfLines={1}>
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
                <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: "#1877F2", marginTop: 2 }}>
                  {toast.actionLabel}
                </Text>
              ) : null}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Tutup notifikasi"
              onPress={(e) => {
                e.stopPropagation();
                dismissToast();
              }}
              style={styles.toastClose}
            >
              <X size={16} color={colors.mutedForeground} />
            </Pressable>
          </Pressable>
        </View>
      ) : null}

      {actionPill ? (
        <ThreadsActionPillView
          pill={actionPill}
          isDark={isDark}
          onDismiss={dismissActionPill}
        />
      ) : null}

      <Modal
        visible={Boolean(dialog)}
        transparent
        animationType="fade"
        onRequestClose={closeDialog}
      >
        <View style={styles.dialogOverlay}>
          <Pressable
            accessibilityLabel="Tutup dialog"
            onPress={closeDialog}
            style={styles.dialogBackdrop}
          />
          {dialog ? (
            <View
              style={[
                styles.dialogCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                },
              ]}
            >
              <Text style={[styles.dialogTitle, { color: colors.foreground }]}>
                {dialog.title}
              </Text>
              {dialog.message ? (
                <Text style={[styles.dialogMessage, { color: colors.mutedForeground }]}>
                  {dialog.message}
                </Text>
              ) : null}

              <View style={styles.dialogActions}>
                {dialog.buttons.map((btn, idx) => {
                  const isCancel = btn.style === "cancel";
                  const isDestructive = btn.style === "destructive";
                  return (
                    <Pressable
                      key={`${btn.text ?? "btn"}-${idx}`}
                      accessibilityRole="button"
                      onPress={() => {
                        closeDialog();
                        btn.onPress?.();
                      }}
                      style={[
                        styles.dialogBtn,
                        isCancel
                          ? {
                              backgroundColor: colors.surface,
                              borderColor: colors.border,
                              borderWidth: 1,
                            }
                          : isDestructive
                            ? {
                                backgroundColor: colors.destructive,
                              }
                            : {
                                backgroundColor: colors.primary,
                              },
                      ]}
                    >
                      <Text
                        style={{
                          fontFamily: FONTS.bodySemi,
                          fontSize: 13.5,
                          color: isCancel
                            ? colors.foreground
                            : isDestructive
                              ? "#FFFFFF"
                              : colors.primaryForeground,
                        }}
                      >
                        {btn.text ?? "OK"}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  toastViewport: {
    position: "absolute",
    top: 52,
    left: 12,
    right: 12,
    zIndex: 9999,
    alignItems: "center",
  },
  toastCard: {
    width: "100%",
    maxWidth: 406,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: "#000000",
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  toastIconWrap: {
    paddingTop: 1,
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
  toastActionBtn: {
    marginTop: 4,
    alignSelf: "flex-start",
    paddingVertical: 2,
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
    bottom: 86,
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
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    marginLeft: 2,
  },
  pillActionText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  dialogOverlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  dialogBackdrop: {
    ...StyleSheet.absoluteFillObject,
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
    justifyContent: "flex-end",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
  },
  dialogBtn: {
    minHeight: SPACING.tapMin,
    paddingHorizontal: 16,
    borderRadius: RADIUS.panel,
    alignItems: "center",
    justifyContent: "center",
    flexGrow: 1,
  },
});
