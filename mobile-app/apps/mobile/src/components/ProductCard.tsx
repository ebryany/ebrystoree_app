import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { Package, Star } from "lucide-react-native";
import { formatIDR, priceDetails, type ProductCardDTO } from "@ebrystore/shared";
import { RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";

export function ProductCard({
  item,
  onPress,
}: {
  item: ProductCardDTO;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const pricing = priceDetails(item.price, item.discountPrice);

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          transform: [{ scale: pressed ? 0.98 : 1 }],
        },
      ]}
    >
      <View style={[styles.thumbWrap, { backgroundColor: colors.surface }]}>
        {item.thumbnailUrl ? (
          <Image
            source={{ uri: item.thumbnailUrl }}
            style={styles.thumb}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        ) : (
          <Package size={24} color={colors.mutedForeground} />
        )}
        {pricing.hasDiscount ? (
          <View style={[styles.discountBadge, { backgroundColor: colors.discount }]}>
            <Text style={styles.discountText}>-{pricing.discountPercent}%</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.body}>
        <Text style={[styles.store, { color: colors.mutedForeground }]} numberOfLines={1}>
          {item.storeName}
        </Text>
        <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={2}>
          {item.name}
        </Text>
        <Text style={[styles.price, TYPOGRAPHY.tabular, { color: colors.price }]} numberOfLines={1}>
          {formatIDR(pricing.effectivePrice)}
        </Text>
        <View style={styles.metaRow}>
          <Star size={12} color={colors.warning} fill={item.ratingAvg > 0 ? colors.warning : "none"} />
          <Text style={[styles.meta, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
            {item.ratingAvg > 0 ? item.ratingAvg.toFixed(1) : "Baru"} · {item.soldCount} terjual
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    overflow: "hidden",
  },
  thumbWrap: {
    width: "100%",
    aspectRatio: 4 / 3,
    alignItems: "center",
    justifyContent: "center",
  },
  thumb: {
    width: "100%",
    height: "100%",
  },
  discountBadge: {
    position: "absolute",
    top: 8,
    left: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.tile,
  },
  discountText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontWeight: "700",
  },
  body: {
    padding: 10,
    gap: 4,
  },
  store: {
    fontSize: 11,
    fontWeight: "500",
  },
  name: {
    fontSize: 13.5,
    fontWeight: "600",
    lineHeight: 18,
    minHeight: 36,
  },
  price: {
    marginTop: 2,
    fontSize: 14,
    fontWeight: "700",
  },
  metaRow: {
    marginTop: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  meta: {
    fontSize: 11,
  },
});
