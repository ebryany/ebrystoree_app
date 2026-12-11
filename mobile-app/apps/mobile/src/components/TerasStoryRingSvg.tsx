import React from "react";
import { View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";

/**
 * Cincin Story bersegmen bergaya WhatsApp Status + Instagram Stories:
 * - Jumlah segmen mengikuti jumlah slide aktif (1..8)
 * - Warna belum dilihat: Ink-Teal Ebrystore (#0E7C71), atau Emas Hangat (#D99A1E) bila membawa promo/produk
 * - Warna sudah dilihat: abu halus (#D6DDE6 / transparan di mode gelap)
 */
export function TerasStoryRingSvg({
  segments = 1,
  unseenCount = 1,
  promo = false,
  size = 64,
  strokeWidth = 2.6,
  children,
}: {
  segments?: number;
  unseenCount?: number;
  promo?: boolean;
  size?: number;
  strokeWidth?: number;
  children: React.ReactNode;
}) {
  const { colors, isDark } = useTheme();
  const count = Math.max(1, Math.min(8, Math.round(segments)));
  const cx = size / 2;
  const cy = size / 2;
  const r = cx - strokeWidth / 2 - 0.5;
  const circumference = 2 * Math.PI * r;
  const gap = count === 1 ? 0 : Math.min(5.5, circumference * 0.032);
  const segLen = Math.max(2, (circumference - gap * count) / count);
  const seenSegments = Math.max(0, count - Math.max(0, Math.min(count, unseenCount)));

  const activeStroke = promo
    ? isDark
      ? "#F4B93C"
      : "#D99A1E"
    : colors.brandInk;
  const seenStroke = isDark ? "rgba(255,255,255,0.22)" : "#D6DDE6";

  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        style={{ position: "absolute", transform: [{ rotate: "-90deg" }] }}
      >
        {Array.from({ length: count }).map((_, idx) => {
          const isUnseen = idx >= seenSegments && unseenCount > 0;
          const offset = -(idx * (segLen + gap));
          return (
            <Circle
              key={idx}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={isUnseen ? activeStroke : seenStroke}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={`${segLen} ${circumference - segLen}`}
              strokeDashoffset={offset}
            />
          );
        })}
      </Svg>
      {children}
    </View>
  );
}

/** Ikon Story khas Ebrystore (cincin segmen + bingkai portrait + pilar T). */
export function TerasStoryIconSvg({ size = 18, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  const stroke = color ?? colors.foreground;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 2.75a9.25 9.25 0 0 1 7.6 4"
        stroke={stroke}
        strokeWidth={2}
        strokeLinecap="round"
      />
      <Path
        d="M21 10.6a9.25 9.25 0 0 1-5.6 9.95"
        stroke={stroke}
        strokeWidth={2}
        strokeLinecap="round"
      />
      <Path
        d="M11.1 21.2A9.25 9.25 0 0 1 3.1 9.5a9.2 9.2 0 0 1 5.1-6"
        stroke={stroke}
        strokeWidth={2}
        strokeLinecap="round"
      />
      <Rect x={8.1} y={6.6} width={7.8} height={10.8} rx={2.2} stroke={stroke} strokeWidth={1.7} />
      <Path
        d="M10.1 9.8h3.8M12 9.8v4.6"
        stroke={stroke}
        strokeWidth={1.7}
        strokeLinecap="round"
      />
    </Svg>
  );
}

/** Ikon Kanvas Teks Story (`Aa` portrait). */
export function StoryCanvasTextIconSvg({ size = 18, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  const stroke = color ?? colors.foreground;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={4.5} y={3} width={15} height={18} rx={4} stroke={stroke} strokeWidth={1.9} />
      <Path
        d="M8.5 15.2 11.4 8.8h.2l2.9 6.4M9.4 13.3h4.2"
        stroke={stroke}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
