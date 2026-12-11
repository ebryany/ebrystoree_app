import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Search, Store, Users, X } from "lucide-react-native";
import { toSafeUiErrorMessage, type SuggestedCreatorDTO } from "@ebrystore/shared";

import { apiRequest } from "../services/api";
import { hapticLight, hapticTick } from "../services/haptics";
import { useSessionStore } from "../store/sessionStore";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { useWebHorizontalDrag } from "./SwipePager";
import { EmptyState, ErrorState, NotificationListSkeleton } from "./States";
import { completeActionPill, failActionPill, startActionPill } from "./FeedbackHost";

type CreatorSegment = "suggested" | "following" | "stores";

const SEGMENTS: Array<{ id: CreatorSegment; label: string }> = [
  { id: "suggested", label: "Saran" },
  { id: "following", label: "Mengikuti" },
  { id: "stores", label: "Kreator Toko" },
];

/**
 * Tab 2 (`Kreator`) bergaya layar "Teman" Facebook (`#29` / `#54`):
 * - Header `"Kreator"` + tombol cari bulat, pil segmen `Saran · Mengikuti · Kreator Toko`
 * - Baris kreator avatar besar 68px + nama terverifikasi + info toko + 2 tombol sejajar:
 *   `Ikuti` (Ink-Teal solid `#0E7C71`) dan `Sembunyikan` / `Lihat Profil` (abu lembut `#E4E6EB`).
 */
export const CreatorsTabPane = React.memo(function CreatorsTabPane({
  isActive,
}: {
  isActive: boolean;
}) {
  const { colors, isDark } = useTheme();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const pillScrollRef = useRef<ScrollView>(null);

  useWebHorizontalDrag(pillScrollRef, { stopOuterPager: true });

  const [segment, setSegment] = useState<CreatorSegment>("suggested");
  const [searchOpen, setSearchOpen] = useState(false);
  const [queryText, setQueryText] = useState("");
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());
  const [pendingId, setPendingId] = useState<string | null>(null);

  const creatorsQ = useQuery({
    queryKey: ["teras-creators-tab", userId],
    queryFn: async () =>
      (await apiRequest<SuggestedCreatorDTO[]>("/v1/teras/creators", { auth: Boolean(userId) }))
        .data,
    enabled: isActive || true,
    staleTime: 45_000,
  });

  const followMut = useMutation({
    mutationFn: async (targetId: string) => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      setPendingId(targetId);
      const pillId = startActionPill("Memperbarui ikuti...");
      try {
        const res = await apiRequest<{ following: boolean }>(
          `/v1/teras/users/${targetId}/follow`,
          { method: "POST" },
        );
        return { targetId, following: res.data.following, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      } finally {
        setPendingId(null);
      }
    },
    onSuccess: (res) => {
      if (!res) return;
      completeActionPill(
        res.pillId,
        res.following ? "Sekarang mengikuti" : "Berhenti mengikuti",
      );
      queryClient.setQueryData<SuggestedCreatorDTO[]>(["teras-creators-tab", userId], (prev) =>
        Array.isArray(prev)
          ? prev.map((c) => (c.id === res.targetId ? { ...c, followedByMe: res.following } : c))
          : prev,
      );
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
      void queryClient.invalidateQueries({ queryKey: ["explore-creators"] });
    },
  });

  const items = useMemo(() => {
    const all = creatorsQ.data ?? [];
    const q = queryText.trim().toLowerCase();
    return all.filter((c) => {
      if (segment === "suggested" && hiddenIds.has(c.id)) return false;
      if (segment === "following" && !c.followedByMe) return false;
      if (segment === "stores" && !c.storeSlug) return false;
      if (!q) return true;
      return (
        c.displayName.toLowerCase().includes(q) ||
        c.handle.toLowerCase().includes(q) ||
        (c.storeName ?? "").toLowerCase().includes(q)
      );
    });
  }, [creatorsQ.data, hiddenIds, queryText, segment]);

  const followingCount = useMemo(
    () => (creatorsQ.data ?? []).filter((c) => c.followedByMe).length,
    [creatorsQ.data],
  );

  const secondaryBtnBg = isDark ? "#26282E" : "#E4E6EB";
  const pillIdleBg = isDark ? "#23252A" : "#E4E6EB";
  const circleBg = isDark ? "#23252A" : "#F0F2F5";
  const bandBg = isDark ? "#000000" : "#F0F2F5";

  const handleOpenProfile = useCallback((c: SuggestedCreatorDTO) => {
    hapticTick();
    router.push(`/user/${encodeURIComponent(c.handle || c.id)}` as never);
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: SuggestedCreatorDTO }) => {
      const busy = pendingId === item.id;
      const followed = item.followedByMe;
      return (
        <View style={[styles.row, { backgroundColor: colors.terasCanvas }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Lihat profil ${item.displayName}`}
            onPress={() => handleOpenProfile(item)}
            style={[
              styles.avatarWrap,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {item.avatarUrl ? (
              <Image
                source={{ uri: item.avatarUrl }}
                style={styles.fillImg}
                contentFit="cover"
                cachePolicy="memory-disk"
                recyclingKey={`cr-${item.id}`}
              />
            ) : (
              <Text style={[styles.avatarInit, { color: colors.foreground }]}>
                {(item.displayName.trim()[0] ?? "T").toUpperCase()}
              </Text>
            )}
          </Pressable>

          <View style={styles.rowRight}>
            <Pressable onPress={() => handleOpenProfile(item)} style={styles.metaBlock}>
              <View style={styles.nameLine}>
                <Text style={[styles.nameText, { color: colors.foreground }]} numberOfLines={1}>
                  {item.displayName}
                </Text>
                {item.isVerified ? <BadgeCheck size={15} color={colors.foreground} /> : null}
              </View>
              <Text style={[styles.subText, { color: colors.mutedForeground }]} numberOfLines={1}>
                @{item.handle}
                {item.storeName ? ` · ${item.storeName}` : ""}
              </Text>
            </Pressable>

            <View style={styles.btnRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={followed ? `Berhenti ikuti ${item.displayName}` : `Ikuti ${item.displayName}`}
                disabled={busy}
                onPress={() => {
                  hapticLight();
                  followMut.mutate(item.id);
                }}
                style={({ pressed }) => [
                  styles.actionBtn,
                  {
                    backgroundColor: followed ? secondaryBtnBg : colors.primary,
                    opacity: pressed || busy ? 0.78 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.actionBtnText,
                    { color: followed ? colors.foreground : colors.primaryForeground },
                  ]}
                  numberOfLines={1}
                >
                  {followed ? "Mengikuti" : "Ikuti"}
                </Text>
              </Pressable>

              {segment === "suggested" && !followed ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Sembunyikan ${item.displayName}`}
                  onPress={() => {
                    hapticTick();
                    setHiddenIds((prev) => {
                      const next = new Set(prev);
                      next.add(item.id);
                      return next;
                    });
                  }}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    { backgroundColor: secondaryBtnBg, opacity: pressed ? 0.76 : 1 },
                  ]}
                >
                  <Text style={[styles.actionBtnText, { color: colors.foreground }]} numberOfLines={1}>
                    Hapus
                  </Text>
                </Pressable>
              ) : item.storeSlug ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Kunjungi toko ${item.storeName ?? item.displayName}`}
                  onPress={() => {
                    hapticTick();
                    router.push(`/store/${item.storeSlug}` as never);
                  }}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    { backgroundColor: secondaryBtnBg, opacity: pressed ? 0.76 : 1 },
                  ]}
                >
                  <Store size={14} color={colors.foreground} />
                  <Text style={[styles.actionBtnText, { color: colors.foreground }]} numberOfLines={1}>
                    Toko
                  </Text>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Buka profil ${item.displayName}`}
                  onPress={() => handleOpenProfile(item)}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    { backgroundColor: secondaryBtnBg, opacity: pressed ? 0.76 : 1 },
                  ]}
                >
                  <Text style={[styles.actionBtnText, { color: colors.foreground }]} numberOfLines={1}>
                    Profil
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        </View>
      );
    },
    [colors, followMut, handleOpenProfile, pendingId, secondaryBtnBg, segment],
  );

  const sectionTitle =
    segment === "following"
      ? `Kreator yang Anda ikuti (${followingCount})`
      : segment === "stores"
        ? "Kreator pemilik toko aktif"
        : "Orang yang mungkin Anda kenal";

  return (
    <View style={[styles.root, { backgroundColor: colors.terasCanvas }]}>
      <FlashList
        data={items}
        estimatedItemSize={96}
        keyExtractor={(it) => it.id}
        renderItem={renderItem}
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={creatorsQ.isRefetching}
            onRefresh={() => void creatorsQ.refetch()}
            tintColor={colors.foreground}
            colors={[colors.foreground]}
          />
        }
        ListHeaderComponent={
          <View>
            {/* Header Kreator ala Facebook `#29` */}
            <View style={styles.headRow}>
              <Text style={[styles.pageTitle, { color: colors.foreground }]}>Kreator</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={searchOpen ? "Tutup pencarian kreator" : "Cari kreator"}
                onPress={() => {
                  hapticTick();
                  setSearchOpen((v) => {
                    if (v) setQueryText("");
                    return !v;
                  });
                }}
                style={({ pressed }) => [
                  styles.searchCircle,
                  { backgroundColor: circleBg, opacity: pressed ? 0.72 : 1 },
                ]}
              >
                {searchOpen ? (
                  <X size={18} color={colors.foreground} />
                ) : (
                  <Search size={18} color={colors.foreground} />
                )}
              </Pressable>
            </View>

            {searchOpen ? (
              <View style={styles.searchWrap}>
                <View
                  style={[
                    styles.searchPill,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Search size={16} color={colors.mutedForeground} />
                  <TextInput
                    value={queryText}
                    onChangeText={setQueryText}
                    placeholder="Cari nama kreator, @handle, atau toko..."
                    placeholderTextColor={colors.mutedForeground}
                    autoFocus
                    style={[styles.searchInput, { color: colors.foreground }]}
                  />
                  {queryText ? (
                    <Pressable hitSlop={8} onPress={() => setQueryText("")}>
                      <X size={15} color={colors.mutedForeground} />
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}

            {/* Pil Segmen Horizontal ala Facebook (`Saran · Mengikuti · Kreator Toko`) */}
            <ScrollView
              ref={pillScrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pillRow}
            >
              {SEGMENTS.map((seg) => {
                const active = segment === seg.id;
                return (
                  <Pressable
                    key={seg.id}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      hapticTick();
                      setSegment(seg.id);
                    }}
                    style={({ pressed }) => [
                      styles.segPill,
                      {
                        backgroundColor: active ? colors.primary : pillIdleBg,
                        borderColor: active ? colors.primary : "transparent",
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.segText,
                        { color: active ? colors.primaryForeground : colors.foreground },
                      ]}
                    >
                      {seg.label}
                    </Text>
                    {seg.id === "following" && followingCount > 0 ? (
                      <Text
                        style={[
                          styles.segCount,
                          TYPOGRAPHY.tabular,
                          { color: active ? colors.primaryForeground : colors.mutedForeground },
                        ]}
                      >
                        {followingCount}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={[styles.sectionBand, { backgroundColor: bandBg }]} />

            <View style={styles.subHeaderRow}>
              <Text style={[styles.subHeaderTitle, { color: colors.foreground }]}>
                {sectionTitle}
              </Text>
              {hiddenIds.size > 0 && segment === "suggested" ? (
                <Pressable onPress={() => setHiddenIds(new Set())} hitSlop={8}>
                  <Text style={[styles.resetLink, { color: colors.foreground }]}>Tampilkan semua</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        }
        ListEmptyComponent={
          creatorsQ.isPending ? (
            <NotificationListSkeleton rows={5} />
          ) : creatorsQ.isError ? (
            <View style={styles.emptyPad}>
              <ErrorState
                title="Daftar kreator belum termuat"
                onRetry={() => void creatorsQ.refetch()}
              />
            </View>
          ) : (
            <View style={styles.emptyPad}>
              <EmptyState
                icon={<Users size={20} color={colors.mutedForeground} />}
                title={
                  segment === "following"
                    ? "Belum mengikuti kreator"
                    : "Belum ada kreator yang cocok"
                }
                description={
                  segment === "following"
                    ? "Ketuk Ikuti pada daftar saran kreator untuk melihat kiriman terbaru mereka."
                    : "Coba ubah kata kunci pencarian atau buka segmen lainnya."
                }
                actionLabel={segment !== "suggested" ? "Lihat Saran" : undefined}
                onAction={segment !== "suggested" ? () => setSegment("suggested") : undefined}
              />
            </View>
          )
        }
      />
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  headRow: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pageTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 22,
    letterSpacing: -0.4,
  },
  searchCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  searchWrap: {
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  searchPill: {
    height: 40,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  pillRow: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 8,
  },
  segPill: {
    height: 36,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  segText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  segCount: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  sectionBand: {
    height: 6,
    width: "100%",
  },
  subHeaderRow: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  subHeaderTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 16.5,
    letterSpacing: -0.2,
  },
  resetLink: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
  },
  avatarWrap: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  fillImg: {
    width: "100%",
    height: "100%",
  },
  avatarInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 22,
  },
  rowRight: {
    flex: 1,
    minWidth: 0,
    gap: 8,
  },
  metaBlock: {
    gap: 2,
  },
  nameLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  nameText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 15.5,
    flexShrink: 1,
  },
  subText: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  btnRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  actionBtn: {
    flex: 1,
    height: 36,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 10,
  },
  actionBtnText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  emptyPad: {
    padding: 24,
  },
});
