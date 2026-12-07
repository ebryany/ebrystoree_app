import React, { useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import {
  BadgeCheck,
  Ban,
  Briefcase,
  Calendar,
  ChevronRight,
  ClipboardList,
  FileCheck2,
  ListChecks,
  MessagesSquare,
  RotateCcw,
  Server,
  ShieldCheck,
  Star,
  Store,
  Wallet,
} from "lucide-react-native";
import { formatIDR, toSafeUiErrorMessage, type ServiceCardDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SiteHeader } from "../../components/SiteHeader";
import { SiteFooter } from "../../components/SiteFooter";
import { openQuickCheckout } from "../../components/QuickCheckoutSheet";
import { CardSkeleton, ErrorState } from "../../components/States";
import { appAlert } from "../../components/FeedbackHost";

function formatEtaDateId(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(d);
  } catch {
    return `${days} hari lagi`;
  }
}

function formatMonthYearId(iso?: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      month: "long",
      year: "numeric",
    }).format(d);
  } catch {
    return iso.slice(0, 7);
  }
}

/**
 * Porting 1:1 Halaman Detail Jasa (`src/routes/jasa.$id.tsx`):
 * - `SiteHeader` + Breadcrumb `Jasa seller > Kategori > Judul` + Galeri persegi berbingkai + thumbnail
 * - Strip 3 jaminan (`Dana ditahan`, `Diskusi dulu`, `Bisa revisi`)
 * - Harga unboxed + `Pengerjaan`, `Revisi`, `Jaminan` + `JIKA PESAN HARI INI` (`OrderPreview`)
 * - Blok penjual unboxed (`Dikerjakan oleh` + 3 tombol `Chat | Kunjungi | Ulasan` + metrik 2x3)
 * - Tab `Spesifikasi | Kesepakatan | Ulasan`, `Kesepakatan pekerjaan` (4 blok), `Jasa lain dari toko`, `SiteFooter`
 * - Sticky Bottom Bar: `[Harga terracotta] | [Chat 44px] | [Pesan sekarang]`.
 */
export default function ServiceDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const scrollRef = useRef<ScrollView>(null);
  const userId = useSessionStore((s) => s.userId);

  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [activeTab, setActiveTab] = useState<"specs" | "terms" | "reviews">("specs");
  const [sectionOffsets, setSectionOffsets] = useState<Record<string, number>>({});

  const detailQ = useQuery({
    queryKey: ["service-detail", id],
    queryFn: async () =>
      (await apiRequest<any>(`/v1/catalog/services/${id}`, { auth: false })).data,
    enabled: Boolean(id),
  });

  const startChatMut = useMutation({
    mutationFn: async () => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      const s = detailQ.data;
      if (!s?.storeId) throw new Error("Toko penyedia belum tersedia untuk chat.");
      return (
        await apiRequest<{ inquiryId: string }>("/v1/chats/start", {
          method: "POST",
          body: {
            storeId: s.storeId,
            serviceId: s.id,
            subject: `Tanya jasa: ${s.name}`.slice(0, 150),
            initialMessage: `Halo kak, saya tertarik dengan layanan "${s.name}". Boleh diskusi kebutuhannya?`,
          },
        })
      ).data;
    },
    onSuccess: (res) => {
      if (res?.inquiryId) router.push(`/chat/${res.inquiryId}?mode=customer`);
    },
    onError: (err) => appAlert("Gagal membuka chat", toSafeUiErrorMessage(err)),
  });

  const s = detailQ.data;
  const durationDays = Number(s?.durationDays ?? 3);
  const revisionLimit = Number(s?.revisionLimit ?? 1);
  const etaText = useMemo(() => formatEtaDateId(durationDays), [durationDays]);

  const mediaUrls: string[] = useMemo(() => {
    const raw: string[] = Array.isArray(s?.mediaUrls) ? s.mediaUrls : [];
    if (raw.length > 0) return raw;
    return s?.thumbnailUrl ? [String(s.thumbnailUrl)] : [];
  }, [s?.mediaUrls, s?.thumbnailUrl]);

  const currentImg = mediaUrls[Math.min(activeImgIdx, Math.max(mediaUrls.length - 1, 0))] ?? null;
  const relatedServices: ServiceCardDTO[] = Array.isArray(s?.relatedServices)
    ? s.relatedServices
    : [];
  const sellerStats = s?.sellerStats ?? null;
  const agr = s?.agreementDetail ?? {
    scope: s?.description || "Sesuai deskripsi layanan seller.",
    deliverable: "Dikirim lewat halaman pesanan setelah selesai dikerjakan.",
    exclusions: "Permintaan di luar ruang lingkup yang disepakati.",
    requirements: "Brief kebutuhan lengkap dari pembeli.",
  };

  const specs = s
    ? [
        { label: "Kategori", value: s.categoryName || "Jasa seller" },
        { label: "Jenis", value: "Jasa dikerjakan seller (bukan produk instan)" },
        {
          label: "Lama pengerjaan",
          value: `${durationDays} hari setelah kebutuhan disetujui`,
        },
        {
          label: "Revisi",
          value: revisionLimit > 0 ? `${revisionLimit}x` : "Tidak termasuk revisi",
        },
        {
          label: "Hasil",
          value: "Dikirim lewat halaman pesanan, diterima setelah Anda setujui",
        },
        { label: "Pembayaran", value: "Dana ditahan sampai hasil diterima" },
      ]
    : [];

  function jumpToSection(key: "specs" | "terms" | "reviews") {
    setActiveTab(key);
    const y = sectionOffsets[key];
    if (typeof y === "number") {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
    }
  }

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.card }]}>
      <SiteHeader />

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ paddingBottom: 24 }}
      >
        {detailQ.isPending ? (
          <View style={{ padding: SPACING.block }}>
            <CardSkeleton rows={3} />
          </View>
        ) : detailQ.isError || !s ? (
          <View style={{ padding: SPACING.block }}>
            <ErrorState
              title="Jasa belum dapat dimuat"
              onRetry={() => void detailQ.refetch()}
            />
          </View>
        ) : (
          <>
            <View style={styles.container}>
              {/* Breadcrumb */}
              <View style={styles.breadcrumb}>
                <Pressable onPress={() => router.push("/catalog?tab=services" as never)}>
                  <Text style={[styles.crumbLink, { color: colors.mutedForeground }]}>
                    Jasa seller
                  </Text>
                </Pressable>
                <ChevronRight size={12} color={colors.mutedForeground} />
                <Text style={[styles.crumbLink, { color: colors.mutedForeground }]}>
                  {s.categoryName || "Layanan"}
                </Text>
                <ChevronRight size={12} color={colors.mutedForeground} />
                <Text
                  style={[styles.crumbCurrent, { color: colors.foreground }]}
                  numberOfLines={1}
                >
                  {s.name}
                </Text>
              </View>

              {/* Galeri Persegi Berbingkai */}
              <View
                style={[
                  styles.heroFrame,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <View style={[styles.heroInner, { backgroundColor: colors.card }]}>
                  {currentImg ? (
                    <Image
                      source={{ uri: currentImg }}
                      style={{ width: "100%", height: "100%" }}
                      contentFit="contain"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <Briefcase size={44} color={colors.primary} />
                  )}
                </View>
              </View>

              {mediaUrls.length > 1 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.thumbStrip}
                >
                  {mediaUrls.map((url, idx) => (
                    <Pressable
                      key={url + String(idx)}
                      onPress={() => setActiveImgIdx(idx)}
                      style={[
                        styles.thumbItem,
                        {
                          borderColor: idx === activeImgIdx ? colors.primary : colors.border,
                          opacity: idx === activeImgIdx ? 1 : 0.7,
                        },
                      ]}
                    >
                      <Image
                        source={{ uri: url }}
                        style={{ width: "100%", height: "100%" }}
                        contentFit="cover"
                      />
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}

              {/* Strip 3 Jaminan (`Dana ditahan` | `Diskusi dulu` | `Bisa revisi`) */}
              <View
                style={[
                  styles.trustStrip,
                  { borderTopColor: colors.border, borderBottomColor: colors.border },
                ]}
              >
                <View style={styles.trustCell}>
                  <ShieldCheck size={15} color={colors.primary} />
                  <Text style={[styles.trustCellText, { color: colors.mutedForeground }]}>
                    Dana ditahan
                  </Text>
                </View>
                <View style={[styles.trustVDivider, { backgroundColor: colors.border }]} />
                <View style={styles.trustCell}>
                  <MessagesSquare size={15} color={colors.primary} />
                  <Text style={[styles.trustCellText, { color: colors.mutedForeground }]}>
                    Diskusi dulu
                  </Text>
                </View>
                <View style={[styles.trustVDivider, { backgroundColor: colors.border }]} />
                <View style={styles.trustCell}>
                  <RotateCcw size={15} color={colors.primary} />
                  <Text style={[styles.trustCellText, { color: colors.mutedForeground }]}>
                    Bisa revisi
                  </Text>
                </View>
              </View>

              {/* Judul + Ringkasan Ulasan */}
              <View style={styles.titleSection}>
                <Text style={[styles.serviceTitle, { color: colors.foreground }]}>{s.name}</Text>
                <Text style={{ fontFamily: FONTS.body, fontSize: 13.5, color: colors.mutedForeground }}>
                  {sellerStats && sellerStats.ratingCount > 0
                    ? `★ ${sellerStats.ratingAverage.toFixed(1)} (${sellerStats.ratingCount} ulasan toko)`
                    : "Belum ada ulasan"}
                </Text>
              </View>

              {/* Harga Unboxed */}
              <View
                style={[
                  styles.priceSection,
                  { borderTopColor: colors.border, borderBottomColor: colors.border },
                ]}
              >
                <Text style={[styles.heroPrice, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {formatIDR(s.price)}
                </Text>
                <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground }}>
                  Biaya admin ditampilkan di halaman pemesanan.
                </Text>
              </View>

              {/* Pengerjaan, Revisi, Jaminan */}
              <View style={styles.defGrid}>
                <View style={styles.defRow}>
                  <Text style={[styles.defTerm, { color: colors.mutedForeground }]}>
                    Pengerjaan
                  </Text>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 13.5, color: colors.foreground }}>
                      {durationDays} hari
                    </Text>
                    <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground }}>
                      Dihitung setelah bayar & kebutuhan disetujui seller
                    </Text>
                  </View>
                </View>

                <View style={styles.defRow}>
                  <Text style={[styles.defTerm, { color: colors.mutedForeground }]}>Revisi</Text>
                  <Text style={{ flex: 1, fontFamily: FONTS.bodyMedium, fontSize: 13.5, color: colors.foreground }}>
                    {revisionLimit > 0 ? `${revisionLimit}x revisi` : "Tanpa revisi"}
                  </Text>
                </View>

                <View style={styles.defRow}>
                  <Text style={[styles.defTerm, { color: colors.mutedForeground }]}>Jaminan</Text>
                  <View style={styles.guaranteesWrap}>
                    <View style={styles.guaranteeItem}>
                      <ShieldCheck size={15} color={colors.primary} />
                      <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.foreground }}>
                        Dana ditahan
                      </Text>
                    </View>
                    <View style={styles.guaranteeItem}>
                      <Server size={15} color={colors.primary} />
                      <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.foreground }}>
                        Harga dihitung server
                      </Text>
                    </View>
                  </View>
                </View>
              </View>

              {/* JIKA PESAN HARI INI (`OrderPreview`) */}
              <View style={[styles.accessPreview, { borderTopColor: colors.border }]}>
                <Text style={[styles.accessKicker, { color: colors.primary }]}>
                  JIKA PESAN HARI INI
                </Text>

                <View style={styles.accessTwoCol}>
                  <View style={styles.accessItem}>
                    <Calendar size={15} color={colors.primary} style={{ marginTop: 2 }} />
                    <Text style={[styles.accessBody, { color: colors.foreground }]}>
                      Hasil paling cepat sekitar{" "}
                      <Text style={{ fontFamily: FONTS.bodySemi }}>{etaText}</Text>
                    </Text>
                  </View>

                  <View style={styles.accessItem}>
                    <ShieldCheck size={15} color={colors.primary} style={{ marginTop: 2 }} />
                    <Text style={[styles.accessBody, { color: colors.foreground }]}>
                      <Text style={{ fontFamily: FONTS.bodySemi }}>Dana aman</Text>, seller dibayar
                      setelah hasil Anda terima
                    </Text>
                  </View>
                </View>

                <View style={styles.flowStepsRow}>
                  <View style={styles.flowStep}>
                    <Wallet size={13} color={colors.primary} />
                    <Text style={[styles.flowStepLabel, { color: colors.mutedForeground }]}>
                      Bayar
                    </Text>
                  </View>
                  <View style={[styles.flowDash, { backgroundColor: colors.border }]} />
                  <View style={styles.flowStep}>
                    <ClipboardList size={13} color={colors.primary} />
                    <Text style={[styles.flowStepLabel, { color: colors.mutedForeground }]}>
                      Kirim kebutuhan
                    </Text>
                  </View>
                  <View style={[styles.flowDash, { backgroundColor: colors.border }]} />
                  <View style={styles.flowStep}>
                    <Calendar size={13} color={colors.primary} />
                    <Text style={[styles.flowStepLabel, { color: colors.mutedForeground }]}>
                      Dikerjakan
                    </Text>
                  </View>
                  <View style={[styles.flowDash, { backgroundColor: colors.border }]} />
                  <View style={styles.flowStep}>
                    <BadgeCheck size={13} color={colors.primary} />
                    <Text style={[styles.flowStepLabel, { color: colors.mutedForeground }]}>
                      Terima hasil
                    </Text>
                  </View>
                </View>
              </View>

              {/* Strip Penjual (`Dikerjakan oleh`) */}
              <View
                style={[
                  styles.sellerBlock,
                  { borderTopColor: colors.border, borderBottomColor: colors.border },
                ]}
              >
                <View style={styles.sellerTopRow}>
                  <View
                    style={[
                      styles.sellerBigAvatar,
                      { backgroundColor: colors.surfaceSelected, borderColor: colors.border },
                    ]}
                  >
                    {s.storeLogoUrl ? (
                      <Image
                        source={{ uri: s.storeLogoUrl }}
                        style={{ width: "100%", height: "100%" }}
                        contentFit="cover"
                      />
                    ) : (
                      <Text style={{ fontFamily: FONTS.displayBold, fontSize: 22, color: colors.primary }}>
                        {(String(s.storeName)[0] ?? "T").toUpperCase()}
                      </Text>
                    )}
                  </View>

                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 11.5, color: colors.mutedForeground }}>
                      Dikerjakan oleh
                    </Text>
                    <Text
                      style={{ fontFamily: FONTS.displayBold, fontSize: 17, color: colors.foreground }}
                      numberOfLines={1}
                    >
                      {s.storeName}
                    </Text>

                    <View style={styles.sellerActionsGrid}>
                      <Pressable
                        onPress={() => startChatMut.mutate()}
                        style={[
                          styles.sellerActionBtn,
                          {
                            borderColor: colors.primary,
                            backgroundColor: colors.surfaceSelected,
                          },
                        ]}
                      >
                        <MessagesSquare size={15} color={colors.primary} />
                        <Text style={[styles.sellerActionLabel, { color: colors.primary }]}>
                          Chat
                        </Text>
                      </Pressable>

                      <Pressable
                        disabled={!s.storeSlug}
                        onPress={() => s.storeSlug && router.push(`/store/${s.storeSlug}`)}
                        style={[
                          styles.sellerActionBtn,
                          { borderColor: colors.border, backgroundColor: colors.card },
                        ]}
                      >
                        <Store size={15} color={colors.foreground} />
                        <Text style={[styles.sellerActionLabel, { color: colors.foreground }]}>
                          Kunjungi
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => jumpToSection("reviews")}
                        style={[
                          styles.sellerActionBtn,
                          { borderColor: colors.border, backgroundColor: colors.card },
                        ]}
                      >
                        <Star size={15} color={colors.foreground} />
                        <Text style={[styles.sellerActionLabel, { color: colors.foreground }]}>
                          Ulasan
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                </View>

                <View style={styles.sellerStatsGrid}>
                  <SellerStatCell
                    label="Penilaian"
                    value={
                      sellerStats && sellerStats.ratingCount > 0
                        ? `${sellerStats.ratingAverage.toFixed(1)} (${sellerStats.ratingCount})`
                        : "Belum ada"
                    }
                  />
                  <SellerStatCell
                    label="Jasa"
                    value={sellerStats ? String(sellerStats.servicesCount) : "-"}
                  />
                  <SellerStatCell
                    label="Bergabung"
                    value={formatMonthYearId(sellerStats?.joinedAt ?? s.storeJoinedAt)}
                  />
                  <SellerStatCell label="Durasi" value={`${durationDays} hari`} />
                  <SellerStatCell label="Revisi" value={`${revisionLimit}x`} />
                  <SellerStatCell label="Dana" value="Ditahan" />
                </View>
              </View>

              {/* Tab Navigasi Seksi (`Spesifikasi` | `Kesepakatan` | `Ulasan`) */}
              <View style={[styles.anchorTabs, { borderBottomColor: colors.border }]}>
                {(
                  [
                    { key: "specs", label: "Spesifikasi" },
                    { key: "terms", label: "Kesepakatan" },
                    { key: "reviews", label: "Ulasan" },
                  ] as const
                ).map((t) => {
                  const active = activeTab === t.key;
                  return (
                    <Pressable
                      key={t.key}
                      onPress={() => jumpToSection(t.key)}
                      style={[
                        styles.anchorTabBtn,
                        { borderBottomColor: active ? colors.primary : "transparent" },
                      ]}
                    >
                      <Text
                        style={{
                          fontFamily: active ? FONTS.bodySemi : FONTS.bodyMedium,
                          fontSize: 13.5,
                          color: active ? colors.foreground : colors.mutedForeground,
                        }}
                      >
                        {t.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Seksi 1: Spesifikasi Jasa */}
              <View
                onLayout={(e) => {
                  const y = e.nativeEvent.layout.y;
                  setSectionOffsets((prev) => ({ ...prev, specs: y }));
                }}
                style={styles.editorialSection}
              >
                <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
                  Spesifikasi jasa
                </Text>
                <View style={[styles.specsTable, { borderTopColor: colors.border }]}>
                  {specs.map((row) => (
                    <View
                      key={row.label}
                      style={[styles.specRow, { borderBottomColor: colors.border }]}
                    >
                      <Text style={[styles.specKey, { color: colors.mutedForeground }]}>
                        {row.label}
                      </Text>
                      <Text style={[styles.specVal, { color: colors.foreground }]}>
                        {row.value}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>

              {/* Seksi 2: Kesepakatan Pekerjaan */}
              <View
                onLayout={(e) => {
                  const y = e.nativeEvent.layout.y;
                  setSectionOffsets((prev) => ({ ...prev, terms: y }));
                }}
                style={[
                  styles.editorialSection,
                  { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                ]}
              >
                <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
                  Kesepakatan pekerjaan
                </Text>
                <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.mutedForeground }}>
                  Ditetapkan seller dan berlaku saat Anda memesan.
                </Text>

                <View style={[styles.termsBlock, { borderTopColor: colors.border }]}>
                  <TermRow
                    icon={<ListChecks size={15} color={colors.primary} />}
                    label="LINGKUP PEKERJAAN"
                    body={agr.scope}
                  />
                  <TermRow
                    icon={<FileCheck2 size={15} color={colors.primary} />}
                    label="HASIL YANG DITERIMA"
                    body={agr.deliverable}
                  />
                  <TermRow
                    icon={<Ban size={15} color={colors.primary} />}
                    label="TIDAK TERMASUK"
                    body={agr.exclusions}
                  />
                  <TermRow
                    icon={<ClipboardList size={15} color={colors.primary} />}
                    label="YANG PERLU ANDA SIAPKAN"
                    body={agr.requirements}
                  />
                </View>
              </View>

              {/* Seksi 3: Ulasan */}
              <View
                onLayout={(e) => {
                  const y = e.nativeEvent.layout.y;
                  setSectionOffsets((prev) => ({ ...prev, reviews: y }));
                }}
                style={[
                  styles.editorialSection,
                  { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                ]}
              >
                <View
                  style={[
                    styles.reviewPanelCard,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
                    Ulasan pembeli
                  </Text>
                  <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.mutedForeground }}>
                    Ulasan hanya dapat dikirim oleh pembeli setelah pengerjaan jasa selesai dan
                    disetujui.
                  </Text>
                </View>
              </View>

              {/* Jasa Lain dari Toko */}
              {relatedServices.length > 0 && s.storeSlug ? (
                <View
                  style={[
                    styles.editorialSection,
                    { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                  ]}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14.5, color: colors.foreground }}>
                      Jasa lain dari toko
                    </Text>
                    <Pressable onPress={() => router.push(`/store/${s.storeSlug}`)}>
                      <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 12.5, color: colors.primary }}>
                        Lihat semua
                      </Text>
                    </Pressable>
                  </View>

                  <View style={{ gap: 6 }}>
                    {relatedServices.map((rs) => (
                      <Pressable
                        key={rs.id}
                        onPress={() => router.push(`/service/${rs.id}`)}
                        style={styles.relatedRow}
                      >
                        <View
                          style={[
                            styles.relatedThumb,
                            { backgroundColor: colors.surfaceSelected, borderColor: colors.border },
                          ]}
                        >
                          {rs.thumbnailUrl ? (
                            <Image
                              source={{ uri: rs.thumbnailUrl }}
                              style={{ width: "100%", height: "100%" }}
                              contentFit="cover"
                            />
                          ) : (
                            <Briefcase size={18} color={colors.primary} />
                          )}
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text
                            style={{ fontFamily: FONTS.bodyMedium, fontSize: 12.5, color: colors.foreground }}
                            numberOfLines={2}
                          >
                            {rs.name}
                          </Text>
                          <Text
                            style={[
                              TYPOGRAPHY.tabular,
                              { fontFamily: FONTS.bodyBold, fontSize: 13.5, color: colors.price },
                            ]}
                          >
                            {formatIDR(rs.price)}
                          </Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}
            </View>

            <SiteFooter />
          </>
        )}
      </ScrollView>

      {/* Sticky Bottom Bar */}
      {s ? (
        <View
          style={[
            styles.stickyBar,
            { backgroundColor: colors.card, borderTopColor: colors.border },
          ]}
        >
          <Text
            style={[styles.stickyPrice, TYPOGRAPHY.tabular, { color: colors.price }]}
            numberOfLines={1}
          >
            {formatIDR(s.price)}
          </Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Chat seller"
            onPress={() => startChatMut.mutate()}
            style={[
              styles.chatSquareBtn,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <MessagesSquare size={18} color={colors.foreground} strokeWidth={1.9} />
          </Pressable>

          <Pressable
            onPress={() =>
              openQuickCheckout({
                kind: "service",
                id: s.id,
                name: s.name,
                price: s.price,
                durationDays: s.durationDays,
                revisionLimit: s.revisionLimit,
                thumbnailUrl: s.thumbnailUrl,
                storeId: s.storeId,
                storeName: s.storeName,
                storeSlug: s.storeSlug,
              })
            }
            style={[styles.orderNowBtn, { backgroundColor: colors.primary }]}
          >
            <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.primaryForeground }}>
              Pesan sekarang
            </Text>
          </Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function SellerStatCell({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.sellerStatCell}>
      <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: colors.mutedForeground }}>
        {label}
      </Text>
      <Text
        style={[
          TYPOGRAPHY.tabular,
          { fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.foreground },
        ]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

function TermRow({
  icon,
  label,
  body,
}: {
  icon: React.ReactNode;
  label: string;
  body: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
        {icon}
        <Text
          style={{
            fontFamily: FONTS.bodySemi,
            fontSize: 11.5,
            letterSpacing: 0.8,
            color: colors.mutedForeground,
          }}
        >
          {label}
        </Text>
      </View>
      <Text style={{ fontFamily: FONTS.body, fontSize: 13.5, lineHeight: 20.5, color: colors.foreground }}>
        {body}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: {
    paddingHorizontal: SPACING.block,
    paddingTop: 12,
  },
  breadcrumb: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 12,
  },
  crumbLink: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  crumbCurrent: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  heroFrame: {
    borderRadius: RADIUS.modal,
    borderWidth: 1,
    padding: 12,
  },
  heroInner: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: RADIUS.panel,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  thumbStrip: {
    gap: 8,
    paddingTop: 10,
  },
  thumbItem: {
    width: 54,
    height: 54,
    borderRadius: RADIUS.control,
    borderWidth: 2,
    overflow: "hidden",
  },
  trustStrip: {
    marginTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
  },
  trustCell: {
    flex: 1,
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 4,
  },
  trustCellText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
    textAlign: "center",
  },
  trustVDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
  },
  titleSection: {
    paddingTop: 18,
    paddingBottom: 16,
    gap: 8,
  },
  serviceTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 23,
    lineHeight: 29,
    letterSpacing: -0.5,
  },
  priceSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 16,
    gap: 4,
  },
  heroPrice: {
    fontFamily: FONTS.displayBold,
    fontSize: 29,
    letterSpacing: -0.8,
  },
  defGrid: {
    paddingVertical: 18,
    gap: 16,
  },
  defRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
  },
  defTerm: {
    width: 82,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    paddingTop: 2,
  },
  guaranteesWrap: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
  },
  guaranteeItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  accessPreview: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 18,
    paddingBottom: 18,
    gap: 12,
  },
  accessKicker: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
    letterSpacing: 1.1,
  },
  accessTwoCol: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 10,
    columnGap: 12,
  },
  accessItem: {
    width: "48%",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
  },
  accessBody: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 18.5,
  },
  flowStepsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  flowStep: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  flowStepLabel: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  flowDash: {
    width: 10,
    height: 1,
  },
  sellerBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 20,
    gap: 18,
  },
  sellerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  sellerBigAvatar: {
    width: 60,
    height: 60,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  sellerActionsGrid: {
    flexDirection: "row",
    gap: 7,
    marginTop: 9,
  },
  sellerActionBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 5,
    gap: 2,
  },
  sellerActionLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
  sellerStatsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 12,
  },
  sellerStatCell: {
    width: "50%",
    gap: 2,
    paddingRight: 10,
  },
  anchorTabs: {
    marginTop: 12,
    flexDirection: "row",
    gap: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  anchorTabBtn: {
    minHeight: 44,
    justifyContent: "center",
    borderBottomWidth: 2,
  },
  editorialSection: {
    paddingVertical: 22,
    gap: 12,
  },
  sectionHeading: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    letterSpacing: -0.3,
  },
  specsTable: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  specRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  specKey: {
    width: 112,
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  specVal: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
    lineHeight: 18.5,
  },
  termsBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 16,
    gap: 16,
  },
  reviewPanelCard: {
    borderRadius: RADIUS.modal,
    borderWidth: 1,
    padding: 16,
    gap: 8,
  },
  relatedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 6,
  },
  relatedThumb: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  stickyBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  stickyPrice: {
    flex: 1,
    fontFamily: FONTS.bodyBold,
    fontSize: 16.5,
  },
  chatSquareBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  orderNowBtn: {
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: RADIUS.panel,
    alignItems: "center",
    justifyContent: "center",
  },
});
