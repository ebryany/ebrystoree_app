import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import {
  Briefcase,
  Check,
  CheckCheck,
  FileText,
  MapPin,
  Mic,
  Package,
  Play,
} from "lucide-react-native";
import {
  formatIDR,
  safeExternalHref,
  shortChatTime,
  toStorePresence,
  type ChatAttachmentDTO,
  type ChatMessageDTO,
  type ChatThreadSummaryDTO,
} from "@ebrystore/shared";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${bytes} B`;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.max(0, Math.round(sec % 60));
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Item baris daftar percakapan bergaya Facebook Messenger modern monokrom:
 * avatar 56px + indikator aktif, hierarki tipografi unread tebal, waktu tabular,
 * dan badge jumlah pesan belum dibaca Obsidian.
 */
export const ChatListItem = React.memo(function ChatListItem({
  item,
  online,
  onPress,
}: {
  item: ChatThreadSummaryDTO;
  online?: boolean;
  onPress: () => void;
}) {
  const { colors, isDark } = useTheme();
  const initial = (item.partnerName.trim()[0] ?? "?").toUpperCase();
  const hasUnread = item.unreadCount > 0;
  const isClosed = item.status === "closed";
  const isOnline =
    !isClosed &&
    (online !== undefined
      ? online
      : toStorePresence({
          online: item.partnerOnline,
          lastSeenAt: item.partnerLastSeenAt,
        }).online);
  const showSubjectTag =
    Boolean(item.subject) &&
    item.subject.trim().toLowerCase() !== item.partnerName.trim().toLowerCase();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Buka percakapan dengan ${item.partnerName}`}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed
            ? isDark
              ? "rgba(255,255,255,0.05)"
              : "#F5F7FA"
            : colors.terasCanvas,
        },
      ]}
    >
      <View style={styles.avatarWrap}>
        <View
          style={[
            styles.avatar,
            {
              backgroundColor: isDark ? "#202026" : "#EEF1F5",
              borderColor: hasUnread ? colors.primary : "transparent",
              borderWidth: hasUnread ? 1.75 : 0,
            },
          ]}
        >
          {item.partnerAvatarUrl ? (
            <Image
              source={{ uri: item.partnerAvatarUrl }}
              style={styles.avatarImg}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : (
            <Text style={[styles.initial, { color: colors.foreground }]}>{initial}</Text>
          )}
        </View>
        {isOnline ? (
          <View
            style={[
              styles.onlineDot,
              {
                backgroundColor: "#22C55E",
                borderColor: colors.terasCanvas,
              },
            ]}
          />
        ) : null}
      </View>

      <View style={[styles.content, { borderBottomColor: colors.border }]}>
        <View style={styles.headerLine}>
          <View style={styles.nameRow}>
            <Text
              style={[
                styles.partner,
                {
                  color: colors.foreground,
                  fontFamily: hasUnread ? FONTS.bodyBold : FONTS.bodySemi,
                },
              ]}
              numberOfLines={1}
            >
              {item.partnerName}
            </Text>
            {isClosed ? (
              <View
                style={[
                  styles.closedChip,
                  { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#EEF1F5" },
                ]}
              >
                <Text style={[styles.closedChipText, { color: colors.mutedForeground }]}>
                  Selesai
                </Text>
              </View>
            ) : null}
          </View>
          <Text
            style={[
              styles.time,
              TYPOGRAPHY.tabular,
              {
                color: hasUnread ? colors.foreground : colors.mutedForeground,
                fontFamily: hasUnread ? FONTS.bodyBold : FONTS.body,
              },
            ]}
          >
            {shortChatTime(item.lastMessageAt)}
          </Text>
        </View>

        <View style={styles.previewLine}>
          <View style={styles.previewLeft}>
            {item.lastMessageMine && item.lastMessageBody ? (
              item.lastMessageRead ? (
                <CheckCheck size={14} color={colors.foreground} strokeWidth={2.2} />
              ) : (
                <Check size={13.5} color={colors.mutedForeground} strokeWidth={2} />
              )
            ) : null}
            <Text
              style={[
                styles.preview,
                {
                  color: hasUnread ? colors.foreground : colors.mutedForeground,
                  fontFamily: hasUnread ? FONTS.bodySemi : FONTS.body,
                },
              ]}
              numberOfLines={1}
            >
              {item.lastMessageMine && item.lastMessageBody
                ? `Anda: ${item.lastMessageBody}`
                : item.lastMessageBody || "Mulai percakapan baru"}
            </Text>
          </View>

          {hasUnread ? (
            <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
              <Text
                style={[
                  styles.unreadText,
                  TYPOGRAPHY.tabular,
                  { color: colors.primaryForeground },
                ]}
              >
                {item.unreadCount > 99 ? "99+" : item.unreadCount}
              </Text>
            </View>
          ) : null}
        </View>

        {showSubjectTag ? (
          <Text style={[styles.subject, { color: colors.mutedForeground }]} numberOfLines={1}>
            {item.subject}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
});

function AttachmentView({
  attachment,
  signedUrls,
  onOpenUrl,
  onOpenProduct,
}: {
  attachment: ChatAttachmentDTO;
  signedUrls?: Record<string, string>;
  onOpenUrl?: (url: string) => void;
  onOpenProduct?: (slug: string) => void;
}) {
  const { colors, isDark } = useTheme();
  const cardBg = isDark ? "#17181D" : "#FFFFFF";

  if (attachment.kind === "image") {
    const uri = safeExternalHref(signedUrls?.[attachment.path] ?? null);
    return (
      <Pressable
        disabled={!uri || !onOpenUrl}
        onPress={() => uri && onOpenUrl?.(uri)}
        style={[styles.attImageWrap, { backgroundColor: colors.muted }]}
      >
        {uri ? (
          <Image
            source={{ uri }}
            style={styles.attImage}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        ) : (
          <Text style={{ fontSize: 12, color: colors.mutedForeground, padding: 16 }}>
            Memuat gambar...
          </Text>
        )}
      </Pressable>
    );
  }

  if (attachment.kind === "gallery") {
    return (
      <View style={styles.galleryGrid}>
        {attachment.items.map((it) => {
          const uri = safeExternalHref(signedUrls?.[it.path] ?? null);
          return (
            <Pressable
              key={it.path}
              disabled={!uri || !onOpenUrl}
              onPress={() => uri && onOpenUrl?.(uri)}
              style={[styles.galleryTile, { backgroundColor: colors.muted }]}
            >
              {uri ? (
                <Image
                  source={{ uri }}
                  style={styles.galleryImg}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : null}
            </Pressable>
          );
        })}
      </View>
    );
  }

  if (attachment.kind === "audio") {
    const uri = safeExternalHref(signedUrls?.[attachment.path] ?? null);
    return (
      <Pressable
        disabled={!uri || !onOpenUrl}
        onPress={() => uri && onOpenUrl?.(uri)}
        style={[styles.attChip, { backgroundColor: cardBg, borderColor: colors.border }]}
      >
        <View style={[styles.audioIcon, { backgroundColor: colors.primary }]}>
          {uri ? (
            <Play size={13} color={colors.primaryForeground} fill={colors.primaryForeground} />
          ) : (
            <Mic size={13} color={colors.primaryForeground} />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13, fontFamily: FONTS.bodyBold, color: colors.foreground }}>
            Pesan Suara
          </Text>
          <Text style={[{ fontSize: 11.5, color: colors.mutedForeground }, TYPOGRAPHY.tabular]}>
            {formatDuration(attachment.durationSec)} · {formatFileSize(attachment.size)}
          </Text>
        </View>
      </Pressable>
    );
  }

  if (attachment.kind === "file") {
    const uri = safeExternalHref(signedUrls?.[attachment.path] ?? null);
    return (
      <Pressable
        disabled={!uri || !onOpenUrl}
        onPress={() => uri && onOpenUrl?.(uri)}
        style={[styles.attChip, { backgroundColor: cardBg, borderColor: colors.border }]}
      >
        <View
          style={[
            styles.fileIconOrb,
            { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#F2F4F7" },
          ]}
        >
          <FileText size={16} color={colors.foreground} />
        </View>
        <View style={{ flex: 1 }}>
          <Text
            style={{ fontSize: 13, fontFamily: FONTS.bodyBold, color: colors.foreground }}
            numberOfLines={1}
          >
            {attachment.name}
          </Text>
          <Text style={{ fontSize: 11.5, color: colors.mutedForeground }}>
            {formatFileSize(attachment.size)} · Ketuk untuk unduh
          </Text>
        </View>
      </Pressable>
    );
  }

  if (attachment.kind === "product") {
    const thumb = safeExternalHref(attachment.thumbnailUrl ?? null);
    return (
      <Pressable
        disabled={!attachment.slug || !onOpenProduct}
        onPress={() => attachment.slug && onOpenProduct?.(attachment.slug)}
        style={[styles.attChip, { backgroundColor: cardBg, borderColor: colors.border }]}
      >
        {thumb ? (
          <Image source={{ uri: thumb }} style={styles.attThumb} contentFit="cover" />
        ) : (
          <View
            style={[
              styles.fileIconOrb,
              { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#F2F4F7" },
            ]}
          >
            <Package size={16} color={colors.foreground} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text
            style={{ fontSize: 13, fontFamily: FONTS.bodyBold, color: colors.foreground }}
            numberOfLines={1}
          >
            {attachment.name ?? "Produk Ebrystore"}
          </Text>
          {attachment.price != null ? (
            <Text
              style={[
                { fontSize: 12, fontFamily: FONTS.bodyBold, color: colors.foreground },
                TYPOGRAPHY.tabular,
              ]}
            >
              {formatIDR(attachment.discountPrice ?? attachment.price)}
            </Text>
          ) : null}
        </View>
      </Pressable>
    );
  }

  if (attachment.kind === "service") {
    return (
      <View style={[styles.attChip, { backgroundColor: cardBg, borderColor: colors.border }]}>
        <View
          style={[
            styles.fileIconOrb,
            { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#F2F4F7" },
          ]}
        >
          <Briefcase size={16} color={colors.foreground} />
        </View>
        <View style={{ flex: 1 }}>
          <Text
            style={{ fontSize: 13, fontFamily: FONTS.bodyBold, color: colors.foreground }}
            numberOfLines={1}
          >
            {attachment.name ?? "Layanan Jasa"}
          </Text>
          {attachment.price != null ? (
            <Text style={[{ fontSize: 12, color: colors.mutedForeground }, TYPOGRAPHY.tabular]}>
              {formatIDR(attachment.price)}
              {attachment.durationDays ? ` · ${attachment.durationDays} hari` : ""}
            </Text>
          ) : null}
        </View>
      </View>
    );
  }

  if (attachment.kind === "location") {
    return (
      <View style={[styles.attChip, { backgroundColor: cardBg, borderColor: colors.border }]}>
        <MapPin size={16} color={colors.foreground} />
        <Text style={{ flex: 1, fontSize: 12.5, color: colors.foreground }} numberOfLines={2}>
          {attachment.label ||
            attachment.address ||
            `${attachment.lat.toFixed(4)}, ${attachment.lng.toFixed(4)}`}
        </Text>
      </View>
    );
  }

  return null;
}

/**
 * Gelembung pesan bergaya Messenger modern monokrom:
 * - Keluar (mine): Obsidian solid (putih di dark mode) dengan kontras tinggi & sudut ekor halus.
 * - Masuk (!mine): Abu sejuk lembut tanpa garis tepi berat + avatar mungil mitra opsional.
 */
export const ChatBubble = React.memo(function ChatBubble({
  message,
  mine,
  read,
  partnerName,
  partnerAvatarUrl,
  showPartnerAvatar = false,
  signedUrls,
  onOpenUrl,
  onOpenProduct,
}: {
  message: ChatMessageDTO;
  mine: boolean;
  read: boolean;
  partnerName?: string;
  partnerAvatarUrl?: string | null;
  showPartnerAvatar?: boolean;
  signedUrls?: Record<string, string>;
  onOpenUrl?: (url: string) => void;
  onOpenProduct?: (slug: string) => void;
}) {
  const { colors, isDark } = useTheme();
  const deleted = Boolean(message.deletedAt);
  const time = new Date(message.createdAt).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });

  if (message.isSystem) {
    return (
      <View style={styles.systemWrap}>
        <View
          style={[
            styles.systemPillWrap,
            {
              backgroundColor: isDark ? "rgba(255,255,255,0.06)" : "#F2F4F7",
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.systemPill, { color: colors.mutedForeground }]}>{message.body}</Text>
        </View>
      </View>
    );
  }

  const showText = deleted || message.body.trim().length > 0;
  const bubbleBg = mine ? colors.primary : isDark ? "#202026" : "#F0F2F5";
  const bubbleFg = mine ? colors.primaryForeground : colors.foreground;
  const metaFg = mine
    ? isDark
      ? "rgba(10,10,10,0.56)"
      : "rgba(255,255,255,0.66)"
    : colors.mutedForeground;
  const tickReadFg = mine
    ? isDark
      ? "#0A0A0A"
      : "#FFFFFF"
    : colors.foreground;
  const initial = (partnerName?.trim()[0] ?? "T").toUpperCase();

  return (
    <View style={[styles.bubbleRow, { justifyContent: mine ? "flex-end" : "flex-start" }]}>
      {!mine ? (
        <View style={styles.miniAvatarSlot}>
          {showPartnerAvatar ? (
            <View
              style={[
                styles.miniAvatar,
                { backgroundColor: isDark ? "#23232A" : "#E8ECF1" },
              ]}
            >
              {partnerAvatarUrl ? (
                <Image
                  source={{ uri: partnerAvatarUrl }}
                  style={styles.miniAvatarImg}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : (
                <Text style={[styles.miniAvatarText, { color: colors.foreground }]}>
                  {initial}
                </Text>
              )}
            </View>
          ) : null}
        </View>
      ) : null}

      <View
        style={[
          styles.bubble,
          {
            backgroundColor: bubbleBg,
            borderBottomRightRadius: mine ? 6 : 20,
            borderBottomLeftRadius: mine ? 20 : 6,
          },
        ]}
      >
        {!deleted && message.attachment ? (
          <AttachmentView
            attachment={message.attachment}
            signedUrls={signedUrls}
            onOpenUrl={onOpenUrl}
            onOpenProduct={onOpenProduct}
          />
        ) : null}

        {showText ? (
          <Text
            style={[
              styles.bubbleText,
              {
                color: bubbleFg,
                fontStyle: deleted ? "italic" : "normal",
                opacity: deleted ? 0.72 : 1,
              },
            ]}
          >
            {deleted ? "Pesan ini dihapus" : message.body}
          </Text>
        ) : null}

        <View style={styles.bubbleMeta}>
          {message.editedAt && !deleted ? (
            <Text style={[styles.metaClock, { color: metaFg }]}>Diedit</Text>
          ) : null}
          <Text style={[styles.metaClock, TYPOGRAPHY.tabular, { color: metaFg }]}>{time}</Text>
          {mine ? (
            read ? (
              <CheckCheck size={13.5} color={tickReadFg} strokeWidth={2.3} />
            ) : (
              <Check size={13} color={metaFg} strokeWidth={2} />
            )
          ) : null}
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: SPACING.block,
    paddingRight: SPACING.block,
    minHeight: 78,
    gap: 13,
  },
  avatarWrap: {
    position: "relative",
    width: 56,
    height: 56,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImg: {
    width: 56,
    height: 56,
  },
  initial: {
    fontFamily: FONTS.displayBold,
    fontSize: 19,
  },
  onlineDot: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 15,
    height: 15,
    borderRadius: 7.5,
    borderWidth: 2.5,
  },
  content: {
    flex: 1,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  headerLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  nameRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  partner: {
    fontSize: 15.5,
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  closedChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
  },
  closedChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 10,
  },
  time: {
    fontSize: 11.5,
  },
  subject: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    marginTop: 1,
  },
  previewLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  previewLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  preview: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 18,
  },
  unreadBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: RADIUS.full,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
  },
  systemWrap: {
    alignItems: "center",
    marginVertical: 8,
    paddingHorizontal: 20,
  },
  systemPillWrap: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
  },
  systemPill: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
    textAlign: "center",
  },
  bubbleRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    marginVertical: 3,
    paddingHorizontal: 12,
    gap: 7,
  },
  miniAvatarSlot: {
    width: 26,
    alignItems: "center",
    justifyContent: "flex-end",
  },
  miniAvatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  miniAvatarImg: {
    width: 26,
    height: 26,
  },
  miniAvatarText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
  },
  bubble: {
    maxWidth: "78%",
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    gap: 6,
  },
  bubbleText: {
    fontFamily: FONTS.body,
    fontSize: 14.5,
    lineHeight: 20.5,
  },
  bubbleMeta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    marginTop: 1,
  },
  metaClock: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 10.5,
  },
  attImageWrap: {
    borderRadius: 14,
    overflow: "hidden",
    minWidth: 180,
    minHeight: 120,
  },
  attImage: {
    width: 224,
    height: 168,
  },
  galleryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
    width: 220,
  },
  galleryTile: {
    width: 108,
    height: 108,
    borderRadius: 10,
    overflow: "hidden",
  },
  galleryImg: {
    width: 108,
    height: 108,
  },
  attChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 9,
    minWidth: 196,
  },
  fileIconOrb: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  audioIcon: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  attThumb: {
    width: 40,
    height: 40,
    borderRadius: 8,
  },
});
