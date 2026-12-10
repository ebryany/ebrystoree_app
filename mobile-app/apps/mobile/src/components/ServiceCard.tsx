import React, { useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import {
  Briefcase,
  Clock,
  MessagesSquare,
  RotateCcw,
  ShieldCheck,
} from "lucide-react-native";
import { formatIDR, toSafeUiErrorMessage, type ServiceCardDTO } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";
import { useSessionStore } from "../store/sessionStore";
import { openQuickCheckout } from "./QuickCheckoutSheet";
import { appAlert } from "./FeedbackHost";
import { hapticLight } from "../services/haptics";

/**
 * Porting 1:1 dari `ServiceTile` (`src/components/home/service-tile.tsx`):
 * - Media 16:10 di atas `surfaceSelected`, fallback ikon `Briefcase` + "Jasa seller"
 * - Pil kategori putih di sudut kiri atas (`Tugas Harian`, `Makalah`, dll.)
 * - Judul -> harga terracotta -> chip `X hari` & `X revisi` -> baris `Dana ditahan sampai selesai`
 * - Baris toko dengan avatar lingkaran -> baris CTA `[Chat Icon Button]` + `[Pesan jasa]`.
 */
export const ServiceCard = React.memo(function ServiceCard({
  item,
  onPress,
}: {
  item: ServiceCardDTO;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const storeInitial = (item.storeName.trim()[0] ?? "T").toUpperCase();

  const [startingChat, setStartingChat] = useState(false);
  const chatLockRef = useRef(false);

  async function handleChatStore() {
    if (chatLockRef.current) return;
    if (!userId) {
      router.push("/(auth)/login");
      return;
    }
    if (!item.storeId) {
      onPress();
      return;
    }
    chatLockRef.current = true;
    setStartingChat(true);
    hapticLight();
    try {
      const res = await apiRequest<{ inquiryId: string }>("/v1/chats/start", {
        method: "POST",
        body: {
          storeId: item.storeId,
          serviceId: item.id,
          subject: `Tanya jasa: ${item.name}`.slice(0, 150),
          initialMessage: `Halo kak, saya tertarik dengan jasa "${item.name}". Boleh diskusi kebutuhannya?`,
        },
      });
      if (res.data?.inquiryId) {
        router.push(`/chat/${res.data.inquiryId}?mode=customer`);
      }
    } catch (err) {
      appAlert("Gagal membuka chat", toSafeUiErrorMessage(err));
    } finally {
      chatLockRef.current = false;
      setStartingChat(false);
    }
  }

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
        },
      ]}
    >
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${item.name}, ${formatIDR(item.price)}, ${item.durationDays ?? 1} hari, ${item.revisionLimit ?? 1} revisi, toko ${item.storeName}`}
        accessibilityHint="Buka detail jasa"
        style={({ pressed }) => [{ flex: 1 }, pressed && styles.pressed]}
      >
        <View
          style={[
            styles.thumbWrap,
            { backgroundColor: colors.surface, borderBottomColor: colors.border },
          ]}
        >
          {item.thumbnailUrl ? (
            <Image
              source={{ uri: item.thumbnailUrl }}
              style={styles.thumb}
              contentFit="cover"
              transition={120}
              cachePolicy="memory-disk"
            />
          ) : (
            <View style={styles.fallbackWrap}>
              <Briefcase size={26} color={colors.mutedForeground} strokeWidth={1.75} />
              <Text style={[styles.fallbackTag, { color: colors.mutedForeground }]}>
                Jasa seller
              </Text>
            </View>
          )}

          <View
            style={[
              styles.categoryBadge,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.categoryText, { color: colors.foreground }]} numberOfLines={1}>
              {item.categoryName || "Jasa seller"}
            </Text>
          </View>
        </View>

        <View style={styles.body}>
          <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={2}>
            {item.name}
          </Text>

          <Text style={[styles.price, TYPOGRAPHY.tabular, { color: colors.price }]} numberOfLines={1}>
            {formatIDR(item.price)}
          </Text>

          <View style={styles.slaRow}>
            <View style={[styles.slaChip, { backgroundColor: colors.surface }]}>
              <Clock size={11} color={colors.primary} />
              <Text style={[styles.slaText, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                {item.durationDays ?? 1} hari
              </Text>
            </View>

            <View style={[styles.slaChip, { backgroundColor: colors.surface }]}>
              <RotateCcw size={11} color={colors.primary} />
              <Text style={[styles.slaText, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                {item.revisionLimit ?? 1} revisi
              </Text>
            </View>
          </View>

          <View style={styles.trustRow}>
            <ShieldCheck size={12.5} color={colors.primary} />
            <Text style={[styles.trustText, { color: colors.primary }]} numberOfLines={1}>
              Dana ditahan sampai selesai
            </Text>
          </View>

          <Pressable
            disabled={!item.storeSlug}
            accessibilityRole="button"
            accessibilityLabel={`Buka toko ${item.storeName}`}
            hitSlop={{ top: 8, bottom: 8 }}
            onPress={(e) => {
              e.stopPropagation();
              if (item.storeSlug) router.push(`/store/${item.storeSlug}`);
            }}
            style={({ pressed }) => [
              styles.storeFooter,
              { borderTopColor: colors.border },
              pressed && styles.pressed,
            ]}
          >
            {item.storeLogoUrl ? (
              <Image
                source={{ uri: item.storeLogoUrl }}
                style={[styles.storeAvatar, { borderColor: colors.border }]}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            ) : (
              <View style={[styles.storeInitial, { backgroundColor: colors.surfaceSelected }]}>
                <Text style={[styles.storeInitialText, { color: colors.primary }]}>
                  {storeInitial}
                </Text>
              </View>
            )}
            <Text style={[styles.storeName, { color: colors.foreground }]} numberOfLines={1}>
              {item.storeName}
            </Text>
          </Pressable>
        </View>
      </Pressable>

      {/* Baris Aksi Bawah Kartu: [Chat Icon Button] + [Pesan jasa] */}
      <View style={styles.ctaRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Chat toko ${item.storeName}`}
          accessibilityState={{ busy: startingChat, disabled: startingChat }}
          disabled={startingChat}
          onPress={() => void handleChatStore()}
          style={({ pressed }) => [
            styles.chatIconBtn,
            { backgroundColor: colors.card, borderColor: colors.border },
            pressed && styles.pressed,
          ]}
        >
          {startingChat ? (
            <ActivityIndicator size="small" color={colors.foreground} />
          ) : (
            <MessagesSquare size={16} color={colors.foreground} strokeWidth={1.9} />
          )}
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Pesan jasa ${item.name}`}
          onPress={() => {
            hapticLight();
            openQuickCheckout({
              kind: "service",
              id: item.id,
              name: item.name,
              price: item.price,
              durationDays: item.durationDays,
              revisionLimit: item.revisionLimit,
              thumbnailUrl: item.thumbnailUrl,
              storeId: item.storeId,
              storeName: item.storeName,
              storeSlug: item.storeSlug,
            });
          }}
          style={({ pressed }) => [
            styles.orderBtn,
            { backgroundColor: colors.primary },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.orderBtnText, { color: colors.primaryForeground }]}>
            Pesan jasa
          </Text>
        </Pressable>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  pressed: { opacity: 0.86, transform: [{ scale: 0.985 }] },
  card: {
    flex: 1,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    overflow: "hidden",
    justifyContent: "space-between",
  },
  thumbWrap: {
    width: "100%",
    aspectRatio: 1.55,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  thumb: {
    width: "100%",
    height: "100%",
  },
  fallbackWrap: {
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  fallbackTag: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
  },
  categoryBadge: {
    position: "absolute",
    top: 8,
    left: 8,
    maxWidth: "85%",
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
    borderWidth: 1,
  },
  categoryText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
  },
  body: {
    padding: 10.5,
    gap: 5,
    flex: 1,
  },
  name: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    lineHeight: 18,
  },
  price: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
  slaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 5,
  },
  slaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3.5,
    paddingHorizontal: 6.5,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  slaText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
  },
  trustRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  trustText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
  },
  storeFooter: {
    marginTop: "auto",
    paddingTop: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  storeAvatar: {
    width: 22,
    height: 22,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  storeInitial: {
    width: 22,
    height: 22,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  storeInitialText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
  },
  storeName: {
    flex: 1,
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  ctaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10.5,
    paddingBottom: 10.5,
  },
  chatIconBtn: {
    width: 44,
    minHeight: 44,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  orderBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADIUS.control,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  orderBtnText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
});
