import React, { useCallback, useRef, useState } from "react";
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { SwipePager } from "../../components/SwipePager";
import { markOnboardingDismissed } from "../../lib/onboarding-state";
import { hapticTick } from "../../services/haptics";
import { FONTS, RADIUS } from "../../theme/tokens";

const SLIDE_1_IMG = require("../../../assets/onboarding/slide-1.jpg");
const SLIDE_2_IMG = require("../../../assets/onboarding/slide-2.jpg");
const SLIDE_3_IMG = require("../../../assets/onboarding/slide-3.jpg");
const FRIEND_1_IMG = require("../../../assets/onboarding/friend-1.jpg");
const FRIEND_2_IMG = require("../../../assets/onboarding/friend-2.jpg");
const FRIEND_3_IMG = require("../../../assets/onboarding/friend-3.jpg");

const STUDIO_BG = "#E8EAEE";

interface OnboardingSlide {
  key: string;
  image: number;
  headline: string;
  subtitle: string;
  ctaLabel: string;
  floatingMode: "friends" | "stories" | "clean";
}

const SLIDES: OnboardingSlide[] = [
  {
    key: "connect",
    image: SLIDE_1_IMG,
    headline: "Terhubung lebih dekat\ndi Teras Sosial",
    subtitle: "Bagikan kabar terbaru dan buat momen baru bersama teman serta kreator favorit.",
    ctaLabel: "Lanjutkan",
    floatingMode: "friends",
  },
  {
    key: "stories",
    image: SLIDE_2_IMG,
    headline: "Bagikan cerita 24 jam\n& momen harianmu",
    subtitle: "Unggah foto atau video singkat dan balas Story langsung ke ruang obrolan.",
    ctaLabel: "Lanjutkan",
    floatingMode: "stories",
  },
  {
    key: "community",
    image: SLIDE_3_IMG,
    headline: "Komunitas, karya &\nruang interaksi aktif",
    subtitle: "Jelajahi utas kreator, Reels, dan kebutuhan harian dari satu aplikasi ringan.",
    ctaLabel: "Mulai Sekarang",
    floatingMode: "clean",
  },
];

/**
 * Layar Home Onboarding Full-Screen Swipeable (persis referensi visual Famio):
 * - 3 bar progres segmen tipis di puncak + tombol `Lewati` di kanan atas
 * - Foto studio editorial edge-to-edge dengan avatar teman mengambang & pudaran putih mulus
 * - Judul tebal terpusat 2 baris, subjudul ringkas, dan 1 tombol pil hitam penuh di bawah
 * - Dapat di-swipe mulus kiri/kanan (touch 120fps di ponsel & mouse-drag pada preview web).
 */
export default function WelcomeAuthScreen() {
  const insets = useSafeAreaInsets();
  const [slideIdx, setSlideIdx] = useState(0);
  const progress = useRef(new Animated.Value(0)).current;

  const handleContinue = useCallback(() => {
    hapticTick();
    if (slideIdx < SLIDES.length - 1) {
      setSlideIdx((prev) => prev + 1);
      return;
    }
    router.push("/(auth)/login");
  }, [slideIdx]);

  const handleSkip = useCallback(() => {
    hapticTick();
    markOnboardingDismissed();
    router.replace("/(buyer)/teras" as never);
  }, []);

  const activeSlide = SLIDES[slideIdx] ?? SLIDES[0]!;
  const topOverlayPad = Math.max(insets.top + 12, 18);

  return (
    <View style={styles.root}>
      {/* SwipePager Full-Screen untuk 3 Slide Studio Editorial */}
      <SwipePager
        pageCount={SLIDES.length}
        index={slideIdx}
        onIndexChange={(next) => {
          hapticTick();
          setSlideIdx(next);
        }}
        progress={progress}
        style={styles.pager}
        renderPage={(i) => {
          const slide = SLIDES[i]!;
          return (
            <View style={styles.slidePage}>
              {/* 65% Atas: Studio Photo Full-Bleed + Avatar Mengambang + Fade Putih Mulus */}
              <View style={styles.visualStage}>
                <Image
                  source={slide.image}
                  style={styles.heroImg}
                  contentFit="cover"
                  contentPosition="top"
                  transition={120}
                />

                {/* Avatar bulat mengambang di sisi kanan foto pada Slide 1 (persis referensi) */}
                {slide.floatingMode === "friends" ? (
                  <View style={styles.floatingLayer} pointerEvents="none">
                    <View style={[styles.floatBubble, styles.floatOne]}>
                      <Image source={FRIEND_1_IMG} style={styles.fillImg} contentFit="cover" />
                    </View>
                    <View style={[styles.floatBubble, styles.floatTwo]}>
                      <Image source={FRIEND_2_IMG} style={styles.fillImg} contentFit="cover" />
                    </View>
                    <View style={[styles.floatBubble, styles.floatThree]}>
                      <Image source={FRIEND_3_IMG} style={styles.fillImg} contentFit="cover" />
                    </View>
                  </View>
                ) : null}

                {/* Cincin Story Ink-Teal halus mengambang di sisi kiri pada Slide 2 */}
                {slide.floatingMode === "stories" ? (
                  <View style={styles.floatingLayer} pointerEvents="none">
                    <View style={[styles.storyFloatRing, styles.storyFloatOne]}>
                      <View style={styles.storyFloatInner}>
                        <Image source={FRIEND_2_IMG} style={styles.fillImg} contentFit="cover" />
                      </View>
                    </View>
                    <View style={[styles.storyFloatRing, styles.storyFloatTwo]}>
                      <View style={styles.storyFloatInner}>
                        <Image source={FRIEND_1_IMG} style={styles.fillImg} contentFit="cover" />
                      </View>
                    </View>
                  </View>
                ) : null}

                {/* Pudaran putih lembut dari foto studio menuju kanvas putih bawah */}
                <View style={styles.fadeOverlay} pointerEvents="none">
                  <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
                    <Defs>
                      <LinearGradient id={`whiteFade-${slide.key}`} x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
                        <Stop offset="42%" stopColor="#FFFFFF" stopOpacity="0.48" />
                        <Stop offset="78%" stopColor="#FFFFFF" stopOpacity="0.94" />
                        <Stop offset="100%" stopColor="#FFFFFF" stopOpacity="1" />
                      </LinearGradient>
                    </Defs>
                    <Rect x="0" y="0" width="100" height="100" fill={`url(#whiteFade-${slide.key})`} />
                  </Svg>
                </View>
              </View>

              {/* Area Teks Editorial Bawah pada Kanvas Putih Murni */}
              <View style={styles.copyBlock}>
                <Text style={styles.headline}>{slide.headline}</Text>
                <Text style={styles.subtitle}>{slide.subtitle}</Text>
              </View>
            </View>
          );
        }}
      />

      {/* Overlay Atas: 3 Bar Progres Segmen Tipis + Tombol `Lewati` */}
      <View style={[styles.topOverlay, { paddingTop: topOverlayPad }]} pointerEvents="box-none">
        <View style={styles.progressTrackRow}>
          {SLIDES.map((s, idx) => {
            const isCurrent = idx === slideIdx;
            const barScaleX =
              idx === 0
                ? 1
                : progress.interpolate({
                    inputRange: [idx - 1, idx],
                    outputRange: [0, 1],
                    extrapolate: "clamp",
                  });
            return (
              <Pressable
                key={s.key}
                accessibilityRole="tab"
                accessibilityLabel={`Slide ${idx + 1}`}
                accessibilityState={{ selected: isCurrent }}
                hitSlop={10}
                onPress={() => {
                  hapticTick();
                  setSlideIdx(idx);
                }}
                style={styles.progressTrack}
              >
                <Animated.View
                  style={[
                    styles.progressFill,
                    {
                      width: "100%",
                      backgroundColor: "#111418",
                      transform: [{ scaleX: barScaleX as any }],
                      transformOrigin: "left",
                    } as any,
                  ]}
                />
              </Pressable>
            );
          })}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Lewati onboarding"
          hitSlop={10}
          onPress={handleSkip}
          style={({ pressed }) => [styles.skipBtn, pressed && { opacity: 0.55 }]}
        >
          <Text style={styles.skipText}>Lewati</Text>
        </Pressable>
      </View>

      {/* Tombol Tunggal Pil Hitam Penuh di Bawah (persis `Continue` referensi) */}
      <View style={[styles.footerCta, { paddingBottom: Math.max(insets.bottom + 18, 26) }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={activeSlide.ctaLabel}
          onPress={handleContinue}
          style={({ pressed }) => [
            styles.continueBtn,
            pressed && { opacity: 0.9, transform: [{ scale: 0.985 }] },
          ]}
        >
          <Text style={styles.continueText}>{activeSlide.ctaLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  pager: {
    flex: 1,
  },
  slidePage: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  visualStage: {
    flex: 1,
    backgroundColor: STUDIO_BG,
    position: "relative",
    overflow: "hidden",
  },
  heroImg: {
    width: "100%",
    height: "100%",
  },
  fillImg: {
    width: "100%",
    height: "100%",
  },
  floatingLayer: {
    ...StyleSheet.absoluteFillObject,
  },
  floatBubble: {
    position: "absolute",
    borderRadius: RADIUS.full,
    borderWidth: 2,
    borderColor: "#FFFFFF",
    overflow: "hidden",
    backgroundColor: "#DDE2E8",
    ...Platform.select({
      ios: {
        shadowColor: "#0F172A",
        shadowOpacity: 0.14,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
      },
      android: { elevation: 5 },
      default: {},
    }),
  },
  floatOne: {
    width: 44,
    height: 44,
    right: "25%",
    top: "35%",
  },
  floatTwo: {
    width: 52,
    height: 52,
    right: "8%",
    top: "40%",
  },
  floatThree: {
    width: 42,
    height: 42,
    right: "11%",
    top: "54%",
  },
  storyFloatRing: {
    position: "absolute",
    borderRadius: RADIUS.full,
    borderWidth: 2.5,
    borderColor: "#0E7C71",
    padding: 2.5,
    backgroundColor: "#FFFFFF",
    ...Platform.select({
      ios: {
        shadowColor: "#0F172A",
        shadowOpacity: 0.12,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 4 },
      },
      android: { elevation: 4 },
      default: {},
    }),
  },
  storyFloatInner: {
    width: "100%",
    height: "100%",
    borderRadius: RADIUS.full,
    overflow: "hidden",
  },
  storyFloatOne: {
    width: 50,
    height: 50,
    left: "8%",
    top: "30%",
  },
  storyFloatTwo: {
    width: 42,
    height: 42,
    left: "18%",
    top: "42%",
  },
  fadeOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: -1,
    height: "38%",
  },
  copyBlock: {
    paddingHorizontal: 28,
    paddingTop: 8,
    paddingBottom: 20,
    alignItems: "center",
    backgroundColor: "#FFFFFF",
  },
  headline: {
    fontFamily: FONTS.displayBold,
    fontSize: 27,
    lineHeight: 33,
    letterSpacing: -0.6,
    color: "#111418",
    textAlign: "center",
  },
  subtitle: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
    color: "#808892",
    textAlign: "center",
    marginTop: 10,
    maxWidth: 282,
  },
  topOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  progressTrackRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  progressTrack: {
    flex: 1,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: "rgba(17, 20, 24, 0.16)",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 2,
  },
  skipBtn: {
    minHeight: 36,
    paddingLeft: 4,
    justifyContent: "center",
  },
  skipText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 14,
    color: "#111418",
  },
  footerCta: {
    paddingHorizontal: 22,
    paddingTop: 4,
    backgroundColor: "#FFFFFF",
  },
  continueBtn: {
    height: 54,
    borderRadius: RADIUS.full,
    backgroundColor: "#0D0F12",
    alignItems: "center",
    justifyContent: "center",
    ...Platform.select({
      ios: {
        shadowColor: "#000000",
        shadowOpacity: 0.22,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 6 },
      },
      android: { elevation: 6 },
      web: {
        boxShadow: "0px 10px 24px rgba(13, 15, 18, 0.22)",
      } as any,
      default: {},
    }),
  },
  continueText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 15,
    color: "#FFFFFF",
    letterSpacing: -0.1,
  },
});
