import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import {
  Briefcase,
  Check,
  CheckCheck,
  Clock,
  FileText,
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
import { ChatLocationBubbleCard, type SharedLocationPayload } from "./ChatLocationMap";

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
                ? `Kamu: ${item.lastMessageBody}`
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
  mine,
  signedUrls,
  onOpenUrl,
  onOpenProduct,
  onOpenLocationMap,
}: {
  attachment: ChatAttachmentDTO;
  mine: boolean;
  signedUrls?: Record<string, string>;
  onOpenUrl?: (url: string) => void;
  onOpenProduct?: (slug: string) => void;
  onOpenLocationMap?: (loc: SharedLocationPayload) => void;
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
          <Image source={{ uri: thumb }} style={styles.attThumb} contentFit="cover" cachePolicy="memory-disk" />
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

  if (attachment.kind === "service_offer") {
    const hasSplit = Boolean(attachment.finalAmount && attachment.finalAmount > 0);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Buka penawaran jasa ${attachment.title}`}
        onPress={() => router.push("/po" as never)}
        style={[
          styles.offerCard,
          {
            backgroundColor: mine ? "rgba(0,0,0,0.18)" : cardBg,
            borderColor: mine ? "rgba(255,255,255,0.22)" : colors.border,
          },
        ]}
      >
        <View style={styles.offerCardHead}>
          <Briefcase size={15} color={mine ? "#CCFBF1" : "#0E7C71"} strokeWidth={2.2} />
          <Text
            style={[
              styles.offerKicker,
              { color: mine ? "#CCFBF1" : isDark ? "#2DD4BF" : "#0E7C71" },
            ]}
          >
            {attachment.offerNumber ? `Penawaran ${attachment.offerNumber}` : "Penawaran Jasa Resmi"}
          </Text>
        </View>
        <Text
          style={[styles.offerTitle, { color: mine ? "#FFFFFF" : colors.foreground }]}
          numberOfLines={2}
        >
          {attachment.title}
        </Text>
        <Text
          style={[
            styles.offerPrice,
            TYPOGRAPHY.tabular,
            { color: mine ? "#FFFFFF" : colors.foreground },
          ]}
        >
          {formatIDR(attachment.quotedTotal)}
        </Text>
        {hasSplit && attachment.dpAmount ? (
          <Text
            style={[
              styles.offerSplitMeta,
              TYPOGRAPHY.tabular,
              { color: mine ? "rgba(255,255,255,0.85)" : colors.mutedForeground },
            ]}
          >
            DP {attachment.dpPercent ?? 50}%: {formatIDR(attachment.dpAmount)} · Pelunasan:{" "}
            {formatIDR(attachment.finalAmount ?? 0)}
          </Text>
        ) : null}
        <View
          style={[
            styles.offerCtaPill,
            { backgroundColor: mine ? "#FFFFFF" : isDark ? "#2DD4BF" : "#0E7C71" },
          ]}
        >
          <Text
            style={[
              styles.offerCtaText,
              { color: mine ? "#0E6B61" : isDark ? "#061614" : "#FFFFFF" },
            ]}
          >
            Tinjau & Setujui Penawaran
          </Text>
        </View>
      </Pressable>
    );
  }

  if (attachment.kind === "location") {
    return (
      <ChatLocationBubbleCard
        attachment={attachment}
        mine={mine}
        onOpenViewer={onOpenLocationMap}
      />
    );
  }

  return null;
}

/** Pembatas tanggal bergaya WhatsApp di tengah linimasa pesan ("Hari ini", "Kemarin", dst.). */
export const ChatDateDivider = React.memo(function ChatDateDivider({ label }: { label: string }) {
  const { isDark } = useTheme();
  return (
    <View style={styles.dateDividerWrap}>
      <View
        style={[
          styles.dateDividerPill,
          {
            backgroundColor: isDark ? "rgba(26,30,37,0.92)" : "rgba(255,255,255,0.9)",
            borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.07)",
          },
        ]}
      >
        <Text
          style={[
            styles.dateDividerText,
            { color: isDark ? "#A6B0BD" : "#525D6B" },
          ]}
        >
          {label}
        </Text>
      </View>
    </View>
  );
});

function summarizeReplyBody(msg: ChatMessageDTO): string {
  if (msg.deletedAt) return "Pesan ini dihapus";
  if (msg.body.trim().length > 0) return msg.body.trim();
  const att = msg.attachment;
  if (!att) return "Pesan";
  if (att.kind === "location") return `Lokasi: ${att.label || att.address || "Pin peta"}`;
  if (att.kind === "image" || att.kind === "gallery") return "Foto";
  if (att.kind === "file") return `Dokumen: ${att.name}`;
  if (att.kind === "audio") return "Pesan suara";
  if (att.kind === "product") return `Produk: ${att.name ?? "Produk"}`;
  if (att.kind === "service") return `Jasa: ${att.name ?? "Layanan"}`;
  if (att.kind === "service_offer") return `Penawaran Jasa: ${att.title}`;
  return "Lampiran";
}

/**
 * Gelembung pesan bergaya WhatsApp modern selaras identitas Ebrystore:
 * - Keluar (mine): Forest Ink-Teal kontras tinggi dengan teks putih & centang ganda cerah.
 * - Masuk (!mine): Putih bersih terangkat di atas kanvas chat hangat.
 * - Mendukung kutipan balasan (reply), reaksi emoji, kartu lokasi peta, dan tekan lama.
 */
export const ChatBubble = React.memo(function ChatBubble({
  message,
  mine,
  read,
  pending = false,
  partnerName,
  partnerAvatarUrl,
  showPartnerAvatar = false,
  currentUserId,
  replyToMessage,
  signedUrls,
  onOpenUrl,
  onOpenProduct,
  onOpenLocationMap,
  onLongPress,
  onToggleReaction,
}: {
  message: ChatMessageDTO;
  mine: boolean;
  read: boolean;
  pending?: boolean;
  partnerName?: string;
  partnerAvatarUrl?: string | null;
  showPartnerAvatar?: boolean;
  currentUserId?: string | null;
  replyToMessage?: ChatMessageDTO | null;
  signedUrls?: Record<string, string>;
  onOpenUrl?: (url: string) => void;
  onOpenProduct?: (slug: string) => void;
  onOpenLocationMap?: (loc: SharedLocationPayload) => void;
  onLongPress?: (message: ChatMessageDTO) => void;
  onToggleReaction?: (messageId: string, emoji: string) => void;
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
              backgroundColor: isDark ? "rgba(26,30,37,0.9)" : "rgba(255,255,255,0.88)",
              borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)",
            },
          ]}
        >
          <Text style={[styles.systemPill, { color: colors.mutedForeground }]}>{message.body}</Text>
        </View>
      </View>
    );
  }

  const showText = deleted || message.body.trim().length > 0;
  const isLocationOnly = !deleted && message.attachment?.kind === "location" && !showText;
  const bubbleBg = mine
    ? isDark
      ? "#0F5A52"
      : "#0E6B61"
    : isDark
      ? "#1A1D24"
      : "#FFFFFF";
  const bubbleFg = mine ? "#FFFFFF" : colors.foreground;
  const metaFg = mine ? "rgba(255,255,255,0.74)" : colors.mutedForeground;
  const tickReadFg = mine ? "#67E8F9" : "#0E7C71";
  const initial = (partnerName?.trim()[0] ?? "T").toUpperCase();

  const reactionEntries = Object.entries(message.reactions ?? {}).filter(
    ([, users]) => Array.isArray(users) && users.length > 0,
  );

  const replyAuthorLabel = replyToMessage
    ? replyToMessage.senderId === currentUserId
      ? "Kamu"
      : partnerName || "Mitra"
    : "";

  return (
    <View style={[styles.bubbleRow, { justifyContent: mine ? "flex-end" : "flex-start" }]}>
      {!mine ? (
        <View style={styles.miniAvatarSlot}>
          {showPartnerAvatar ? (
            <View
              style={[
                styles.miniAvatar,
                { backgroundColor: isDark ? "#23262E" : "#E5E9F0" },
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

      <View style={[styles.bubbleColumn, { alignItems: mine ? "flex-end" : "flex-start" }]}>
        <Pressable
          delayLongPress={260}
          disabled={deleted || pending || !onLongPress}
          onLongPress={() => onLongPress?.(message)}
          style={({ pressed }) => [
            styles.bubble,
            isLocationOnly && styles.bubbleMediaCompact,
            !mine && {
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.07)",
              shadowColor: "#0F172A",
              shadowOffset: { width: 0, height: 1 },
              shadowOpacity: isDark ? 0.2 : 0.06,
              shadowRadius: 3,
              elevation: 1,
            },
            {
              backgroundColor: bubbleBg,
              borderBottomRightRadius: mine ? 4 : 18,
              borderBottomLeftRadius: mine ? 18 : 4,
              opacity: pending ? 0.78 : pressed && onLongPress ? 0.92 : 1,
            },
          ]}
        >
          {replyToMessage && !deleted ? (
            <View
              style={[
                styles.replyQuoteBox,
                {
                  backgroundColor: mine
                    ? "rgba(0,0,0,0.18)"
                    : isDark
                      ? "rgba(255,255,255,0.05)"
                      : "#F3F5F7",
                  borderLeftColor: mine ? "#5EEAD4" : "#0E7C71",
                },
              ]}
            >
              <Text
                style={[
                  styles.replyQuoteAuthor,
                  { color: mine ? "#CCFBF1" : isDark ? "#2DD4BF" : "#0E7C71" },
                ]}
                numberOfLines={1}
              >
                {replyAuthorLabel}
              </Text>
              <Text
                style={[
                  styles.replyQuoteBody,
                  { color: mine ? "rgba(255,255,255,0.82)" : colors.mutedForeground },
                ]}
                numberOfLines={2}
              >
                {summarizeReplyBody(replyToMessage)}
              </Text>
            </View>
          ) : null}

          {!deleted && message.attachment ? (
            <AttachmentView
              attachment={message.attachment}
              mine={mine}
              signedUrls={signedUrls}
              onOpenUrl={onOpenUrl}
              onOpenProduct={onOpenProduct}
              onOpenLocationMap={onOpenLocationMap}
            />
          ) : null}

          {showText ? (
            <Text
              style={[
                styles.bubbleText,
                {
                  color: bubbleFg,
                  fontStyle: deleted ? "italic" : "normal",
                  opacity: deleted ? 0.74 : 1,
                },
              ]}
            >
              {deleted ? "Pesan ini dihapus" : message.body}
            </Text>
          ) : null}

          <View style={[styles.bubbleMeta, isLocationOnly && styles.bubbleMetaCompact]}>
            {message.editedAt && !deleted ? (
              <Text style={[styles.metaClock, { color: metaFg }]}>Diedit</Text>
            ) : null}
            <Text style={[styles.metaClock, TYPOGRAPHY.tabular, { color: metaFg }]}>{time}</Text>
            {mine ? (
              pending ? (
                <Clock size={12} color={metaFg} strokeWidth={2} />
              ) : read ? (
                <CheckCheck size={14} color={tickReadFg} strokeWidth={2.3} />
              ) : (
                <Check size={13} color={metaFg} strokeWidth={2} />
              )
            ) : null}
          </View>
        </Pressable>

        {!deleted && reactionEntries.length > 0 ? (
          <View style={[styles.reactionsRow, { justifyContent: mine ? "flex-end" : "flex-start" }]}>
            {reactionEntries.map(([emoji, users]) => {
              const iReacted = Boolean(currentUserId && users.includes(currentUserId));
              return (
                <Pressable
                  key={emoji}
                  accessibilityRole="button"
                  accessibilityLabel={`Reaksi ${emoji}`}
                  disabled={!onToggleReaction}
                  onPress={() => onToggleReaction?.(message.id, emoji)}
                  style={[
                    styles.reactionPill,
                    {
                      backgroundColor: iReacted
                        ? isDark
                          ? "rgba(45,212,191,0.18)"
                          : "#E6F6F4"
                        : isDark
                          ? "#1D2129"
                          : "#FFFFFF",
                      borderColor: iReacted
                        ? isDark
                          ? "#2DD4BF"
                          : "#0E7C71"
                        : isDark
                          ? "rgba(255,255,255,0.1)"
                          : "rgba(15,23,42,0.1)",
                    },
                  ]}
                >
                  <Text style={styles.reactionEmoji}>{emoji}</Text>
                  {users.length > 1 ? (
                    <Text
                      style={[
                        styles.reactionCount,
                        TYPOGRAPHY.tabular,
                        { color: colors.foreground },
                      ]}
                    >
                      {users.length}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ) : null}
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
  bubbleColumn: {
    maxWidth: "82%",
  },
  bubble: {
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingVertical: 8.5,
    gap: 5,
  },
  bubbleMediaCompact: {
    paddingHorizontal: 5,
    paddingTop: 5,
    paddingBottom: 6,
  },
  bubbleMetaCompact: {
    paddingHorizontal: 6,
  },
  replyQuoteBox: {
    borderLeftWidth: 3,
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 6,
    gap: 1,
  },
  replyQuoteAuthor: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11.5,
  },
  replyQuoteBody: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 16,
  },
  reactionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
    marginTop: -6,
    paddingHorizontal: 6,
  },
  reactionPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 7,
    paddingVertical: 2,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 1,
  },
  reactionEmoji: {
    fontSize: 12.5,
  },
  reactionCount: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
  },
  dateDividerWrap: {
    alignItems: "center",
    marginVertical: 10,
  },
  dateDividerPill: {
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 4.5,
  },
  dateDividerText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
    letterSpacing: 0.1,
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
  offerCard: {
    width: 238,
    maxWidth: "100%",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 5,
  },
  offerCardHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  offerKicker: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
  },
  offerTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 14,
    lineHeight: 19,
  },
  offerPrice: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
  },
  offerSplitMeta: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
    lineHeight: 16,
  },
  offerCtaPill: {
    marginTop: 4,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  offerCtaText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
  },
});
