/**
 * Definisi navigasi dan formatter untuk Portal Control Plane AI (`aisystem.ebrystore.my.id/as/ai`).
 */
export type AiNavItem = {
  to:
    | "/as/ai"
    | "/as/ai/chat"
    | "/as/ai/mobile"
    | "/as/ai/agents"
    | "/as/ai/knowledge"
    | "/as/ai/approvals"
    | "/as/ai/guardrails"
    | "/as/ai/budget";
  label: string;
  shortLabel: string;
  description: string;
  group: "Operasional" | "Konfigurasi & Keamanan";
  exact?: boolean;
};

export const AI_PORTAL_NAV_ITEMS: AiNavItem[] = [
  {
    to: "/as/ai",
    label: "Command Center",
    shortLabel: "Ringkasan",
    description: "Status 9Router, kill-switch darurat, pemakaian budget, dan sandbox analis.",
    group: "Operasional",
    exact: true,
  },
  {
    to: "/as/ai/chat",
    label: "AI Chat",
    shortLabel: "Chat",
    description: "Ruang percakapan multi-turn bergaya ChatGPT/Gemini dengan histori dan RAG.",
    group: "Operasional",
  },
  {
    to: "/as/ai/agents",
    label: "AI Agent Studio",
    shortLabel: "Agen",
    description: "Dashboard manajemen 5 agen AI, prompt terversi, tool allowlist, dan uji coba.",
    group: "Operasional",
  },
  {
    to: "/as/ai/mobile",
    label: "Propagasi Aplikasi",
    shortLabel: "Teras App",
    description: "Kendali Path A (v1.4.2 instan), flag Path B (v1.5+), dan banner rilis APK.",
    group: "Operasional",
  },
  {
    to: "/as/ai/approvals",
    label: "Antrian Persetujuan",
    shortLabel: "Approvals",
    description: "Tinjauan manusia (dual-control) untuk proposal draf dan eskalasi anomali.",
    group: "Operasional",
  },
  {
    to: "/as/ai/knowledge",
    label: "Basis Pengetahuan RAG",
    shortLabel: "RAG",
    description: "Sinkronisasi korpus publik aman dan uji pencarian hybrid FTS+trigram.",
    group: "Konfigurasi & Keamanan",
  },
  {
    to: "/as/ai/guardrails",
    label: "Guardrails & Jejak Audit",
    shortLabel: "Guardrails",
    description: "Aturan anti-injeksi, DLP output, dan log eksekusi tool teraudit.",
    group: "Konfigurasi & Keamanan",
  },
  {
    to: "/as/ai/budget",
    label: "9Router & Plafon Biaya",
    shortLabel: "Budget",
    description: "Koneksi terenkripsi AES-256-GCM, model fallback, serta kuota harian/bulanan.",
    group: "Konfigurasi & Keamanan",
  },
];

export type AiAgentProfileMeta = {
  key: string;
  displayName: string;
  shortRole: string;
  summary: string;
  audience: string;
  chatSupported: boolean;
  starterPrompts: Array<{ title: string; prompt: string }>;
};

export const AI_AGENT_CATALOG: Record<string, AiAgentProfileMeta> = {
  admin_analyst: {
    key: "admin_analyst",
    displayName: "Admin Analyst",
    shortRole: "Analis Sistem Internal",
    summary: "Merangkum kesehatan operasional, anomali moderasi, dan menyusun usulan tugas berbasis bukti.",
    audience: "Admin & Super Admin (Portal Staf)",
    chatSupported: true,
    starterPrompts: [
      {
        title: "Audit alur rekber & escrow",
        prompt: "Jelaskan alur rekber dan escrow Ebrystore dari checkout sampai dana dilepas ke seller, beserta titik risiko yang perlu diawasi admin.",
      },
      {
        title: "Checklist moderasi produk digital",
        prompt: "Susun checklist ringkas bagi tim admin saat meninjau produk digital dan jasa baru agar bebas penipuan serta transaksi luar platform.",
      },
      {
        title: "Draf SOP penanganan komplain",
        prompt: "Buatkan draf SOP respons cepat untuk menangani komplain pesanan produk digital yang kodenya belum terkirim dalam 10 menit.",
      },
      {
        title: "Evaluasi aturan guardrail AI",
        prompt: "Berikan rekomendasi skenario uji keamanan prompt injection dan kebocoran data (DLP) yang wajib dicek berkala pada 5 agen AI Ebrystore.",
      },
    ],
  },
  operator_helper: {
    key: "operator_helper",
    displayName: "Operator Helper",
    shortRole: "Asisten Operasional & SLA",
    summary: "Membantu operator dan tim support merangkum antrian tiket, SLA layanan, dan draf balasan.",
    audience: "Operator, Support, Admin (Portal Staf)",
    chatSupported: true,
    starterPrompts: [
      {
        title: "Template balasan tiket keterlambatan",
        prompt: "Buatkan 3 template balasan sopan dan jelas untuk pembeli yang menanyakan status pesanan jasa yang sedang dikerjakan.",
      },
      {
        title: "Panduan eskalasi refund ke finance",
        prompt: "Apa saja bukti minimal yang perlu dirangkum operator sebelum mengeskalasi kasus sengketa pesanan ke tim finance?",
      },
      {
        title: "Ringkasan FAQ pembayaran QRIS",
        prompt: "Rangkum langkah verifikasi mandiri saat pembeli melapor sudah transfer QRIS tetapi status pesanan masih menunggu pembayaran.",
      },
      {
        title: "Checklist serah terima shift",
        prompt: "Buat format laporan serah terima shift operator yang ringkas untuk memantau tiket terbuka dan pesanan mendekati batas SLA.",
      },
    ],
  },
  seller_copilot: {
    key: "seller_copilot",
    displayName: "Seller Copilot",
    shortRole: "Kopilot Toko & Katalog",
    summary: "Merapikan deskripsi produk digital, menyusun kesepakatan jasa, dan draf balasan chat pembeli.",
    audience: "Seller dengan Toko Aktif (Web + Mobile)",
    chatSupported: true,
    starterPrompts: [
      {
        title: "Optimasi deskripsi produk digital",
        prompt: "Bantu susun struktur deskripsi produk digital yang jelas, jujur, dan mengurangi pertanyaan berulang dari pembeli.",
      },
      {
        title: "Draf kesepakatan jasa marketplace",
        prompt: "Buatkan contoh ruang lingkup, deliverable, dan batas revisi untuk jasa desain presentasi agar terhindar dari sengketa.",
      },
      {
        title: "Balasan chat negosiasi sopan",
        prompt: "Susun contoh balasan chat seller yang profesional saat pembeli menawar harga sekaligus mengajak transfer langsung di luar rekber.",
      },
      {
        title: "Catatan penggunaan produk",
        prompt: "Buat template bagian catatan penggunaan (usage notes) yang mudah dipahami pembeli setelah menerima produk digital.",
      },
    ],
  },
  buyer_assistant: {
    key: "buyer_assistant",
    displayName: "Buyer Assistant",
    shortRole: "Asisten Pembeli & Katalog",
    summary: "Membantu pembeli membandingkan produk digital, memahami rekber, dan mengecek panduan bantuan.",
    audience: "Pembeli Terdaftar (Web + Teras Sosial)",
    chatSupported: true,
    starterPrompts: [
      {
        title: "Cara kerja rekber Ebrystore",
        prompt: "Bagaimana cara kerja perlindungan dana rekber di Ebrystore saat saya membeli produk digital atau jasa?",
      },
      {
        title: "Bandingkan produk & jasa",
        prompt: "Apa yang perlu saya perhatikan sebelum memilih jasa atau produk digital di katalog Ebrystore?",
      },
      {
        title: "Langkah konfirmasi pesanan",
        prompt: "Jelaskan langkah mengonfirmasi pesanan setelah produk digital diterima dengan baik.",
      },
      {
        title: "Keamanan transaksi chat toko",
        prompt: "Mengapa saya tidak disarankan mentransfer dana ke rekening pribadi penjual di luar aplikasi?",
      },
    ],
  },
  guest_catalog: {
    key: "guest_catalog",
    displayName: "Guest Catalog",
    shortRole: "Pemandu Katalog Publik",
    summary: "Asisten ringan untuk pengunjung tanpa login guna menelusuri katalog publik dan pusat bantuan.",
    audience: "Pengunjung Publik (Web Storefront saja)",
    chatSupported: false,
    starterPrompts: [
      {
        title: "Eksplorasi kategori layanan",
        prompt: "Layanan dan produk digital apa saja yang tersedia di Ebrystore untuk kebutuhan mahasiswa dan kreator?",
      },
      {
        title: "Cara mulai belanja aman",
        prompt: "Bagaimana cara mendaftar dan bertransaksi pertama kali di Ebrystore?",
      },
    ],
  },
};

export const AI_TOOL_CATALOG: Record<
  string,
  { label: string; scope: "Read-Only" | "RAG Search" | "Proposal Only"; description: string }
> = {
  search_public_catalog: {
    label: "Pencarian Katalog Publik",
    scope: "Read-Only",
    description: "Mencari produk digital & jasa berstatus published/approved tanpa eksposur stok rahasia.",
  },
  search_public_knowledge: {
    label: "RAG Basis Pengetahuan Publik",
    scope: "RAG Search",
    description: "Mengambil potongan artikel, FAQ bantuan, dan deskripsi katalog via FTS + trigram.",
  },
  search_store_knowledge: {
    label: "RAG Pengetahuan Toko Sendiri",
    scope: "RAG Search",
    description: "Membaca FAQ dan katalog terbatas pada owner_store_id milik seller terautentikasi.",
  },
  search_admin_knowledge: {
    label: "RAG Kebijakan Internal Admin",
    scope: "RAG Search",
    description: "Mengakses dokumen kebijakan operasional internal dengan scope admin_internal.",
  },
  get_own_order_summary: {
    label: "Ringkasan Pesanan Pribadi",
    scope: "Read-Only",
    description: "Membaca status pesanan milik user_id sendiri tanpa kode lisensi atau data pihak lain.",
  },
  suggest_chat_reply: {
    label: "Saran Balasan Chat",
    scope: "Proposal Only",
    description: "Menyusun opsi balasan chat pembeli/seller yang tetap harus dikirim manual oleh pengguna.",
  },
  get_own_store_metrics: {
    label: "Metrik Performa Toko Sendiri",
    scope: "Read-Only",
    description: "Menampilkan ringkasan pesanan & ulasan toko sendiri tanpa mutasi saldo/penarikan.",
  },
  propose_product_copy: {
    label: "Proposal Salinan Produk",
    scope: "Proposal Only",
    description: "Membuat draf judul/deskripsi produk ke ai_action_proposals untuk ditinjau terlebih dahulu.",
  },
  propose_inquiry_reply: {
    label: "Proposal Balasan Chat Toko",
    scope: "Proposal Only",
    description: "Menyiapkan draf balasan pesan pembeli tanpa mengirim pesan otomatis.",
  },
  get_assigned_ops_queue: {
    label: "Ringkasan Antrian Operasional",
    scope: "Read-Only",
    description: "Membaca daftar tiket dan SLA operasional untuk membantu prioritas operator.",
  },
  propose_admin_task: {
    label: "Proposal Tugas Internal",
    scope: "Proposal Only",
    description: "Mengusulkan tugas operasional baru yang mewajibkan review manusia sebelum dieksekusi.",
  },
  get_platform_health_summary: {
    label: "Ringkasan Kesehatan Platform",
    scope: "Read-Only",
    description: "Membaca agregat operasional non-finansial, antrian moderasi, dan status layanan.",
  },
  flag_order_anomaly_for_finance: {
    label: "Tandai Anomali untuk Finance",
    scope: "Proposal Only",
    description: "Membuat eskalasi dual-control ke tim finance tanpa pernah mengubah saldo/refund.",
  },
  flag_content_for_human_review: {
    label: "Tandai Konten untuk Moderasi",
    scope: "Proposal Only",
    description: "Mengirim sinyal konten mencurigakan ke antrian moderasi manusia.",
  },
};

export function getAgentMeta(agentKey: string): AiAgentProfileMeta {
  return (
    AI_AGENT_CATALOG[agentKey] ?? {
      key: agentKey,
      displayName: agentKey,
      shortRole: "Agen AI Ebrystore",
      summary: "Persona agen terkonfigurasi pada registri ai_private.agent_policies.",
      audience: "Terbatas sesuai kebijakan",
      chatSupported: agentKey !== "guest_catalog",
      starterPrompts: [],
    }
  );
}

export const IDR_PER_USD_ESTIMATE = 16_000;

export function formatMicroUsdToUsd(microUsd: number): string {
  const usd = Math.max(0, Number(microUsd || 0)) / 1_000_000;
  return `$${usd.toFixed(usd >= 1 ? 2 : 4)}`;
}

export function formatMicroUsdToIdr(microUsd: number): string {
  const idr = Math.round((Math.max(0, Number(microUsd || 0)) / 1_000_000) * IDR_PER_USD_ESTIMATE);
  return `Rp${idr.toLocaleString("id-ID")}`;
}

export function formatCompactTokens(tokens: number): string {
  const n = Math.max(0, Math.round(Number(tokens || 0)));
  return n.toLocaleString("id-ID");
}
