import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Inbox, RotateCcw, TriangleAlert } from "lucide-react-native";
import { FONTS, RADIUS, SPACING } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";
import { Button } from "./Button";

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.emptyBox,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={[styles.iconBox, { backgroundColor: colors.muted }]}>
        <Inbox size={20} color={colors.mutedForeground} />
      </View>
      <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
      {description ? (
        <Text style={[styles.desc, { color: colors.mutedForeground }]}>{description}</Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button label={actionLabel} onPress={onAction} variant="outline" style={styles.btn} />
      ) : null}
    </View>
  );
}

export function ErrorState({
  title = "Halaman ini belum bisa dimuat",
  description = "Data Anda tetap aman. Periksa koneksi lalu coba lagi.",
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.errorBox,
        { backgroundColor: colors.destructiveSoft, borderColor: colors.destructive },
      ]}
    >
      <View style={[styles.iconBox, { backgroundColor: colors.card }]}>
        <TriangleAlert size={20} color={colors.destructive} />
      </View>
      <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
      <Text style={[styles.desc, { color: colors.mutedForeground }]}>{description}</Text>
      {onRetry ? (
        <Button
          label="Coba lagi"
          onPress={onRetry}
          variant="outline"
          icon={<RotateCcw size={15} color={colors.foreground} />}
          style={styles.btn}
        />
      ) : null}
    </View>
  );
}

export function CardSkeleton({ rows = 3 }: { rows?: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: SPACING.gutter }}>
      {Array.from({ length: rows }).map((_, i) => (
        <View
          key={i}
          style={[
            styles.skeleton,
            { backgroundColor: colors.muted, borderColor: colors.border },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  emptyBox: {
    alignItems: "center",
    borderRadius: RADIUS.modal,
    borderWidth: 1,
    borderStyle: "dashed",
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  errorBox: {
    alignItems: "center",
    borderRadius: RADIUS.modal,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.panel,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  title: {
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
    textAlign: "center",
  },
  desc: {
    marginTop: 5,
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  btn: {
    marginTop: 16,
  },
  skeleton: {
    height: 92,
    borderRadius: RADIUS.modal,
    borderWidth: 1,
  },
});
