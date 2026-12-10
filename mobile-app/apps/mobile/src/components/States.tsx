import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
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
 * Shared 120fps native-driver pulse hook untuk skeleton loading.
 * - Satu Animated.Value per blok skeleton agar zero-jank di UI thread Android/iOS.
 * - Menghormati pengaturan Reduce Motion perangkat secara otomatis.
 */
function useSkeletonPulse(): Animated.Value {
  const opacity = useRef(new Animated.Value(0.62)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduceMotion(Boolean(enabled));
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      if (active) setReduceMotion(Boolean(enabled));
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      opacity.setValue(0.65);
      return;
    }
    opacity.setValue(0.4);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.82,
          duration: 820,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.38,
          duration: 820,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, reduceMotion]);

  return opacity;
}

function ShimmerBar({
  opacity,
  width,
  height,
  radius = 6,
  tone = "default",
  style,
}: {
  opacity: Animated.Value;
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
  tone?: "default" | "dark";
  style?: ViewStyle;
}) {
  const { colors } = useTheme();
  const bg = tone === "dark" ? "rgba(255, 255, 255, 0.14)" : colors.surfaceSelected;

  return (
    <Animated.View
      style={[
        {
          ...(width !== undefined ? { width } : null),
          ...(height !== undefined ? { height } : null),
          borderRadius: radius,
          backgroundColor: bg,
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
  const presets: Array<{
    w1: `${number}%`;
    w2: `${number}%`;
    w3: `${number}%` | null;
    media?: boolean;
  }> = [
    { w1: "92%", w2: "74%", w3: "46%" },
    { w1: "86%", w2: "58%", w3: null, media: true },
    { w1: "95%", w2: "80%", w3: "52%" },
    { w1: "84%", w2: "62%", w3: null },
  ];

  return (
    <View accessibilityLabel="Memuat feed Teras">
      {Array.from({ length: count }).map((_, i) => {
        const p = presets[i % presets.length]!;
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
                height={p.media ? 110 : p.w3 ? 46 : 30}
                radius={1}
                style={{ marginTop: 8 }}
              />
            </View>
            <View style={styles.threadRight}>
              <View style={styles.threadHead}>
                <ShimmerBar opacity={opacity} width={116} height={12} radius={6} />
                <ShimmerBar opacity={opacity} width={30} height={10} radius={5} />
              </View>
              <View style={{ gap: 7, marginTop: 9 }}>
                <ShimmerBar opacity={opacity} width={p.w1} height={12} radius={6} />
                <ShimmerBar opacity={opacity} width={p.w2} height={12} radius={6} />
                {p.w3 ? <ShimmerBar opacity={opacity} width={p.w3} height={12} radius={6} /> : null}
              </View>
              {p.media ? (
                <ShimmerBar
                  opacity={opacity}
                  width="100%"
                  height={164}
                  radius={RADIUS.card}
                  style={{ marginTop: 10 }}
                />
              ) : null}
              <View style={styles.threadActions}>
                <ShimmerBar opacity={opacity} width={22} height={14} radius={7} />
                <ShimmerBar opacity={opacity} width={22} height={14} radius={7} />
                <ShimmerBar opacity={opacity} width={22} height={14} radius={7} />
                <ShimmerBar opacity={opacity} width={22} height={14} radius={7} />
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** Skeleton layar penuh gelap 9:16 khusus tab Reels (anti flash putih). */
export function ReelFullScreenSkeleton({ height = 560 }: { height?: number }) {
  const { colors } = useTheme();
  const opacity = useSkeletonPulse();
  return (
    <View
      accessibilityLabel="Memuat klip Reels"
      style={[styles.reelWrap, { height, backgroundColor: colors.vaultBg }]}
    >
      {/* Indikator tenang di tengah layar */}
      <View style={styles.reelCenter}>
        <ActivityIndicator size="small" color="rgba(255,255,255,0.72)" />
        <Text style={styles.reelCenterText}>Memuat Reels...</Text>
      </View>

      {/* Rail aksi kanan (like, komentar, repost, simpan) */}
      <View style={styles.reelRail}>
        {[0, 1, 2, 3].map((idx) => (
          <View key={idx} style={styles.reelRailItem}>
            <ShimmerBar opacity={opacity} width={38} height={38} radius={19} tone="dark" />
            <ShimmerBar opacity={opacity} width={24} height={9} radius={4} tone="dark" />
          </View>
        ))}
      </View>

      {/* Identitas kreator & takarir kiri bawah */}
      <View style={styles.reelBottom}>
        <View style={styles.reelAuthorRow}>
          <ShimmerBar opacity={opacity} width={36} height={36} radius={18} tone="dark" />
          <ShimmerBar opacity={opacity} width={118} height={13} radius={6} tone="dark" />
          <ShimmerBar opacity={opacity} width={66} height={26} radius={13} tone="dark" />
        </View>
        <ShimmerBar opacity={opacity} width="78%" height={12} radius={6} tone="dark" />
        <ShimmerBar opacity={opacity} width="54%" height={12} radius={6} tone="dark" />
      </View>
    </View>
  );
}

/**
 * Skeleton 2-kolom produk/jasa katalog yang selalu sejajar pada semua lebar layar Android/iOS
 * (menggunakan pasangan baris `flex: 1`, bukan persentase rapuh `48.3%`).
 */
export function ProductGridSkeleton({ count = 4 }: { count?: number }) {
  const opacity = useSkeletonPulse();
  return <ProductGridSkeletonBody count={count} opacity={opacity} />;
}

function ProductGridSkeletonBody({ count, opacity }: { count: number; opacity: Animated.Value }) {
  const { colors } = useTheme();
  const rowCount = Math.ceil(Math.max(2, count) / 2);

  return (
    <View accessibilityLabel="Memuat produk" style={styles.gridRows}>
      {Array.from({ length: rowCount }).map((_, rIdx) => (
        <View key={rIdx} style={styles.gridPair}>
          {[0, 1].map((cIdx) => {
            const idx = rIdx * 2 + cIdx;
            if (idx >= count) {
              return <View key={cIdx} style={styles.gridCol} />;
            }
            return (
              <View
                key={cIdx}
                style={[
                  styles.gridCol,
                  styles.productCell,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <ShimmerBar
                  opacity={opacity}
                  width="100%"
                  radius={0}
                  style={{ aspectRatio: 1 }}
                />
                <View style={styles.productCellBody}>
                  <ShimmerBar opacity={opacity} width="92%" height={12} radius={5} />
                  <ShimmerBar opacity={opacity} width="64%" height={12} radius={5} />
                  <ShimmerBar
                    opacity={opacity}
                    width="58%"
                    height={15}
                    radius={6}
                    style={{ marginTop: 4 }}
                  />
                  <View style={[styles.productCellFoot, { borderTopColor: colors.border }]}>
                    <ShimmerBar opacity={opacity} width={16} height={16} radius={8} />
                    <ShimmerBar opacity={opacity} width="56%" height={10} radius={5} />
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** Skeleton detail produk & jasa: galeri 1:1 + 3 strip jaminan + harga + blok penjual. */
export function ProductDetailSkeleton() {
  const { colors } = useTheme();
  const opacity = useSkeletonPulse();

  return (
    <View accessibilityLabel="Memuat detail" style={styles.detailWrap}>
      <View
        style={[
          styles.detailMediaFrame,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <ShimmerBar opacity={opacity} width="100%" radius={RADIUS.card} style={{ aspectRatio: 1 }} />
      </View>

      <View style={styles.detailTrustRow}>
        {[0, 1, 2].map((i) => (
          <ShimmerBar
            key={i}
            opacity={opacity}
            height={34}
            radius={RADIUS.control}
            style={{ flex: 1 }}
          />
        ))}
      </View>

      <View style={{ gap: 9, marginTop: 4 }}>
        <ShimmerBar opacity={opacity} width="92%" height={19} radius={6} />
        <ShimmerBar opacity={opacity} width="66%" height={19} radius={6} />
        <ShimmerBar opacity={opacity} width="42%" height={26} radius={7} style={{ marginTop: 4 }} />
      </View>

      <View
        style={[
          styles.detailSellerCard,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <ShimmerBar opacity={opacity} width={44} height={44} radius={22} />
        <View style={{ flex: 1, gap: 7 }}>
          <ShimmerBar opacity={opacity} width="54%" height={13} radius={6} />
          <ShimmerBar opacity={opacity} width="76%" height={11} radius={5} />
        </View>
      </View>

      <View style={{ gap: 10, marginTop: 4 }}>
        <ShimmerBar opacity={opacity} width="38%" height={14} radius={6} />
        <ShimmerBar opacity={opacity} width="100%" height={12} radius={5} />
        <ShimmerBar opacity={opacity} width="88%" height={12} radius={5} />
        <ShimmerBar opacity={opacity} width="72%" height={12} radius={5} />
      </View>
    </View>
  );
}

/** Skeleton profil toko publik: banner + avatar overlap + 2 tombol + 2x2 metrik + produk. */
export function StoreDetailSkeleton() {
  const { colors } = useTheme();
  const opacity = useSkeletonPulse();

  return (
    <View accessibilityLabel="Memuat etalase toko" style={styles.detailWrap}>
      <ShimmerBar opacity={opacity} width="100%" height={116} radius={RADIUS.panel} />
      <View style={styles.storeAvatarOverlap}>
        <View
          style={[
            styles.storeAvatarRing,
            { backgroundColor: colors.terasCanvas, borderColor: colors.border },
          ]}
        >
          <ShimmerBar opacity={opacity} width={68} height={68} radius={34} />
        </View>
        <View style={{ flex: 1, gap: 7, paddingTop: 22 }}>
          <ShimmerBar opacity={opacity} width="62%" height={18} radius={6} />
          <ShimmerBar opacity={opacity} width="44%" height={11} radius={5} />
        </View>
      </View>

      <View style={styles.gridPair}>
        <ShimmerBar opacity={opacity} height={42} radius={RADIUS.full} style={{ flex: 1 }} />
        <ShimmerBar opacity={opacity} height={42} radius={RADIUS.full} style={{ flex: 1 }} />
      </View>

      <View style={styles.gridPair}>
        <ShimmerBar opacity={opacity} height={58} radius={RADIUS.card} style={{ flex: 1 }} />
        <ShimmerBar opacity={opacity} height={58} radius={RADIUS.card} style={{ flex: 1 }} />
      </View>

      <ProductGridSkeletonBody count={4} opacity={opacity} />
    </View>
  );
}

/** Skeleton halaman Saldo: hero nominal besar + 2 tombol pill + daftar mutasi. */
export function WalletHeroSkeleton() {
  const { colors } = useTheme();
  const opacity = useSkeletonPulse();

  return (
    <View accessibilityLabel="Memuat informasi saldo">
      <View style={[styles.walletHero, { borderBottomColor: colors.border }]}>
        <ShimmerBar opacity={opacity} width={96} height={10} radius={5} />
        <ShimmerBar opacity={opacity} width={186} height={34} radius={9} style={{ marginTop: 4 }} />
        <View style={styles.walletBtnRow}>
          <ShimmerBar opacity={opacity} height={44} radius={RADIUS.full} style={{ flex: 1.2 }} />
          <ShimmerBar opacity={opacity} height={44} radius={RADIUS.full} style={{ flex: 1 }} />
        </View>
      </View>

      <View style={[styles.sectionHeadSkel, { borderBottomColor: colors.border }]}>
        <ShimmerBar opacity={opacity} width={114} height={13} radius={6} />
        <ShimmerBar opacity={opacity} width={66} height={11} radius={5} />
      </View>

      <View style={{ paddingHorizontal: SPACING.block }}>
        {Array.from({ length: 4 }).map((_, i) => (
          <View
            key={i}
            style={[
              styles.listRow,
              {
                borderBottomColor: colors.border,
                borderBottomWidth: i === 3 ? 0 : StyleSheet.hairlineWidth,
              },
            ]}
          >
            <ShimmerBar opacity={opacity} width={38} height={38} radius={19} />
            <View style={{ flex: 1, gap: 6 }}>
              <ShimmerBar opacity={opacity} width={i % 2 === 0 ? "68%" : "56%"} height={13} radius={6} />
              <ShimmerBar opacity={opacity} width="34%" height={10} radius={5} />
            </View>
            <ShimmerBar opacity={opacity} width={74} height={14} radius={6} />
          </View>
        ))}
      </View>
    </View>
  );
}

/** Skeleton kartu pesanan (`OrderCard`) untuk daftar pesanan produk & jasa. */
export function OrderCardSkeleton({ count = 3 }: { count?: number }) {
  const { colors } = useTheme();
  const opacity = useSkeletonPulse();

  return (
    <View accessibilityLabel="Memuat daftar pesanan" style={{ gap: 10 }}>
      {Array.from({ length: count }).map((_, i) => (
        <View
          key={i}
          style={[
            styles.orderCardSkel,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.orderCardTop}>
            <ShimmerBar opacity={opacity} width={96} height={22} radius={11} />
            <ShimmerBar opacity={opacity} width={86} height={11} radius={5} />
          </View>
          <ShimmerBar opacity={opacity} width={i % 2 === 0 ? "82%" : "68%"} height={14} radius={6} />
          <View style={styles.orderCardTop}>
            <ShimmerBar opacity={opacity} width={132} height={12} radius={5} />
            <ShimmerBar opacity={opacity} width={16} height={16} radius={8} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Skeleton detail pesanan / kontrak jasa: banner status + ringkasan item + detail transaksi. */
export function OrderDetailSkeleton() {
  const { colors } = useTheme();
  const opacity = useSkeletonPulse();

  return (
    <View accessibilityLabel="Memuat detail pesanan" style={styles.detailWrap}>
      <View
        style={[
          styles.orderDetailBanner,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <ShimmerBar opacity={opacity} width={104} height={22} radius={11} />
        <ShimmerBar opacity={opacity} width="72%" height={20} radius={6} />
        <ShimmerBar opacity={opacity} width="54%" height={12} radius={5} />
      </View>

      <View
        style={[
          styles.orderCardSkel,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <ShimmerBar opacity={opacity} width={54} height={54} radius={12} />
          <View style={{ flex: 1, gap: 7 }}>
            <ShimmerBar opacity={opacity} width="84%" height={14} radius={6} />
            <ShimmerBar opacity={opacity} width="46%" height={15} radius={6} />
          </View>
        </View>
      </View>

      <View
        style={[
          styles.orderCardSkel,
          { backgroundColor: colors.card, borderColor: colors.border, gap: 12 },
        ]}
      >
        {[0, 1, 2].map((i) => (
          <View key={i} style={styles.orderCardTop}>
            <ShimmerBar opacity={opacity} width="34%" height={12} radius={5} />
            <ShimmerBar opacity={opacity} width="42%" height={12} radius={5} />
          </View>
        ))}
      </View>
    </View>
  );
}

/** Skeleton inbox chat dengan avatar bulat + nama toko + cuplikan pesan. */
export function ChatListSkeleton({ rows = 5 }: { rows?: number }) {
  const { colors } = useTheme();
  const opacity = useSkeletonPulse();

  return (
    <View accessibilityLabel="Memuat daftar percakapan">
      {Array.from({ length: rows }).map((_, i) => (
        <View
          key={i}
          style={[
            styles.chatRow,
            {
              borderBottomColor: colors.border,
              borderBottomWidth: i === rows - 1 ? 0 : StyleSheet.hairlineWidth,
            },
          ]}
        >
          <ShimmerBar opacity={opacity} width={48} height={48} radius={24} />
          <View style={{ flex: 1, gap: 7 }}>
            <View style={styles.orderCardTop}>
              <ShimmerBar opacity={opacity} width={i % 2 === 0 ? "52%" : "44%"} height={13.5} radius={6} />
              <ShimmerBar opacity={opacity} width={38} height={10} radius={5} />
            </View>
            <ShimmerBar opacity={opacity} width={i % 2 === 0 ? "82%" : "68%"} height={11.5} radius={5} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Skeleton ruang obrolan (gelembung pesan masuk & keluar bergantian). */
export function ChatThreadSkeleton() {
  const opacity = useSkeletonPulse();
  const bubbles: Array<{ side: "in" | "out"; w: `${number}%`; h: number }> = [
    { side: "in", w: "68%", h: 48 },
    { side: "out", w: "56%", h: 40 },
    { side: "in", w: "78%", h: 62 },
    { side: "out", w: "64%", h: 44 },
    { side: "in", w: "48%", h: 38 },
  ];

  return (
    <View accessibilityLabel="Memuat percakapan" style={styles.chatThreadWrap}>
      {bubbles.map((b, i) => (
        <View
          key={i}
          style={{
            alignItems: b.side === "out" ? "flex-end" : "flex-start",
          }}
        >
          <ShimmerBar opacity={opacity} width={b.w} height={b.h} radius={16} />
        </View>
      ))}
    </View>
  );
}

/** Skeleton notifikasi gaya Facebook (avatar bulat 56px + 2 baris kaya + waktu). */
export function NotificationListSkeleton({ rows = 6 }: { rows?: number }) {
  const opacity = useSkeletonPulse();

  return (
    <View accessibilityLabel="Memuat notifikasi">
      <View style={styles.notifSecHead}>
        <ShimmerBar opacity={opacity} width={54} height={14} radius={6} />
      </View>
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} style={styles.notifRow}>
          <ShimmerBar opacity={opacity} width={56} height={56} radius={28} />
          <View style={{ flex: 1, gap: 7 }}>
            <ShimmerBar opacity={opacity} width={i % 2 === 0 ? "94%" : "86%"} height={13} radius={6} />
            <ShimmerBar opacity={opacity} width={i % 2 === 0 ? "68%" : "58%"} height={12} radius={5} />
            <ShimmerBar opacity={opacity} width={56} height={10} radius={5} />
          </View>
          <View style={{ width: 14, alignItems: "center" }}>
            {i < 2 ? <ShimmerBar opacity={opacity} width={9} height={9} radius={5} /> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/** Skeleton ringkas dashboard seller: kartu vault saldo + 2x2 metrik + baris aktivitas. */
export function SellerDashboardSkeleton() {
  const { colors } = useTheme();
  const opacity = useSkeletonPulse();

  return (
    <View accessibilityLabel="Memuat dashboard toko" style={{ gap: 14 }}>
      <ShimmerBar opacity={opacity} width="100%" height={132} radius={RADIUS.modal} />
      <View style={styles.gridPair}>
        <ShimmerBar opacity={opacity} height={82} radius={RADIUS.panel} style={{ flex: 1 }} />
        <ShimmerBar opacity={opacity} height={82} radius={RADIUS.panel} style={{ flex: 1 }} />
      </View>
      <View style={styles.gridPair}>
        <ShimmerBar opacity={opacity} height={82} radius={RADIUS.panel} style={{ flex: 1 }} />
        <ShimmerBar opacity={opacity} height={82} radius={RADIUS.panel} style={{ flex: 1 }} />
      </View>
      <View
        style={[
          styles.orderCardSkel,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <ListRowSkeletonBody rows={3} opacity={opacity} />
      </View>
    </View>
  );
}

/** Skeleton baris daftar hairline (formulir, sheet top-up, pre-order, dsb.). */
export function ListRowSkeleton({ rows = 4 }: { rows?: number }) {
  const opacity = useSkeletonPulse();
  return <ListRowSkeletonBody rows={rows} opacity={opacity} />;
}

function ListRowSkeletonBody({ rows, opacity }: { rows: number; opacity: Animated.Value }) {
  const { colors } = useTheme();

  return (
    <View accessibilityLabel="Memuat daftar">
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
          <ShimmerBar opacity={opacity} width={42} height={42} radius={11} />
          <View style={{ flex: 1, gap: 7 }}>
            <ShimmerBar
              opacity={opacity}
              width={i % 2 === 0 ? "72%" : "58%"}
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
          <ShimmerBar opacity={opacity} width={52} height={13} radius={6} />
        </View>
      ))}
    </View>
  );
}

/** Kompatibel ke seluruh layar lama: menampilkan ListRowSkeleton halus, bukan balok statis polos. */
export function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return <ListRowSkeleton rows={rows} />;
}

/** Indikator muat ringan dalam pil tenang untuk footer paginasi atau penyegaran inline. */
export function InlineLoader({ label }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.inlineLoader}>
      <View
        style={[
          styles.inlineLoaderPill,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <ActivityIndicator size="small" color={colors.foreground} />
        {label ? (
          <Text style={[styles.inlineLoaderText, { color: colors.mutedForeground }]}>{label}</Text>
        ) : null}
      </View>
    </View>
  );
}

/** Empty state tenang, bersih, tanpa kotak garis putus-putus klise. */
export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.emptyWrap}>
      {icon ? (
        <View
          style={[
            styles.stateIconCircle,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {icon}
        </View>
      ) : null}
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
              opacity: pressed ? 0.84 : 1,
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
      <View
        style={[
          styles.stateIconCircle,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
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
  reelWrap: {
    width: "100%",
    position: "relative",
    justifyContent: "center",
    alignItems: "center",
  },
  reelCenter: {
    alignItems: "center",
    gap: 10,
  },
  reelCenterText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
    color: "rgba(255,255,255,0.68)",
  },
  reelRail: {
    position: "absolute",
    right: 14,
    bottom: 92,
    alignItems: "center",
    gap: 18,
  },
  reelRailItem: {
    alignItems: "center",
    gap: 5,
  },
  reelBottom: {
    position: "absolute",
    left: 16,
    right: 76,
    bottom: 24,
    gap: 9,
  },
  reelAuthorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  gridRows: {
    gap: 11,
  },
  gridPair: {
    flexDirection: "row",
    gap: 11,
  },
  gridCol: {
    flex: 1,
  },
  productCell: {
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  productCellBody: {
    padding: 10.5,
    gap: 6,
  },
  productCellFoot: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 6,
    paddingTop: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  detailWrap: {
    padding: SPACING.block,
    gap: 14,
  },
  detailMediaFrame: {
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
  },
  detailTrustRow: {
    flexDirection: "row",
    gap: 8,
  },
  detailSellerCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
  },
  storeAvatarOverlap: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginTop: -34,
    paddingHorizontal: 4,
  },
  storeAvatarRing: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  walletHero: {
    paddingHorizontal: 20,
    paddingVertical: 24,
    alignItems: "center",
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  walletBtnRow: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
    marginTop: 12,
  },
  sectionHeadSkel: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.block,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  orderCardSkel: {
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
    padding: SPACING.block,
    gap: 10,
  },
  orderCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  orderDetailBanner: {
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
    padding: SPACING.block,
    gap: 9,
  },
  chatRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 2,
  },
  chatThreadWrap: {
    flex: 1,
    padding: SPACING.block,
    gap: 14,
  },
  notifSecHead: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
  },
  notifRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 12,
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 2,
  },
  inlineLoader: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
  },
  inlineLoaderPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  inlineLoaderText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  emptyWrap: {
    alignItems: "center",
    paddingHorizontal: 28,
    paddingVertical: 44,
  },
  stateIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  title: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
    letterSpacing: -0.25,
    textAlign: "center",
  },
  desc: {
    marginTop: 6,
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 19.5,
    textAlign: "center",
    maxWidth: 286,
  },
  actionPill: {
    marginTop: 18,
    minHeight: SPACING.tapMin,
    paddingHorizontal: 22,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  actionPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  retryPill: {
    marginTop: 18,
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
