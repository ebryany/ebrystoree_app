import React, { useEffect } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { create } from "zustand";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING } from "../theme/tokens";

export type ToastKind = "success" | "error" | "info";

export interface AlertButtonOption {
  text?: string;
  onPress?: () => void;
  style?: "default" | "cancel" | "destructive";
}

interface ToastItem {
  id: string;
  title: string;
  message?: string;
  kind: ToastKind;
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
  dialog: DialogItem | null;
  pushToast: (item: Omit<ToastItem, "id">) => void;
  dismissToast: () => void;
  openDialog: (dialog: DialogItem) => void;
  closeDialog: () => void;
}

export const useFeedbackStore = create<FeedbackState>((set) => ({
  toast: null,
  dialog: null,
  pushToast: (item) =>
    set({
      toast: {
        ...item,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      },
    }),
  dismissToast: () => set({ toast: null }),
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
  actionLabel?: string;
  onAction?: () => void;
}): void {
  useFeedbackStore.getState().pushToast({
    title: opts.title,
    message: opts.message,
    kind: opts.kind ?? inferToastKind(opts.title),
    actionLabel: opts.actionLabel,
    onAction: opts.onAction,
  });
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
 * Pada `react-native-web`, `Alert.alert` bawaan adalah fungsi kosong (`no-op`),
 * sehingga dialog konfirmasi dan notifikasi sebelumnya tidak muncul sama sekali.
 * Fungsi ini menampilkan Toast instan untuk info/sukses/error 1 tombol,
 * dan Modal konfirmasi interaktif untuk dialog multi-tombol di Android, iOS, dan Web.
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

export function FeedbackHost() {
  const { colors, isDark } = useTheme();
  const toast = useFeedbackStore((s) => s.toast);
  const dialog = useFeedbackStore((s) => s.dialog);
  const dismissToast = useFeedbackStore((s) => s.dismissToast);
  const closeDialog = useFeedbackStore((s) => s.closeDialog);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      dismissToast();
    }, 4000);
    return () => clearTimeout(timer);
  }, [toast, dismissToast]);

  const accentColor =
    toast?.kind === "error"
      ? colors.destructive
      : toast?.kind === "success"
        ? colors.success
        : colors.primary;

  return (
    <>
      {toast ? (
        <View pointerEvents="box-none" style={styles.toastViewport}>
          <View
            style={[
              styles.toastCard,
              {
                backgroundColor: isDark ? "#132224" : "#FFFFFF",
                borderColor:
                  toast.kind === "error"
                    ? colors.destructive
                    : toast.kind === "success"
                      ? colors.primary
                      : colors.border,
              },
            ]}
          >
            <View style={styles.toastIconWrap}>
              {toast.kind === "error" ? (
                <AlertCircle size={19} color={accentColor} />
              ) : toast.kind === "success" ? (
                <CheckCircle2 size={19} color={accentColor} />
              ) : (
                <Info size={19} color={accentColor} />
              )}
            </View>

            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.toastTitle, { color: colors.foreground }]}>
                {toast.title}
              </Text>
              {toast.message ? (
                <Text style={[styles.toastMessage, { color: colors.mutedForeground }]}>
                  {toast.message}
                </Text>
              ) : null}
              {toast.actionLabel && toast.onAction ? (
                <Pressable
                  onPress={() => {
                    const fn = toast.onAction;
                    dismissToast();
                    fn?.();
                  }}
                  style={styles.toastActionBtn}
                >
                  <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: colors.primary }}>
                    {toast.actionLabel}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Tutup notifikasi"
              onPress={dismissToast}
              style={styles.toastClose}
            >
              <X size={16} color={colors.mutedForeground} />
            </Pressable>
          </View>
        </View>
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
                            : "#FFFFFF",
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
