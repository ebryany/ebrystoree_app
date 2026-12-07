import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { ArrowLeft, ShieldCheck } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING } from "../theme/tokens";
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
        a: "Begitu pembayaran QRIS atau Saldo Ebrystore terverifikasi, file unduhan atau kode lisensi langsung terbuka otomatis di menu Pesanan > Produk dibeli tanpa menunggu konfirmasi manual.",
      },
      {
        q: "Bagaimana perlindungan escrow bekerja untuk jasa seller?",
        a: "Dana pembayaran jasa ditahan aman oleh sistem rekber Ebrystore selama seller mengerjakan pesanan. Dana baru dilepas ke saldo toko setelah Anda menerima hasil pengerjaan atau masa tinjau berakhir.",
      },
      {
        q: "Bagaimana cara mengisi Saldo Ebrystore?",
        a: "Buka halaman Teras atau Dompet, tekan tombol + Top up, pilih nominal mulai Rp 10.000, lalu selesaikan pembayaran via QRIS instan atau metode transfer yang tersedia.",
      },
      {
        q: "Bisakah saya berdiskusi dengan seller sebelum memesan?",
        a: "Bisa. Buka halaman produk, jasa, atau profil toko lalu tekan tombol Chat Toko untuk berdiskusi dan mengirim lampiran secara real-time.",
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
        a: "Seluruh transaksi wajib diselesaikan melalui sistem pembayaran resmi Ebrystore (QRIS & Saldo Ebrystore) agar dilindungi catatan digital receipt dan rekber escrow.",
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
        a: "Refund dapat diajukan apabila produk digital rusak/tidak sesuai deskripsi, seller melewati batas waktu pengerjaan jasa, atau hasil pengiriman jasa tidak sesuai kesepakatan ruang lingkup.",
      },
      {
        q: "Proses peninjauan sengketa",
        a: "Selama sengketa aktif, dana tetap ditahan di escrow dan ditinjau berdasarkan bukti percakapan di ruang chat pesanan serta histori penyerahan hasil kerja.",
      },
    ],
  },
};

export default function HelpScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ section?: string }>();
  const initial: HelpSection =
    params.section === "privacy" || params.section === "terms" || params.section === "refund"
      ? params.section
      : "guide";
  const [section, setSection] = useState<HelpSection>(initial);

  const current = SECTIONS[section];

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <View
        style={[
          styles.topBar,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kembali"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/(buyer)/teras"))}
          style={styles.topBtn}
        >
          <ArrowLeft size={21} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.topTitle, { color: colors.foreground }]}>Pusat Bantuan</Text>
        <View style={styles.topBtn} />
      </View>

      <ScrollView style={{ flex: 1, backgroundColor: colors.terasCanvas }}>
        <View style={styles.container}>
          <Text style={[styles.pageTitle, { color: colors.foreground }]}>{current.title}</Text>
          <Text style={[styles.lead, { color: colors.mutedForeground }]}>{current.lead}</Text>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabs}
          >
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
                  onPress={() => setSection(t.id)}
                  style={[
                    styles.tabChip,
                    {
                      backgroundColor: active ? colors.primary : colors.card,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontFamily: FONTS.bodySemi,
                      fontSize: 12.5,
                      color: active ? colors.primaryForeground : colors.foreground,
                    }}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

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
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <ShieldCheck size={18} color={colors.primary} />
              <Text style={{ fontFamily: FONTS.displayBold, fontSize: 15.5, color: colors.foreground }}>
                Butuh kebutuhan khusus di luar katalog?
              </Text>
            </View>
            <Text style={{ fontFamily: FONTS.body, fontSize: 13, lineHeight: 19, color: colors.mutedForeground }}>
              Kirim rincian proyek Anda melalui formulir PO Custom atau diskusikan langsung lewat chat
              toko.
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button
                label="Ajukan PO Custom"
                onPress={() => router.push("/po")}
                style={{ minHeight: 38, paddingHorizontal: 14 }}
              />
              <Button
                label="Buka Katalog"
                variant="outline"
                onPress={() => router.push("/catalog" as never)}
                style={{ minHeight: 38, paddingHorizontal: 14 }}
              />
            </View>
          </View>
        </View>
      </ScrollView>

      <PublicBottomNav active="none" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: {
    flex: 1,
    textAlign: "center",
    fontFamily: FONTS.displayBold,
    fontSize: 16.5,
  },
  container: {
    paddingHorizontal: SPACING.block,
    paddingTop: 18,
    paddingBottom: 28,
    gap: 14,
  },
  pageTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 24,
    letterSpacing: -0.5,
  },
  lead: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
  },
  tabs: {
    gap: 8,
    paddingVertical: 4,
  },
  tabChip: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  qaList: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
  },
  qaItem: {
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  qText: {
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
    lineHeight: 21,
  },
  aText: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20.5,
  },
  ctaBox: {
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: 16,
    gap: 10,
    marginTop: 6,
  },
});
