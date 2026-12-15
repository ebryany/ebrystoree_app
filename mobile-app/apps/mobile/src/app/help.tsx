import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { ArrowLeft, ShieldCheck } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, SPACING } from "../theme/tokens";
import { hapticTick } from "../services/haptics";
import { TerasTopNavbar } from "../components/FacebookTopShell";
import { PublicBottomNav } from "../components/PublicBottomNav";
import { Button } from "../components/Button";

type HelpSection = "guide" | "privacy" | "terms" | "refund";

const SECTIONS: Record<
  HelpSection,
  {
    title: string;
    lead: string;
    items: Array<{ q: string; a: string }>;
  }
> = {
  guide: {
    title: "Pusat bantuan Ebrystore",
    lead: "Panduan pemesanan produk digital otomatis, pengerjaan jasa ber-escrow, pembayaran QRIS, dan Saldo Ebrystore.",
    items: [
      {
        q: "Bagaimana cara menerima produk digital setelah membayar?",
        a: "Begitu pembayaran QRIS atau Saldo Ebrystore terverifikasi, file unduhan atau kode lisensi langsung terbuka otomatis di menu Pesanan > Produk Siap tanpa menunggu konfirmasi manual.",
      },
      {
        q: "Bagaimana perlindungan escrow bekerja untuk jasa seller?",
        a: "Dana pembayaran jasa ditahan aman oleh sistem rekber Ebrystore selama seller mengerjakan pesanan. Dana baru dilepas ke saldo toko setelah kamu menerima hasil pengerjaan atau masa tinjau berakhir.",
      },
      {
        q: "Bagaimana cara mengisi Saldo Ebrystore?",
        a: "Buka halaman Teras atau Dompet, tekan tombol + Top up, pilih nominal mulai Rp 10.000, lalu selesaikan pembayaran via QRIS instan atau metode transfer yang tersedia.",
      },
      {
        q: "Bisakah saya berdiskusi dengan seller sebelum memesan?",
        a: "Bisa. Buka halaman produk, jasa, atau profil toko lalu tekan tombol Chat Toko untuk berdiskusi dan mengirim lampiran atau lokasi secara real-time.",
      },
    ],
  },
  privacy: {
    title: "Kebijakan privasi",
    lead: "Komitmen perlindungan data akun, riwayat transaksi, dan percakapan pengguna Ebrystore.",
    items: [
      {
        q: "Data yang dikumpulkan",
        a: "Ebrystore hanya memproses identitas akun (nama, email, profil publik Teras), catatan pesanan, mutasi ledger finansial, serta pesan chat toko untuk menjalankan transaksi marketplace.",
      },
      {
        q: "Isolasi & keamanan akses",
        a: "Setiap dokumen pengiriman, struk digital, dan lampiran chat dilindungi kontrol akses kepemilikan ketat sehingga hanya pihak yang bertransaksi yang dapat membukanya.",
      },
    ],
  },
  terms: {
    title: "Syarat & ketentuan",
    lead: "Aturan penggunaan layanan Teras, jual beli produk digital, dan kontrak pengerjaan jasa.",
    items: [
      {
        q: "Kewajiban pembeli & seller",
        a: "Seluruh transaksi wajib diselesaikan melalui sistem pembayaran resmi Ebrystore (QRIS & Saldo Ebrystore) agar dilindungi catatan struk digital dan rekber escrow.",
      },
      {
        q: "Keaslian & hak lisensi produk",
        a: "Seller bertanggung jawab memastikan file, template, kode, atau layanan yang dijual tidak melanggar hukum maupun hak kekayaan intelektual pihak ketiga.",
      },
    ],
  },
  refund: {
    title: "Kebijakan refund & sengketa",
    lead: "Mekanisme pengajuan komplain, revisi jasa, dan pengembalian dana ke Saldo Ebrystore.",
    items: [
      {
        q: "Kapan refund dapat diajukan?",
        a: "Refund dapat diajukan apabila produk digital rusak atau tidak sesuai deskripsi, seller melewati batas waktu pengerjaan jasa, atau hasil pengiriman jasa tidak sesuai kesepakatan ruang lingkup.",
      },
      {
        q: "Proses peninjauan sengketa",
        a: "Selama sengketa aktif, dana tetap ditahan di escrow dan ditinjau berdasarkan bukti percakapan di ruang chat pesanan serta histori penyerahan hasil kerja.",
      },
    ],
  },
};

export default function HelpScreen() {
  const { colors, isDark } = useTheme();
  const params = useLocalSearchParams<{ section?: string }>();
  const initial: HelpSection =
    params.section === "privacy" || params.section === "terms" || params.section === "refund"
      ? params.section
      : "guide";
  const [section, setSection] = useState<HelpSection>(initial);

  const current = SECTIONS[section];
  const accentTeal = isDark ? "#2DD4BF" : "#0E7C71";

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      {/* Navbar Global Teras Sosial */}
      <TerasTopNavbar />

      {/* Sub-header ringkas Pusat Bantuan */}
      <View
        style={[
          styles.subBar,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kembali"
          onPress={() => {
            hapticTick();
            if (router.canGoBack()) router.back();
            else router.replace("/(buyer)/teras");
          }}
          style={styles.topBtn}
        >
          <ArrowLeft size={19} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.topTitle, { color: colors.foreground }]}>Pusat Bantuan</Text>
        <View style={styles.topBtn} />
      </View>

      {/* Tab Seksi Bergaris Bawah Rapi */}
      <View style={[styles.tabRow, { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border }]}>
        {(
          [
            { id: "guide", label: "Panduan" },
            { id: "privacy", label: "Privasi" },
            { id: "terms", label: "Syarat" },
            { id: "refund", label: "Refund" },
          ] as const
        ).map((t) => {
          const active = section === t.id;
          return (
            <Pressable
              key={t.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => {
                hapticTick();
                setSection(t.id);
              }}
              style={styles.tabItem}
            >
              <Text
                style={[
                  styles.tabText,
                  {
                    color: active ? colors.foreground : colors.mutedForeground,
                    fontFamily: active ? FONTS.bodyBold : FONTS.bodyMedium,
                  },
                ]}
              >
                {t.label}
              </Text>
              {active ? (
                <View style={[styles.tabIndicator, { backgroundColor: colors.foreground }]} />
              ) : null}
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        style={{ flex: 1, backgroundColor: colors.terasCanvas }}
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headingBlock}>
          <Text style={[styles.pageTitle, { color: colors.foreground }]}>{current.title}</Text>
          <Text style={[styles.lead, { color: colors.mutedForeground }]}>{current.lead}</Text>
        </View>

        <View style={[styles.qaList, { borderTopColor: colors.border }]}>
          {current.items.map((it) => (
            <View
              key={it.q}
              style={[styles.qaItem, { borderBottomColor: colors.border }]}
            >
              <Text style={[styles.qText, { color: colors.foreground }]}>{it.q}</Text>
              <Text style={[styles.aText, { color: colors.mutedForeground }]}>{it.a}</Text>
            </View>
          ))}
        </View>

        <View
          style={[
            styles.ctaBox,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.ctaHeaderRow}>
            <View
              style={[
                styles.ctaIconWrap,
                {
                  backgroundColor: isDark
                    ? "rgba(45, 212, 191, 0.14)"
                    : "rgba(14, 124, 113, 0.10)",
                },
              ]}
            >
              <ShieldCheck size={17} color={accentTeal} />
            </View>
            <Text style={[styles.ctaTitle, { color: colors.foreground }]}>
              Butuh kebutuhan khusus di luar katalog?
            </Text>
          </View>
          <Text style={[styles.ctaDesc, { color: colors.mutedForeground }]}>
            Kirim rincian proyek kamu lewat formulir PO Custom atau diskusikan langsung melalui
            chat toko.
          </Text>
          <View style={styles.ctaActions}>
            <Button
              label="Ajukan PO Custom"
              onPress={() => router.push("/po")}
              style={{ flex: 1, minHeight: 40, paddingHorizontal: 14 }}
            />
            <Button
              label="Buka Katalog"
              variant="outline"
              onPress={() => router.push("/catalog" as never)}
              style={{ flex: 1, minHeight: 40, paddingHorizontal: 14 }}
            />
          </View>
        </View>
      </ScrollView>

      <PublicBottomNav active="none" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  subBar: {
    height: 46,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: {
    flex: 1,
    textAlign: "center",
    fontFamily: FONTS.displayBold,
    fontSize: 16,
    letterSpacing: -0.2,
  },
  tabRow: {
    flexDirection: "row",
    alignItems: "stretch",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
  },
  tabItem: {
    flex: 1,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  tabText: {
    fontSize: 13,
  },
  tabIndicator: {
    position: "absolute",
    bottom: 0,
    left: 14,
    right: 14,
    height: 2.5,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  container: {
    paddingHorizontal: SPACING.block,
    paddingTop: 18,
    paddingBottom: 108,
    gap: 16,
  },
  headingBlock: {
    gap: 6,
  },
  pageTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 21,
    letterSpacing: -0.35,
  },
  lead: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
  },
  qaList: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  qaItem: {
    paddingVertical: 15,
    gap: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  qText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
    lineHeight: 20,
  },
  aText: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
  },
  ctaBox: {
    marginTop: 4,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 15,
    gap: 10,
  },
  ctaHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  ctaIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaTitle: {
    flex: 1,
    fontFamily: FONTS.displayBold,
    fontSize: 14.5,
    lineHeight: 19,
  },
  ctaDesc: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 19,
  },
  ctaActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 2,
  },
});
