import React, { useState } from "react";
import {
  ActivityIndicator,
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
import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Clock,
  RotateCcw,
  ShieldCheck,
} from "lucide-react-native";
import {
  formatIDR,
  toSafeUiErrorMessage,
  type ServiceOfferMobileDTO,
} from "@ebrystore/shared";

import { apiRequest } from "../services/api";
import { hapticLight, hapticTick } from "../services/haptics";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { TerasTopNavbar } from "../components/FacebookTopShell";
import { PublicBottomNav } from "../components/PublicBottomNav";
import { StatusPill } from "../components/StatusPill";
import { Button } from "../components/Button";
import { EmptyState, ListRowSkeleton } from "../components/States";
import { appAlert, flashCheckPill } from "../components/FeedbackHost";

const CATEGORIES = [
  { slug: "proposal", label: "Proposal" },
  { slug: "makalah", label: "Makalah" },
  { slug: "website", label: "Project Website" },
  { slug: "android", label: "Aplikasi Android" },
  { slug: "aplikasi", label: "Pembuatan Aplikasi" },
] as const;

const OFFER_STATUS_LABEL: Record<ServiceOfferMobileDTO["status"], string> = {
  brief_submitted: "Menunggu Penawaran",
  offer_sent: "Penawaran Masuk",
  offer_rejected: "Minta Penyesuaian",
  accepted: "Deal Disetujui",
  expired: "Kedaluwarsa",
  cancelled: "Dibatalkan",
};

/**
 * Ruang Bantuan Tugas & Penawaran Jasa (Deal Dulu · Bisa DP 50% + Pelunasan 50%):
 * Klien kirim brief tanpa biaya di awal -> terima penawaran resmi -> setuju deal ->
 * bayar DP 50% via QRIS Auto-Detect atau Saldo Ebrystore (dana aman di Escrow).
 */
export default function ServiceOffersScreen() {
  const { colors, isDark } = useTheme();
  const queryClient = useQueryClient();

  const [categorySlug, setCategorySlug] = useState<string>("proposal");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [budgetText, setBudgetText] = useState("");

  const offersQ = useQuery({
    queryKey: ["buyer-service-offers"],
    queryFn: async () => (await apiRequest<ServiceOfferMobileDTO[]>("/v1/service-offers")).data,
  });

  const legacyPoQ = useQuery({
    queryKey: ["buyer-po"],
    queryFn: async () => (await apiRequest<any[]>("/v1/orders/po")).data,
  });

  const createBriefMut = useMutation({
    mutationFn: async () => {
      const digits = budgetText.replace(/[^\d]/g, "");
      const budgetEstimate = digits ? Number(digits) : null;
      return apiRequest<{ id: string; offerNumber: string }>("/v1/service-offers/brief", {
        method: "POST",
        body: {
          providerType: "platform",
          categorySlug,
          title: title.trim(),
          briefDescription: desc.trim(),
          budgetEstimate: budgetEstimate && budgetEstimate >= 10_000 ? budgetEstimate : null,
        },
      });
    },
    onSuccess: (res) => {
      hapticLight();
      flashCheckPill(`Brief ${res.data.offerNumber} terkirim`);
      setTitle("");
      setDesc("");
      setBudgetText("");
      void queryClient.invalidateQueries({ queryKey: ["buyer-service-offers"] });
    },
    onError: (err) => appAlert("Gagal mengirim brief", toSafeUiErrorMessage(err)),
  });

  const acceptOfferMut = useMutation({
    mutationFn: async (offer: ServiceOfferMobileDTO) =>
      apiRequest<{
        accepted: boolean;
        orderId: string | null;
        paymentId: string | null;
        payableAmount: number | null;
      }>(`/v1/service-offers/${offer.id}/respond`, {
        method: "POST",
        body: {
          accept: true,
          idempotencyKey: `accept-offer-${offer.id}`,
        },
      }),
    onSuccess: (res) => {
      hapticLight();
      void queryClient.invalidateQueries({ queryKey: ["buyer-service-offers"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      if (res.data.orderId) {
        flashCheckPill("Deal disetujui! Lanjutkan bayar DP");
        router.push(`/order/${res.data.orderId}?autostartQris=1` as never);
      }
    },
    onError: (err) => appAlert("Gagal menyetujui penawaran", toSafeUiErrorMessage(err)),
  });

  const offers = offersQ.data ?? [];
  const legacyPo = legacyPoQ.data ?? [];
  const accentBg = isDark ? "#2DD4BF" : "#0E7C71";
  const accentFg = isDark ? "#061614" : "#FFFFFF";

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasTopNavbar />

      <ScrollView
        style={{ flex: 1, backgroundColor: colors.terasCanvas }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={offersQ.isRefetching}
            onRefresh={() => {
              void offersQ.refetch();
              void legacyPoQ.refetch();
            }}
            tintColor={accentBg}
          />
        }
      >
        {/* Header Editorial */}
        <View style={[styles.heroBox, { borderBottomColor: colors.border }]}>
          <View style={styles.heroTitleRow}>
            <View
              style={[
                styles.heroIcon,
                { backgroundColor: isDark ? "rgba(45,212,191,0.16)" : "#E6F6F4" },
              ]}
            >
              <Briefcase size={20} color={accentBg} strokeWidth={2.1} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.pageTitle, { color: colors.foreground }]}>
                Bantuan Tugas & Jasa
              </Text>
              <Text style={[styles.pageSub, { color: colors.mutedForeground }]}>
                Deal harga dulu (Rp0 di awal), lalu bayar DP 50% + Pelunasan 50% lewat QRIS atau
                Saldo.
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.escrowStrip,
              {
                backgroundColor: isDark ? "rgba(45,212,191,0.08)" : "#F2FAF8",
                borderColor: isDark ? "rgba(45,212,191,0.22)" : "#CCEBE5",
              },
            ]}
          >
            <ShieldCheck size={16} color={accentBg} strokeWidth={2.2} />
            <Text style={[styles.escrowText, { color: colors.foreground }]}>
              Dana DP 50% aman di Escrow. Kamu cek pratinjau & revisi dulu sebelum melunasi sisa
              50% untuk membuka berkas final.
            </Text>
          </View>
        </View>

        {/* Form Ajukan Brief Gratis */}
        <View style={[styles.section, { borderBottomColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            Ajukan Brief Baru (Gratis)
          </Text>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.catRow}
          >
            {CATEGORIES.map((cat) => {
              const active = categorySlug === cat.slug;
              return (
                <Pressable
                  key={cat.slug}
                  onPress={() => {
                    hapticTick();
                    setCategorySlug(cat.slug);
                  }}
                  style={[
                    styles.catChip,
                    {
                      backgroundColor: active ? accentBg : colors.surface,
                      borderColor: active ? accentBg : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.catLabel,
                      { color: active ? accentFg : colors.foreground },
                    ]}
                  >
                    {cat.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Judul tugas / proyek (contoh: Proposal Skripsi / Web Profil)"
            placeholderTextColor={colors.mutedForeground}
            style={[
              styles.input,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.foreground,
              },
            ]}
          />
          <TextInput
            value={desc}
            onChangeText={setDesc}
            multiline
            numberOfLines={4}
            placeholder="Jelaskan ruang lingkup, fitur, format hasil, dan deadline (min. 10 karakter)"
            placeholderTextColor={colors.mutedForeground}
            style={[
              styles.textarea,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.foreground,
              },
            ]}
          />
          <TextInput
            value={budgetText}
            onChangeText={(t) => setBudgetText(t.replace(/[^\d]/g, ""))}
            keyboardType="numeric"
            placeholder="Kisaran budget Rp (opsional, contoh: 250000)"
            placeholderTextColor={colors.mutedForeground}
            style={[
              styles.input,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.foreground,
              },
            ]}
          />
          <Button
            label="Kirim Brief Gratis (Rp0)"
            disabled={title.trim().length < 3 || desc.trim().length < 10}
            loading={createBriefMut.isPending}
            onPress={() => createBriefMut.mutate()}
          />
        </View>

        {/* Daftar Penawaran Jasa & Bantuan Tugas */}
        <View style={styles.listHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            Penawaran Jasa Kamu
          </Text>
        </View>

        {offersQ.isPending ? (
          <View style={{ paddingHorizontal: SPACING.block }}>
            <ListRowSkeleton rows={3} />
          </View>
        ) : offers.length === 0 && legacyPo.length === 0 ? (
          <View style={{ paddingHorizontal: SPACING.block }}>
            <EmptyState
              title="Belum ada pengajuan jasa"
              description="Kirim brief proposal, makalah, website, atau aplikasi di atas untuk menerima penawaran resmi beserta opsi DP 50%."
            />
          </View>
        ) : (
          <View style={styles.offerList}>
            {offers.map((offer) => {
              const hasSplit = Boolean(offer.finalAmount && offer.finalAmount > 0);
              return (
                <View
                  key={offer.id}
                  style={[
                    styles.offerCard,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.offerTopRow}>
                    <Text style={[styles.offerNum, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                      {offer.offerNumber} ·{" "}
                      {offer.providerType === "platform"
                        ? "Tim Resmi"
                        : offer.storeName || "Seller"}
                    </Text>
                    <View
                      style={[
                        styles.statusBadge,
                        {
                          backgroundColor:
                            offer.status === "offer_sent"
                              ? isDark
                                ? "rgba(45,212,191,0.16)"
                                : "#E6F6F4"
                              : colors.surface,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusBadgeText,
                          {
                            color:
                              offer.status === "offer_sent" ? accentBg : colors.mutedForeground,
                          },
                        ]}
                      >
                        {OFFER_STATUS_LABEL[offer.status]}
                      </Text>
                    </View>
                  </View>

                  <Text style={[styles.offerTitle, { color: colors.foreground }]}>
                    {offer.title}
                  </Text>
                  <Text
                    style={[styles.offerDesc, { color: colors.mutedForeground }]}
                    numberOfLines={3}
                  >
                    {offer.briefDescription}
                  </Text>

                  {offer.quotedTotal != null ? (
                    <View
                      style={[
                        styles.quoteBox,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <View style={styles.quoteMainRow}>
                        <View>
                          <Text style={[styles.quoteLabel, { color: colors.mutedForeground }]}>
                            Total kesepakatan
                          </Text>
                          <Text
                            style={[
                              styles.quoteTotal,
                              TYPOGRAPHY.tabular,
                              { color: colors.foreground },
                            ]}
                          >
                            {formatIDR(offer.quotedTotal)}
                          </Text>
                        </View>
                        <View style={styles.quoteMetaCol}>
                          {offer.estimatedDays ? (
                            <View style={styles.metaLine}>
                              <Clock size={12} color={colors.mutedForeground} />
                              <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                                {offer.estimatedDays} hari
                              </Text>
                            </View>
                          ) : null}
                          <View style={styles.metaLine}>
                            <RotateCcw size={12} color={colors.mutedForeground} />
                            <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                              {offer.revisionLimit}x revisi
                            </Text>
                          </View>
                        </View>
                      </View>

                      {hasSplit && offer.dpAmount != null && offer.finalAmount != null ? (
                        <View style={[styles.splitGrid, { borderTopColor: colors.border }]}>
                          <View style={styles.splitCol}>
                            <Text style={[styles.splitCaption, { color: colors.mutedForeground }]}>
                              Termin 1 (DP {offer.dpPercent}%)
                            </Text>
                            <Text
                              style={[
                                styles.splitVal,
                                TYPOGRAPHY.tabular,
                                { color: colors.foreground },
                              ]}
                            >
                              {formatIDR(offer.dpAmount)}
                            </Text>
                          </View>
                          <View style={styles.splitCol}>
                            <Text style={[styles.splitCaption, { color: colors.mutedForeground }]}>
                              Termin 2 (Pelunasan)
                            </Text>
                            <Text
                              style={[
                                styles.splitVal,
                                TYPOGRAPHY.tabular,
                                { color: colors.foreground },
                              ]}
                            >
                              {formatIDR(offer.finalAmount)}
                            </Text>
                          </View>
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  {offer.status === "offer_sent" ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={acceptOfferMut.isPending}
                      onPress={() => acceptOfferMut.mutate(offer)}
                      style={({ pressed }) => [
                        styles.acceptCta,
                        { backgroundColor: accentBg, opacity: pressed || acceptOfferMut.isPending ? 0.78 : 1 },
                      ]}
                    >
                      {acceptOfferMut.isPending ? (
                        <ActivityIndicator size="small" color={accentFg} />
                      ) : (
                        <CheckCircle2 size={16} color={accentFg} strokeWidth={2.3} />
                      )}
                      <Text style={[styles.acceptCtaText, { color: accentFg }]}>
                        {hasSplit && offer.dpAmount
                          ? `Setuju & Bayar DP ${formatIDR(offer.dpAmount)}`
                          : "Setuju & Lanjut Bayar"}
                      </Text>
                    </Pressable>
                  ) : null}

                  {offer.orderId ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => router.push(`/order/${offer.orderId}` as never)}
                      style={({ pressed }) => [
                        styles.openOrderBtn,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <Text style={[styles.openOrderText, { color: colors.foreground }]}>
                        Buka Pesanan & Pembayaran
                      </Text>
                      <ArrowRight size={15} color={colors.foreground} />
                    </Pressable>
                  ) : null}
                </View>
              );
            })}

            {legacyPo.length > 0 ? (
              <View style={styles.legacySection}>
                <Text style={[styles.legacyHeader, { color: colors.mutedForeground }]}>
                  Riwayat PO Custom Terdahulu
                </Text>
                {legacyPo.map((item) => (
                  <View
                    key={item.id}
                    style={[
                      styles.offerCard,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                  >
                    <StatusPill value={String(item.status ?? "pending")} kind="raw" />
                    <Text style={[styles.offerTitle, { color: colors.foreground }]}>
                      {item.title}
                    </Text>
                    {item.description ? (
                      <Text
                        style={[styles.offerDesc, { color: colors.mutedForeground }]}
                        numberOfLines={2}
                      >
                        {String(item.description)}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>

      <PublicBottomNav active="none" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { paddingBottom: 112 },
  heroBox: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  heroTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  pageTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 20,
    letterSpacing: -0.35,
  },
  pageSub: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 17.5,
    marginTop: 2,
  },
  escrowStrip: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  escrowText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    lineHeight: 17,
  },
  section: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  sectionTitle: { fontFamily: FONTS.displayBold, fontSize: 16 },
  catRow: { gap: 8, paddingVertical: 2 },
  catChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  catLabel: { fontFamily: FONTS.bodySemi, fontSize: 12.5 },
  input: {
    minHeight: 46,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    paddingHorizontal: 13,
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  textarea: {
    minHeight: 96,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    padding: 13,
    fontFamily: FONTS.body,
    fontSize: 14,
    textAlignVertical: "top",
  },
  listHeader: {
    paddingHorizontal: SPACING.block,
    paddingTop: 16,
    paddingBottom: 10,
  },
  offerList: {
    paddingHorizontal: SPACING.block,
    gap: 12,
  },
  offerCard: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 8,
  },
  offerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  offerNum: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
    flex: 1,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  statusBadgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
  },
  offerTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
    lineHeight: 21,
  },
  offerDesc: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 18.5,
  },
  quoteBox: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  quoteMainRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  quoteLabel: { fontFamily: FONTS.body, fontSize: 11.5 },
  quoteTotal: { fontFamily: FONTS.displayBold, fontSize: 18, marginTop: 1 },
  quoteMetaCol: { alignItems: "flex-end", gap: 4 },
  metaLine: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontFamily: FONTS.bodyMedium, fontSize: 11.5 },
  splitGrid: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    gap: 10,
  },
  splitCol: { flex: 1, gap: 2 },
  splitCaption: { fontFamily: FONTS.body, fontSize: 11 },
  splitVal: { fontFamily: FONTS.bodyBold, fontSize: 13.5 },
  acceptCta: {
    height: 46,
    borderRadius: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 2,
  },
  acceptCtaText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  openOrderBtn: {
    height: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  openOrderText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  legacySection: {
    marginTop: 8,
    gap: 10,
  },
  legacyHeader: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
});
