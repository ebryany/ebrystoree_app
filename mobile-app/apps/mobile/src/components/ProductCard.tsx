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
 * - Maksimal dua pita di gambar: kiri atas (peringkat 1-3, Official, atau Terlaris) dan
 *   kanan atas (persen diskon). Status stok habis berada di kanan bawah.
 * - Judul 2 baris -> harga tabular -> harga coret
 * - Rating & jumlah terjual nyata -> baris identitas toko dengan avatar 20px.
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
  const topRank = rank != null && rank >= 1 && rank <= 3;
  const topSeller = item.soldCount >= 10;
  const sellerName = official ? item.storeName || "Ebrystore" : item.storeName;
  const showSeller = !hideSeller && Boolean(sellerName);
  const hasStats = item.ratingAvg > 0 || item.soldCount > 0;
  const isSupplier = typeof item.supplierAvailable === "boolean";
  const isSoldOut = isSupplier
    ? !item.supplierAvailable
    : (item.deliveryMode === "code" || item.deliveryMode === "unique") &&
      item.stockCount != null &&
      item.stockCount < 1;

  // Satu pita kiri: peringkat > Official > Terlaris. Diskon selalu di kanan.
  const leftRibbon: { label: string; bg: string; fg: string; tabular?: boolean } | null = topRank
    ? { label: `#${rank}`, bg: colors.foreground, fg: colors.background, tabular: true }
    : official
      ? { label: "Official", bg: colors.primary, fg: colors.primaryForeground }
      : topSeller
        ? { label: "Terlaris", bg: colors.warning, fg: colors.warningForeground }
        : null;

  const a11yParts = [
    item.name,
    formatIDR(pricing.effectivePrice),
    pricing.hasDiscount ? `diskon ${pricing.discountPercent} persen` : null,
    item.ratingAvg > 0 ? `rating ${item.ratingAvg.toFixed(1)}` : null,
    item.soldCount > 0 ? `${item.soldCount} terjual` : null,
    showSeller ? `toko ${sellerName}` : null,
    isSoldOut ? (isSupplier ? "belum tersedia" : "stok habis") : null,
  ].filter(Boolean);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11yParts.join(", ")}
      accessibilityHint="Buka detail produk"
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

        {leftRibbon ? (
          <View style={[styles.ribbonLeft, { backgroundColor: leftRibbon.bg }]}>
            <Text
              style={[
                styles.ribbonText,
                leftRibbon.tabular ? TYPOGRAPHY.tabular : null,
                { color: leftRibbon.fg },
              ]}
            >
              {leftRibbon.label}
            </Text>
          </View>
        ) : null}

        {pricing.hasDiscount ? (
          <View style={[styles.ribbonRight, { backgroundColor: colors.destructive }]}>
            <Text
              style={[
                styles.ribbonText,
                TYPOGRAPHY.tabular,
                { color: colors.destructiveForeground },
              ]}
            >
              -{pricing.discountPercent}%
            </Text>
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
            <Text
              style={[styles.origPrice, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
              numberOfLines={1}
            >
              {formatIDR(pricing.originalPrice)}
            </Text>
          ) : null}
        </View>

        {hasStats ? (
          <View style={styles.statsRow}>
            {item.ratingAvg > 0 ? (
              <View style={styles.ratingInline}>
                <Star size={12} color={colors.warning} fill={colors.warning} />
                <Text style={[styles.statsText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                  {item.ratingAvg.toFixed(1)}
                </Text>
              </View>
            ) : null}
            {item.ratingAvg > 0 && item.soldCount > 0 ? (
              <View style={[styles.statsDot, { backgroundColor: colors.mutedForeground }]} />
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
                cachePolicy="memory-disk"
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
  ribbonLeft: {
    position: "absolute",
    left: 0,
    top: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderTopRightRadius: 6,
    borderBottomRightRadius: 6,
  },
  ribbonRight: {
    position: "absolute",
    right: 0,
    top: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderTopLeftRadius: 6,
    borderBottomLeftRadius: 6,
  },
  ribbonText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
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
    gap: 2,
  },
  price: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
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
  statsDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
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
    width: 20,
    height: 20,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  sellerInitialCircle: {
    width: 20,
    height: 20,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  sellerInitialText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
  },
  sellerName: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
    opacity: 0.88,
  },
});
