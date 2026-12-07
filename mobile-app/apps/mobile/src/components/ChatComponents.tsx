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
  type ChatAttachmentDTO,
  type ChatMessageDTO,
  type ChatThreadSummaryDTO,
} from "@ebrystore/shared";
import { RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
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

export function ChatListItem({
  item,
  onPress,
}: {
  item: ChatThreadSummaryDTO;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const initial = (item.partnerName.trim()[0] ?? "?").toUpperCase();
  const hasUnread = item.unreadCount > 0;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed ? colors.muted : colors.card,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <View style={[styles.avatar, { backgroundColor: colors.muted }]}>
        {item.partnerAvatarUrl ? (
          <Image
            source={{ uri: item.partnerAvatarUrl }}
            style={styles.avatarImg}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        ) : (
          <Text style={[styles.initial, { color: colors.primary }]}>{initial}</Text>
        )}
      </View>

      <View style={styles.content}>
        <View style={styles.headerLine}>
          <Text style={[styles.partner, { color: colors.foreground }]} numberOfLines={1}>
            {item.partnerName}
          </Text>
          <Text
            style={[
              styles.time,
              TYPOGRAPHY.tabular,
              {
                color: hasUnread ? colors.primary : colors.mutedForeground,
                fontWeight: hasUnread ? "700" : "400",
              },
            ]}
          >
            {shortChatTime(item.lastMessageAt)}
          </Text>
        </View>

        <Text style={[styles.subject, { color: colors.mutedForeground }]} numberOfLines={1}>
          {item.subject}
        </Text>

        <View style={styles.previewLine}>
          <View style={styles.previewLeft}>
            {item.lastMessageMine && item.lastMessageBody ? (
              item.lastMessageRead ? (
                <CheckCheck size={15} color={colors.chatTickRead} />
              ) : (
                <Check size={14} color={colors.mutedForeground} />
              )
            ) : null}
            <Text
              style={[
                styles.preview,
                {
                  color: hasUnread ? colors.foreground : colors.mutedForeground,
                  fontWeight: hasUnread ? "600" : "400",
                },
              ]}
              numberOfLines={1}
            >
              {item.lastMessageBody || "Belum ada pesan"}
            </Text>
          </View>

          {hasUnread ? (
            <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
              <Text style={[styles.unreadText, TYPOGRAPHY.tabular, { color: colors.primaryForeground }]}>
                {item.unreadCount > 99 ? "99+" : item.unreadCount}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

function AttachmentView({
  attachment,
  mine,
  signedUrls,
  onOpenUrl,
  onOpenProduct,
}: {
  attachment: ChatAttachmentDTO;
  mine: boolean;
  signedUrls?: Record<string, string>;
  onOpenUrl?: (url: string) => void;
  onOpenProduct?: (slug: string) => void;
}) {
  const { colors } = useTheme();
  const fg = mine ? colors.chatOutFg : colors.chatInFg;

  if (attachment.kind === "image") {
    const uri = safeExternalHref(signedUrls?.[attachment.path] ?? null);
    return (
      <Pressable
        disabled={!uri || !onOpenUrl}
        onPress={() => uri && onOpenUrl?.(uri)}
        style={[styles.attImageWrap, { backgroundColor: colors.muted }]}
      >
        {uri ? (
          <Image source={{ uri }} style={styles.attImage} contentFit="cover" cachePolicy="memory-disk" />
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
                <Image source={{ uri }} style={styles.galleryImg} contentFit="cover" cachePolicy="memory-disk" />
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
        style={[styles.attChip, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <View style={[styles.audioIcon, { backgroundColor: colors.primary }]}>
          {uri ? (
            <Play size={14} color={colors.primaryForeground} />
          ) : (
            <Mic size={14} color={colors.primaryForeground} />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13, fontWeight: "700", color: colors.foreground }}>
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
        style={[styles.attChip, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <FileText size={18} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13, fontWeight: "700", color: colors.foreground }} numberOfLines={1}>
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
        style={[styles.attChip, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        {thumb ? (
          <Image source={{ uri: thumb }} style={styles.attThumb} contentFit="cover" />
        ) : (
          <Package size={18} color={colors.primary} />
        )}
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13, fontWeight: "700", color: colors.foreground }} numberOfLines={1}>
            {attachment.name ?? "Produk Ebrystore"}
          </Text>
          {attachment.price != null ? (
            <Text style={[{ fontSize: 12, fontWeight: "700", color: colors.primary }, TYPOGRAPHY.tabular]}>
              {formatIDR(attachment.discountPrice ?? attachment.price)}
            </Text>
          ) : null}
        </View>
      </Pressable>
    );
  }

  if (attachment.kind === "service") {
    return (
      <View style={[styles.attChip, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Briefcase size={18} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13, fontWeight: "700", color: colors.foreground }} numberOfLines={1}>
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
      <View style={[styles.attChip, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <MapPin size={16} color={colors.primary} />
        <Text style={{ flex: 1, fontSize: 12.5, color: fg }} numberOfLines={2}>
          {attachment.label || attachment.address || `${attachment.lat.toFixed(4)}, ${attachment.lng.toFixed(4)}`}
        </Text>
      </View>
    );
  }

  return null;
}

export function ChatBubble({
  message,
  mine,
  read,
  signedUrls,
  onOpenUrl,
  onOpenProduct,
}: {
  message: ChatMessageDTO;
  mine: boolean;
  read: boolean;
  signedUrls?: Record<string, string>;
  onOpenUrl?: (url: string) => void;
  onOpenProduct?: (slug: string) => void;
}) {
  const { colors } = useTheme();
  const deleted = Boolean(message.deletedAt);
  const time = new Date(message.createdAt).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });

  if (message.isSystem) {
    return (
      <View style={styles.systemWrap}>
        <Text style={[styles.systemPill, { backgroundColor: colors.card, color: colors.mutedForeground }]}>
          {message.body}
        </Text>
      </View>
    );
  }

  const showText = deleted || message.body.trim().length > 0;

  return (
    <View style={[styles.bubbleRow, { justifyContent: mine ? "flex-end" : "flex-start" }]}>
      <View
        style={[
          styles.bubble,
          {
            backgroundColor: mine ? colors.chatOut : colors.chatIn,
            borderColor: colors.border,
            borderWidth: mine ? 0 : 1,
          },
        ]}
      >
        {!deleted && message.attachment ? (
          <AttachmentView
            attachment={message.attachment}
            mine={mine}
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
                color: mine ? colors.chatOutFg : colors.chatInFg,
                fontStyle: deleted ? "italic" : "normal",
                opacity: deleted ? 0.7 : 1,
              },
            ]}
          >
            {deleted ? "Pesan ini dihapus" : message.body}
          </Text>
        ) : null}

        <View style={styles.bubbleMeta}>
          {message.editedAt && !deleted ? (
            <Text style={[styles.metaClock, { color: colors.mutedForeground }]}>Diedit</Text>
          ) : null}
          <Text style={[styles.metaClock, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
            {time}
          </Text>
          {mine ? (
            read ? (
              <CheckCheck size={14} color={colors.chatTickRead} />
            ) : (
              <Check size={13} color={colors.mutedForeground} />
            )
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING.block,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
    minHeight: 74,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImg: {
    width: 48,
    height: 48,
  },
  initial: {
    fontSize: 16,
    fontWeight: "700",
  },
  content: {
    flex: 1,
    gap: 2,
  },
  headerLine: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
  },
  partner: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: "600",
  },
  time: {
    fontSize: 11.5,
  },
  subject: {
    fontSize: 12,
    fontWeight: "500",
  },
  previewLine: {
    marginTop: 2,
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
  },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: RADIUS.full,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadText: {
    fontSize: 10.5,
    fontWeight: "700",
  },
  systemWrap: {
    alignItems: "center",
    marginVertical: 6,
  },
  systemPill: {
    fontSize: 11.5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADIUS.card,
  },
  bubbleRow: {
    flexDirection: "row",
    marginVertical: 3,
    paddingHorizontal: 12,
  },
  bubble: {
    maxWidth: "82%",
    borderRadius: RADIUS.panel,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 6,
  },
  bubbleText: {
    fontSize: 14.5,
    lineHeight: 20,
  },
  bubbleMeta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
  },
  metaClock: {
    fontSize: 10.5,
  },
  attImageWrap: {
    borderRadius: RADIUS.control,
    overflow: "hidden",
    minWidth: 180,
    minHeight: 120,
  },
  attImage: {
    width: 220,
    height: 165,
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
    borderRadius: 8,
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
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minWidth: 190,
  },
  audioIcon: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  attThumb: {
    width: 38,
    height: 38,
    borderRadius: 6,
  },
});
