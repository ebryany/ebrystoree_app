import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewToken,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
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
import { hapticLight, hapticTick } from "../../services/haptics";
import {
  applyEngageToPost,
  patchPostInTerasCaches,
  removePostFromTerasCaches,
  restoreTerasCaches,
  snapshotTerasCaches,
  useScreenFocused,
  type TerasEngageAction,
  type TerasFeedPage,
} from "../../services/terasUtils";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, TYPOGRAPHY, type EbryPalette } from "../../theme/tokens";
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
import { TerasCommentsSheet } from "../../components/TerasCommentsSheet";
import { TerasPostMenuSheet, TerasShareSheet } from "../../components/TerasPostActionSheet";
import { TerasMediaLightbox, type TerasLightboxMedia } from "../../components/TerasMediaLightbox";
import { TERAS_NOTE_MOOD_LABEL, TerasNoteSheet } from "../../components/TerasNoteSheet";
import {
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

type NoteSheetState =
  | { open: false }
  | { open: true; mode: "view"; note: TerasNoteDTO }
  | { open: true; mode: "edit" };

interface TerasFeedHeaderProps {
  colors: EbryPalette;
  userId: string | null;
  userFullName?: string | null;
  userAvatarUrl?: string | null;
  handleDisplayName: string;
  tab: TerasTabKey;
  myNote: TerasNoteDTO | null;
  communityNotes: TerasNoteDTO[];
  activeNoteId: string | null;
  shelfProducts: ProductCardDTO[];
  onOpenCompose: (mode?: "default" | "attach" | "bounty") => void;
  onPressMyNote: () => void;
  onPressCommunityNote: (note: TerasNoteDTO) => void;
}

const TerasFeedHeader = React.memo(function TerasFeedHeader({
  colors,
  userId,
  userFullName,
  userAvatarUrl,
  handleDisplayName,
  tab,
  myNote,
  communityNotes,
  activeNoteId,
  shelfProducts,
  onOpenCompose,
  onPressMyNote,
  onPressCommunityNote,
}: TerasFeedHeaderProps) {
  const monoFg = colors.foreground;
  const monoMuted = colors.mutedForeground;
  const monoBorder = colors.border;
  const surfaceBg = colors.surface;

  return (
    <View>
      {/* 1. Prompt Cepat Tulis Utas ("Apa yang baru?") */}
      <View style={[styles.composeRow, { borderBottomColor: monoBorder }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tulis utas baru"
          onPress={() => onOpenCompose(tab === "bounty" ? "bounty" : "default")}
          style={[
            styles.promptAvatar,
            { backgroundColor: colors.terasComposeBg, borderColor: monoBorder },
          ]}
        >
          {userAvatarUrl ? (
            <Image
              source={{ uri: userAvatarUrl }}
              style={styles.fillImg}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : (
            <Text style={[styles.avatarInit, { color: monoFg }]}>
              {(userFullName?.[0] ?? "T").toUpperCase()}
            </Text>
          )}
        </Pressable>

        <View style={styles.composeRight}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tulis utas baru"
            onPress={() => onOpenCompose(tab === "bounty" ? "bounty" : "default")}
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
              accessibilityRole="button"
              accessibilityLabel="Buat utas dengan foto"
              hitSlop={8}
              onPress={() => onOpenCompose("default")}
              style={({ pressed }) => [styles.composeMiniIcon, pressed && { opacity: 0.65 }]}
            >
              <ImagePlus size={18} color={monoMuted} strokeWidth={1.85} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Lampirkan produk atau jasa"
              hitSlop={8}
              onPress={() => onOpenCompose("attach")}
              style={({ pressed }) => [styles.composeMiniIcon, pressed && { opacity: 0.65 }]}
            >
              <ShoppingBag size={18} color={monoMuted} strokeWidth={1.85} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Buat permintaan #dicari"
              hitSlop={8}
              onPress={() => onOpenCompose("bounty")}
              style={({ pressed }) => [styles.composeMiniIcon, pressed && { opacity: 0.65 }]}
            >
              <Hash size={17} color={monoMuted} strokeWidth={1.85} />
            </Pressable>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tulis utas"
          hitSlop={6}
          onPress={() => onOpenCompose(tab === "bounty" ? "bounty" : "default")}
          style={({ pressed }) => [
            styles.composePostPill,
            {
              borderColor: colors.brandInkBorder,
              backgroundColor: colors.brandInkSoft,
              opacity: pressed ? 0.78 : 1,
            },
          ]}
        >
          <Text style={[styles.composePostPillText, { color: colors.brandInk }]}>Tulis</Text>
        </Pressable>
      </View>

      {/* 2. Strip Catatan 24 Jam (ketuk membuka TerasNoteSheet tanpa menggeser feed) */}
      {userId || communityNotes.length > 0 ? (
        <View style={[styles.notesBand, { borderBottomColor: monoBorder }]}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.notesStrip}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={myNote ? "Lihat atau ubah catatan 24 jam Anda" : "Tulis catatan 24 jam"}
              onPress={onPressMyNote}
              style={({ pressed }) => [styles.noteItem, pressed && { opacity: 0.8 }]}
            >
              <View
                style={[
                  styles.noteBubble,
                  {
                    backgroundColor: colors.card,
                    borderColor: myNote ? colors.brandInkBorder : monoBorder,
                  },
                ]}
              >
                {myNote?.mood && TERAS_NOTE_MOOD_LABEL[myNote.mood] ? (
                  <Text style={[styles.noteMoodTag, { color: colors.brandInk }]} numberOfLines={1}>
                    {TERAS_NOTE_MOOD_LABEL[myNote.mood]}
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
                  {userAvatarUrl ? (
                    <Image
                      source={{ uri: userAvatarUrl }}
                      style={styles.fillImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <Text style={[styles.avatarInit, { color: monoFg }]}>
                      {(userFullName?.[0] ?? "A").toUpperCase()}
                    </Text>
                  )}
                </View>
                {!myNote ? (
                  <View
                    style={[
                      styles.notePlusBadge,
                      { backgroundColor: colors.brandInk, borderColor: colors.terasCanvas },
                    ]}
                  >
                    <Plus size={10} color={colors.brandInkForeground} strokeWidth={3} />
                  </View>
                ) : null}
              </View>

              <Text style={[styles.noteAuthor, { color: monoFg }]} numberOfLines={1}>
                {userId ? "Catatan Anda" : "Tulis"}
              </Text>
            </Pressable>

            {communityNotes.map((note) => {
              const active = activeNoteId === note.id;
              return (
                <Pressable
                  key={note.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Catatan dari ${note.authorName}`}
                  onPress={() => onPressCommunityNote(note)}
                  style={({ pressed }) => [styles.noteItem, pressed && { opacity: 0.8 }]}
                >
                  <View
                    style={[
                      styles.noteBubble,
                      {
                        backgroundColor: colors.card,
                        borderColor: active ? colors.brandInk : monoBorder,
                      },
                    ]}
                  >
                    {note.mood && TERAS_NOTE_MOOD_LABEL[note.mood] ? (
                      <Text style={[styles.noteMoodTag, { color: colors.brandInk }]} numberOfLines={1}>
                        {TERAS_NOTE_MOOD_LABEL[note.mood]}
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
              accessibilityRole="button"
              accessibilityLabel="Lihat semua katalog"
              hitSlop={8}
              onPress={() => router.push("/catalog?tab=products" as never)}
              style={styles.etalaseLink}
            >
              <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.brandInk }}>
                Katalog
              </Text>
              <ArrowUpRight size={14} color={colors.brandInk} />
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
                    <View style={[styles.etalaseThumb, { backgroundColor: colors.card }]}>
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
                      style={[styles.etalasePrice, TYPOGRAPHY.tabular, { color: monoFg }]}
                      numberOfLines={1}
                    >
                      {formatIDR(activePrice)}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Beli ${prod.name}`}
                      hitSlop={6}
                      onPress={() => {
                        hapticLight();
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
                        });
                      }}
                      style={({ pressed }) => [
                        styles.etalaseBuyBtn,
                        { backgroundColor: colors.brandInk, opacity: pressed ? 0.82 : 1 },
                      ]}
                    >
                      <Text
                        style={{
                          fontFamily: FONTS.bodySemi,
                          fontSize: 12,
                          color: colors.brandInkForeground,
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
  );
});

export default function TerasScreen() {
  const { colors } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const queryClient = useQueryClient();
  const listRef = useRef<FlashList<TerasPostDTO>>(null);
  const screenFocused = useScreenFocused();

  const [tab, setTab] = useState<TerasTabKey>("for_you");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [scrolled, setScrolled] = useState(false);
  const scrolledRef = useRef(false);
  const [reelsBoxHeight, setReelsBoxHeight] = useState(560);
  const [expandedReelId, setExpandedReelId] = useState<string | null>(null);
  const [visiblePostId, setVisiblePostId] = useState<string | null>(null);

  // Sheet sosial native (tanpa dialog AI-slop / inline jump)
  const [commentsPostId, setCommentsPostId] = useState<string | null>(null);
  const [menuPostId, setMenuPostId] = useState<string | null>(null);
  const [sharePostId, setSharePostId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{
    post: TerasPostDTO;
    media: TerasLightboxMedia[];
    index: number;
  } | null>(null);
  const [noteSheet, setNoteSheet] = useState<NoteSheetState>({ open: false });

  const monoFg = colors.foreground;
  const monoMuted = colors.mutedForeground;
  const monoBorder = colors.border;
  const surfaceBg = colors.surface;

  const feedQ = useInfiniteQuery({
    queryKey: ["teras-feed", tab, activeTag ?? "", appliedSearch, userId] as const,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }): Promise<TerasFeedPage> => {
      const params = new URLSearchParams({ tab });
      if (activeTag) params.set("tag", activeTag);
      if (appliedSearch) params.set("q", appliedSearch);
      if (pageParam) params.set("cursor", pageParam);
      const res = await apiRequest<TerasPostDTO[]>(`/v1/teras/feed?${params.toString()}`);
      const nextCursor =
        typeof res.meta?.nextCursor === "string" && res.meta.nextCursor
          ? res.meta.nextCursor
          : null;
      return {
        items: Array.isArray(res.data) ? res.data : [],
        nextCursor,
      };
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: (prev) => prev,
  });

  const posts = useMemo(() => {
    const seen = new Set<string>();
    const merged: TerasPostDTO[] = [];
    for (const page of feedQ.data?.pages ?? []) {
      for (const item of page.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        merged.push(item);
      }
    }
    return merged;
  }, [feedQ.data]);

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
      action: TerasEngageAction;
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
      const snapshot = snapshotTerasCaches(queryClient);
      patchPostInTerasCaches(queryClient, postId, (p) => applyEngageToPost(p, action));
      return { snapshot };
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
      restoreTerasCaches(queryClient, ctx?.snapshot);
      failActionPill(null, toSafeUiErrorMessage(err));
    },
    // Sengaja tidak invalidasi ["teras-feed"] di onSettled supaya peringkat "Untuk Anda"
    // tidak melompat di bawah jari pengguna setelah mengetuk Suka.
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
    mutationFn: async ({ body, mood }: { body: string; mood: string | null }) => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      const pillId = startActionPill("Menyimpan catatan...");
      try {
        await apiRequest("/v1/teras/notes", {
          method: "POST",
          body: { body: body.trim(), mood },
        });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      if (!res) return;
      setNoteSheet({ open: false });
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
      setNoteSheet({ open: false });
      completeActionPill(res.pillId, "Catatan dihapus");
      void notesQ.refetch();
    },
  });

  const deletePostMut = useMutation({
    mutationFn: async (postId: string) => {
      const pillId = startActionPill("Menghapus utas...");
      try {
        await apiRequest(`/v1/teras/posts/${postId}`, { method: "DELETE" });
        return { pillId, postId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      removePostFromTerasCaches(queryClient, res.postId);
      completeActionPill(res.pillId, "Utas dihapus");
    },
  });

  const notes = notesQ.data ?? [];
  const myNote = useMemo(() => notes.find((n) => n.isMine) ?? null, [notes]);
  const communityNotes = useMemo(() => notes.filter((n) => !n.isMine), [notes]);
  const creators = creatorsQ.data ?? [];
  const shelfProducts = useMemo(
    () => (catalogShelfQ.data?.featuredProducts ?? []).slice(0, 6),
    [catalogShelfQ.data?.featuredProducts],
  );

  const handleOpenThread = useCallback((postId: string) => {
    router.push(`/thread/${postId}`);
  }, []);

  const handleEngage = useCallback(
    (postId: string, action: TerasEngageAction) => {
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
    hapticTick();
    setActiveTag(t);
  }, []);

  const handleDeletePost = useCallback(
    (postId: string) => {
      deletePostMut.mutate(postId);
    },
    [deletePostMut],
  );

  const openCompose = useCallback(
    (mode?: "default" | "attach" | "bounty") => {
      hapticLight();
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

  const handlePressMyNote = useCallback(() => {
    hapticTick();
    if (!userId) {
      router.push("/(auth)/login");
      return;
    }
    if (myNote) {
      setNoteSheet({ open: true, mode: "view", note: myNote });
    } else {
      setNoteSheet({ open: true, mode: "edit" });
    }
  }, [myNote, userId]);

  const handlePressCommunityNote = useCallback((note: TerasNoteDTO) => {
    hapticTick();
    setNoteSheet({ open: true, mode: "view", note });
  }, []);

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

  const handleOpenComments = useCallback((post: TerasPostDTO) => {
    setCommentsPostId(post.id);
  }, []);

  const handleOpenMenu = useCallback((post: TerasPostDTO) => {
    setMenuPostId(post.id);
  }, []);

  const handleOpenShare = useCallback((post: TerasPostDTO) => {
    setSharePostId(post.id);
  }, []);

  const handleOpenMedia = useCallback((post: TerasPostDTO, index: number) => {
    if (!post.media || post.media.length === 0) return;
    setLightbox({
      post,
      media: post.media.map((m) => ({ url: m.url, alt: m.alt ?? undefined })),
      index,
    });
  }, []);

  const handleScroll = useCallback(
    (e: { nativeEvent: { contentOffset: { y: number } } }) => {
      const next = e.nativeEvent.contentOffset.y > 6;
      if (next !== scrolledRef.current) {
        scrolledRef.current = next;
        setScrolled(next);
      }
    },
    [],
  );

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 55 }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<ViewToken> }) => {
      const first = viewableItems.find((v) => v.isViewable && v.item);
      const nextId = first ? (first.item as TerasPostDTO).id : null;
      setVisiblePostId((prev) => (prev === nextId ? prev : nextId));
    },
  ).current;

  const keyExtractor = useCallback((item: TerasPostDTO) => item.id, []);
  const getItemType = useCallback((item: TerasPostDTO) => {
    if (item.postKind === "reel" || item.videoUrl) return "reel";
    if (item.attachedProduct || item.attachedService) return "commerce";
    if ((item.media?.length ?? 0) > 0) return "media";
    return "text";
  }, []);

  const reelsInFeed = useMemo(
    () => posts.filter((p) => p.postKind === "reel" || Boolean(p.videoUrl)),
    [posts],
  );

  const commentsPost = useMemo(
    () => (commentsPostId ? (posts.find((p) => p.id === commentsPostId) ?? null) : null),
    [commentsPostId, posts],
  );
  const menuPost = useMemo(
    () => (menuPostId ? (posts.find((p) => p.id === menuPostId) ?? null) : null),
    [menuPostId, posts],
  );
  const sharePost = useMemo(
    () => (sharePostId ? (posts.find((p) => p.id === sharePostId) ?? null) : null),
    [sharePostId, posts],
  );

  const viewedNoteStoreSlug = useMemo(() => {
    if (!noteSheet.open || noteSheet.mode !== "view") return null;
    const match = creators.find(
      (c) =>
        c.id === noteSheet.note.userId ||
        (noteSheet.note.authorHandle && c.handle === noteSheet.note.authorHandle),
    );
    return match?.storeSlug ?? null;
  }, [creators, noteSheet]);

  const headerElement = useMemo(
    () => (
      <TerasFeedHeader
        colors={colors}
        userId={userId}
        userFullName={bootstrap?.user.fullName}
        userAvatarUrl={bootstrap?.user.avatarUrl}
        handleDisplayName={handleDisplayName}
        tab={tab}
        myNote={myNote}
        communityNotes={communityNotes}
        activeNoteId={noteSheet.open && noteSheet.mode === "view" ? noteSheet.note.id : null}
        shelfProducts={shelfProducts}
        onOpenCompose={openCompose}
        onPressMyNote={handlePressMyNote}
        onPressCommunityNote={handlePressCommunityNote}
      />
    ),
    [
      bootstrap?.user.avatarUrl,
      bootstrap?.user.fullName,
      colors,
      communityNotes,
      handleDisplayName,
      handlePressCommunityNote,
      handlePressMyNote,
      myNote,
      noteSheet,
      openCompose,
      shelfProducts,
      tab,
      userId,
    ],
  );

  const renderFeedItem = useCallback(
    ({ item, index }: { item: TerasPostDTO; index: number }) => (
      <View>
        <TerasPostCard
          item={item}
          currentUserId={userId}
          currentUserName={bootstrap?.user.fullName}
          currentUserAvatarUrl={bootstrap?.user.avatarUrl}
          isVisible={visiblePostId === item.id && screenFocused}
          onOpenThread={handleOpenThread}
          onEngage={handleEngage}
          onFollow={handleFollow}
          onSelectTag={handleSelectTag}
          onDelete={handleDeletePost}
          onExpandReel={handleExpandReel}
          onOpenComments={handleOpenComments}
          onOpenMenu={handleOpenMenu}
          onOpenShare={handleOpenShare}
          onOpenMedia={handleOpenMedia}
        />

        {tab === "for_you" && index === 1 && creators.length > 0 ? (
          <View style={[styles.creatorsBand, { borderBottomColor: monoBorder }]}>
            <View style={styles.creatorsHead}>
              <Text style={[styles.creatorsTitle, { color: monoFg }]}>Saran untuk diikuti</Text>
              <Pressable hitSlop={8} onPress={() => router.navigate("/home" as never)}>
                <Text style={[styles.creatorsSeeAll, { color: colors.brandInk }]}>Marketplace</Text>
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
                    accessibilityRole="button"
                    accessibilityLabel={c.followedByMe ? `Berhenti mengikuti ${c.displayName}` : `Ikuti ${c.displayName}`}
                    hitSlop={4}
                    onPress={() => {
                      hapticTick();
                      handleFollow(c.id);
                    }}
                    style={({ pressed }) => [
                      styles.creatorFollowBtn,
                      c.followedByMe
                        ? {
                            backgroundColor: "transparent",
                            borderWidth: 1,
                            borderColor: colors.borderStrong,
                          }
                        : { backgroundColor: colors.primary },
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <Text
                      style={{
                        fontFamily: FONTS.bodySemi,
                        fontSize: 12,
                        color: c.followedByMe ? monoFg : colors.primaryForeground,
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
      colors.borderStrong,
      colors.brandInk,
      colors.info,
      colors.primary,
      colors.primaryForeground,
      colors.terasComposeBg,
      creators,
      handleDeletePost,
      handleEngage,
      handleExpandReel,
      handleFollow,
      handleOpenComments,
      handleOpenMedia,
      handleOpenMenu,
      handleOpenShare,
      handleOpenThread,
      handleSelectTag,
      monoBorder,
      monoFg,
      monoMuted,
      screenFocused,
      surfaceBg,
      tab,
      userId,
      visiblePostId,
    ],
  );

  const handleEndReached = useCallback(() => {
    if (feedQ.hasNextPage && !feedQ.isFetchingNextPage) {
      void feedQ.fetchNextPage();
    }
  }, [feedQ]);

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasHeaderAndDrawer scrolled={scrolled} onBrandPress={handleBrandPress} />
      <AppUpdateBanner />

      {/* Flush Tabs + Search Trigger */}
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
                  hapticTick();
                  setTab(t.id);
                  setActiveTag(null);
                }}
                style={[
                  styles.tabBtn,
                  { borderBottomColor: active ? colors.brandInk : "transparent" },
                ]}
              >
                <Text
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
          onPress={() => {
            hapticTick();
            setSearchOpen((v) => !v);
          }}
          style={[
            styles.tabSearchBtn,
            searchOpen && { backgroundColor: colors.terasComposeBg },
          ]}
        >
          <Search size={18} color={monoFg} strokeWidth={1.9} />
        </Pressable>
      </View>

      {searchOpen ? (
        <View
          style={[
            styles.searchBand,
            { borderBottomColor: monoBorder, backgroundColor: colors.terasCanvas },
          ]}
        >
          <View
            style={[
              styles.searchPill,
              { backgroundColor: surfaceBg, borderColor: colors.borderStrong },
            ]}
          >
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
                accessibilityRole="button"
                accessibilityLabel="Bersihkan pencarian"
                hitSlop={8}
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

      {activeTag ? (
        <View
          style={[
            styles.activeTagBar,
            { borderBottomColor: monoBorder, backgroundColor: colors.brandInkSoft },
          ]}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Hash size={14} color={colors.brandInk} />
            <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13, color: colors.brandInk }}>
              #{activeTag}
            </Text>
          </View>
          <Pressable hitSlop={8} onPress={() => setActiveTag(null)}>
            <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: monoFg }}>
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
              currentUserName={bootstrap?.user.fullName}
              currentUserAvatarUrl={bootstrap?.user.avatarUrl}
              refreshing={feedQ.isRefetching && !feedQ.isFetchingNextPage}
              onRefresh={() => void feedQ.refetch()}
              onEngage={handleEngage}
              onFollow={handleFollow}
            />
          ) : (
            <View
              style={{
                flex: 1,
                justifyContent: "center",
                padding: 20,
                backgroundColor: colors.terasCanvas,
              }}
            >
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
          data={posts}
          estimatedItemSize={240}
          drawDistance={800}
          keyExtractor={keyExtractor}
          getItemType={getItemType}
          extraData={visiblePostId}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={viewabilityConfig}
          onScroll={handleScroll}
          scrollEventThrottle={32}
          onEndReached={handleEndReached}
          onEndReachedThreshold={0.5}
          contentContainerStyle={{ paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={feedQ.isRefetching && !feedQ.isFetchingNextPage}
              onRefresh={() => {
                void feedQ.refetch();
                void notesQ.refetch();
                void creatorsQ.refetch();
              }}
              tintColor={monoFg}
            />
          }
          ListHeaderComponent={headerElement}
          renderItem={renderFeedItem}
          ListFooterComponent={
            feedQ.isFetchingNextPage ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={colors.brandInk} />
                <Text style={[styles.footerText, { color: monoMuted }]}>
                  Memuat utas berikutnya...
                </Text>
              </View>
            ) : null
          }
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
                    actionLabel={
                      tab === "bounty" ? "Buat permintaan #dicari" : "Tulis utas pertama"
                    }
                    onAction={() => openCompose(tab === "bounty" ? "bounty" : "default")}
                  />
                )}
              </View>
            )
          }
        />
      )}

      {/* Native Social Sheets & Viewers */}
      <TerasCommentsSheet
        visible={Boolean(commentsPost)}
        post={commentsPost}
        currentUserId={userId}
        currentUserName={bootstrap?.user.fullName}
        currentUserAvatarUrl={bootstrap?.user.avatarUrl}
        onClose={() => setCommentsPostId(null)}
      />

      <TerasPostMenuSheet
        visible={Boolean(menuPost)}
        post={menuPost}
        currentUserId={userId}
        onClose={() => setMenuPostId(null)}
        onEngage={handleEngage}
        onFollow={handleFollow}
        onDelete={handleDeletePost}
      />

      <TerasShareSheet
        visible={Boolean(sharePost)}
        post={sharePost}
        onClose={() => setSharePostId(null)}
        onEngage={userId ? handleEngage : undefined}
      />

      <TerasMediaLightbox
        visible={Boolean(lightbox)}
        media={lightbox?.media ?? []}
        initialIndex={lightbox?.index ?? 0}
        onClose={() => setLightbox(null)}
        onShare={() => {
          if (lightbox?.post) {
            const p = lightbox.post;
            setLightbox(null);
            setSharePostId(p.id);
          }
        }}
      />

      <TerasNoteSheet
        visible={noteSheet.open}
        mode={noteSheet.open ? noteSheet.mode : "view"}
        note={noteSheet.open && noteSheet.mode === "view" ? noteSheet.note : null}
        myNote={myNote}
        storeSlug={viewedNoteStoreSlug}
        saving={saveNoteMut.isPending}
        deleting={deleteNoteMut.isPending}
        onClose={() => setNoteSheet({ open: false })}
        onEdit={() => setNoteSheet({ open: true, mode: "edit" })}
        onSave={(body, mood) => saveNoteMut.mutate({ body, mood })}
        onDelete={() => deleteNoteMut.mutate()}
      />

      <ReelsViewerModal
        visible={Boolean(expandedReelId)}
        reels={reelsInFeed}
        initialPostId={expandedReelId}
        currentUserId={userId}
        currentUserName={bootstrap?.user.fullName}
        currentUserAvatarUrl={bootstrap?.user.avatarUrl}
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
    minHeight: 44,
    paddingHorizontal: 12,
    justifyContent: "center",
    borderBottomWidth: 2,
  },
  tabSearchBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.full,
    marginRight: 2,
  },
  searchBand: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchPill: {
    minHeight: 42,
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
    fontSize: 14,
  },
  activeTagBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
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
    width: 40,
    height: 40,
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
    gap: 16,
    paddingTop: 2,
  },
  composeMiniIcon: {
    paddingVertical: 4,
    paddingRight: 2,
  },
  composePostPill: {
    minHeight: 34,
    paddingHorizontal: 15,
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
    width: 84,
    alignItems: "center",
  },
  noteBubble: {
    minHeight: 34,
    maxWidth: 84,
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
    fontSize: 9.5,
    letterSpacing: 0.2,
    marginBottom: 1,
  },
  noteBody: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
    lineHeight: 14,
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
    width: 20,
    height: 20,
    borderRadius: RADIUS.full,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  noteAuthor: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
    marginTop: 5,
    maxWidth: 82,
    textAlign: "center",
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
    fontSize: 12.5,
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
    width: 162,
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
    fontSize: 11,
  },
  etalaseName: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    lineHeight: 17.5,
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
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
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
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  creatorsRow: {
    paddingHorizontal: 16,
    gap: 10,
  },
  creatorCard: {
    width: 152,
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
    minHeight: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  footerLoader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 18,
  },
  footerText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
});
