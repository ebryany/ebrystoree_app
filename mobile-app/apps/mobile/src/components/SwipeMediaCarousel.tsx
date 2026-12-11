import React, { useCallback, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Image } from "expo-image";
import { Heart } from "lucide-react-native";

import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { useWebHorizontalDrag } from "./SwipePager";

export interface SwipeMediaItem {
  url: string;
  alt?: string | null;
}

const SLIDE_GAP = 10;

/**
 * Carousel foto editorial yang bisa di-swipe horizontal dengan intipan (peek) kartu berikutnya
 * di sisi kanan (persis referensi Light Mode Row 1 Screen 1), lengkap dengan dot indikator,
 * penghitung `1/N`, ketuk ganda untuk Suka, dan dukungan drag mouse pada preview web.
 */
export const SwipeMediaCarousel = React.memo(function SwipeMediaCarousel({
  media,
  heartBurst,
  onTapItem,
}: {
  media: SwipeMediaItem[];
  heartBurst: Animated.Value;
  onTapItem: (index: number) => void;
}) {
  const { colors } = useTheme();
  const scrollRef = useRef<ScrollView>(null);
  const [containerW, setContainerW] = useState(0);
  const [activeIdx, setActiveIdx] = useState(0);

  const isMulti = media.length > 1;
  // Pada multi-foto, lebar kartu 86% sehingga foto berikutnya mengintip di tepi kanan
  const slideW = containerW > 0 ? (isMulti ? Math.round(containerW * 0.86) : containerW) : 0;
  const snapInterval = slideW > 0 ? slideW + SLIDE_GAP : 0;

  useWebHorizontalDrag(scrollRef, {
    stopOuterPager: true,
    snapStep: snapInterval,
    maxIndex: Math.max(0, media.length - 1),
    onSnapIndex: setActiveIdx,
    disabled: !isMulti || snapInterval <= 0,
  });

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!isMulti || snapInterval <= 0) return;
      const idx = Math.round(e.nativeEvent.contentOffset.x / snapInterval);
      const clamped = Math.max(0, Math.min(media.length - 1, idx));
      if (clamped !== activeIdx) setActiveIdx(clamped);
    },
    [activeIdx, isMulti, media.length, snapInterval],
  );

  if (media.length === 0) return null;

  return (
    <View
      style={styles.host}
      onLayout={(e) => {
        const w = Math.round(e.nativeEvent.layout.width);
        if (w > 0 && w !== containerW) setContainerW(w);
      }}
    >
      {containerW > 0 ? (
        !isMulti ? (
          <Pressable
            accessibilityRole="imagebutton"
            accessibilityLabel={media[0]!.alt?.trim() || "Buka foto kiriman"}
            accessibilityHint="Ketuk dua kali dengan cepat untuk menyukai"
            onPress={() => onTapItem(0)}
            style={[
              styles.singleFrame,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Image
              source={{ uri: media[0]!.url }}
              style={styles.fillImg}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={media[0]!.url}
              transition={140}
            />
          </Pressable>
        ) : (
          <View>
            <ScrollView
              ref={scrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              decelerationRate="fast"
              snapToInterval={snapInterval}
              snapToAlignment="start"
              disableIntervalMomentum
              scrollEventThrottle={16}
              onScroll={handleScroll}
              contentContainerStyle={styles.multiRow}
            >
              {media.map((m, idx) => (
                <Pressable
                  key={`${m.url}-${idx}`}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={m.alt?.trim() || `Foto ${idx + 1} dari ${media.length}`}
                  onPress={() => onTapItem(idx)}
                  style={[
                    styles.multiSlide,
                    {
                      width: slideW,
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Image
                    source={{ uri: m.url }}
                    style={styles.fillImg}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    recyclingKey={m.url}
                    transition={140}
                  />
                </Pressable>
              ))}
            </ScrollView>

            {/* Counter pill ringkas di kanan atas */}
            <View style={styles.counterPill} pointerEvents="none">
              <Text style={[styles.counterText, TYPOGRAPHY.tabular]}>
                {activeIdx + 1}/{media.length}
              </Text>
            </View>

            {/* Dot pagination halus di bawah carousel */}
            <View style={styles.dotsRow}>
              {media.map((_, idx) => {
                const active = idx === activeIdx;
                return (
                  <View
                    key={idx}
                    style={[
                      styles.dot,
                      {
                        width: active ? 16 : 6,
                        backgroundColor: active ? colors.brandInk : colors.borderStrong,
                      },
                    ]}
                  />
                );
              })}
            </View>
          </View>
        )
      ) : null}

      <Animated.View
        pointerEvents="none"
        style={[
          styles.heartBurst,
          {
            opacity: heartBurst,
            transform: [
              {
                scale: heartBurst.interpolate({
                  inputRange: [0, 0.5, 1],
                  outputRange: [0.4, 1.2, 1],
                }),
              },
            ],
          },
        ]}
      >
        <Heart size={80} color={colors.destructive} fill={colors.destructive} />
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  host: {
    marginTop: 10,
    position: "relative",
  },
  singleFrame: {
    width: "100%",
    aspectRatio: 1.38,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  multiRow: {
    gap: SLIDE_GAP,
    paddingRight: 16,
  },
  multiSlide: {
    aspectRatio: 1.22,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  fillImg: {
    width: "100%",
    height: "100%",
  },
  counterPill: {
    position: "absolute",
    top: 10,
    right: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(17, 20, 24, 0.68)",
  },
  counterText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    color: "#FFFFFF",
  },
  dotsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    marginTop: 8,
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },
  heartBurst: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    justifyContent: "center",
  },
});
