import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Store, Trash2 } from "lucide-react-native";
import type { TerasNoteDTO } from "@ebrystore/shared";
import { hapticLight, hapticTick } from "../services/haptics";
import { formatNoteRemaining, formatRelativeId } from "../services/terasUtils";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS } from "../theme/tokens";
import { confirmDialog } from "./FeedbackHost";
import { SocialBottomSheet } from "./SocialBottomSheet";

export const TERAS_NOTE_MOODS = [
  { id: "promo", label: "Promo" },
  { id: "open_slot", label: "Open slot" },
  { id: "fast_respon", label: "Fast respon" },
  { id: "kerja", label: "Lagi garap" },
  { id: "santai", label: "Santai" },
  { id: "tanya", label: "Tanya" },
] as const;

export const TERAS_NOTE_MOOD_LABEL: Record<string, string> = Object.fromEntries(
  TERAS_NOTE_MOODS.map((m) => [m.id, m.label]),
);

export const TERAS_NOTE_MAX = 60;

export interface TerasNoteSheetProps {
  visible: boolean;
  mode: "view" | "edit";
  /** Catatan yang dilihat (mode view). */
  note: TerasNoteDTO | null;
  /** Catatan aktif milik sendiri, dipakai mengisi form (mode edit). */
  myNote: TerasNoteDTO | null;
  /** Slug toko pembuat catatan bila diketahui. */
  storeSlug?: string | null;
  saving?: boolean;
  deleting?: boolean;
  onClose: () => void;
  onEdit: () => void;
  onSave: (body: string, mood: string | null) => void;
  onDelete: () => void;
}

function NoteBubble({
  body,
  mood,
  muted,
}: {
  body: string;
  mood: string | null;
  muted?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.bubbleWrap}>
      <View style={[styles.bubble, { backgroundColor: colors.surface, borderColor: colors.borderStrong }]}>
        {mood && TERAS_NOTE_MOOD_LABEL[mood] ? (
          <Text style={[styles.bubbleMood, { color: colors.brandInk }]}>{TERAS_NOTE_MOOD_LABEL[mood]}</Text>
        ) : null}
        <Text
          style={[styles.bubbleText, { color: muted ? colors.mutedForeground : colors.foreground }]}
        >
          {body}
        </Text>
      </View>
      <View style={[styles.bubbleTail, { backgroundColor: colors.surface, borderColor: colors.borderStrong }]} />
    </View>
  );
}

export function TerasNoteSheet({
  visible,
  mode,
  note,
  myNote,
  storeSlug,
  saving = false,
  deleting = false,
  onClose,
  onEdit,
  onSave,
  onDelete,
}: TerasNoteSheetProps) {
  const { colors } = useTheme();
  const [body, setBody] = useState("");
  const [mood, setMood] = useState<string | null>(null);

  useEffect(() => {
    if (visible && mode === "edit") {
      setBody(myNote?.body ?? "");
      setMood(myNote?.mood ?? null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, mode]);

  const canSave = body.trim().length > 0 && !saving;

  const confirmDelete = () => {
    confirmDialog({
      title: "Hapus catatan aktif?",
      message: "Catatan akan hilang dari strip Teras sebelum 24 jam berakhir.",
      confirmLabel: "Hapus",
      destructive: true,
      onConfirm: onDelete,
    });
  };

  if (mode === "edit") {
    return (
      <SocialBottomSheet
        visible={visible}
        onClose={onClose}
        title={myNote ? "Ubah catatan" : "Catatan baru"}
        subtitle="Tampil 24 jam di strip Teras"
        keyboardAware
        maxHeightRatio={0.8}
      >
        <View style={styles.body}>
          <NoteBubble
            body={body.trim() ? body : "Tulis sesuatu..."}
            mood={mood}
            muted={!body.trim()}
          />

          <View>
            <TextInput
              value={body}
              onChangeText={(t) => setBody(t.slice(0, TERAS_NOTE_MAX))}
              maxLength={TERAS_NOTE_MAX}
              autoFocus
              placeholder="Bagikan status singkat"
              placeholderTextColor={colors.mutedForeground}
              accessibilityLabel="Isi catatan"
              returnKeyType="done"
              style={[
                styles.input,
                { color: colors.foreground, backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            />
            <Text
              style={[
                styles.counter,
                {
                  color: body.length >= TERAS_NOTE_MAX ? colors.destructiveText : colors.mutedForeground,
                },
              ]}
            >
              {body.length}/{TERAS_NOTE_MAX}
            </Text>
          </View>

          <View style={styles.moodWrap}>
            {TERAS_NOTE_MOODS.map((m) => {
              const chosen = mood === m.id;
              return (
                <Pressable
                  key={m.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: chosen }}
                  accessibilityLabel={`Suasana ${m.label}`}
                  onPress={() => {
                    hapticTick();
                    setMood(chosen ? null : m.id);
                  }}
                  style={({ pressed }) => [
                    styles.moodChip,
                    {
                      backgroundColor: chosen ? colors.brandInk : colors.surface,
                      borderColor: chosen ? colors.brandInk : colors.border,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.moodText,
                      { color: chosen ? colors.brandInkForeground : colors.foreground },
                    ]}
                  >
                    {m.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.btnRow}>
            {myNote ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Hapus catatan aktif"
                disabled={deleting}
                onPress={confirmDelete}
                style={({ pressed }) => [
                  styles.ghostBtn,
                  { borderColor: colors.borderStrong, opacity: deleting ? 0.5 : pressed ? 0.7 : 1 },
                ]}
              >
                {deleting ? (
                  <ActivityIndicator size="small" color={colors.destructiveText} />
                ) : (
                  <Trash2 size={17} color={colors.destructiveText} />
                )}
                <Text style={[styles.ghostText, { color: colors.destructiveText }]}>Hapus</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Bagikan catatan"
              accessibilityState={{ disabled: !canSave }}
              disabled={!canSave}
              onPress={() => {
                hapticLight();
                onSave(body.trim(), mood);
              }}
              style={({ pressed }) => [
                styles.primaryBtn,
                {
                  backgroundColor: colors.brandInk,
                  opacity: canSave ? (pressed ? 0.86 : 1) : 0.4,
                },
              ]}
            >
              {saving ? (
                <ActivityIndicator size="small" color={colors.brandInkForeground} />
              ) : (
                <Text style={[styles.primaryText, { color: colors.brandInkForeground }]}>
                  Bagikan Catatan
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </SocialBottomSheet>
    );
  }

  const mine = Boolean(note?.isMine);
  const remaining = formatNoteRemaining(note?.expiresAt);

  return (
    <SocialBottomSheet
      visible={visible && Boolean(note)}
      onClose={onClose}
      title={mine ? "Catatan Anda" : "Catatan"}
      maxHeightRatio={0.7}
    >
      {note ? (
        <View style={styles.body}>
          <View style={styles.authorRow}>
            <View
              style={[
                styles.avatar,
                { backgroundColor: colors.terasComposeBg, borderColor: colors.border },
              ]}
            >
              {note.authorAvatarUrl ? (
                <Image
                  source={{ uri: note.authorAvatarUrl }}
                  style={styles.fill}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : (
                <Text style={[styles.avatarInit, { color: colors.foreground }]}>
                  {(note.authorName.trim()[0] ?? "E").toUpperCase()}
                </Text>
              )}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.authorName, { color: colors.foreground }]} numberOfLines={1}>
                {note.authorName}
              </Text>
              <Text style={[styles.authorMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
                {[note.authorHandle ? `@${note.authorHandle}` : null, formatRelativeId(note.createdAt)]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </View>
          </View>

          <NoteBubble body={note.body} mood={note.mood} />

          {remaining ? (
            <Text style={[styles.remaining, { color: colors.mutedForeground }]}>{remaining}</Text>
          ) : null}

          <View style={styles.btnCol}>
            {mine ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Edit catatan"
                  onPress={() => {
                    hapticTick();
                    onEdit();
                  }}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    { backgroundColor: colors.brandInk, opacity: pressed ? 0.86 : 1 },
                  ]}
                >
                  <Text style={[styles.primaryText, { color: colors.brandInkForeground }]}>
                    Edit Catatan
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Hapus catatan"
                  disabled={deleting}
                  onPress={confirmDelete}
                  style={({ pressed }) => [
                    styles.ghostBtnFull,
                    { borderColor: colors.borderStrong, opacity: deleting ? 0.5 : pressed ? 0.7 : 1 },
                  ]}
                >
                  {deleting ? (
                    <ActivityIndicator size="small" color={colors.destructiveText} />
                  ) : (
                    <Trash2 size={17} color={colors.destructiveText} />
                  )}
                  <Text style={[styles.ghostText, { color: colors.destructiveText }]}>
                    Hapus Catatan
                  </Text>
                </Pressable>
              </>
            ) : storeSlug ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Buka toko"
                onPress={() => {
                  hapticTick();
                  onClose();
                  router.push(`/store/${storeSlug}`);
                }}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  { backgroundColor: colors.brandInk, opacity: pressed ? 0.86 : 1 },
                ]}
              >
                <Store size={17} color={colors.brandInkForeground} />
                <Text style={[styles.primaryText, { color: colors.brandInkForeground }]}>Buka Toko</Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup"
                onPress={onClose}
                style={({ pressed }) => [
                  styles.ghostBtnFull,
                  { borderColor: colors.borderStrong, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={[styles.ghostText, { color: colors.foreground }]}>Tutup</Text>
              </Pressable>
            )}
          </View>
        </View>
      ) : null}
    </SocialBottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14 },
  authorRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInit: { fontFamily: FONTS.displayBold, fontSize: 17 },
  fill: { width: "100%", height: "100%" },
  authorName: { fontFamily: FONTS.bodySemi, fontSize: 15 },
  authorMeta: { fontFamily: FONTS.body, fontSize: 12.5, marginTop: 1 },
  bubbleWrap: { alignItems: "flex-start", paddingLeft: 8 },
  bubble: {
    maxWidth: "100%",
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 4,
  },
  bubbleMood: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  bubbleText: { fontFamily: FONTS.bodyMedium, fontSize: 16, lineHeight: 22 },
  bubbleTail: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1,
    marginTop: 4,
    marginLeft: 14,
  },
  remaining: { fontFamily: FONTS.body, fontSize: 12.5 },
  input: {
    minHeight: 48,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontFamily: FONTS.body,
    fontSize: 15,
  },
  counter: {
    fontFamily: FONTS.body,
    fontSize: 12,
    textAlign: "right",
    marginTop: 4,
    fontVariant: ["tabular-nums"],
  },
  moodWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  moodChip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  moodText: { fontFamily: FONTS.bodySemi, fontSize: 13 },
  btnRow: { flexDirection: "row", gap: 10 },
  btnCol: { gap: 10 },
  primaryBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  primaryText: { fontFamily: FONTS.bodySemi, fontSize: 15 },
  ghostBtn: {
    minHeight: 48,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 18,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  ghostBtnFull: {
    minHeight: 48,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  ghostText: { fontFamily: FONTS.bodySemi, fontSize: 15 },
});
