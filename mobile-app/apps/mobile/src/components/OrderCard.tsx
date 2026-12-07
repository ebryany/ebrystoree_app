import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { formatIDR, type OrderSummaryDTO } from "@ebrystore/shared";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";
import { StatusPill } from "./StatusPill";

export const OrderCard = React.memo(function OrderCard({
  order,
  onPress,
}: {
  order: OrderSummaryDTO;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
      ]}
    >
      <View style={styles.topRow}>
        <StatusPill value={order.status} kind="order" />
        <Text style={[styles.orderNo, { color: colors.mutedForeground }]} numberOfLines={1}>
          {order.orderNumber}
        </Text>
      </View>

      <View style={styles.midRow}>
        <View style={styles.textCol}>
          <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={2}>
            {order.title}
          </Text>
          <Text style={[styles.meta, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
            {formatIDR(order.totalAmount)} ·{" "}
            {new Date(order.createdAt).toLocaleDateString("id-ID", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            })}
          </Text>
        </View>
        <ChevronRight size={18} color={colors.mutedForeground} />
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: SPACING.block,
    gap: 10,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  orderNo: {
    fontSize: 11.5,
    fontFamily: FONTS.mono,
  },
  midRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  textCol: {
    flex: 1,
    gap: 4,
  },
  title: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14.5,
    lineHeight: 20,
  },
  meta: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
});
