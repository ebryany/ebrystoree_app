import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

/**
 * Lapisan loading redup + cincin 4-segmen berputar 60fps khas GoPay
 * (dipakai saat pindah layar, membuka Konfirmasi pembayaran, dan memproses bayar).
 */
export function PpobLoadingOverlay({
  visible,
  accessibilityLabel = "Memuat layanan",
}: {
  visible: boolean;
  accessibilityLabel?: string;
}) {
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
        duration: 800,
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

  // 4 busur warna kontras halus pada cincin radius 22 (keliling ~138.23)
  const r = 22;
  const c = 2 * Math.PI * r;
  const seg1 = c * 0.28;
  const seg2 = c * 0.26;
  const seg3 = c * 0.22;
  const seg4 = c * 0.24;

  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      style={[styles.backdrop, { opacity: fade }]}
    >
      <Animated.View style={{ transform: [{ rotate }] }}>
        <Svg width={54} height={54} viewBox="0 0 54 54" fill="none">
          <Circle
            cx={27}
            cy={27}
            r={r}
            stroke="#5A5CF0"
            strokeWidth={5.2}
            strokeDasharray={`${seg1} ${c}`}
            strokeDashoffset={0}
          />
          <Circle
            cx={27}
            cy={27}
            r={r}
            stroke="#22C55E"
            strokeWidth={5.2}
            strokeDasharray={`${seg2} ${c}`}
            strokeDashoffset={-seg1}
          />
          <Circle
            cx={27}
            cy={27}
            r={r}
            stroke="#F4B4C4"
            strokeWidth={5.2}
            strokeDasharray={`${seg3} ${c}`}
            strokeDashoffset={-(seg1 + seg2)}
          />
          <Circle
            cx={27}
            cy={27}
            r={r}
            stroke="#F5E55C"
            strokeWidth={5.2}
            strokeDasharray={`${seg4} ${c}`}
            strokeDashoffset={-(seg1 + seg2 + seg3)}
          />
        </Svg>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 90,
    backgroundColor: "rgba(0, 0, 0, 0.62)",
    alignItems: "center",
    justifyContent: "center",
  },
});
