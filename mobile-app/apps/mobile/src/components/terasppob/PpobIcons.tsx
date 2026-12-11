import React, { useId } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";
import type { PpobGroupKey } from "@ebrystore/shared";
import { FONTS } from "../../theme/tokens";
import { usePpobTheme } from "./ppobTheme";

export type PpobIconKey = PpobGroupKey | "riwayat" | "topup" | "semua" | "toko";

/**
 * Latar Obsidian Vault halus bergaya Apple Card / Teras Sosial
 * (menggantikan sunburst biru-cyan GoPay agar menyatu dengan bahasa visual Teras).
 */
export function PpobSunburstBackdrop() {
  const { palette } = usePpobTheme();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const baseGradId = `ppobHeroBase_${uid}`;
  const glowGradId = `ppobHeroGlow_${uid}`;
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFillObject, { backgroundColor: palette.heroTop }]}
    >
      <Svg
        pointerEvents="none"
        width="100%"
        height="100%"
        viewBox="0 0 400 320"
        preserveAspectRatio="xMidYMid slice"
        style={StyleSheet.absoluteFillObject}
      >
        <Defs>
          <LinearGradient id={baseGradId} x1="0" y1="0" x2="0.2" y2="1">
            <Stop offset="0" stopColor={palette.heroTop} />
            <Stop offset="0.55" stopColor={palette.heroMid} />
            <Stop offset="1" stopColor={palette.heroBot} />
          </LinearGradient>
          <RadialGradient id={glowGradId} cx="78%" cy="10%" rx="62%" ry="58%">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.14" />
            <Stop offset="0.55" stopColor="#FFFFFF" stopOpacity="0.04" />
            <Stop offset="1" stopColor="#000000" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="400" height="320" fill={palette.heroTop} />
        <Rect x="0" y="0" width="400" height="320" fill={`url(#${baseGradId})`} />
        <Rect x="0" y="0" width="400" height="320" fill={`url(#${glowGradId})`} />
        <Circle cx="340" cy="40" r="118" stroke="#FFFFFF" strokeOpacity="0.06" strokeWidth="1" fill="none" />
        <Circle cx="340" cy="40" r="176" stroke="#FFFFFF" strokeOpacity="0.035" strokeWidth="1" fill="none" />
      </Svg>
    </View>
  );
}

/** Latar gradasi linear SVG tanpa dependensi native tambahan. */
export function PpobLinearFill({
  id,
  from,
  to,
  horizontal = true,
  specularTop = false,
}: {
  id: string;
  from: string;
  to: string;
  horizontal?: boolean;
  specularTop?: boolean;
}) {
  return (
    <Svg
      pointerEvents="none"
      width="100%"
      height="100%"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style={StyleSheet.absoluteFillObject}
    >
      <Defs>
        <LinearGradient
          id={id}
          x1="0"
          y1="0"
          x2={horizontal ? "1" : "0"}
          y2={horizontal ? "0" : "1"}
        >
          <Stop offset="0" stopColor={from} />
          <Stop offset="1" stopColor={to} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100" height="100" fill={`url(#${id})`} />
      {specularTop ? (
        <Rect x="0" y="0" width="100" height="36" fill="#FFFFFF" fillOpacity="0.11" />
      ) : null}
    </Svg>
  );
}

/** Pita miring monokrom "HEMAT" pada tepi bawah ubin ikon TerasPPOB. */
export function PpobIconRibbon({ label = "HEMAT" }: { label?: string }) {
  const { palette, shadows } = usePpobTheme();
  return (
    <View pointerEvents="none" style={[styles.iconRibbonWrap, shadows.ribbon]}>
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 72 18"
        preserveAspectRatio="none"
        style={StyleSheet.absoluteFillObject}
      >
        <Polygon points="6,0 72,0 72,18 6,18 0,9" fill={palette.ribbonBg} />
      </Svg>
      <Text numberOfLines={1} style={[styles.iconRibbonText, { color: palette.ribbonFg }]}>
        {label}
      </Text>
    </View>
  );
}

/** Pita berlipat kiri-atas "Hemat" untuk kartu diskon Pulsa/Data/PLN. */
export function PpobFoldedRibbon({ label = "Hemat" }: { label?: string }) {
  const { palette, shadows } = usePpobTheme();
  return (
    <View pointerEvents="none" style={styles.foldedRibbonAnchor}>
      <View
        style={[
          styles.foldedRibbonPill,
          shadows.ribbon,
          { backgroundColor: palette.hematOrange },
        ]}
      >
        <Text numberOfLines={1} style={styles.foldedRibbonText}>
          {label}
        </Text>
      </View>
      <Svg width={6} height={5} viewBox="0 0 6 5" style={styles.foldedTail}>
        <Polygon points="0,0 6,0 6,5" fill={palette.hematFold} />
      </Svg>
    </View>
  );
}

/** Ikon fitur vektor berlapis tajam (3D ilustratif dipertahankan penuh). */
export function PpobFeatureIcon({ kind, size = 38 }: { kind: PpobIconKey; size?: number }) {
  const { palette } = usePpobTheme();
  switch (kind) {
    case "pulsa":
      return (
        <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <Rect x="11" y="5" width="26" height="38" rx="6" fill="#0EA5E9" />
          <Rect x="13.5" y="9" width="21" height="27" rx="3.5" fill="#E0F7FF" />
          <Rect x="20" y="6.8" width="8" height="1.8" rx="0.9" fill="#0369A1" />
          <Circle cx="24" cy="39.3" r="1.6" fill="#BAE6FD" />
          <SvgText
            x="24"
            y="26.5"
            textAnchor="middle"
            fill="#0284C7"
            fontSize="13.5"
            fontWeight="800"
          >
            Rp
          </SvgText>
        </Svg>
      );

    case "data":
      return (
        <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <Rect x="11" y="5" width="26" height="38" rx="6" fill="#F97316" />
          <Rect x="13.5" y="9" width="21" height="27" rx="3.5" fill="#1D4ED8" />
          <Rect x="20" y="6.8" width="8" height="1.8" rx="0.9" fill="#9A3412" />
          <Circle cx="24" cy="39.3" r="1.6" fill="#FED7AA" />
          <Path d="M21 15.5L16.5 21H20.5V29H22.5V21H25.5L21 15.5Z" fill="#FFFFFF" />
          <Path d="M27 30.5L31.5 25H27.5V17H25.5V25H22.5L27 30.5Z" fill="#FDBA74" />
        </Svg>
      );

    case "pln":
      return (
        <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <Rect x="6" y="6" width="36" height="36" rx="9" fill="#FACC15" />
          <Path
            d="M11 33.5C13.5 31.8 16 31.8 18.5 33.5C21 35.2 23.5 35.2 26 33.5C28.5 31.8 31 31.8 33.5 33.5C35 34.5 36.2 34.5 37 33.8"
            stroke="#0284C7"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <Path
            d="M11 38C13.5 36.3 16 36.3 18.5 38C21 39.7 23.5 39.7 26 38C28.5 36.3 31 36.3 33.5 38"
            stroke="#0284C7"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <Path d="M26.5 9.5L15.5 24.5H23.5L21 34.5L33 19.5H25L26.5 9.5Z" fill="#DC2626" />
        </Svg>
      );

    case "ewallet":
      return (
        <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <Rect x="9" y="10" width="24" height="14" rx="4" fill="#E0F2FE" />
          <Rect x="7" y="15" width="34" height="24" rx="6" fill="#06B6D4" />
          <Path d="M7 21C7 17.686 9.686 15 13 15H35C38.314 15 41 17.686 41 21V22H7V21Z" fill="#0891B2" />
          <Rect x="29" y="23" width="13" height="9" rx="4.5" fill="#0E7490" />
          <Circle cx="33.5" cy="27.5" r="2.3" fill="#FDE047" />
        </Svg>
      );

    case "games":
      return (
        <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <Path
            d="M14.5 15H33.5C38.2 15 41.8 19.2 41.2 24L40 31.8C39.5 35 36.4 36.7 33.6 35.1L29.6 32.8C28.7 32.3 27.6 32 26.5 32H21.5C20.4 32 19.3 32.3 18.4 32.8L14.4 35.1C11.6 36.7 8.5 35 8 31.8L6.8 24C6.2 19.2 9.8 15 14.5 15Z"
            fill="#E5E7EB"
          />
          <Rect x="14.5" y="19.5" width="3" height="9" rx="1.2" fill="#374151" />
          <Rect x="11.5" y="22.5" width="9" height="3" rx="1.2" fill="#374151" />
          <Circle cx="32.5" cy="20.5" r="2" fill="#F59E0B" />
          <Circle cx="36" cy="24" r="2" fill="#EF4444" />
          <Circle cx="29" cy="24" r="2" fill="#0EA5E9" />
          <Circle cx="32.5" cy="27.5" r="2" fill="#22C55E" />
        </Svg>
      );

    case "lainnya":
      return (
        <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <Path
            d="M8 14C8 11.8 9.8 10 12 10H36C38.2 10 40 11.8 40 14V20C37.8 20 36 21.8 36 24C36 26.2 37.8 28 40 28V34C40 36.2 38.2 38 36 38H12C9.8 38 8 36.2 8 34V28C10.2 28 12 26.2 12 24C12 21.8 10.2 20 8 20V14Z"
            fill="#16A34A"
          />
          <Circle cx="19" cy="19.5" r="2.6" stroke="#FFFFFF" strokeWidth="2.4" />
          <Circle cx="29" cy="28.5" r="2.6" stroke="#FFFFFF" strokeWidth="2.4" />
          <Path d="M29.5 18L18.5 30" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
          <Circle cx="35.5" cy="14.5" r="2" fill="#FDE047" />
        </Svg>
      );

    case "riwayat":
      return (
        <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <Path
            d="M11 8C11 6.9 11.9 6 13 6H31C32.1 6 33 6.9 33 8V40L29.5 37.5L26 40L22 37.5L18.5 40L15 37.5L11 40V8Z"
            fill="#38BDF8"
          />
          <Rect x="16" y="13" width="12" height="2.8" rx="1.4" fill="#FFFFFF" />
          <Rect x="16" y="19" width="12" height="2.8" rx="1.4" fill="#E0F2FE" />
          <Rect x="16" y="25" width="8" height="2.8" rx="1.4" fill="#E0F2FE" />
          <Circle cx="33" cy="31" r="8.5" fill="#F97316" stroke={palette.card} strokeWidth="2" />
          <Path
            d="M33 27V31.5L36 33"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case "topup":
      return (
        <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <Rect x="7" y="11" width="30" height="24" rx="6" fill="#EF4444" />
          <Rect x="11" y="16" width="16" height="3.2" rx="1.6" fill="#FCA5A5" />
          <Rect x="11" y="22" width="10" height="3" rx="1.5" fill="#FECACA" />
          <Circle cx="34" cy="31" r="9" fill="#0EA5E9" stroke={palette.card} strokeWidth="2" />
          <Path
            d="M34 26.8V35.2M29.8 31H38.2"
            stroke="#FFFFFF"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </Svg>
      );

    case "toko":
      return (
        <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <Path
            d="M10 17H38L36 38C35.8 39.7 34.4 41 32.7 41H15.3C13.6 41 12.2 39.7 12 38L10 17Z"
            fill="#14B8A6"
          />
          <Path
            d="M17 17V14C17 10.1 20.1 7 24 7C27.9 7 31 10.1 31 14V17"
            stroke="#5EEAD4"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <Circle cx="19" cy="23" r="2" fill="#CCFBF1" />
          <Circle cx="29" cy="23" r="2" fill="#CCFBF1" />
        </Svg>
      );

    case "semua":
    default:
      return (
        <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <Circle cx="17.5" cy="17.5" r="4.2" fill="#B0B7C0" />
          <Circle cx="30.5" cy="17.5" r="4.2" fill="#B0B7C0" />
          <Circle cx="17.5" cy="30.5" r="4.2" fill="#B0B7C0" />
          <Circle cx="30.5" cy="30.5" r="4.2" fill="#B0B7C0" />
        </Svg>
      );
  }
}

type CarrierKind =
  | "telkomsel"
  | "byu"
  | "xl"
  | "axis"
  | "tri"
  | "indosat"
  | "smartfren"
  | "pln"
  | "dana"
  | "ovo"
  | "gopay"
  | "shopee"
  | "linkaja"
  | "generic";

function resolveCarrierKind(brand: string): CarrierKind {
  const b = brand.trim().toLowerCase();
  if (/by\.?\s?u/.test(b)) return "byu";
  if (/telkomsel|simpati|kartu as|\bloop\b/.test(b)) return "telkomsel";
  if (/indosat|im3|mentari|ooredoo/.test(b)) return "indosat";
  if (/axis/.test(b)) return "axis";
  if (/\bxl\b|xl axiata/.test(b)) return "xl";
  if (/\btri\b|three|^3$|\(3\)/.test(b)) return "tri";
  if (/smartfren|smart\b/.test(b)) return "smartfren";
  if (/\bpln\b|listrik/.test(b)) return "pln";
  if (/dana/.test(b)) return "dana";
  if (/\bovo\b/.test(b)) return "ovo";
  if (/gopay|go pay|gojek/.test(b)) return "gopay";
  if (/shopee/.test(b)) return "shopee";
  if (/linkaja|link aja/.test(b)) return "linkaja";
  return "generic";
}

/** Emblem operator/penyedia berlatar putih bersih (bulat atau rounded-square khas GoPay). */
export function OperatorBadge({
  brand,
  size = 36,
  shape = "circle",
  style,
}: {
  brand: string;
  size?: number;
  shape?: "circle" | "square";
  style?: StyleProp<ViewStyle>;
}) {
  const kind = resolveCarrierKind(brand);
  const initials = brand
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <View
      style={[
        styles.badgeBase,
        {
          width: size,
          height: size,
          borderRadius: shape === "square" ? Math.round(size * 0.28) : size / 2,
        },
        style,
      ]}
    >
      <Svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        {kind === "telkomsel" ? (
          <>
            <Path d="M18 4L29 10.8V21.5L18 32L7 21.5V10.8L18 4Z" fill="#E11D2E" />
            <Path d="M18 4L29 10.8L18 18L7 10.8L18 4Z" fill="#FB7185" fillOpacity="0.35" />
            <Path d="M12.5 13.5H23.5V16.6H19.7V25.2H16.3V16.6H12.5V13.5Z" fill="#FFFFFF" />
          </>
        ) : kind === "xl" ? (
          <>
            <Path d="M23 7L29 7L19 29H13L23 7Z" fill="#16A34A" fillOpacity="0.2" />
            <SvgText x="18" y="23.5" textAnchor="middle" fill="#1D4ED8" fontSize="15" fontWeight="900">
              XL
            </SvgText>
            <Path d="M23.5 9.5L28 14" stroke="#22C55E" strokeWidth="2.8" strokeLinecap="round" />
          </>
        ) : kind === "tri" ? (
          <>
            <SvgText x="18" y="25.5" textAnchor="middle" fill="#111827" fontSize="21" fontWeight="900">
              3
            </SvgText>
            <Circle cx="26.5" cy="10.5" r="3" fill="#EC4899" />
          </>
        ) : kind === "axis" ? (
          <>
            <Rect x="3" y="3" width="30" height="30" rx="8" fill="#6D28D9" />
            <SvgText x="18" y="22" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="800">
              AXIS
            </SvgText>
          </>
        ) : kind === "indosat" ? (
          <>
            <Circle cx="18" cy="18" r="14.5" fill="#FACC15" />
            <SvgText x="18" y="22.5" textAnchor="middle" fill="#DC2626" fontSize="11.5" fontWeight="900">
              IM3
            </SvgText>
          </>
        ) : kind === "byu" ? (
          <>
            <Rect x="3" y="3" width="30" height="30" rx="8" fill="#0F172A" />
            <SvgText x="18" y="22" textAnchor="middle" fill="#38BDF8" fontSize="10.5" fontWeight="800">
              by.U
            </SvgText>
          </>
        ) : kind === "smartfren" ? (
          <>
            <Circle cx="18" cy="18" r="14.5" fill="#E11D48" />
            <SvgText x="18" y="22.5" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="900">
              SF
            </SvgText>
          </>
        ) : kind === "pln" ? (
          <>
            <Rect x="3" y="3" width="30" height="30" rx="7" fill="#FACC15" />
            <Path d="M20 7L12 19.5H18L16 29L25 16H19L20 7Z" fill="#DC2626" />
            <Path
              d="M8 29.5C11 28 14 31 17 29.5C20 28 23 31 28 29.5"
              stroke="#0284C7"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </>
        ) : kind === "dana" ? (
          <>
            <Circle cx="18" cy="18" r="14.5" fill="#0EA5E9" />
            <Path
              d="M9 17.5C12.5 14 15.5 14 18 17C20.5 20 23.5 20 27 16.5V21C23.5 24.5 20.5 24.5 18 21.5C15.5 18.5 12.5 18.5 9 22V17.5Z"
              fill="#FFFFFF"
            />
          </>
        ) : kind === "ovo" ? (
          <>
            <Circle cx="18" cy="18" r="14.5" fill="#4C1D95" />
            <SvgText x="18" y="22" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="800">
              OVO
            </SvgText>
          </>
        ) : kind === "gopay" ? (
          <>
            <Circle cx="18" cy="18" r="14.5" fill="#00AED6" />
            <Rect x="10" y="12.5" width="16" height="11" rx="3" fill="#FFFFFF" />
            <Circle cx="22" cy="18" r="1.8" fill="#00AED6" />
          </>
        ) : kind === "shopee" ? (
          <>
            <Circle cx="18" cy="18" r="14.5" fill="#EE4D2D" />
            <SvgText x="18" y="23" textAnchor="middle" fill="#FFFFFF" fontSize="15" fontWeight="900">
              S
            </SvgText>
          </>
        ) : kind === "linkaja" ? (
          <>
            <Circle cx="18" cy="18" r="14.5" fill="#E11D2E" />
            <SvgText x="18" y="22" textAnchor="middle" fill="#FFFFFF" fontSize="11.5" fontWeight="900">
              LA
            </SvgText>
          </>
        ) : (
          <>
            <Circle cx="18" cy="18" r="14.5" fill="#0F766E" />
            <SvgText x="18" y="22.5" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="800">
              {initials || "PP"}
            </SvgText>
          </>
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  badgeBase: {
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.08)",
  },
  iconRibbonWrap: {
    position: "absolute",
    bottom: -4,
    left: -3,
    right: -3,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingLeft: 5,
    paddingRight: 3,
  },
  iconRibbonText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 8.5,
    letterSpacing: 0.4,
    color: "#FFFFFF",
    textTransform: "uppercase",
    includeFontPadding: false,
  },
  foldedRibbonAnchor: {
    position: "absolute",
    top: 0,
    left: 0,
    zIndex: 4,
  },
  foldedRibbonPill: {
    borderTopLeftRadius: 9,
    borderTopRightRadius: 9,
    borderBottomRightRadius: 9,
    borderBottomLeftRadius: 2,
    paddingHorizontal: 9,
    paddingVertical: 2.5,
  },
  foldedRibbonText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
    lineHeight: 14,
    color: "#FFFFFF",
    includeFontPadding: false,
  },
  foldedTail: {
    marginTop: -0.5,
  },
});
