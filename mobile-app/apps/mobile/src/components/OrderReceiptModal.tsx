import React from "react";
import { Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Check, ReceiptText, Share2 } from "lucide-react-native";
import { hapticTick } from "../services/haptics";
import { SocialBottomSheet } from "./SocialBottomSheet";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS } from "../theme/tokens";
import { TerasMark } from "./BrandMarks";
import { flashCheckPill } from "./FeedbackHost";
import {
  buildShareReceiptText,
  EbryOrderReceiptTicket,
  formatReceiptWibDateTime,
  resolveReceiptPaymentMethod,
  resolveReceiptTicketState,
  type OrderReceiptData,
  type OrderReceiptLineItem,
} from "./EbryOrderReceiptTicket";

export type { OrderReceiptData, OrderReceiptLineItem };

/**
 * Kartu ringkas Struk Pembayaran Resmi (untuk konteks yang tidak merender tiket penuh secara inline).
 */
export function OrderReceiptCard({
  data,
  onOpenReceipt,
}: {
  data: OrderReceiptData;
  onOpenReceipt: () => void;
}) {
  const { colors } = useTheme();
  const state = resolveReceiptTicketState(data.status, data.paymentStatus);
  const method = resolveReceiptPaymentMethod(data);

  async function handleShare() {
    hapticTick();
    const text = buildShareReceiptText(data);
    if (Platform.OS === "web") {
      await Clipboard.setStringAsync(text);
      flashCheckPill("Ringkasan struk disalin");
      return;
    }
    try {
      await Share.share({ message: text });
      flashCheckPill("Struk siap dibagikan");
    } catch {
      await Clipboard.setStringAsync(text);
      flashCheckPill("Ringkasan struk disalin");
    }
  }

  return (
    <View
      style={[
        styles.inlineCard,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={styles.inlineTop}>
        <View style={styles.squircleSm}>
          <TerasMark size={17} color="#111418" />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.inlineTitleRow}>
            <Text style={[styles.inlineTitle, { color: colors.foreground }]}>
              Struk Transaksi Resmi
            </Text>
            <View style={[styles.verifiedBadge, { backgroundColor: colors.successSoft }]}>
              <Check size={11} color={colors.successText} strokeWidth={3} />
              <Text style={[styles.verifiedBadgeText, { color: colors.successText }]}>
                {state.label}
              </Text>
            </View>
          </View>
          <Text style={[styles.inlineMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
            {method} · {formatReceiptWibDateTime(data.paidAt ?? data.createdAt)}
          </Text>
        </View>
      </View>

      <View style={[styles.inlineActions, { borderTopColor: colors.border }]}>
        <Pressable
          onPress={() => {
            hapticTick();
            onOpenReceipt();
          }}
          style={[styles.inlinePrimaryBtn, { backgroundColor: colors.primary }]}
        >
          <ReceiptText size={14} color={colors.primaryForeground} />
          <Text style={[styles.inlinePrimaryText, { color: colors.primaryForeground }]}>
            Lihat Struk Lengkap
          </Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Bagikan struk"
          onPress={() => void handleShare()}
          style={[styles.inlineIconBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <Share2 size={15} color={colors.foreground} />
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Modal Struk Digital Resmi membungkus `EbryOrderReceiptTicket` 1:1 Website Ebrystore.
 */
export function OrderReceiptModal({
  visible,
  data,
  onClose,
}: {
  visible: boolean;
  data: OrderReceiptData | null;
  celebrateAfterPayment?: boolean;
  onClose: () => void;
}) {
  if (!data) return null;

  return (
    <SocialBottomSheet
      visible={visible}
      onClose={onClose}
      title="Struk Transaksi Resmi"
      maxHeightRatio={0.9}
      scrollable={false}
    >
      <ScrollView
        contentContainerStyle={styles.modalScroll}
        showsVerticalScrollIndicator={false}
      >
        <EbryOrderReceiptTicket
          data={data}
          compact
          primaryAction={{ label: "Tutup Struk", onPress: onClose }}
        />
      </ScrollView>
    </SocialBottomSheet>
  );
}

const styles = StyleSheet.create({
  modalScroll: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 20,
  },
  inlineCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 13,
    gap: 11,
  },
  inlineTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  squircleSm: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  inlineTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flexWrap: "wrap",
  },
  inlineTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
  },
  verifiedBadgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
  },
  inlineMeta: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  inlineActions: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  inlinePrimaryBtn: {
    flex: 1,
    height: 40,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  inlinePrimaryText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
  },
  inlineIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
});
