export type ChatViewerRole = "customer" | "seller";

export interface QuickReplyTemplate {
  command: string;
  label: string;
  body: string;
}

const SELLER_REPLIES: QuickReplyTemplate[] = [
  {
    command: "/ready",
    label: "Stok tersedia",
    body: "Halo kak, produk masih ready dan siap diproses otomatis setelah pembayaran terkonfirmasi di Ebrystore.",
  },
  {
    command: "/proses",
    label: "Sedang diproses",
    body: "Pesanan kakak sedang kami proses. Mohon tunggu sebentar, hasil akan langsung masuk ke halaman Pesanan Saya.",
  },
  {
    command: "/garansi",
    label: "Info garansi & rekber",
    body: "Transaksi aman lewat sistem rekber Ebrystore. Silakan cek produk terlebih dahulu sebelum klik Konfirmasi Terima.",
  },
  {
    command: "/selesai",
    label: "Minta konfirmasi selesai",
    body: "Hasil pesanan sudah kami kirimkan. Jika sudah sesuai, mohon bantuannya klik Konfirmasi Terima ya kak. Terima kasih!",
  },
];

const BUYER_REPLIES: QuickReplyTemplate[] = [
  {
    command: "/cek",
    label: "Tanya ketersediaan",
    body: "Halo kak, apakah produk/jasa ini masih tersedia dan bisa diproses hari ini?",
  },
  {
    command: "/detail",
    label: "Tanya rincian",
    body: "Halo kak, boleh minta info detail fitur dan estimasi pengerjaannya?",
  },
];

export function matchQuickReplies(draft: string, role: ChatViewerRole): QuickReplyTemplate[] {
  const trimmed = draft.trimStart();
  if (!trimmed.startsWith("/")) return [];
  const token = trimmed.split(/\s+/, 1)[0].toLowerCase();
  const list = role === "seller" ? SELLER_REPLIES : BUYER_REPLIES;
  return list.filter((item) => item.command.startsWith(token));
}
