import { createFileRoute, Link } from "@tanstack/react-router";

import { DocPage, DocSection, type DocTocItem } from "@/components/legal-page";

export const Route = createFileRoute("/kebijakan-privasi")({
  head: () => ({
    meta: [
      { title: "Kebijakan Privasi | Ebrystore" },
      {
        name: "description",
        content:
          "Data apa yang dikumpulkan Ebrystore saat Anda memesan, bagaimana data dipakai, siapa yang bisa mengaksesnya, dan cara mengajukan permintaan data.",
      },
      { property: "og:title", content: "Kebijakan Privasi | Ebrystore" },
      {
        property: "og:description",
        content: "Penjelasan pengumpulan dan penggunaan data akun serta pesanan di Ebrystore.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Privacy,
});

const PRIVACY_TOC: DocTocItem[] = [
  { id: "data-dikumpulkan", label: "Data yang dikumpulkan" },
  { id: "penggunaan-data", label: "Penggunaan data" },
  { id: "akses-keamanan", label: "Akses & keamanan" },
  { id: "penyimpanan-hak", label: "Penyimpanan & hak data" },
];

function Privacy() {
  return (
    <DocPage
      title="Kebijakan privasi"
      intro="Halaman ini menjelaskan data yang diproses aplikasi Ebrystore saat Anda membuat akun, bertransaksi, atau berinteraksi dengan toko dan komunitas."
      toc={PRIVACY_TOC}
    >
      <DocSection id="data-dikumpulkan" heading="Data yang dikumpulkan">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Data akun: alamat email, nama tampilan, handle profil, serta nomor telepon opsional.
          </li>
          <li>
            Data pesanan: produk atau jasa yang dipesan, catatan kebutuhan, nominal transaksi, dan
            riwayat status.
          </li>
          <li>
            Data pembayaran: status pembayaran QRIS, mutasi Saldo Ebrystore, atau bukti transfer
            manual yang Anda unggah.
          </li>
          <li>
            Catatan aktivitas sistem dan audit keamanan untuk pencegahan penyalahgunaan serta
            penanganan sengketa transaksi.
          </li>
        </ul>
      </DocSection>

      <DocSection id="penggunaan-data" heading="Penggunaan data">
        <ul className="list-disc space-y-2 pl-5">
          <li>Memproses pesanan, verifikasi pembayaran, dan penerbitan akses produk digital.</li>
          <li>Menyediakan riwayat pesanan, chat toko, notifikasi, serta pustaka produk Anda.</li>
          <li>Menangani permintaan revisi, mediasi sengketa, dan peninjauan refund.</li>
        </ul>
      </DocSection>

      <DocSection id="akses-keamanan" heading="Akses dan keamanan data">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Data pesanan dibatasi dengan isolasi akun di server dan database sehingga hanya dapat
            diakses pemilik akun, seller terkait, dan staf berwenang sesuai perannya.
          </li>
          <li>
            Berkas bukti pembayaran dan aset produk digital disimpan di penyimpanan privat dengan
            tautan bertanda tangan sementara, bukan tautan publik permanen.
          </li>
        </ul>
      </DocSection>

      <DocSection id="penyimpanan-hak" heading="Penyimpanan dan permintaan data">
        <p>
          Data pesanan disimpan sebagai catatan transaksi dan perlindungan kedua belah pihak. Anda
          dapat memperbarui data profil langsung melalui{" "}
          <Link to="/dashboard/pengaturan" className="font-medium text-primary hover:underline">
            Pengaturan akun
          </Link>{" "}
          atau menghubungi tim dukungan melalui{" "}
          <Link to="/bantuan" className="font-medium text-primary hover:underline">
            Pusat bantuan
          </Link>{" "}
          untuk permintaan koreksi maupun penghapusan data sesuai ketentuan berlaku.
        </p>
      </DocSection>
    </DocPage>
  );
}
