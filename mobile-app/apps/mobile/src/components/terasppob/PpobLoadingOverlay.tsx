import React, { useEffect, useRef } from "react";
import { Animated, Easing, Platform, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useTheme } from "../../theme/ThemeProvider";
import { iosGlassStyle } from "../../theme/glass";

/**
 * Lapisan loading iOS glassmorphic + cincin berputar 60fps untuk transisi & konfirmasi TerasPPOB.
 */
export function PpobLoadingOverlay({
  visible,
  accessibilityLabel = "Memuat layanan",
}: {
  visible: boolean;
  accessibilityLabel?: string;
}) {
  const { isDark, colors } = useTheme();
  const spin = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      fade.setValue(0);
      spin.setValue(0);
      return;
    }

    const fadeAnim = Animated.timing(fade, {
      toValue: 1,
      duration: 130,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    const spinLoop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 780,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );

    fadeAnim.start();
    spinLoop.start();
    return () => {
      fadeAnim.stop();
      spinLoop.stop();
    };
  }, [visible, fade, spin]);

  if (!visible) return null;

  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });

  const r = 18;
  const c = 2 * Math.PI * r;

  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.backdrop,
        Platform.OS === "web"
          ? ({ backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)" } as any)
          : null,
        { opacity: fade },
      ]}
    >
      <View style={[styles.glassPill, iosGlassStyle(isDark, "dock")]}>
        <Animated.View style={{ transform: [{ rotate }] }}>
          <Svg width={44} height={44} viewBox="0 0 44 44" fill="none">
            <Circle
              cx={22}
              cy={22}
              r={r}
              stroke={colors.borderStrong}
              strokeWidth={3.6}
            />
            <Circle
              cx={22}
              cy={22}
              r={r}
              stroke={colors.foreground}
              strokeWidth={3.6}
              strokeLinecap="round"
              strokeDasharray={`${c * 0.34} ${c}`}
              strokeDashoffset={0}
            />
          </Svg>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 90,
    backgroundColor: "rgba(10, 12, 16, 0.34)",
    alignItems: "center",
    justifyContent: "center",
  },
  glassPill: {
    width: 78,
    height: 78,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
});
