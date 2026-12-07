import React, { useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import { RotateCcw, WifiOff } from "lucide-react-native";
import { FONTS, RADIUS, SPACING } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";

/**
 * Shared 60fps native-driver pulse hook untuk skeleton loading.
 * Satu Animated.Value per grup skeleton agar ringan di thread UI Android/iOS.
 */
function useSkeletonPulse(): Animated.Value {
  const opacity = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.9,
          duration: 720,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.42,
          duration: 720,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);

  return opacity;
}

function ShimmerBar({
  opacity,
  width,
  height,
  radius = 6,
  style,
}: {
  opacity: Animated.Value;
  width: number | `${number}%`;
  height: number;
  radius?: number;
  style?: ViewStyle;
}) {
  const { colors, isDark } = useTheme();
  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: isDark ? "#222226" : colors.muted,
          opacity,
        },
        style,
      ]}
    />
  );
}

/** Skeleton feed Teras yang persis mengikuti anatomi kartu utas (avatar + rail + teks + aksi). */
export function ThreadFeedSkeleton({ count = 4 }: { count?: number }) {
  const { colors } = useTheme();
  const opacity = useSkeletonPulse();
  const lineWidths: Array<[`${number}%`, `${number}%`, `${number}%` | null]> = [
    ["94%", "76%", "46%"],
    ["88%", "62%", null],
    ["96%", "82%", "58%"],
    ["84%", "54%", null],
  ];

  return (
    <View>
      {Array.from({ length: count }).map((_, i) => {
        const [w1, w2, w3] = lineWidths[i % lineWidths.length]!;
        return (
          <View
            key={i}
            style={[styles.threadRow, { borderBottomColor: colors.border }]}
          >
            <View style={styles.threadLeft}>
              <ShimmerBar opacity={opacity} width={38} height={38} radius={19} />
              <ShimmerBar
                opacity={opacity}
                width={2}
                height={w3 ? 42 : 26}
                radius={1}
                style={{ marginTop: 8 }}
              />
            </View>
            <View style={styles.threadRight}>
              <View style={styles.threadHead}>
                <ShimmerBar opacity={opacity} width={108} height={12} radius={6} />
                <ShimmerBar opacity={opacity} width={28} height={10} radius={5} />
              </View>
              <View style={{ gap: 7, marginTop: 8 }}>
                <ShimmerBar opacity={opacity} width={w1} height={12} radius={6} />
                <ShimmerBar opacity={opacity} width={w2} height={12} radius={6} />
                {w3 ? <ShimmerBar opacity={opacity} width={w3} height={12} radius={6} /> : null}
              </View>
              <View style={styles.threadActions}>
                <ShimmerBar opacity={opacity} width={20} height={14} radius={7} />
                <ShimmerBar opacity={opacity} width={20} height={14} radius={7} />
                <ShimmerBar opacity={opacity} width={20} height={14} radius={7} />
                <ShimmerBar opacity={opacity} width={20} height={14} radius={7} />
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** Skeleton 2-kolom produk/jasa katalog yang mencerminkan proporsi kartu asli. */
export function ProductGridSkeleton({ count = 4 }: { count?: number }) {
  const { colors } = useTheme();
  const opacity = useSkeletonPulse();

  return (
    <View style={styles.productGrid}>
      {Array.from({ length: count }).map((_, i) => (
        <View
          key={i}
          style={[
            styles.productCell,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <ShimmerBar opacity={opacity} width="100%" height={132} radius={0} />
          <View style={{ padding: 11, gap: 7 }}>
            <ShimmerBar opacity={opacity} width="48%" height={10} radius={5} />
            <ShimmerBar opacity={opacity} width="92%" height={12} radius={6} />
            <ShimmerBar opacity={opacity} width="64%" height={12} radius={6} />
            <ShimmerBar
              opacity={opacity}
              width="52%"
              height={14}
              radius={6}
              style={{ marginTop: 4 }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Skeleton baris daftar hairline (pesanan, notifikasi, mutasi saldo, chat, bottom sheet). */
export function ListRowSkeleton({ rows = 4 }: { rows?: number }) {
  const { colors } = useTheme();
  const opacity = useSkeletonPulse();

  return (
    <View>
      {Array.from({ length: rows }).map((_, i) => (
        <View
          key={i}
          style={[
            styles.listRow,
            {
              borderBottomColor: colors.border,
              borderBottomWidth: i === rows - 1 ? 0 : StyleSheet.hairlineWidth,
            },
          ]}
        >
          <ShimmerBar opacity={opacity} width={44} height={44} radius={12} />
          <View style={{ flex: 1, gap: 7 }}>
            <ShimmerBar
              opacity={opacity}
              width={i % 2 === 0 ? "72%" : "60%"}
              height={13}
              radius={6}
            />
            <ShimmerBar
              opacity={opacity}
              width={i % 2 === 0 ? "46%" : "54%"}
              height={11}
              radius={5}
            />
          </View>
          <ShimmerBar opacity={opacity} width={54} height={13} radius={6} />
        </View>
      ))}
    </View>
  );
}

/** Kompatibel ke seluruh layar lama: menampilkan ListRowSkeleton halus, bukan balok statis polos. */
export function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return <ListRowSkeleton rows={rows} />;
}

/** Indikator muat ringan untuk footer paginasi atau proses penyegaran inline. */
export function InlineLoader({ label }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.inlineLoader}>
      <ActivityIndicator size="small" color={colors.mutedForeground} />
      {label ? (
        <Text style={[styles.inlineLoaderText, { color: colors.mutedForeground }]}>{label}</Text>
      ) : null}
    </View>
  );
}

/** Empty state bersih tanpa kotak garis putus-putus klise. */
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
    <View style={styles.emptyWrap}>
      <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
      {description ? (
        <Text style={[styles.desc, { color: colors.mutedForeground }]}>{description}</Text>
      ) : null}
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={({ pressed }) => [
            styles.actionPill,
            {
              backgroundColor: colors.primary,
              opacity: pressed ? 0.82 : 1,
            },
          ]}
        >
          <Text style={[styles.actionPillText, { color: colors.primaryForeground }]}>
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Error state ringkas, jujur, dan responsif dengan 1 ketukan coba ulang. */
export function ErrorState({
  title = "Belum terhubung ke server",
  description = "Periksa koneksi internet Anda lalu coba muat ulang.",
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="alert" style={styles.emptyWrap}>
      <View style={[styles.errorIconCircle, { backgroundColor: colors.surface }]}>
        <WifiOff size={20} color={colors.mutedForeground} strokeWidth={1.8} />
      </View>
      <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
      <Text style={[styles.desc, { color: colors.mutedForeground }]}>{description}</Text>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          onPress={onRetry}
          style={({ pressed }) => [
            styles.retryPill,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              opacity: pressed ? 0.78 : 1,
            },
          ]}
        >
          <RotateCcw size={14} color={colors.foreground} />
          <Text style={[styles.retryPillText, { color: colors.foreground }]}>Coba lagi</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  threadRow: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  threadLeft: {
    width: 38,
    alignItems: "center",
  },
  threadRight: {
    flex: 1,
  },
  threadHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  threadActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 18,
    marginTop: 12,
  },
  productGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  productCell: {
    width: "48.3%",
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 4,
  },
  inlineLoader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 18,
  },
  inlineLoaderText: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  emptyWrap: {
    alignItems: "center",
    paddingHorizontal: 28,
    paddingVertical: 42,
  },
  errorIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  title: {
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
    letterSpacing: -0.2,
    textAlign: "center",
  },
  desc: {
    marginTop: 6,
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 19,
    textAlign: "center",
    maxWidth: 280,
  },
  actionPill: {
    marginTop: 16,
    minHeight: SPACING.tapMin,
    paddingHorizontal: 20,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  actionPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  retryPill: {
    marginTop: 16,
    minHeight: SPACING.tapMin,
    paddingHorizontal: 18,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  retryPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
});
