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
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import {
  ArrowUpRight,
  BadgeCheck,
  Hash,
  ImagePlus,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react-native";
import {
  formatIDR,
  toSafeUiErrorMessage,
  type ProductCardDTO,
  type SuggestedCreatorDTO,
  type TerasNoteDTO,
  type TerasPostDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import {
  EmptyState,
  ErrorState,
  ReelFullScreenSkeleton,
  ThreadFeedSkeleton,
} from "../../components/States";
import { AppUpdateBanner } from "../../components/AppUpdateBanner";
import { TerasHeaderAndDrawer } from "../../components/TerasHeaderAndDrawer";
import { TerasPostCard } from "../../components/TerasPostCard";
import { FullScreenReelFeed, ReelsViewerModal } from "../../components/ReelPlayer";
import { openQuickCheckout } from "../../components/QuickCheckoutSheet";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  showToast,
  startActionPill,
} from "../../components/FeedbackHost";

type TerasTabKey = "for_you" | "following" | "commerce" | "reels" | "bounty";

const TERAS_TABS: Array<{ id: TerasTabKey; label: string }> = [
  { id: "for_you", label: "Untuk Anda" },
  { id: "following", label: "Mengikuti" },
  { id: "commerce", label: "Etalase" },
  { id: "reels", label: "Reels" },
  { id: "bounty", label: "Dicari" },
];

const NOTE_MOODS = [
  { id: "promo", label: "Promo" },
  { id: "open_slot", label: "Open slot" },
  { id: "fast_respon", label: "Fast respon" },
  { id: "kerja", label: "Lagi garap" },
  { id: "santai", label: "Santai" },
  { id: "tanya", label: "Tanya" },
] as const;

const MOOD_LABEL_MAP: Record<string, string> = Object.fromEntries(
  NOTE_MOODS.map((m) => [m.id, m.label]),
);

/**
 * Full Redesign Beranda Teras bergaya Meta Threads:
 * - Header 52px bersih berlogo Teras di tengah + tombol cepat Top-Up & Notifikasi (tanpa tumpukan strip berlebih)
 * - Flush Underline Tabs ala Threads (`Untuk Anda | Mengikuti | Etalase | Reels | Dicari`)
 * - Strip Catatan 24 Jam bergelembung melayang halus di atas avatar bulat
 * - Inline Prompt "Apa yang baru?" bergaya Threads lengkap dengan pintasan ikon Foto, Produk, & #dicari
 * - Feed utas langsung bisa dibalas inline dengan garis vertikal penghubung, serta kartu "Saran untuk diikuti"
 *   disisipkan natural di dalam feed setelah utas ke-2 (bukan menghalangi utas pertama).
 */
export default function TerasScreen() {
  const { colors } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const queryClient = useQueryClient();
  const listRef = useRef<FlashList<TerasPostDTO>>(null);

  const [tab, setTab] = useState<TerasTabKey>("for_you");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [scrolled, setScrolled] = useState(false);
  const scrolledRef = useRef(false);
  const [reelsBoxHeight, setReelsBoxHeight] = useState(560);
  const [expandedReelId, setExpandedReelId] = useState<string | null>(null);

  // State Catatan 24 Jam
  const [noteEditorOpen, setNoteEditorOpen] = useState(false);
  const [selectedNote, setSelectedNote] = useState<TerasNoteDTO | null>(null);
  const [noteBody, setNoteBody] = useState("");
  const [noteMood, setNoteMood] = useState<string | null>(null);

  const monoFg = colors.foreground;
  const monoMuted = colors.mutedForeground;
  const monoBorder = colors.border;
  const surfaceBg = colors.surface;

  const feedQ = useQuery({
    queryKey: ["teras-feed", tab, activeTag ?? "", appliedSearch, userId],
    queryFn: async () => {
      const params = new URLSearchParams({ tab });
      if (activeTag) params.set("tag", activeTag);
      if (appliedSearch) params.set("q", appliedSearch);
      return (await apiRequest<TerasPostDTO[]>(`/v1/teras/feed?${params.toString()}`)).data;
    },
    placeholderData: (prev) => prev,
  });

  const notesQ = useQuery({
    queryKey: ["teras-notes", userId],
    queryFn: async () => (await apiRequest<TerasNoteDTO[]>("/v1/teras/notes")).data,
  });

  const creatorsQ = useQuery({
    queryKey: ["teras-creators", userId],
    queryFn: async () => (await apiRequest<SuggestedCreatorDTO[]>("/v1/teras/creators")).data,
  });

  const catalogShelfQ = useQuery({
    queryKey: ["catalog-home-teras"],
    queryFn: async () =>
      (
        await apiRequest<{ featuredProducts: ProductCardDTO[] }>("/v1/catalog/home", {
          auth: false,
        })
      ).data,
    enabled: tab === "commerce",
  });

  const engageMut = useMutation({
    mutationFn: async ({
      postId,
      action,
    }: {
      postId: string;
      action: "like" | "bookmark" | "repost";
    }) => {
      if (!userId) {
        showToast({
          title: "Masuk diperlukan",
          message: "Silakan masuk ke akun Teras Sosial untuk menyukai atau menyimpan utas.",
          kind: "info",
        });
        router.push("/(auth)/login");
        return null;
      }
      return apiRequest<{ active: boolean }>(`/v1/teras/posts/${postId}/engage`, {
        method: "POST",
        body: { action },
      });
    },
    onMutate: async ({ postId, action }) => {
      if (!userId) return undefined;
      await queryClient.cancelQueries({ queryKey: ["teras-feed"] });
      const snapshots = queryClient.getQueriesData<TerasPostDTO[]>({ queryKey: ["teras-feed"] });
      queryClient.setQueriesData<TerasPostDTO[]>({ queryKey: ["teras-feed"] }, (old) => {
        if (!Array.isArray(old)) return old;
        return old.map((p) => {
          if (p.id !== postId) return p;
          if (action === "like") {
            const next = !p.likedByMe;
            return { ...p, likedByMe: next, likesCount: Math.max(0, p.likesCount + (next ? 1 : -1)) };
          }
          if (action === "bookmark") {
            return { ...p, bookmarkedByMe: !p.bookmarkedByMe };
          }
          const next = !p.repostedByMe;
          return {
            ...p,
            repostedByMe: next,
            repostsCount: Math.max(0, (p.repostsCount ?? 0) + (next ? 1 : -1)),
          };
        });
      });
      return { snapshots };
    },
    onSuccess: (res, vars) => {
      if (!res) return;
      const active = Boolean(res.data?.active);
      if (vars.action === "bookmark") {
        completeActionPill(null, active ? "Tersimpan di markah" : "Dihapus dari markah");
      } else if (vars.action === "repost") {
        completeActionPill(null, active ? "Utas di-repost" : "Repost dibatalkan");
      }
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.snapshots) {
        for (const [key, data] of ctx.snapshots) {
          queryClient.setQueryData(key, data);
        }
      }
      failActionPill(null, toSafeUiErrorMessage(err));
    },
    onSettled: () => {
      if (userId) void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
    },
  });

  const followMut = useMutation({
    mutationFn: async (targetId: string) => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      const pillId = startActionPill("Memperbarui ikuti...");
      try {
        const res = await apiRequest<{ following: boolean }>(`/v1/teras/users/${targetId}/follow`, {
          method: "POST",
        });
        return { ...res.data, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      if (!res) return;
      completeActionPill(
        res.pillId,
        res.following ? "Sekarang mengikuti" : "Berhenti mengikuti",
      );
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-creators"] });
    },
  });

  const saveNoteMut = useMutation({
    mutationFn: async () => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      const pillId = startActionPill("Menyimpan catatan...");
      try {
        await apiRequest("/v1/teras/notes", {
          method: "POST",
          body: {
            body: noteBody.trim(),
            mood: noteMood,
          },
        });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      if (!res) return;
      setNoteEditorOpen(false);
      completeActionPill(res.pillId, "Catatan aktif 24 jam");
      void notesQ.refetch();
    },
  });

  const deleteNoteMut = useMutation({
    mutationFn: async () => {
      const pillId = startActionPill("Menghapus catatan...");
      try {
        await apiRequest("/v1/teras/notes", { method: "DELETE" });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      setNoteBody("");
      setNoteMood(null);
      setNoteEditorOpen(false);
      completeActionPill(res.pillId, "Catatan dihapus");
      void notesQ.refetch();
    },
  });

  const deletePostMut = useMutation({
    mutationFn: async (postId: string) => {
      const pillId = startActionPill("Menghapus utas...");
      try {
        await apiRequest(`/v1/teras/posts/${postId}`, { method: "DELETE" });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      completeActionPill(res.pillId, "Utas dihapus");
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
    },
  });

  const notes = notesQ.data ?? [];
  const myNote = useMemo(() => notes.find((n) => n.isMine) ?? null, [notes]);
  const communityNotes = useMemo(() => notes.filter((n) => !n.isMine), [notes]);
  const creators = creatorsQ.data ?? [];
  const shelfProducts = (catalogShelfQ.data?.featuredProducts ?? []).slice(0, 6);

  const handleOpenThread = useCallback((postId: string) => {
    router.push(`/thread/${postId}`);
  }, []);

  const handleEngage = useCallback(
    (postId: string, action: "like" | "bookmark" | "repost") => {
      engageMut.mutate({ postId, action });
    },
    [engageMut],
  );

  const handleFollow = useCallback(
    (authorId: string) => {
      followMut.mutate(authorId);
    },
    [followMut],
  );

  const handleSelectTag = useCallback((t: string) => {
    setActiveTag(t);
  }, []);

  const handleDeletePost = useCallback(
    (postId: string) => {
      appAlert("Hapus kiriman?", "Kiriman ini akan dihapus dari Teras.", [
        { text: "Batal", style: "cancel" },
        { text: "Hapus", style: "destructive", onPress: () => deletePostMut.mutate(postId) },
      ]);
    },
    [deletePostMut],
  );

  const openCompose = useCallback(
    (mode?: "default" | "attach" | "bounty") => {
      if (!userId) {
        showToast({
          title: "Masuk untuk menulis",
          message: "Login terlebih dahulu untuk membagikan utas atau produk di Teras.",
          kind: "info",
        });
        router.push("/(auth)/login");
        return;
      }
      if (mode === "attach") {
        router.push("/modals/compose-thread?attach=1");
      } else if (mode === "bounty") {
        router.push("/modals/compose-thread?prefill=%23dicari%20");
      } else {
        router.push("/modals/compose-thread");
      }
    },
    [userId],
  );

  const handleToggleMyNoteEditor = useCallback(() => {
    if (!userId) {
      router.push("/(auth)/login");
      return;
    }
    setSelectedNote(null);
    if (!noteEditorOpen) {
      setNoteBody(myNote?.body ?? "");
      setNoteMood(myNote?.mood ?? null);
    }
    setNoteEditorOpen((v) => !v);
  }, [myNote?.body, myNote?.mood, noteEditorOpen, userId]);

  const handleBrandPress = useCallback(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    void feedQ.refetch();
  }, [feedQ]);

  const handleDisplayName =
    bootstrap?.user.handle ||
    bootstrap?.user.fullName ||
    bootstrap?.user.email?.split("@")[0] ||
    "Teras";

  const handleExpandReel = useCallback((post: TerasPostDTO) => {
    setExpandedReelId(post.id);
  }, []);

  const reelsInFeed = useMemo(
    () => (feedQ.data ?? []).filter((p) => p.postKind === "reel" || Boolean(p.videoUrl)),
    [feedQ.data],
  );

  const renderFeedItem = useCallback(
    ({ item, index }: { item: TerasPostDTO; index: number }) => (
      <View>
        <TerasPostCard
          item={item}
          currentUserId={userId}
          currentUserName={bootstrap?.user.fullName}
          currentUserAvatarUrl={bootstrap?.user.avatarUrl}
          enableInlineReplies
          onOpenThread={handleOpenThread}
          onEngage={handleEngage}
          onFollow={handleFollow}
          onSelectTag={handleSelectTag}
          onDelete={handleDeletePost}
          onExpandReel={handleExpandReel}
        />

        {/* Sisipkan "Saran untuk diikuti" secara alami setelah utas ke-2 ala Meta Threads */}
        {tab === "for_you" && index === 1 && creators.length > 0 ? (
          <View style={[styles.creatorsBand, { borderBottomColor: monoBorder }]}>
            <View style={styles.creatorsHead}>
              <Text style={[styles.creatorsTitle, { color: monoFg }]}>Saran untuk diikuti</Text>
              <Pressable onPress={() => router.push("/home")}>
                <Text style={[styles.creatorsSeeAll, { color: monoMuted }]}>Marketplace</Text>
              </Pressable>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.creatorsRow}
            >
              {creators.map((c) => (
                <View
                  key={c.id}
                  style={[
                    styles.creatorCard,
                    { backgroundColor: surfaceBg, borderColor: monoBorder },
                  ]}
                >
                  <Pressable
                    onPress={() => c.storeSlug && router.push(`/store/${c.storeSlug}`)}
                    style={{ alignItems: "center", width: "100%" }}
                  >
                    <View
                      style={[
                        styles.creatorAvatar,
                        { backgroundColor: colors.terasComposeBg, borderColor: monoBorder },
                      ]}
                    >
                      {c.avatarUrl ? (
                        <Image
                          source={{ uri: c.avatarUrl }}
                          style={styles.fillImg}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                          transition={120}
                        />
                      ) : (
                        <Text style={[styles.avatarInit, { color: monoFg }]}>
                          {(c.displayName[0] ?? "T").toUpperCase()}
                        </Text>
                      )}
                    </View>
                    <View style={styles.creatorNameRow}>
                      <Text style={[styles.creatorName, { color: monoFg }]} numberOfLines={1}>
                        {c.displayName}
                      </Text>
                      {c.isVerified ? <BadgeCheck size={13} color={colors.info} /> : null}
                    </View>
                    <Text style={[styles.creatorHandle, { color: monoMuted }]} numberOfLines={1}>
                      @{c.handle}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => handleFollow(c.id)}
                    style={[
                      styles.creatorFollowBtn,
                      c.followedByMe
                        ? {
                            backgroundColor: "transparent",
                            borderWidth: 1,
                            borderColor: monoBorder,
                          }
                        : { backgroundColor: colors.primary },
                    ]}
                  >
                    <Text
                      style={{
                        fontFamily: FONTS.bodySemi,
                        fontSize: 12,
                        color: c.followedByMe ? monoMuted : colors.primaryForeground,
                      }}
                    >
                      {c.followedByMe ? "Mengikuti" : "Ikuti"}
                    </Text>
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}
      </View>
    ),
    [
      bootstrap?.user.avatarUrl,
      bootstrap?.user.fullName,
      colors.info,
      colors.primary,
      colors.primaryForeground,
      colors.terasComposeBg,
      creators,
      handleDeletePost,
      handleEngage,
      handleExpandReel,
      handleFollow,
      handleOpenThread,
      handleSelectTag,
      monoBorder,
      monoFg,
      monoMuted,
      surfaceBg,
      tab,
      userId,
    ],
  );

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      {/* Top Bar Teras 52px (Logo Teras Tengah + Top-Up & Notif Kanan) */}
      <TerasHeaderAndDrawer scrolled={scrolled} onBrandPress={handleBrandPress} />
      <AppUpdateBanner />

      {/* Flush Threads Tabs + Search Trigger */}
      <View
        style={[
          styles.tabBarWrap,
          { borderBottomColor: monoBorder, backgroundColor: colors.terasCanvas },
        ]}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabScroll}
        >
          {TERAS_TABS.map((t) => {
            const active = tab === t.id && !activeTag;
            return (
              <Pressable
                key={t.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  setTab(t.id);
                  setActiveTag(null);
                }}
                style={[
                  styles.tabBtn,
                  { borderBottomColor: active ? monoFg : "transparent" },
                ]}
              >
                <Text
                  allowFontScaling={false}
                  numberOfLines={1}
                  style={{
                    fontFamily: active ? FONTS.bodySemi : FONTS.bodyMedium,
                    fontSize: 13.5,
                    color: active ? monoFg : monoMuted,
                    paddingHorizontal: 2,
                  }}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cari kiriman di Teras"
          onPress={() => setSearchOpen((v) => !v)}
          style={[
            styles.tabSearchBtn,
            searchOpen && { backgroundColor: colors.terasComposeBg },
          ]}
        >
          <Search size={17} color={monoFg} strokeWidth={1.9} />
        </Pressable>
      </View>

      {/* Bilah Pencarian Inline Lipat */}
      {searchOpen ? (
        <View
          style={[
            styles.searchBand,
            { borderBottomColor: monoBorder, backgroundColor: colors.terasCanvas },
          ]}
        >
          <View style={[styles.searchPill, { backgroundColor: surfaceBg, borderColor: monoBorder }]}>
            <Search size={15} color={monoMuted} />
            <TextInput
              autoFocus
              value={searchDraft}
              onChangeText={setSearchDraft}
              onSubmitEditing={() => setAppliedSearch(searchDraft.trim())}
              returnKeyType="search"
              placeholder="Cari diskusi, produk, atau #tagar..."
              placeholderTextColor={monoMuted}
              style={[styles.searchInput, { color: monoFg }]}
            />
            {searchDraft || appliedSearch ? (
              <Pressable
                onPress={() => {
                  setSearchDraft("");
                  setAppliedSearch("");
                }}
                style={{ padding: 4 }}
              >
                <X size={15} color={monoMuted} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Filter Tagar Aktif */}
      {activeTag ? (
        <View
          style={[
            styles.activeTagBar,
            { borderBottomColor: monoBorder, backgroundColor: surfaceBg },
          ]}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Hash size={14} color={monoFg} />
            <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13, color: monoFg }}>
              #{activeTag}
            </Text>
          </View>
          <Pressable onPress={() => setActiveTag(null)}>
            <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12, color: monoMuted }}>
              Hapus filter
            </Text>
          </Pressable>
        </View>
      ) : null}

      {tab === "reels" && !activeTag && !appliedSearch ? (
        <View
          style={{ flex: 1, backgroundColor: "#000000" }}
          onLayout={(e) => {
            const h = Math.round(e.nativeEvent.layout.height);
            if (h > 200 && Math.abs(h - reelsBoxHeight) > 8) setReelsBoxHeight(h);
          }}
        >
          {feedQ.isPending && reelsInFeed.length === 0 ? (
            <ReelFullScreenSkeleton height={reelsBoxHeight} />
          ) : reelsInFeed.length > 0 ? (
            <FullScreenReelFeed
              reels={reelsInFeed}
              containerHeight={reelsBoxHeight}
              currentUserId={userId}
              refreshing={feedQ.isRefetching}
              onRefresh={() => void feedQ.refetch()}
              onEngage={handleEngage}
              onFollow={handleFollow}
              onOpenComments={handleOpenThread}
            />
          ) : (
            <View style={{ flex: 1, justifyContent: "center", padding: 20, backgroundColor: colors.terasCanvas }}>
              <EmptyState
                title="Belum ada klip Reels"
                description="Unggah video pendek MP4/WebM untuk menampilkan demo produk digital atau karya Anda di Reels."
                actionLabel="Unggah Reels pertama"
                onAction={() => router.push("/modals/compose-thread?mode=reel" as never)}
              />
            </View>
          )}
        </View>
      ) : (
      <FlashList
        ref={listRef}
        data={feedQ.data ?? []}
        estimatedItemSize={220}
        drawDistance={800}
        keyExtractor={(item) => item.id}
        onScroll={(e) => {
          const next = e.nativeEvent.contentOffset.y > 6;
          if (next !== scrolledRef.current) {
            scrolledRef.current = next;
            setScrolled(next);
          }
        }}
        scrollEventThrottle={32}
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={feedQ.isRefetching}
            onRefresh={() => {
              void feedQ.refetch();
              void notesQ.refetch();
              void creatorsQ.refetch();
            }}
            tintColor={monoFg}
          />
        }
        ListHeaderComponent={
          <View>
            {/* 1. Threads-Style Inline Quick Compose Prompt ("Apa yang baru?") */}
            <View style={[styles.composeRow, { borderBottomColor: monoBorder }]}>
              <Pressable
                onPress={() => openCompose(tab === "bounty" ? "bounty" : "default")}
                style={[
                  styles.promptAvatar,
                  { backgroundColor: colors.terasComposeBg, borderColor: monoBorder },
                ]}
              >
                {bootstrap?.user.avatarUrl ? (
                  <Image
                    source={{ uri: bootstrap.user.avatarUrl }}
                    style={styles.fillImg}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <Text style={[styles.avatarInit, { color: monoFg }]}>
                    {(bootstrap?.user.fullName?.[0] ?? "T").toUpperCase()}
                  </Text>
                )}
              </Pressable>

              <View style={styles.composeRight}>
                <Pressable
                  onPress={() => openCompose(tab === "bounty" ? "bounty" : "default")}
                  style={{ gap: 1 }}
                >
                  <Text style={[styles.composeHandle, { color: monoFg }]} numberOfLines={1}>
                    {userId ? handleDisplayName : "Teras Sosial"}
                  </Text>
                  <Text style={[styles.composePlaceholder, { color: monoMuted }]}>
                    {tab === "bounty"
                      ? "Cari produk atau jasa apa hari ini? (#dicari)"
                      : "Apa yang baru?"}
                  </Text>
                </Pressable>

                <View style={styles.composeQuickIcons}>
                  <Pressable
                    accessibilityLabel="Buat utas dengan foto"
                    onPress={() => openCompose("default")}
                    style={styles.composeMiniIcon}
                  >
                    <ImagePlus size={17} color={monoMuted} strokeWidth={1.85} />
                  </Pressable>
                  <Pressable
                    accessibilityLabel="Lampirkan produk atau jasa"
                    onPress={() => openCompose("attach")}
                    style={styles.composeMiniIcon}
                  >
                    <ShoppingBag size={17} color={monoMuted} strokeWidth={1.85} />
                  </Pressable>
                  <Pressable
                    accessibilityLabel="Buat permintaan #dicari"
                    onPress={() => openCompose("bounty")}
                    style={styles.composeMiniIcon}
                  >
                    <Hash size={16.5} color={monoMuted} strokeWidth={1.85} />
                  </Pressable>
                </View>
              </View>

              <Pressable
                onPress={() => openCompose(tab === "bounty" ? "bounty" : "default")}
                style={[styles.composePostPill, { borderColor: monoBorder, backgroundColor: surfaceBg }]}
              >
                <Text style={[styles.composePostPillText, { color: monoFg }]}>Tulis</Text>
              </Pressable>
            </View>

            {/* 2. Strip Catatan 24 Jam (Floating Speech-Bubble ala Instagram / Threads Notes) */}
            {userId || communityNotes.length > 0 ? (
              <View style={[styles.notesBand, { borderBottomColor: monoBorder }]}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.notesStrip}
                >
                  {/* Catatan Saya */}
                  <Pressable onPress={handleToggleMyNoteEditor} style={styles.noteItem}>
                    <View
                      style={[
                        styles.noteBubble,
                        {
                          backgroundColor: colors.card,
                          borderColor: noteEditorOpen ? monoFg : monoBorder,
                        },
                      ]}
                    >
                      {myNote?.mood && MOOD_LABEL_MAP[myNote.mood] ? (
                        <Text style={[styles.noteMoodTag, { color: monoMuted }]} numberOfLines={1}>
                          {MOOD_LABEL_MAP[myNote.mood]}
                        </Text>
                      ) : null}
                      <Text
                        style={[styles.noteBody, { color: myNote ? monoFg : monoMuted }]}
                        numberOfLines={2}
                      >
                        {myNote ? myNote.body : "Catatan..."}
                      </Text>
                    </View>

                    <View style={styles.noteAvatarWrap}>
                      <View
                        style={[
                          styles.noteAvatar,
                          { backgroundColor: colors.terasComposeBg, borderColor: monoBorder },
                        ]}
                      >
                        {bootstrap?.user.avatarUrl ? (
                          <Image
                            source={{ uri: bootstrap.user.avatarUrl }}
                            style={styles.fillImg}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                          />
                        ) : (
                          <Text style={[styles.avatarInit, { color: monoFg }]}>
                            {(bootstrap?.user.fullName?.[0] ?? "A").toUpperCase()}
                          </Text>
                        )}
                      </View>
                      {!myNote ? (
                        <View
                          style={[
                            styles.notePlusBadge,
                            { backgroundColor: colors.primary, borderColor: colors.terasCanvas },
                          ]}
                        >
                          <Plus size={10} color={colors.primaryForeground} strokeWidth={3} />
                        </View>
                      ) : null}
                    </View>

                    <Text style={[styles.noteAuthor, { color: monoFg }]} numberOfLines={1}>
                      {userId ? "Catatan Anda" : "Tulis"}
                    </Text>
                  </Pressable>

                  {/* Catatan Komunitas */}
                  {communityNotes.map((note) => {
                    const active = selectedNote?.id === note.id;
                    return (
                      <Pressable
                        key={note.id}
                        onPress={() => {
                          setNoteEditorOpen(false);
                          setSelectedNote((prev) => (prev?.id === note.id ? null : note));
                        }}
                        style={styles.noteItem}
                      >
                        <View
                          style={[
                            styles.noteBubble,
                            {
                              backgroundColor: colors.card,
                              borderColor: active ? monoFg : monoBorder,
                            },
                          ]}
                        >
                          {note.mood && MOOD_LABEL_MAP[note.mood] ? (
                            <Text style={[styles.noteMoodTag, { color: monoMuted }]} numberOfLines={1}>
                              {MOOD_LABEL_MAP[note.mood]}
                            </Text>
                          ) : null}
                          <Text style={[styles.noteBody, { color: monoFg }]} numberOfLines={2}>
                            {note.body}
                          </Text>
                        </View>

                        <View style={styles.noteAvatarWrap}>
                          <View
                            style={[
                              styles.noteAvatar,
                              { backgroundColor: colors.terasComposeBg, borderColor: monoBorder },
                            ]}
                          >
                            {note.authorAvatarUrl ? (
                              <Image
                                source={{ uri: note.authorAvatarUrl }}
                                style={styles.fillImg}
                                contentFit="cover"
                                cachePolicy="memory-disk"
                              />
                            ) : (
                              <Text style={[styles.avatarInit, { color: monoFg }]}>
                                {(note.authorName[0] ?? "U").toUpperCase()}
                              </Text>
                            )}
                          </View>
                        </View>

                        <Text style={[styles.noteAuthor, { color: monoMuted }]} numberOfLines={1}>
                          {note.authorHandle ? `@${note.authorHandle}` : note.authorName}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {/* Editor Catatan 24 Jam Inline */}
                {noteEditorOpen ? (
                  <View
                    style={[
                      styles.noteDrawer,
                      { backgroundColor: surfaceBg, borderTopColor: monoBorder },
                    ]}
                  >
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 6 }}
                    >
                      {NOTE_MOODS.map((m) => {
                        const chosen = noteMood === m.id;
                        return (
                          <Pressable
                            key={m.id}
                            onPress={() => setNoteMood(chosen ? null : m.id)}
                            style={[
                              styles.moodChip,
                              {
                                backgroundColor: chosen ? colors.primary : colors.terasCanvas,
                                borderColor: chosen ? colors.primary : monoBorder,
                              },
                            ]}
                          >
                            <Text
                              style={{
                                fontFamily: FONTS.bodySemi,
                                fontSize: 11.5,
                                color: chosen ? colors.primaryForeground : monoFg,
                              }}
                            >
                              {m.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>

                    <View style={styles.noteInputRow}>
                      <TextInput
                        value={noteBody}
                        onChangeText={setNoteBody}
                        maxLength={60}
                        placeholder="Bagikan status 24 jam (maks. 60 karakter)..."
                        placeholderTextColor={monoMuted}
                        style={[
                          styles.noteInput,
                          {
                            color: monoFg,
                            backgroundColor: colors.terasCanvas,
                            borderColor: monoBorder,
                          },
                        ]}
                      />
                      <Pressable
                        disabled={!noteBody.trim() || saveNoteMut.isPending}
                        onPress={() => saveNoteMut.mutate()}
                        style={[
                          styles.noteSaveBtn,
                          {
                            backgroundColor: colors.primary,
                            opacity: !noteBody.trim() || saveNoteMut.isPending ? 0.4 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            fontFamily: FONTS.bodySemi,
                            fontSize: 12.5,
                            color: colors.primaryForeground,
                          }}
                        >
                          Bagikan
                        </Text>
                      </Pressable>
                      {myNote ? (
                        <Pressable
                          accessibilityLabel="Hapus catatan aktif"
                          onPress={() => deleteNoteMut.mutate()}
                          style={[styles.noteDelBtn, { borderColor: monoBorder }]}
                        >
                          <Trash2 size={15} color={colors.destructive} />
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                ) : null}

                {/* Pratinjau Catatan Komunitas Terpilih */}
                {selectedNote ? (
                  <View
                    style={[
                      styles.noteDrawer,
                      { backgroundColor: surfaceBg, borderTopColor: monoBorder },
                    ]}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13, color: monoFg }}>
                        {selectedNote.authorName}
                        {selectedNote.authorHandle ? ` (@${selectedNote.authorHandle})` : ""}
                      </Text>
                      <Pressable onPress={() => setSelectedNote(null)} hitSlop={6}>
                        <X size={16} color={monoMuted} />
                      </Pressable>
                    </View>
                    <Text style={{ fontFamily: FONTS.body, fontSize: 13.5, color: monoFg }}>
                      {selectedNote.body}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* 3. Etalase Pilihan khusus Tab "Etalase" */}
            {tab === "commerce" && shelfProducts.length > 0 ? (
              <View style={[styles.etalaseShelf, { borderBottomColor: monoBorder }]}>
                <View style={styles.etalaseHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.etalaseTitle, { color: monoFg }]}>Etalase pilihan</Text>
                    <Text style={[styles.etalaseSub, { color: monoMuted }]}>
                      Beli instan langsung pakai Saldo atau QRIS
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => router.push("/catalog?tab=products" as never)}
                    style={styles.etalaseLink}
                  >
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: monoFg }}>
                      Katalog
                    </Text>
                    <ArrowUpRight size={14} color={monoFg} />
                  </Pressable>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.etalaseHorizontal}
                >
                  {shelfProducts.map((prod) => {
                    const activePrice = prod.discountPrice ?? prod.price;
                    return (
                      <View
                        key={prod.id}
                        style={[
                          styles.etalaseCard,
                          { backgroundColor: surfaceBg, borderColor: monoBorder },
                        ]}
                      >
                        <Pressable onPress={() => router.push(`/product/${prod.slug}`)}>
                          <View
                            style={[
                              styles.etalaseThumb,
                              { backgroundColor: colors.card },
                            ]}
                          >
                            {prod.thumbnailUrl ? (
                              <Image
                                source={{ uri: prod.thumbnailUrl }}
                                style={styles.fillImg}
                                contentFit="cover"
                                cachePolicy="memory-disk"
                                transition={120}
                              />
                            ) : (
                              <Package size={20} color={monoMuted} />
                            )}
                          </View>
                          <View style={{ padding: 10, gap: 2 }}>
                            <Text style={[styles.etalaseStore, { color: monoMuted }]} numberOfLines={1}>
                              {prod.storeName}
                            </Text>
                            <Text style={[styles.etalaseName, { color: monoFg }]} numberOfLines={2}>
                              {prod.name}
                            </Text>
                          </View>
                        </Pressable>

                        <View style={styles.etalaseCardFoot}>
                          <Text
                            style={[
                              styles.etalasePrice,
                              TYPOGRAPHY.tabular,
                              { color: monoFg },
                            ]}
                            numberOfLines={1}
                          >
                            {formatIDR(activePrice)}
                          </Text>
                          <Pressable
                            onPress={() =>
                              openQuickCheckout({
                                kind: "product",
                                id: prod.id,
                                slug: prod.slug,
                                name: prod.name,
                                price: prod.price,
                                discountPrice: prod.discountPrice,
                                thumbnailUrl: prod.thumbnailUrl,
                                storeName: prod.storeName,
                                storeSlug: prod.storeSlug,
                              })
                            }
                            style={[styles.etalaseBuyBtn, { backgroundColor: colors.primary }]}
                          >
                            <Text
                              style={{
                                fontFamily: FONTS.bodySemi,
                                fontSize: 11.5,
                                color: colors.primaryForeground,
                              }}
                            >
                              Beli
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}
          </View>
        }
        renderItem={renderFeedItem}
        ListEmptyComponent={
          feedQ.isPending ? (
            <ThreadFeedSkeleton count={4} />
          ) : (
            <View style={{ padding: 20 }}>
              {feedQ.isError ? (
                <ErrorState
                  title="Linimasa Teras belum termuat"
                  onRetry={() => void feedQ.refetch()}
                />
              ) : tab === "following" && !userId ? (
                <EmptyState
                  title="Masuk untuk melihat akun yang diikuti"
                  description="Ikuti toko dan kreator favorit Anda agar pembaruan mereka terkumpul di tab ini."
                  actionLabel="Masuk ke Akun"
                  onAction={() => router.push("/(auth)/login")}
                />
              ) : (
              <EmptyState
                title={
                  tab === "reels"
                    ? "Belum ada klip Reels"
                    : tab === "bounty"
                      ? "Belum ada permintaan #dicari"
                      : tab === "following"
                        ? "Belum ada kiriman dari yang diikuti"
                        : "Belum ada kiriman di filter ini"
                }
                description={
                  tab === "bounty"
                    ? "Tulis kebutuhan produk digital atau jasa Anda dengan tagar #dicari agar seller menawarkan solusi."
                    : "Bagikan karya, ulasan produk digital, atau pertanyaan ke komunitas Teras Sosial."
                }
                actionLabel={tab === "bounty" ? "Buat permintaan #dicari" : "Tulis utas pertama"}
                onAction={() => openCompose(tab === "bounty" ? "bounty" : "default")}
              />
              )}
            </View>
          )
        }
      />
      )}

      <ReelsViewerModal
        visible={Boolean(expandedReelId)}
        reels={reelsInFeed}
        initialPostId={expandedReelId}
        currentUserId={userId}
        onClose={() => setExpandedReelId(null)}
        onEngage={handleEngage}
        onFollow={handleFollow}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  tabBarWrap: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
  },
  tabScroll: {
    paddingHorizontal: 8,
    gap: 0,
    alignItems: "center",
  },
  tabBtn: {
    paddingHorizontal: 10,
    paddingVertical: 11,
    borderBottomWidth: 2,
  },
  tabSearchBtn: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.full,
    marginRight: 4,
  },
  searchBand: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchPill: {
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 13,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13.5,
  },
  activeTagBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  composeRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  promptAvatar: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  fillImg: { width: "100%", height: "100%" },
  avatarInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
  },
  composeRight: {
    flex: 1,
    gap: 6,
  },
  composeHandle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  composePlaceholder: {
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  composeQuickIcons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingTop: 2,
  },
  composeMiniIcon: {
    paddingVertical: 3,
    paddingRight: 2,
  },
  composePostPill: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  composePostPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  notesBand: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  notesStrip: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 11,
    gap: 12,
  },
  noteItem: {
    width: 82,
    alignItems: "center",
  },
  noteBubble: {
    minHeight: 34,
    maxWidth: 82,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 5,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: -9,
    zIndex: 2,
  },
  noteMoodTag: {
    fontFamily: FONTS.bodyBold,
    fontSize: 8.5,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: 1,
  },
  noteBody: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 10.5,
    lineHeight: 13.5,
    textAlign: "center",
  },
  noteAvatarWrap: {
    position: "relative",
    zIndex: 1,
  },
  noteAvatar: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  notePlusBadge: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 19,
    height: 19,
    borderRadius: RADIUS.full,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  noteAuthor: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
    marginTop: 5,
    maxWidth: 80,
    textAlign: "center",
  },
  noteDrawer: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    gap: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  moodChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  noteInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  noteInput: {
    flex: 1,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 13,
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  noteSaveBtn: {
    height: 38,
    paddingHorizontal: 15,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  noteDelBtn: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  etalaseShelf: {
    paddingVertical: 14,
    gap: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  etalaseHeader: {
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  etalaseTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
  },
  etalaseSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  etalaseLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  etalaseHorizontal: {
    paddingHorizontal: 16,
    gap: 10,
  },
  etalaseCard: {
    width: 158,
    borderRadius: 15,
    borderWidth: 1,
    overflow: "hidden",
    justifyContent: "space-between",
  },
  etalaseThumb: {
    width: "100%",
    height: 116,
    alignItems: "center",
    justifyContent: "center",
  },
  etalaseStore: {
    fontFamily: FONTS.body,
    fontSize: 10.5,
  },
  etalaseName: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
    lineHeight: 17,
  },
  etalaseCardFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingBottom: 10,
    gap: 6,
  },
  etalasePrice: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
    flex: 1,
  },
  etalaseBuyBtn: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
  },
  creatorsBand: {
    paddingVertical: 14,
    gap: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  creatorsHead: {
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  creatorsTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  creatorsSeeAll: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  creatorsRow: {
    paddingHorizontal: 16,
    gap: 10,
  },
  creatorCard: {
    width: 148,
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    alignItems: "center",
    gap: 7,
  },
  creatorAvatar: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  creatorNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
  },
  creatorName: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    flexShrink: 1,
  },
  creatorHandle: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  creatorFollowBtn: {
    width: "100%",
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
});
