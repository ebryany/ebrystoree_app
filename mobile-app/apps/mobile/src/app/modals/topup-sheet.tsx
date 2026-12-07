import React from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet } from "react-native";
import { router } from "expo-router";
import { TopupBottomSheetBody } from "../../components/TopupBottomSheet";

/**
 * Fallback route `/modals/topup-sheet` dengan presentasi Bottom Sheet transparan dari bawah
 * sehingga seluruh navigasi lama maupun baru tampil identik bergaya monokrom Teras.
 */
export default function TopupSheetModal() {
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.overlay}
    >
      <Pressable
        accessibilityLabel="Tutup jendela top up saldo"
        onPress={() => router.back()}
        style={styles.backdrop}
      />
      <TopupBottomSheetBody onClose={() => router.back()} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0, 0, 0, 0.56)",
  },
});
