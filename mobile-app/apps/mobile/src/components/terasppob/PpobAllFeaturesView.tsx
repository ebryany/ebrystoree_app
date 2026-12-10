import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowLeft, ChevronRight, ChevronUp, Search } from "lucide-react-native";
import type { PpobGroupKey } from "@ebrystore/shared";
import { FONTS } from "../../theme/tokens";
import { PpobFeatureIcon, PpobIconRibbon, type PpobIconKey } from "./PpobIcons";
import { GOPAY, GOPAY_SHADOWS } from "./ppobTheme";

interface FeatureItem {
  id: string;
  label: string;
  icon: PpobIconKey;
  section: "prabayar" | "tagihan" | "hiburan";
  group?: PpobGroupKey;
  action?: "topup" | "riwayat" | "toko";
}

const ALL_FEATURES: FeatureItem[] = [
  { id: "pulsa", label: "Pulsa", icon: "pulsa", section: "prabayar", group: "pulsa" },
  { id: "data", label: "Paket Data", icon: "data", section: "prabayar", group: "data" },
  { id: "pln", label: "Token PLN", icon: "pln", section: "tagihan", group: "pln" },
  { id: "ewallet", label: "E-Wallet", icon: "ewallet", section: "tagihan", group: "ewallet" },
  { id: "topup", label: "Isi Saldo", icon: "topup", section: "tagihan", action: "topup" },
  { id: "riwayat", label: "Riwayat", icon: "riwayat", section: "tagihan", action: "riwayat" },
  { id: "games", label: "Top up Game", icon: "games", section: "hiburan", group: "games" },
  { id: "voucher", label: "Voucher", icon: "lainnya", section: "hiburan", group: "lainnya" },
  { id: "toko", label: "Ke Toko", icon: "toko", section: "hiburan", action: "toko" },
];

type FilterTab = "all" | "prabayar" | "tagihan" | "hiburan";

interface PpobAllFeaturesViewProps {
  loading: boolean;
  groupCounts: Record<PpobGroupKey, number>;
  groupDeals: Record<PpobGroupKey, boolean>;
  onBack: () => void;
  onOpenGroup: (group: PpobGroupKey) => void;
  onOpenTopup: () => void;
  onGoHistory: () => void;
  onGoStore: () => void;
}

/** Layar "Semua fitur" persis GoPay Screenshot 10. */
export function PpobAllFeaturesView({
  loading,
  groupCounts,
  groupDeals,
  onBack,
  onOpenGroup,
  onOpenTopup,
  onGoHistory,
  onGoStore,
}: PpobAllFeaturesViewProps) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<FilterTab>("all");
  const [recOpen, setRecOpen] = useState(true);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALL_FEATURES.filter((item) => {
      if (tab !== "all" && item.section !== tab) return false;
      if (!q) return true;
      return item.label.toLowerCase().includes(q);
    });
  }, [query, tab]);

  const sections: Array<{ key: "prabayar" | "tagihan" | "hiburan"; title: string }> = [
    { key: "prabayar", title: "Pulsa & Paket Data" },
    { key: "tagihan", title: "Pembayaran & Saldo" },
    { key: "hiburan", title: "Games & Hiburan" },
  ];

  const renderTile = (item: FeatureItem) => {
    const disabled = Boolean(item.group && !loading && groupCounts[item.group] === 0);
    const hasDeal = Boolean(item.group && !disabled && groupDeals[item.group]);
    const handlePress = () => {
      if (item.group) onOpenGroup(item.group);
      else if (item.action === "topup") onOpenTopup();
      else if (item.action === "riwayat") onGoHistory();
      else if (item.action === "toko") onGoStore();
    };

    return (
      <Pressable
        key={item.id}
        disabled={disabled}
        onPress={handlePress}
        style={({ pressed }) => [styles.tileCell, pressed && !disabled && styles.pressed]}
      >
        <View style={[styles.tileBox, GOPAY_SHADOWS.tile, disabled && styles.disabled]}>
          <PpobFeatureIcon kind={item.icon} size={36} />
          {hasDeal ? <PpobIconRibbon label="HEMAT" /> : null}
        </View>
        <Text numberOfLines={2} style={[styles.tileLabel, disabled && styles.tileLabelMuted]}>
          {item.label}
        </Text>
      </Pressable>
    );
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: Math.max(insets.top, 14) + 6,
          paddingBottom: Math.max(insets.bottom, 16) + 92,
        },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kembali ke Beranda TerasPPOB"
          onPress={onBack}
          hitSlop={8}
          style={styles.backBtn}
        >
          <ArrowLeft size={22} color={GOPAY.text} strokeWidth={2.2} />
        </Pressable>
        <Text style={styles.title}>Semua fitur</Text>
      </View>

      <View style={styles.searchBox}>
        <Search size={17} color={GOPAY.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Cari pembayaran"
          placeholderTextColor={GOPAY.muted}
          returnKeyType="search"
          style={styles.searchInput}
        />
      </View>

      {!query.trim() ? (
        <View style={[styles.panel, GOPAY_SHADOWS.panel]}>
          <Pressable
            onPress={() => setRecOpen((v) => !v)}
            style={styles.recHeader}
          >
            <View style={styles.recChevron}>
              <ChevronUp
                size={16}
                color={GOPAY.muted}
                style={{ transform: [{ rotate: recOpen ? "0deg" : "180deg" }] }}
              />
            </View>
            <Text style={styles.panelTitle}>Rekomendasi buatmu</Text>
          </Pressable>
          {recOpen ? (
            <View style={styles.grid4}>{ALL_FEATURES.slice(0, 4).map(renderTile)}</View>
          ) : null}
        </View>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.pillRow}
      >
        {(
          [
            { key: "all", label: "Semua" },
            { key: "prabayar", label: "Pulsa & Data" },
            { key: "tagihan", label: "Pembayaran" },
            { key: "hiburan", label: "Games & Hiburan" },
          ] as Array<{ key: FilterTab; label: string }>
        ).map((pill) => {
          const active = tab === pill.key;
          return (
            <Pressable
              key={pill.key}
              onPress={() => setTab(pill.key)}
              style={[styles.pill, active && styles.pillActive]}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>
                {pill.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.sections}>
        {sections.map((sec) => {
          const list = filtered.filter((f) => f.section === sec.key);
          if (list.length === 0) return null;
          return (
            <View key={sec.key} style={[styles.panel, GOPAY_SHADOWS.panel]}>
              <View style={styles.secHeader}>
                <Text style={styles.panelTitle}>{sec.title}</Text>
                <ChevronRight size={17} color={GOPAY.muted} />
              </View>
              <View style={styles.grid4}>{list.map(renderTile)}</View>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: GOPAY.bg,
  },
  content: {
    paddingHorizontal: 14,
    gap: 14,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  backBtn: {
    width: 42,
    height: 42,
    marginLeft: -8,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: FONTS.displayBold,
    fontSize: 20,
    color: GOPAY.text,
    letterSpacing: -0.3,
  },
  searchBox: {
    height: 46,
    borderRadius: 999,
    backgroundColor: GOPAY.field,
    borderWidth: 1,
    borderColor: GOPAY.lineStrong,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
    color: GOPAY.text,
    paddingVertical: 0,
  },
  panel: {
    borderRadius: 22,
    backgroundColor: GOPAY.panel,
    borderWidth: 1,
    borderColor: GOPAY.line,
    borderTopColor: GOPAY.rimTop,
    padding: 14,
  },
  recHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 14,
  },
  recChevron: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: GOPAY.card,
    alignItems: "center",
    justifyContent: "center",
  },
  secHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  panelTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
    color: GOPAY.text,
  },
  grid4: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 16,
  },
  tileCell: {
    width: "25%",
    alignItems: "center",
    paddingHorizontal: 3,
  },
  pressed: {
    transform: [{ scale: 0.95 }],
    opacity: 0.85,
  },
  tileBox: {
    position: "relative",
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: GOPAY.card,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    borderTopColor: "rgba(255,255,255,0.1)",
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: {
    opacity: 0.44,
  },
  tileLabel: {
    marginTop: 8,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    lineHeight: 14.5,
    textAlign: "center",
    color: GOPAY.text,
  },
  tileLabelMuted: {
    color: GOPAY.muted,
  },
  pillRow: {
    gap: 8,
    paddingVertical: 2,
  },
  pill: {
    minHeight: 38,
    borderRadius: 999,
    paddingHorizontal: 16,
    backgroundColor: GOPAY.panel,
    borderWidth: 1,
    borderColor: GOPAY.line,
    alignItems: "center",
    justifyContent: "center",
  },
  pillActive: {
    backgroundColor: GOPAY.avatarBg,
    borderColor: "rgba(56,189,248,0.3)",
  },
  pillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    color: GOPAY.muted,
  },
  pillTextActive: {
    color: "#FFFFFF",
  },
  sections: {
    gap: 14,
  },
});
