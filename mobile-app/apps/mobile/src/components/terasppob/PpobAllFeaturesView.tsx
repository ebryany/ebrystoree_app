import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowLeft, ChevronRight, ChevronUp, Search, X } from "lucide-react-native";
import type { PpobGroupKey } from "@ebrystore/shared";
import { FONTS } from "../../theme/tokens";
import { PpobFeatureIcon, PpobIconRibbon, type PpobIconKey } from "./PpobIcons";
import { usePpobTheme } from "./ppobTheme";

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

/** Layar "Semua fitur" TerasPPOB dengan tema monokrom Teras Sosial (Light & Dark). */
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
  const { palette, shadows } = usePpobTheme();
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
        <View
          style={[
            styles.tileBox,
            shadows.tile,
            {
              backgroundColor: palette.card,
              borderColor: palette.line,
              borderTopColor: palette.rimTop,
            },
            disabled && styles.disabled,
          ]}
        >
          <PpobFeatureIcon kind={item.icon} size={36} />
          {hasDeal ? <PpobIconRibbon label="HEMAT" /> : null}
        </View>
        <Text
          numberOfLines={2}
          style={[styles.tileLabel, { color: disabled ? palette.muted : palette.text }]}
        >
          {item.label}
        </Text>
      </Pressable>
    );
  };

  return (
    <ScrollView
      style={[styles.scroll, { backgroundColor: palette.bg }]}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: 14,
          paddingBottom: Math.max(insets.bottom, 16) + 104,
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
          style={({ pressed }) => [
            styles.backBtn,
            {
              backgroundColor: palette.panel,
              borderColor: palette.line,
            },
            pressed && styles.pressed,
          ]}
        >
          <ArrowLeft size={20} color={palette.text} strokeWidth={2.2} />
        </Pressable>
        <Text style={[styles.title, { color: palette.text }]}>Semua fitur</Text>
      </View>

      <View
        style={[
          styles.searchBox,
          {
            backgroundColor: palette.panel,
            borderColor: palette.line,
          },
        ]}
      >
        <Search size={17} color={palette.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Cari layanan PPOB..."
          placeholderTextColor={palette.muted}
          returnKeyType="search"
          style={[styles.searchInput, { color: palette.text }]}
        />
        {query.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Hapus pencarian"
            onPress={() => setQuery("")}
            hitSlop={8}
          >
            <X size={16} color={palette.muted} />
          </Pressable>
        ) : null}
      </View>

      {!query.trim() ? (
        <View
          style={[
            styles.panel,
            shadows.panel,
            {
              backgroundColor: palette.panel,
              borderColor: palette.line,
              borderTopColor: palette.rimTop,
            },
          ]}
        >
          <Pressable onPress={() => setRecOpen((v) => !v)} style={styles.recHeader}>
            <View style={[styles.recChevron, { backgroundColor: palette.card }]}>
              <ChevronUp
                size={16}
                color={palette.muted}
                style={{ transform: [{ rotate: recOpen ? "0deg" : "180deg" }] }}
              />
            </View>
            <Text style={[styles.panelTitle, { color: palette.text }]}>Rekomendasi buatmu</Text>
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
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setTab(pill.key)}
              style={({ pressed }) => [
                styles.pill,
                {
                  backgroundColor: active ? palette.primary : palette.panel,
                  borderColor: active ? palette.primary : palette.line,
                },
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  { color: active ? palette.primaryFg : palette.muted },
                ]}
              >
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
            <View
              key={sec.key}
              style={[
                styles.panel,
                shadows.panel,
                {
                  backgroundColor: palette.panel,
                  borderColor: palette.line,
                  borderTopColor: palette.rimTop,
                },
              ]}
            >
              <View style={styles.secHeader}>
                <Text style={[styles.panelTitle, { color: palette.text }]}>{sec.title}</Text>
                <ChevronRight size={17} color={palette.muted} />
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
  },
  content: {
    paddingHorizontal: 14,
    gap: 14,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: FONTS.displayBold,
    fontSize: 20,
    letterSpacing: -0.35,
  },
  searchBox: {
    height: 46,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
    paddingVertical: 0,
  },
  panel: {
    borderRadius: 22,
    borderWidth: 1,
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
    borderWidth: 1,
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
  },
  pillRow: {
    gap: 8,
    paddingVertical: 2,
  },
  pill: {
    minHeight: 38,
    borderRadius: 999,
    paddingHorizontal: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  pillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  sections: {
    gap: 14,
  },
});
