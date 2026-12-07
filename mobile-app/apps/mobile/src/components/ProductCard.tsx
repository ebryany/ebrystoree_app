import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { BadgeCheck, Package, Star } from "lucide-react-native";
import { formatIDR, priceDetails, type ProductCardDTO } from "@ebrystore/shared";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";

/**
 * Kartu produk digital bergaya monokrom Teras / Threads:
 * - Media 1:1 di atas `colors.surface`, fallback ikon `Package` + "Produk digital"
 * - Pita status di kiri atas (`Official` / `Terlaris`) & status ketersediaan supplier
 * - Judul 2 baris -> harga tabular -> badge diskon tegas (`-X%`) + harga coret
 * - Rating & jumlah terjual nyata -> baris identitas toko dengan avatar 18px.
 */
export const ProductCard = React.memo(function ProductCard({
  item,
  onPress,
  hideSeller = false,
  rank,
}: {
  item: ProductCardDTO;
  onPress: () => void;
  hideSeller?: boolean;
  rank?: number;
}) {
  const { colors } = useTheme();
  const pricing = priceDetails(item.price, item.discountPrice);
  const official = Boolean(item.isOfficial);
  const topSeller = (rank != null && rank <= 3) || item.soldCount >= 10;
  const sellerName = official ? item.storeName || "Ebrystore" : item.storeName;
  const showSeller = !hideSeller && Boolean(sellerName);
  const hasStats = item.ratingAvg > 0 || item.soldCount > 0;
  const isSupplier = typeof item.supplierAvailable === "boolean";
  const isSoldOut = isSupplier
    ? !item.supplierAvailable
    : (item.deliveryMode === "code" || item.deliveryMode === "unique") &&
      item.stockCount != null &&
      item.stockCount < 1;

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
      <View
        style={[
          styles.thumbWrap,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        {item.thumbnailUrl ? (
          <Image
            source={{ uri: item.thumbnailUrl }}
            style={[styles.thumb, isSoldOut ? { opacity: 0.55 } : null]}
            contentFit="cover"
            transition={120}
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={styles.fallbackWrap}>
            <Package size={28} color={colors.mutedForeground} strokeWidth={1.75} />
            <Text style={[styles.fallbackTag, { color: colors.mutedForeground }]}>
              Produk digital
            </Text>
          </View>
        )}

        {isSoldOut ? (
          <View style={[styles.soldOutBadge, { backgroundColor: colors.foreground }]}>
            <Text style={[styles.ribbonText, { color: colors.background }]}>
              {isSupplier ? "Belum tersedia" : "Stok habis"}
            </Text>
          </View>
        ) : null}

        {rank || official || topSeller ? (
          <View style={styles.ribbonStack}>
            {rank ? (
              <View style={[styles.ribbon, { backgroundColor: colors.foreground }]}>
                <Text style={[styles.ribbonText, TYPOGRAPHY.tabular, { color: colors.background }]}>
                  #{rank}
                </Text>
              </View>
            ) : null}
            {official ? (
              <View style={[styles.ribbon, { backgroundColor: colors.primary }]}>
                <Text style={[styles.ribbonText, { color: colors.primaryForeground }]}>
                  Official
                </Text>
              </View>
            ) : null}
            {topSeller ? (
              <View style={[styles.ribbon, { backgroundColor: colors.warning }]}>
                <Text style={[styles.ribbonText, { color: colors.warningForeground }]}>
                  Terlaris
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={styles.body}>
        <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={2}>
          {item.name}
        </Text>

        <View style={styles.priceBlock}>
          <Text style={[styles.price, TYPOGRAPHY.tabular, { color: colors.price }]} numberOfLines={1}>
            {formatIDR(pricing.effectivePrice)}
          </Text>

          {pricing.hasDiscount ? (
            <View style={styles.discountRow}>
              <View style={[styles.discountPill, { backgroundColor: colors.destructive }]}>
                <Text style={[styles.discountPillText, TYPOGRAPHY.tabular]}>
                  -{pricing.discountPercent}%
                </Text>
              </View>
              <Text
                style={[styles.origPrice, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
                numberOfLines={1}
              >
                {formatIDR(pricing.originalPrice)}
              </Text>
            </View>
          ) : null}
        </View>

        {hasStats ? (
          <View style={styles.statsRow}>
            {item.ratingAvg > 0 ? (
              <View style={styles.ratingInline}>
                <Star size={11} color={colors.warning} fill={colors.warning} />
                <Text style={[styles.statsText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                  {item.ratingAvg.toFixed(1)}
                </Text>
              </View>
            ) : null}
            {item.ratingAvg > 0 && item.soldCount > 0 ? (
              <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>·</Text>
            ) : null}
            {item.soldCount > 0 ? (
              <Text style={[styles.statsText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                {item.soldCount} terjual
              </Text>
            ) : null}
          </View>
        ) : null}

        {showSeller ? (
          <View style={[styles.sellerFooter, { borderTopColor: colors.border }]}>
            {item.storeLogoUrl ? (
              <Image
                source={{ uri: item.storeLogoUrl }}
                style={[styles.sellerAvatar, { borderColor: colors.border }]}
                contentFit="cover"
              />
            ) : official ? (
              <BadgeCheck size={14} color={colors.primary} />
            ) : (
              <View style={[styles.sellerInitialCircle, { backgroundColor: colors.muted }]}>
                <Text style={[styles.sellerInitialText, { color: colors.foreground }]}>
                  {(sellerName.trim()[0] ?? "T").toUpperCase()}
                </Text>
              </View>
            )}
            <Text style={[styles.sellerName, { color: colors.foreground }]} numberOfLines={1}>
              {sellerName}
            </Text>
            {official && item.storeLogoUrl ? (
              <BadgeCheck size={13} color={colors.primary} />
            ) : null}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    overflow: "hidden",
  },
  thumbWrap: {
    width: "100%",
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  thumb: {
    width: "100%",
    height: "100%",
  },
  fallbackWrap: {
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  fallbackTag: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
  },
  ribbonStack: {
    position: "absolute",
    left: 0,
    top: 8,
    alignItems: "flex-start",
    gap: 4,
  },
  ribbon: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderTopRightRadius: 6,
    borderBottomRightRadius: 6,
  },
  ribbonText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
  },
  soldOutBadge: {
    position: "absolute",
    right: 8,
    bottom: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  body: {
    padding: 10.5,
    gap: 5,
    flex: 1,
  },
  name: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  priceBlock: {
    gap: 3,
  },
  price: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
  discountRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 5,
  },
  discountPill: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  discountPillText: {
    color: "#FFFFFF",
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
  },
  origPrice: {
    fontFamily: FONTS.body,
    fontSize: 11,
    textDecorationLine: "line-through",
  },
  statsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  ratingInline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  statsText: {
    fontFamily: FONTS.body,
    fontSize: 11,
  },
  sellerFooter: {
    marginTop: "auto",
    paddingTop: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  sellerAvatar: {
    width: 18,
    height: 18,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  sellerInitialCircle: {
    width: 18,
    height: 18,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  sellerInitialText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 9.5,
  },
  sellerName: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
    opacity: 0.88,
  },
});
