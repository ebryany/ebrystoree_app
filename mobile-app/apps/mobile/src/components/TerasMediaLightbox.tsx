import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  FlatList,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewToken,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Share2, X } from "lucide-react-native";
import { hapticTick } from "../services/haptics";
import { FONTS, RADIUS } from "../theme/tokens";

export interface TerasLightboxMedia {
  url: string;
  alt?: string;
}

export interface TerasMediaLightboxProps {
  visible: boolean;
  media: TerasLightboxMedia[];
  initialIndex?: number;
  onClose: () => void;
  /** Bila diberikan, tombol bagikan tampil di bilah atas. */
  onShare?: (index: number) => void;
}

// Pratinjau layar penuh selalu gelap, di luar tema aplikasi.
const STAGE_BG = "#050505";
const CHROME_FG = "#FFFFFF";
const CHROME_BG = "rgba(255,255,255,0.14)";
const CHROME_MUTED = "rgba(255,255,255,0.78)";
const CLOSE_MS = 160;

export function TerasMediaLightbox({
  visible,
  media,
  initialIndex = 0,
  onClose,
  onShare,
}: TerasMediaLightboxProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const [index, setIndex] = useState(initialIndex);
  const fade = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const reduceMotion = useRef(false);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) reduceMotion.current = v;
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (visible) {
      closingRef.current = false;
      setMounted(true);
      setIndex(Math.min(Math.max(0, initialIndex), Math.max(0, media.length - 1)));
      dragY.setValue(0);
      fade.setValue(0);
      Animated.timing(fade, {
        toValue: 1,
        duration: reduceMotion.current ? 0 : 180,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start();
    } else {
      setMounted(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    Animated.parallel([
      Animated.timing(fade, {
        toValue: 0,
        duration: reduceMotion.current ? 0 : CLOSE_MS,
        useNativeDriver: true,
      }),
      Animated.timing(dragY, {
        toValue: height * 0.4,
        duration: reduceMotion.current ? 0 : CLOSE_MS,
        useNativeDriver: true,
      }),
    ]).start(() => onCloseRef.current());
  }, [dragY, fade, height]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) =>
          g.dy > 12 && Math.abs(g.dy) > Math.abs(g.dx) * 1.6,
        onPanResponderMove: (_e, g) => dragY.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_e, g) => {
          if (g.dy > 110 || g.vy > 0.8) {
            hapticTick();
            requestClose();
            return;
          }
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [dragY, requestClose],
  );

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 60 }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<ViewToken> }) => {
      const first = viewableItems.find((v) => v.isViewable && typeof v.index === "number");
      if (first && typeof first.index === "number") {
        setIndex((prev) => {
          if (prev !== first.index) hapticTick();
          return first.index as number;
        });
      }
    },
  ).current;

  if (!mounted || media.length === 0) return null;

  const safeIndex = Math.min(index, media.length - 1);
  const current = media[safeIndex];
  const alt = current?.alt?.trim();
  const dragOpacity = dragY.interpolate({
    inputRange: [0, 260],
    outputRange: [1, 0.35],
    extrapolate: "clamp",
  });

  return (
    <Modal
      transparent
      animationType="none"
      statusBarTranslucent
      visible
      onRequestClose={requestClose}
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: STAGE_BG, opacity: Animated.multiply(fade, dragOpacity) }]}
      />
      <Animated.View
        {...panResponder.panHandlers}
        style={[styles.stage, { opacity: fade, transform: [{ translateY: dragY }] }]}
      >
        <FlatList
          data={media}
          keyExtractor={(m, i) => `${m.url}-${i}`}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={Math.min(Math.max(0, initialIndex), media.length - 1)}
          getItemLayout={(_d, i) => ({ length: width, offset: width * i, index: i })}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={viewabilityConfig}
          windowSize={3}
          renderItem={({ item }) => (
            <View style={{ width, height }}>
              <Image
                source={{ uri: item.url }}
                style={{ width, height }}
                contentFit="contain"
                cachePolicy="memory-disk"
                accessibilityLabel={item.alt?.trim() || "Foto kiriman"}
                transition={120}
              />
            </View>
          )}
        />
      </Animated.View>

      <Animated.View
        pointerEvents="box-none"
        style={[styles.topBar, { paddingTop: insets.top + 8, opacity: Animated.multiply(fade, dragOpacity) }]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tutup pratinjau foto"
          onPress={() => {
            hapticTick();
            requestClose();
          }}
          style={({ pressed }) => [styles.chromeBtn, pressed && { opacity: 0.7 }]}
        >
          <X size={22} color={CHROME_FG} strokeWidth={2.2} />
        </Pressable>
        {media.length > 1 ? (
          <View style={styles.counterPill} accessibilityLabel={`Foto ${safeIndex + 1} dari ${media.length}`}>
            <Text style={styles.counterText}>
              {safeIndex + 1} / {media.length}
            </Text>
          </View>
        ) : (
          <View />
        )}
        {onShare ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Bagikan kiriman"
            onPress={() => {
              hapticTick();
              onShare(safeIndex);
            }}
            style={({ pressed }) => [styles.chromeBtn, pressed && { opacity: 0.7 }]}
          >
            <Share2 size={20} color={CHROME_FG} strokeWidth={2} />
          </Pressable>
        ) : (
          <View style={styles.chromeSpacer} />
        )}
      </Animated.View>

      {alt ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.captionWrap,
            { paddingBottom: Math.max(insets.bottom, 12) + 8, opacity: Animated.multiply(fade, dragOpacity) },
          ]}
        >
          <Text style={styles.caption} numberOfLines={3}>
            {alt}
          </Text>
        </Animated.View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  stage: { ...StyleSheet.absoluteFillObject },
  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  chromeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.full,
    backgroundColor: CHROME_BG,
    alignItems: "center",
    justifyContent: "center",
  },
  chromeSpacer: { width: 44, height: 44 },
  counterPill: {
    minHeight: 32,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    backgroundColor: CHROME_BG,
    alignItems: "center",
    justifyContent: "center",
  },
  counterText: {
    color: CHROME_FG,
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    fontVariant: ["tabular-nums"],
  },
  captionWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 28,
    backgroundColor: "rgba(5,5,5,0.62)",
  },
  caption: {
    color: CHROME_MUTED,
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
});
