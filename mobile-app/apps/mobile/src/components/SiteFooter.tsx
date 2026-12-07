import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, SPACING } from "../theme/tokens";
import { EbryWordmark } from "./BrandMarks";

/**
 * Porting 1:1 dari `src/components/site-footer.tsx`:
 * Footer editorial halaman publik (`/`, `/produk`, `/layanan`, `/toko/$slug`).
 */
export function SiteFooter({
  logoUrl,
  brandName = "Ebrystore",
}: {
  logoUrl?: string | null;
  brandName?: string;
}) {
  const { colors } = useTheme();

  const columns: Array<{
    heading: string;
    links: Array<{ label: string; href: string }>;
  }> = [
    {
      heading: "Produk",
      links: [
        { label: "Semua produk", href: "/catalog?tab=products" },
        { label: "Sedang diskon", href: "/catalog?tab=products&discount=1" },
        { label: "Ebrystore Official", href: "/catalog?tab=products&official=1" },
      ],
    },
    {
      heading: "Layanan",
      links: [
        { label: "Jasa seller", href: "/catalog?tab=services" },
        { label: "PO Custom", href: "/po" },
        { label: "Buka toko", href: "/onboarding-store" },
      ],
    },
    {
      heading: "Akun & bantuan",
      links: [
        { label: "Teras", href: "/(buyer)/teras" },
        { label: "Pesanan saya", href: "/(buyer)/orders" },
        { label: "Pusat bantuan", href: "/help" },
      ],
    },
    {
      heading: "Kebijakan",
      links: [
        { label: "Kebijakan privasi", href: "/help?section=privacy" },
        { label: "Syarat & ketentuan", href: "/help?section=terms" },
        { label: "Kebijakan refund", href: "/help?section=refund" },
      ],
    },
  ];

  return (
    <View
      style={[
        styles.footer,
        {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
        },
      ]}
    >
      <View style={styles.brandBlock}>
        <EbryWordmark logoUrl={logoUrl} brandName={brandName} size={28} />
        <Text style={[styles.desc, { color: colors.mutedForeground }]}>
          Tempat kreator berbagi konten di Teras, menjual produk digital dan jasa dengan perlindungan
          escrow, serta melayani pembeli lewat chat toko real-time.
        </Text>
      </View>

      <View style={styles.grid}>
        {columns.map((col) => (
          <View key={col.heading} style={styles.col}>
            <Text style={[styles.colHeading, { color: colors.foreground }]}>{col.heading}</Text>
            {col.links.map((lk) => (
              <Pressable
                key={lk.label}
                onPress={() => router.push(lk.href as never)}
                style={styles.linkBtn}
              >
                <Text style={[styles.linkText, { color: colors.mutedForeground }]}>{lk.label}</Text>
              </Pressable>
            ))}
          </View>
        ))}
      </View>

      <View style={[styles.bottomBar, { borderTopColor: colors.border }]}>
        <Text style={[styles.copy, { color: colors.mutedForeground }]}>
          © {new Date().getFullYear()} {brandName}
        </Text>
        <Text style={[styles.copy, { color: colors.mutedForeground }]}>
          Pembayaran diproses otomatis via QRIS & Saldo Ebrystore.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.block,
    paddingTop: 28,
    paddingBottom: 28,
    gap: 22,
  },
  brandBlock: {
    gap: 10,
  },
  desc: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 19.5,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 18,
  },
  col: {
    width: "50%",
    gap: 8,
    paddingRight: 10,
  },
  colHeading: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    marginBottom: 2,
  },
  linkBtn: {
    paddingVertical: 3,
  },
  linkText: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  bottomBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 14,
    gap: 4,
  },
  copy: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
});
