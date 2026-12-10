import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { AlertTriangle, CheckCircle2, Clock, Info, Loader2, XCircle } from "lucide-react-native";
import { statusLabel, statusTone, type StatusTone } from "@ebrystore/shared";
import { FONTS, RADIUS } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";

export function StatusPill({
  value,
  kind = "order",
  label,
}: {
  value: string;
  kind?: "order" | "payment" | "store" | "raw";
  label?: string;
}) {
  const { colors } = useTheme();
  const tone: StatusTone = statusTone(value);

  const map = {
    success: { bg: colors.successSoft, fg: colors.successText, border: colors.successText, Icon: CheckCircle2 },
    waiting: { bg: colors.warningSoft, fg: colors.warningText, border: colors.warning, Icon: Clock },
    progress: { bg: colors.infoSoft, fg: colors.infoText, border: colors.infoText, Icon: Loader2 },
    danger: { bg: colors.destructiveSoft, fg: colors.destructiveText, border: colors.destructiveText, Icon: XCircle },
    info: { bg: colors.infoSoft, fg: colors.infoText, border: colors.infoText, Icon: Info },
    neutral: { bg: colors.muted, fg: colors.mutedForeground, border: colors.border, Icon: AlertTriangle },
  }[tone];

  const Icon = map.Icon;

  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: map.bg,
          borderColor: map.border,
        },
      ]}
    >
      <Icon size={13} color={map.fg} />
      <Text style={[styles.text, { color: map.fg }]} numberOfLines={1}>
        {label ?? statusLabel(value, kind)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  text: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
});
