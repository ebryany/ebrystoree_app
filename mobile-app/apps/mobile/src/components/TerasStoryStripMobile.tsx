import React, { useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import { Plus, ShoppingBag } from "lucide-react-native";
import {
  getStoryCanvasPreset,
  type StoryFeedResponseDTO,
  type StoryGroupDTO,
  type TerasNoteDTO,
} from "@ebrystore/shared";

import { apiRequest } from "../services/api";
import { hapticTick } from "../services/haptics";
import { useSessionStore } from "../store/sessionStore";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS } from "../theme/tokens";
import { useWebHorizontalDrag } from "./SwipePager";
import { TerasStoryRingSvg } from "./TerasStoryRingSvg";
import { TerasStoryViewerModal } from "./TerasStoryViewerModal";

/**
 * Kartu Story Vertikal ala Facebook (`#22` / `#44` / `#46`):
 * - Kartu 1 (`Buat cerita`): 66% foto profil di atas + 34% panel putih bawah dengan tombol `+` Ink-Teal tumpang-tindih.
 * - Kartu 2..N (Story Kreator): Kartu vertikal penuh `106×182px` menampilkan pratinjau media / kanvas teks Story,
 *   avatar bulat ber-cincin segmen Ink-Teal di pojok kiri atas, dan nama kreator di kiri bawah.
 * - Catatan 24 Jam kreator aktif ditampilkan sebagai kartu kutipan vertikal bersih bila belum punya Story.
 * - Mendukung geser horizontal 120fps (touch + mouse drag web independen dari SwipePager utama).
 */
export const TerasStoryStripMobile = React.memo(function TerasStoryStripMobile({
  communityNotes = [],
  myNote = null,
  onOpenMyNote,
  onOpenCommunityNote,
}: {
  communityNotes?: TerasNoteDTO[];
  myNote?: TerasNoteDTO | null;
  onOpenMyNote?: () => void;
  onOpenCommunityNote?: (note: TerasNoteDTO) => void;
}) {
  const { colors, isDark } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const railRef = useRef<ScrollView>(null);

  useWebHorizontalDrag(railRef, { stopOuterPager: true });

  const storiesQ = useQuery({
    queryKey: ["teras-stories", userId],
    queryFn: async () =>
      (await apiRequest<StoryFeedResponseDTO>("/v1/stories", { auth: Boolean(userId) })).data,
    staleTime: 30_000,
  });

  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set());

  const { myGroup, otherGroups, allGroups, noteCards } = useMemo(() => {
    const patch = (g: StoryGroupDTO | null): StoryGroupDTO | null => {
      if (!g) return null;
      const stories = g.stories.map((s) => (seenIds.has(s.id) ? { ...s, viewerSeen: true } : s));
      return { ...g, stories, unseenCount: stories.filter((s) => !s.viewerSeen).length };
    };
    const mine = patch(storiesQ.data?.myGroup ?? null);
    const others = (storiesQ.data?.groups ?? []).map((g) => patch(g)!).filter(Boolean);
    const storyAuthorIds = new Set(others.map((g) => g.author.id));
    if (mine) storyAuthorIds.add(mine.author.id);
    const notesFiltered = communityNotes.filter((n) => !storyAuthorIds.has(n.userId)).slice(0, 8);
    return {
      myGroup: mine,
      otherGroups: others,
      allGroups: [...(mine ? [mine] : []), ...others],
      noteCards: notesFiltered,
    };
  }, [storiesQ.data, seenIds, communityNotes]);

  const myName = bootstrap?.user.fullName || "Anda";
  const myAvatar = bootstrap?.user.avatarUrl ?? null;

  function openComposer() {
    hapticTick();
    if (!userId) {
      router.push("/(auth)/login");
      return;
    }
    router.push("/modals/compose-thread?mode=story" as never);
  }

  function openGroup(authorId: string) {
    const idx = allGroups.findIndex((g) => g.author.id === authorId);
    if (idx < 0) return;
    hapticTick();
    setViewerIndex(idx);
    setViewerOpen(true);
  }

  const cardBorder = isDark ? "rgba(255,255,255,0.12)" : "#E2E6EC";
  const createTopBg = isDark ? "#23252C" : "#DDE2E8";

  return (
    <>
      <View style={[styles.section, { backgroundColor: colors.terasCanvas }]}>
        <ScrollView
          ref={railRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.rail}
        >
          {/* Kartu 1: Buat cerita (persis Facebook `#22` / `#44`) */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Buat cerita baru"
            onPress={openComposer}
            style={({ pressed }) => [
              styles.createCard,
              {
                backgroundColor: colors.card,
                borderColor: cardBorder,
                transform: [{ scale: pressed ? 0.97 : 1 }],
              },
            ]}
          >
            <View style={[styles.createMedia, { backgroundColor: createTopBg }]}>
              {myAvatar ? (
                <Image
                  source={{ uri: myAvatar }}
                  style={styles.fillImg}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : (
                <View style={styles.createAvatarFallback}>
                  <Text style={[styles.createInit, { color: colors.foreground }]}>
                    {myName.slice(0, 1).toUpperCase()}
                  </Text>
                </View>
              )}
            </View>

            <View style={[styles.createFoot, { backgroundColor: colors.card }]}>
              <View
                style={[
                  styles.createPlusOrb,
                  { backgroundColor: colors.brandInk, borderColor: colors.card },
                ]}
              >
                <Plus size={18} color="#FFFFFF" strokeWidth={2.8} />
              </View>
              <Text style={[styles.createLabel, { color: colors.foreground }]} numberOfLines={2}>
                Buat cerita
              </Text>
            </View>
          </Pressable>

          {/* Kartu Story Saya bila sudah punya Story aktif */}
          {myGroup ? (
            <StoryPreviewCard
              group={myGroup}
              cardBorder={cardBorder}
              onPress={() => openGroup(myGroup.author.id)}
              labelOverride="Cerita Anda"
            />
          ) : null}

          {/* Kartu Story Kreator & Toko */}
          {otherGroups.map((g) => (
            <StoryPreviewCard
              key={g.author.id}
              group={g}
              cardBorder={cardBorder}
              onPress={() => openGroup(g.author.id)}
            />
          ))}

          {/* Kartu Catatan 24 Jam kreator nyata bila belum punya Story */}
          {noteCards.map((n) => (
            <Pressable
              key={n.id}
              accessibilityRole="button"
              accessibilityLabel={`Catatan dari ${n.authorName}`}
              onPress={() => {
                hapticTick();
                onOpenCommunityNote?.(n);
              }}
              style={({ pressed }) => [
                styles.storyCard,
                {
                  backgroundColor: isDark ? "#172426" : "#ECF6F5",
                  borderColor: cardBorder,
                  transform: [{ scale: pressed ? 0.97 : 1 }],
                },
              ]}
            >
              <View style={styles.cardTopAvatarWrap}>
                <View
                  style={[
                    styles.noteAvatarCircle,
                    { borderColor: colors.brandInk, backgroundColor: colors.card },
                  ]}
                >
                  {n.authorAvatarUrl ? (
                    <Image
                      source={{ uri: n.authorAvatarUrl }}
                      style={styles.fillImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <Text style={[styles.miniInit, { color: colors.foreground }]}>
                      {(n.authorName[0] ?? "T").toUpperCase()}
                    </Text>
                  )}
                </View>
              </View>

              <View style={styles.noteCenterBody}>
                <Text
                  style={[
                    styles.noteQuoteText,
                    { color: isDark ? "#E6F4F1" : "#0F2927" },
                  ]}
                  numberOfLines={4}
                >
                  “{n.body}”
                </Text>
              </View>

              <View style={styles.noteBottomName}>
                <Text
                  style={[
                    styles.noteAuthorLabel,
                    { color: isDark ? "#A8D5CE" : "#0B5D55" },
                  ]}
                  numberOfLines={1}
                >
                  {n.authorName.split(" ")[0] || n.authorHandle}
                </Text>
              </View>
            </Pressable>
          ))}

          {/* Catatan Anda (jika ada & user sudah login) */}
          {myNote && onOpenMyNote ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Catatan 24 jam Anda"
              onPress={() => {
                hapticTick();
                onOpenMyNote();
              }}
              style={({ pressed }) => [
                styles.storyCard,
                {
                  backgroundColor: isDark ? "#1C1E24" : "#F3F5F8",
                  borderColor: cardBorder,
                  transform: [{ scale: pressed ? 0.97 : 1 }],
                },
              ]}
            >
              <View style={styles.cardTopAvatarWrap}>
                <View
                  style={[
                    styles.noteAvatarCircle,
                    { borderColor: colors.borderStrong, backgroundColor: colors.card },
                  ]}
                >
                  {myAvatar ? (
                    <Image source={{ uri: myAvatar }} style={styles.fillImg} contentFit="cover" />
                  ) : (
                    <Text style={[styles.miniInit, { color: colors.foreground }]}>
                      {myName.slice(0, 1).toUpperCase()}
                    </Text>
                  )}
                </View>
              </View>
              <View style={styles.noteCenterBody}>
                <Text style={[styles.noteQuoteText, { color: colors.foreground }]} numberOfLines={4}>
                  “{myNote.body}”
                </Text>
              </View>
              <View style={styles.noteBottomName}>
                <Text style={[styles.noteAuthorLabel, { color: colors.mutedForeground }]} numberOfLines={1}>
                  Catatan Anda
                </Text>
              </View>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>

      <TerasStoryViewerModal
        visible={viewerOpen}
        groups={allGroups}
        initialGroupIndex={viewerIndex}
        isAuthenticated={Boolean(userId)}
        onClose={() => setViewerOpen(false)}
        onOpenComposer={openComposer}
        onStorySeen={(sid) => {
          setSeenIds((prev) => {
            if (prev.has(sid)) return prev;
            const next = new Set(prev);
            next.add(sid);
            return next;
          });
        }}
      />
    </>
  );
});

function StoryPreviewCard({
  group,
  cardBorder,
  onPress,
  labelOverride,
}: {
  group: StoryGroupDTO;
  cardBorder: string;
  onPress: () => void;
  labelOverride?: string;
}) {
  const { colors } = useTheme();
  const latest = group.stories[group.stories.length - 1] ?? group.stories[0];
  const coverUrl = latest?.posterUrl ?? latest?.mediaUrl ?? group.author.avatarUrl ?? null;
  const preset = latest ? getStoryCanvasPreset(latest.textStyle?.preset) : null;
  const isTextStory = latest?.storyType === "text" && !latest.mediaUrl;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Tonton cerita ${group.author.displayName}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.storyCard,
        {
          backgroundColor: isTextStory && preset ? preset.bgHex : "#14171C",
          borderColor: cardBorder,
          opacity: group.isMuted ? 0.55 : 1,
          transform: [{ scale: pressed ? 0.97 : 1 }],
        },
      ]}
    >
      {isTextStory && preset ? (
        <View style={styles.textStoryCover}>
          <Text
            style={[styles.textStoryPreview, { color: preset.textHex }]}
            numberOfLines={4}
          >
            {latest?.caption}
          </Text>
        </View>
      ) : coverUrl ? (
        <Image
          source={{ uri: coverUrl }}
          style={styles.fillImg}
          contentFit="cover"
          cachePolicy="memory-disk"
          recyclingKey={`st-card-${group.author.id}`}
        />
      ) : null}

      {/* Scrim bawah tipis agar nama terbaca kontras AA */}
      <View style={styles.bottomScrim} pointerEvents="none" />

      {/* Avatar bulat ber-cincin segmen di pojok kiri atas (persis Facebook `#22`) */}
      <View style={styles.cardTopAvatarWrap} pointerEvents="none">
        <TerasStoryRingSvg
          segments={group.totalCount}
          unseenCount={group.unseenCount}
          promo={group.hasPromoHighlight}
          size={38}
          strokeWidth={2.3}
        >
          <View style={[styles.innerTopAvatar, { backgroundColor: colors.card }]}>
            {group.author.avatarUrl ? (
              <Image
                source={{ uri: group.author.avatarUrl }}
                style={styles.fillImg}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            ) : (
              <Text style={[styles.miniInit, { color: colors.foreground }]}>
                {(group.author.displayName[0] ?? "T").toUpperCase()}
              </Text>
            )}
          </View>
        </TerasStoryRingSvg>
      </View>

      {group.hasPromoHighlight ? (
        <View style={styles.promoCorner} pointerEvents="none">
          <ShoppingBag size={11} color="#111418" strokeWidth={2.5} />
        </View>
      ) : null}

      <View style={styles.cardBottomLabelWrap} pointerEvents="none">
        <Text style={styles.cardBottomLabel} numberOfLines={2}>
          {labelOverride ?? group.author.displayName}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingVertical: 12,
  },
  rail: {
    paddingHorizontal: 12,
    gap: 8,
  },
  createCard: {
    width: 106,
    height: 184,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  createMedia: {
    height: 120,
    width: "100%",
    overflow: "hidden",
  },
  createAvatarFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  createInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 30,
  },
  createFoot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 10,
    paddingHorizontal: 6,
    position: "relative",
  },
  createPlusOrb: {
    position: "absolute",
    top: -17,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  createLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    textAlign: "center",
  },
  storyCard: {
    width: 106,
    height: 184,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    position: "relative",
  },
  fillImg: {
    width: "100%",
    height: "100%",
  },
  cardTopAvatarWrap: {
    position: "absolute",
    top: 8,
    left: 8,
    zIndex: 3,
  },
  innerTopAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  noteAvatarCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  miniInit: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  promoCorner: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#F5C451",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 3,
  },
  bottomScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 64,
    backgroundColor: "rgba(10, 12, 16, 0.42)",
  },
  cardBottomLabelWrap: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 8,
    zIndex: 3,
  },
  cardBottomLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    lineHeight: 15,
    color: "#FFFFFF",
  },
  textStoryCover: {
    flex: 1,
    paddingHorizontal: 10,
    paddingTop: 52,
    paddingBottom: 38,
    justifyContent: "center",
    alignItems: "center",
  },
  textStoryPreview: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
    lineHeight: 16.5,
    textAlign: "center",
  },
  noteCenterBody: {
    flex: 1,
    paddingHorizontal: 10,
    paddingTop: 48,
    paddingBottom: 28,
    justifyContent: "center",
  },
  noteQuoteText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
    lineHeight: 16,
  },
  noteBottomName: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 8,
  },
  noteAuthorLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
});
