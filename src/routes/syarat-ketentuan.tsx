import { createFileRoute, Link } from "@tanstack/react-router";

import { DocPage, DocSection, type DocTocItem } from "@/components/legal-page";

export const Route = createFileRoute("/syarat-ketentuan")({
  head: () => ({
    meta: [
      { title: "Syarat & Ketentuan | Ebrystore" },
      {
        name: "description",
        content:
          "Ketentuan penggunaan Ebrystore: pemesanan, pembayaran, penyelesaian layanan, akses produk digital, dan tanggung jawab pengguna.",
      },
      { property: "og:title", content: "Syarat & Ketentuan | Ebrystore" },
      {
        property: "og:description",
        content: "Ketentuan pemesanan, pembayaran, dan penyelesaian pesanan di Ebrystore.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Terms,
});

const TERMS_TOC: DocTocItem[] = [
  { id: "akun", label: "Akun pengguna" },
  { id: "pemesanan", label: "Pemesanan & harga" },
  { id: "pembayaran", label: "Pembayaran" },
  { id: "produk-digital", label: "Produk digital" },
  { id: "jasa-seller", label: "Jasa seller & escrow" },
  { id: "pembatalan", label: "Pembatalan & refund" },
  { id: "perubahan", label: "Perubahan ketentuan" },
];

function Terms() {
  return (
    <DocPage
      title="Syarat & ketentuan"
      intro="Ketentuan ini menjelaskan cara Ebrystore memproses pesanan, melindungi transaksi, serta tanggung jawab pembeli dan seller di dalam platform."
      toc={TERMS_TOC}
    >
      <DocSection id="akun" heading="Akun pengguna">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Pemesanan dan publikasi toko memerlukan akun agar pesanan, pembayaran, chat, dan akses
            hasil tercatat dengan aman.
          </li>
          <li>
            Pengguna bertanggung jawab menjaga kerahasiaan kata sandi serta perangkat yang terhubung
            ke akun.
          </li>
          <li>
            Data transaksi hanya dapat diakses oleh pemilik akun, pihak transaksi terkait, dan staf
            berwenang.
          </li>
        </ul>
      </DocSection>

      <DocSection id="pemesanan" heading="Pemesanan dan harga">
        <ul className="list-disc space-y-2 pl-5">
          <li>Total pesanan dan variasi dihitung ulang di sisi server saat pesanan dibuat.</li>
          <li>
            Checkout dilakukan terpisah antara produk digital dan jasa seller agar alur pengiriman
            serta kesepakatan tetap jelas.
          </li>
          <li>
            Biaya admin, bila berlaku, ditampilkan secara transparan sebagai baris terpisah pada
            rincian pesanan.
          </li>
        </ul>
      </DocSection>

      <DocSection id="pembayaran" heading="Pembayaran">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Pembayaran mendukung QRIS terverifikasi otomatis, Saldo Ebrystore, serta transfer manual
            pada kanal resmi yang ditampilkan di halaman detail pesanan.
          </li>
          <li>
            Nominal pembayaran harus sesuai persis dengan total tagihan yang diterbitkan server.
          </li>
          <li>
            Untuk metode transfer manual, batas waktu pembayaran adalah 24 jam sejak pesanan dibuat
            dengan batas unggah ulang bukti maksimal 3 kali per tagihan.
          </li>
          <li>
            Bukti transfer manual diverifikasi tim keuangan sebelum pesanan diproses lebih lanjut.
          </li>
        </ul>
      </DocSection>

      <DocSection id="produk-digital" heading="Produk digital">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Akses berkas unduhan, kode/link, atau akun siap pakai diterbitkan otomatis ke menu{" "}
            <Link to="/dashboard/produk-saya" className="font-medium text-primary hover:underline">
              Produk saya
            </Link>{" "}
            setelah pembayaran terverifikasi.
          </li>
          <li>
            Kuota default untuk berkas digital adalah 5 kali unduh dengan masa akses 365 hari, atau
            mengikuti ketentuan khusus yang tercantum pada halaman produk.
          </li>
          <li>
            Pembeli tidak diperkenankan mendistribusikan ulang berkas atau lisensi tanpa izin
            pemilik hak cipta.
          </li>
        </ul>
      </DocSection>

      <DocSection id="jasa-seller" heading="Jasa seller dan escrow">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Durasi pengerjaan dan jumlah revisi gratis mengikuti kesepakatan jasa yang disetujui
            pembeli saat checkout.
          </li>
          <li>
            Dana pembayaran jasa ditahan dalam sistem escrow Ebrystore dan baru diteruskan ke saldo
            seller setelah pembeli menerima hasil atau transaksi diselesaikan sesuai ketentuan.
          </li>
          <li>
            Keterlambatan pengiriman materi atau kebutuhan dari pembeli dapat menyesuaikan estimasi
            penyelesaian pekerjaan.
          </li>
        </ul>
      </DocSection>

      <DocSection id="pembatalan" heading="Pembatalan dan refund">
        <p>
          Ketentuan pembatalan, pengajuan pengembalian dana, dan pencabutan akses produk digital
          diatur lengkap pada halaman{" "}
          <Link to="/kebijakan-refund" className="font-medium text-primary hover:underline">
            Kebijakan refund
          </Link>
          .
        </p>
      </DocSection>

      <DocSection id="perubahan" heading="Perubahan ketentuan">
        <p>
          Ebrystore dapat memperbarui ketentuan ini sewaktu-waktu menyesuaikan perkembangan fitur
          dan kebijakan operasional. Tanggal pembaruan terakhir selalu tercantum di bagian atas
          halaman ini. Untuk pertanyaan terkait ketentuan, hubungi kami melalui{" "}
          <Link to="/bantuan" className="font-medium text-primary hover:underline">
            Pusat bantuan
          </Link>
          .
        </p>
      </DocSection>
    </DocPage>
  );
}
