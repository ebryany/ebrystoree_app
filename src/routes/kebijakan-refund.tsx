import { createFileRoute, Link } from "@tanstack/react-router";

import { DocPage, DocSection, type DocTocItem } from "@/components/legal-page";

export const Route = createFileRoute("/kebijakan-refund")({
  head: () => ({
    meta: [
      { title: "Kebijakan Refund | Ebrystore" },
      {
        name: "description",
        content:
          "Ketentuan pengajuan refund Ebrystore: refund parsial, persetujuan admin, batas nilai refund, dan dampaknya pada akses produk digital.",
      },
      { property: "og:title", content: "Kebijakan Refund | Ebrystore" },
      {
        property: "og:description",
        content: "Cara mengajukan refund dan ketentuan persetujuannya di Ebrystore.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RefundPolicy,
});

const REFUND_TOC: DocTocItem[] = [
  { id: "cara-mengajukan", label: "Cara mengajukan" },
  { id: "ketentuan-utama", label: "Ketentuan utama" },
  { id: "proses-peninjauan", label: "Proses peninjauan" },
];

function RefundPolicy() {
  return (
    <DocPage
      title="Kebijakan refund"
      intro="Ketentuan berikut menjelaskan alur pengajuan, batas nominal, serta penanganan pengembalian dana untuk pesanan di Ebrystore."
      toc={REFUND_TOC}
    >
      <DocSection id="cara-mengajukan" heading="Cara mengajukan">
        <p>
          Refund diajukan langsung dari halaman detail pesanan pada{" "}
          <Link
            to="/dashboard/pesanan"
            search={{ filter: "all" }}
            className="font-medium text-primary hover:underline"
          >
            Pesanan saya
          </Link>{" "}
          dengan mencantumkan alasan yang jelas. Pengajuan akan masuk ke antrean peninjauan tim
          admin.
        </p>
      </DocSection>

      <DocSection id="ketentuan-utama" heading="Ketentuan utama">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Refund penuh maupun parsial dimungkinkan dengan nominal, alasan yang jelas, serta
            persetujuan admin.
          </li>
          <li>
            Total nilai refund atas satu pesanan tidak pernah melebihi total dana yang telah
            dibayarkan pada pesanan tersebut.
          </li>
          <li>
            Refund yang disetujui atas produk digital secara otomatis mencabut akses unduhan yang
            terkait dengan pesanan tersebut.
          </li>
          <li>
            Untuk pesanan jasa seller yang ditolak seller atau melewati tenggat tanpa hasil, dana
            escrow dikembalikan penuh ke Saldo Ebrystore pembeli.
          </li>
          <li>Setiap keputusan refund tercatat lengkap beserta alasannya pada riwayat pesanan.</li>
        </ul>
      </DocSection>

      <DocSection id="proses-peninjauan" heading="Proses peninjauan">
        <p>
          Tim admin dapat menyetujui penuh, menyetujui sebagian, atau menolak pengajuan disertai
          alasan tertulis. Status pengajuan selalu terlihat secara transparan di halaman detail
          pesanan dan diperbarui otomatis saat keputusan ditetapkan. Bila memerlukan bantuan lebih
          lanjut, silakan hubungi dukungan melalui{" "}
          <Link to="/bantuan" className="font-medium text-primary hover:underline">
            Pusat bantuan
          </Link>
          .
        </p>
      </DocSection>
    </DocPage>
  );
}
