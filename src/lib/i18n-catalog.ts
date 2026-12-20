/**
 * Katalog 48 bahasa dunia, pemetaan 160+ negara Cloudflare (CF-IPCountry),
 * parser Accept-Language, glosarium instan, serta pelindung teks sensitif/brand.
 *
 * Isomorphic: aman diimpor oleh server (SSR / API) maupun browser (React client).
 */

export type LanguageOption = {
  code: string;
  shortCode: string;
  nativeName: string;
  englishName: string;
  dir: "ltr" | "rtl";
};

export const VISITOR_LANG_COOKIE = "ebry_lang";
export const VISITOR_LANG_CACHE_PREFIX = "ebry.i18n.v1.";
export const DEFAULT_SOURCE_LANG = "id";

export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  { code: "id", shortCode: "ID", nativeName: "Bahasa Indonesia", englishName: "Indonesian", dir: "ltr" },
  { code: "en", shortCode: "EN", nativeName: "English", englishName: "English", dir: "ltr" },
  { code: "ms", shortCode: "MS", nativeName: "Bahasa Melayu", englishName: "Malay", dir: "ltr" },
  { code: "ar", shortCode: "AR", nativeName: "العربية", englishName: "Arabic", dir: "rtl" },
  { code: "ja", shortCode: "JA", nativeName: "日本語", englishName: "Japanese", dir: "ltr" },
  { code: "ko", shortCode: "KO", nativeName: "한국어", englishName: "Korean", dir: "ltr" },
  { code: "zh-CN", shortCode: "ZH", nativeName: "中文 (简体)", englishName: "Chinese (Simplified)", dir: "ltr" },
  { code: "zh-TW", shortCode: "TW", nativeName: "中文 (繁體)", englishName: "Chinese (Traditional)", dir: "ltr" },
  { code: "es", shortCode: "ES", nativeName: "Español", englishName: "Spanish", dir: "ltr" },
  { code: "fr", shortCode: "FR", nativeName: "Français", englishName: "French", dir: "ltr" },
  { code: "de", shortCode: "DE", nativeName: "Deutsch", englishName: "German", dir: "ltr" },
  { code: "pt", shortCode: "PT", nativeName: "Português", englishName: "Portuguese", dir: "ltr" },
  { code: "ru", shortCode: "RU", nativeName: "Русский", englishName: "Russian", dir: "ltr" },
  { code: "th", shortCode: "TH", nativeName: "ไทย", englishName: "Thai", dir: "ltr" },
  { code: "vi", shortCode: "VI", nativeName: "Tiếng Việt", englishName: "Vietnamese", dir: "ltr" },
  { code: "hi", shortCode: "HI", nativeName: "हिन्दी", englishName: "Hindi", dir: "ltr" },
  { code: "tl", shortCode: "TL", nativeName: "Filipino", englishName: "Filipino", dir: "ltr" },
  { code: "tr", shortCode: "TR", nativeName: "Türkçe", englishName: "Turkish", dir: "ltr" },
  { code: "it", shortCode: "IT", nativeName: "Italiano", englishName: "Italian", dir: "ltr" },
  { code: "nl", shortCode: "NL", nativeName: "Nederlands", englishName: "Dutch", dir: "ltr" },
  { code: "pl", shortCode: "PL", nativeName: "Polski", englishName: "Polish", dir: "ltr" },
  { code: "uk", shortCode: "UK", nativeName: "Українська", englishName: "Ukrainian", dir: "ltr" },
  { code: "sv", shortCode: "SV", nativeName: "Svenska", englishName: "Swedish", dir: "ltr" },
  { code: "no", shortCode: "NO", nativeName: "Norsk", englishName: "Norwegian", dir: "ltr" },
  { code: "da", shortCode: "DA", nativeName: "Dansk", englishName: "Danish", dir: "ltr" },
  { code: "fi", shortCode: "FI", nativeName: "Suomi", englishName: "Finnish", dir: "ltr" },
  { code: "cs", shortCode: "CS", nativeName: "Čeština", englishName: "Czech", dir: "ltr" },
  { code: "ro", shortCode: "RO", nativeName: "Română", englishName: "Romanian", dir: "ltr" },
  { code: "hu", shortCode: "HU", nativeName: "Magyar", englishName: "Hungarian", dir: "ltr" },
  { code: "el", shortCode: "EL", nativeName: "Ελληνικά", englishName: "Greek", dir: "ltr" },
  { code: "he", shortCode: "HE", nativeName: "עברית", englishName: "Hebrew", dir: "rtl" },
  { code: "fa", shortCode: "FA", nativeName: "فارسی", englishName: "Persian", dir: "rtl" },
  { code: "ur", shortCode: "UR", nativeName: "اردو", englishName: "Urdu", dir: "rtl" },
  { code: "bn", shortCode: "BN", nativeName: "বাংলা", englishName: "Bengali", dir: "ltr" },
  { code: "ta", shortCode: "TA", nativeName: "தமிழ்", englishName: "Tamil", dir: "ltr" },
  { code: "te", shortCode: "TE", nativeName: "తెలుగు", englishName: "Telugu", dir: "ltr" },
  { code: "mr", shortCode: "MR", nativeName: "मराठी", englishName: "Marathi", dir: "ltr" },
  { code: "my", shortCode: "MY", nativeName: "မြန်မာ", englishName: "Burmese", dir: "ltr" },
  { code: "km", shortCode: "KM", nativeName: "ខ្មែរ", englishName: "Khmer", dir: "ltr" },
  { code: "lo", shortCode: "LO", nativeName: "ລາວ", englishName: "Lao", dir: "ltr" },
  { code: "ne", shortCode: "NE", nativeName: "नेपाली", englishName: "Nepali", dir: "ltr" },
  { code: "si", shortCode: "SI", nativeName: "සිංහල", englishName: "Sinhala", dir: "ltr" },
  { code: "sw", shortCode: "SW", nativeName: "Kiswahili", englishName: "Swahili", dir: "ltr" },
  { code: "af", shortCode: "AF", nativeName: "Afrikaans", englishName: "Afrikaans", dir: "ltr" },
  { code: "ca", shortCode: "CA", nativeName: "Català", englishName: "Catalan", dir: "ltr" },
  { code: "hr", shortCode: "HR", nativeName: "Hrvatski", englishName: "Croatian", dir: "ltr" },
  { code: "sk", shortCode: "SK", nativeName: "Slovenčina", englishName: "Slovak", dir: "ltr" },
  { code: "bg", shortCode: "BG", nativeName: "Български", englishName: "Bulgarian", dir: "ltr" },
] as const;

const LANG_BY_CODE = new Map<string, LanguageOption>(
  SUPPORTED_LANGUAGES.map((l) => [l.code.toLowerCase(), l]),
);

/** Normalisasi kode BCP-47 (mis. "en-US", "zh-Hant", "id-ID", "fil") ke kode allowlist. */
export function normalizeLanguageCode(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/_/g, "-");
  if (!cleaned || cleaned.length > 24) return null;
  const lower = cleaned.toLowerCase();

  const exact = LANG_BY_CODE.get(lower);
  if (exact) return exact.code;

  if (lower.startsWith("zh-tw") || lower.startsWith("zh-hk") || lower.startsWith("zh-mo") || lower.includes("hant")) {
    return "zh-TW";
  }
  if (lower.startsWith("zh")) return "zh-CN";
  if (lower === "fil" || lower.startsWith("fil-")) return "tl";
  if (lower === "nb" || lower === "nn" || lower.startsWith("nb-") || lower.startsWith("nn-")) return "no";
  if (lower === "iw" || lower.startsWith("iw-")) return "he";
  if (lower === "in" || lower.startsWith("in-")) return "id";

  const base = lower.split("-")[0];
  const baseMatch = LANG_BY_CODE.get(base);
  return baseMatch ? baseMatch.code : null;
}

export function getLanguageOption(code: string | null | undefined): LanguageOption {
  const norm = normalizeLanguageCode(code);
  if (norm) {
    const found = LANG_BY_CODE.get(norm.toLowerCase());
    if (found) return found;
  }
  return SUPPORTED_LANGUAGES[0];
}

/**
 * Pemetaan ISO 3166-1 alpha-2 (header `CF-IPCountry` dari Cloudflare) ke bahasa utama negara.
 * Negara yang tidak tercantum atau multinasional akan memakai Accept-Language lalu fallback "en".
 */
export const COUNTRY_TO_LANG: Readonly<Record<string, string>> = {
  // Asia Tenggara
  ID: "id",
  MY: "ms",
  BN: "ms",
  SG: "en",
  TH: "th",
  VN: "vi",
  PH: "tl",
  MM: "my",
  KH: "km",
  LA: "lo",
  TL: "pt",

  // Asia Timur
  JP: "ja",
  KR: "ko",
  CN: "zh-CN",
  TW: "zh-TW",
  HK: "zh-TW",
  MO: "zh-TW",

  // Asia Selatan
  IN: "hi",
  PK: "ur",
  BD: "bn",
  NP: "ne",
  LK: "si",

  // Timur Tengah & Afrika Utara (RTL)
  SA: "ar",
  AE: "ar",
  EG: "ar",
  QA: "ar",
  KW: "ar",
  BH: "ar",
  OM: "ar",
  JO: "ar",
  LB: "ar",
  IQ: "ar",
  YE: "ar",
  SY: "ar",
  PS: "ar",
  LY: "ar",
  TN: "ar",
  DZ: "ar",
  MA: "ar",
  SD: "ar",
  MR: "ar",
  IL: "he",
  IR: "fa",
  AF: "fa",
  TR: "tr",

  // Eropa
  GB: "en",
  IE: "en",
  DE: "de",
  AT: "de",
  LI: "de",
  CH: "de",
  FR: "fr",
  MC: "fr",
  LU: "fr",
  ES: "es",
  AD: "ca",
  IT: "it",
  SM: "it",
  VA: "it",
  PT: "pt",
  NL: "nl",
  BE: "nl",
  PL: "pl",
  UA: "uk",
  RU: "ru",
  BY: "ru",
  KZ: "ru",
  SE: "sv",
  NO: "no",
  DK: "da",
  FI: "fi",
  CZ: "cs",
  SK: "sk",
  RO: "ro",
  MD: "ro",
  HU: "hu",
  GR: "el",
  CY: "el",
  HR: "hr",
  BG: "bg",

  // Amerika & Oseania
  US: "en",
  CA: "en",
  AU: "en",
  NZ: "en",
  JM: "en",
  TT: "en",
  BB: "en",
  BS: "en",
  BR: "pt",
  MX: "es",
  AR: "es",
  CO: "es",
  CL: "es",
  PE: "es",
  VE: "es",
  EC: "es",
  UY: "es",
  PY: "es",
  BO: "es",
  CR: "es",
  PA: "es",
  GT: "es",
  HN: "es",
  SV: "es",
  NI: "es",
  DO: "es",
  CU: "es",
  PR: "es",

  // Afrika
  KE: "sw",
  TZ: "sw",
  UG: "sw",
  ZA: "en",
  NG: "en",
  GH: "en",
  AO: "pt",
  MZ: "pt",
  CV: "pt",
  SN: "fr",
  CI: "fr",
  CM: "fr",
  CD: "fr",
  CG: "fr",
  MG: "fr",
  ML: "fr",
  BF: "fr",
  NE: "fr",
  SR: "nl",
};

/** Negara multinasional di mana preferensi Accept-Language browser lebih presisi daripada 1 bahasa tetap. */
const MULTILINGUAL_COUNTRIES = new Set(["SG", "CH", "BE", "CA", "IN", "PH", "ZA"]);

export function parseAcceptLanguage(header: string | null | undefined): string | null {
  if (!header || typeof header !== "string") return null;
  const parts = header
    .split(",")
    .map((raw) => {
      const [tag, ...params] = raw.trim().split(";");
      let q = 1;
      for (const p of params) {
        const m = p.trim().match(/^q=([0-9.]+)$/i);
        if (m) q = Number.parseFloat(m[1]);
      }
      return { tag: tag?.trim() ?? "", q: Number.isFinite(q) ? q : 0 };
    })
    .filter((item) => item.tag && item.q > 0)
    .sort((a, b) => b.q - a.q);

  for (const item of parts) {
    const matched = normalizeLanguageCode(item.tag);
    if (matched) return matched;
  }
  return null;
}

export function normalizeCountryCode(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const upper = raw.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return null;
  if (upper === "XX" || upper === "T1") return null;
  return upper;
}

export type VisitorLocaleResolution = {
  lang: string;
  dir: "ltr" | "rtl";
  source: "manual" | "geo" | "browser" | "default";
  country: string | null;
  autoLang: string;
};

/**
 * Resolusi bahasa pengunjung dengan urutan prioritas:
 * 1. Cookie pilihan manual pengunjung (`ebry_lang` != "auto")
 * 2. Lokasi negara Cloudflare (`CF-IPCountry`) -> peta bahasa negara
 * 3. Header `Accept-Language` browser
 * 4. Default `"id"`
 */
export function resolveVisitorLocale(params: {
  cookieLang?: string | null;
  cfCountry?: string | null;
  acceptLanguage?: string | null;
}): VisitorLocaleResolution {
  const country = normalizeCountryCode(params.cfCountry);
  const browserLang = parseAcceptLanguage(params.acceptLanguage);

  let autoLang = DEFAULT_SOURCE_LANG;
  let autoSource: "geo" | "browser" | "default" = "default";

  if (country) {
    if (MULTILINGUAL_COUNTRIES.has(country) && browserLang) {
      autoLang = browserLang;
      autoSource = "geo";
    } else if (COUNTRY_TO_LANG[country]) {
      autoLang = COUNTRY_TO_LANG[country];
      autoSource = "geo";
    } else if (browserLang) {
      autoLang = browserLang;
      autoSource = "browser";
    } else {
      autoLang = "en";
      autoSource = "geo";
    }
  } else if (browserLang) {
    autoLang = browserLang;
    autoSource = "browser";
  }

  const rawCookie = (params.cookieLang ?? "").trim();
  if (rawCookie && rawCookie.toLowerCase() !== "auto") {
    const manual = normalizeLanguageCode(rawCookie);
    if (manual) {
      const opt = getLanguageOption(manual);
      return {
        lang: opt.code,
        dir: opt.dir,
        source: "manual",
        country,
        autoLang,
      };
    }
  }

  const opt = getLanguageOption(autoLang);
  return {
    lang: opt.code,
    dir: opt.dir,
    source: autoSource,
    country,
    autoLang: opt.code,
  };
}

/** Nama brand, metode pembayaran, kode teknis, dan pola yang TIDAK boleh diterjemahkan. */
const EXACT_PROTECTED_TERMS = new Set([
  "ebrystore",
  "teras",
  "terasppob",
  "qris",
  "escrow",
  "shopeepay",
  "digitalpedia",
  "sennpayy",
  "sumopod",
  "digiflazz",
  "gopay",
  "dana",
  "ovo",
  "linkaja",
  "seabank",
  "bca",
  "bri",
  "bni",
  "mandiri",
  "bsi",
  "whatsapp",
  "telegram",
  "instagram",
  "tiktok",
  "youtube",
  "google",
  "ctrl k",
  "ctrl+k",
  "febryanus tambing",
  "ebrystore.com",
  "www.ebrystore.com",
  "app.ebrystore.my.id",
  "ebrystore.my.id",
  "sandbox",
  "pro",
  "umi",
  "pln",
  "pdf",
  "png",
  "jpg",
  "webp",
  "apk",
  "wib",
  "wita",
  "wit",
]);

const NON_TRANSLATABLE_PATTERNS: readonly RegExp[] = [
  /^[\d\s.,:/+\-–—%()|#•·→←↑↓✓×!?*&]+$/,
  /^(?:Rp\.?|IDR|USD|\$|€|£|¥)\s*[\d.,]+(?:\s*(?:rb|jt|k|m|b))?$/i,
  /^(?:ORD|PAY|INV|TOPUP|REF|WD|PO|TRX|TKT)-[A-Z0-9_-]{3,}$/i,
  /^\d{4}(?:\s+\d{4}){4}$/, // 20-digit token PLN
  /^https?:\/\/\S+$/i,
  /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i,
  /^@[a-z0-9_.-]{2,}$/i,
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  /^\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:WIB|WITA|WIT|AM|PM))?$/i,
];

/** Mengembalikan true jika teks adalah angka, nominal Rupiah, kode, brand, email, atau URL. */
export function shouldSkipTranslationText(raw: string): boolean {
  const s = raw.trim();
  if (s.length < 2 || s.length > 400) return true;
  if (!/\p{L}/u.test(s)) return true;
  if (EXACT_PROTECTED_TERMS.has(s.toLowerCase())) return true;
  for (const re of NON_TRANSLATABLE_PATTERNS) {
    if (re.test(s)) return true;
  }
  return false;
}

/**
 * Glosarium instan (0 ms, $0 AI) untuk teks navigasi, tombol, dan status paling sering muncul
 * agar header & CTA utama langsung berganti bahasa tanpa menunggu respons server.
 */
export const INSTANT_CORE_GLOSSARY: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  en: {
    "Beranda": "Home",
    "Produk": "Products",
    "Jasa": "Services",
    "Artikel": "Articles",
    "Bantuan": "Help",
    "Lainnya": "More",
    "Cari...": "Search...",
    "Cari": "Search",
    "Masuk": "Sign in",
    "Daftar": "Sign up",
    "Daftar akun": "Create account",
    "Keluar": "Sign out",
    "Akun saya": "My account",
    "Profil saya": "My profile",
    "Pesanan saya": "My orders",
    "Produk dibeli": "Purchased products",
    "Tugas saya": "My tasks",
    "Keranjang": "Cart",
    "Notifikasi": "Notifications",
    "Pesan": "Messages",
    "Pengaturan": "Settings",
    "Buka Toko": "Open Store",
    "Buka Toko Gratis": "Open Free Store",
    "Beli Sekarang": "Buy Now",
    "Beli Cepat": "Quick Buy",
    "Tambah keranjang": "Add to cart",
    "Lihat detail": "View details",
    "Lihat semua": "View all",
    "Semua": "All",
    "Terbaru": "Latest",
    "Populer": "Popular",
    "Produk Digital": "Digital Products",
    "Layanan Jasa": "Services",
    "Pintasan cepat": "Quick shortcuts",
    "Simpan": "Save",
    "Batal": "Cancel",
    "Tutup": "Close",
    "Lanjut": "Continue",
    "Kembali": "Back",
    "Unduh": "Download",
    "Salin": "Copy",
    "Disalin": "Copied",
    "Saya sudah bayar": "I have paid",
    "Isi Saldo": "Top Up",
    "Saldo Ebrystore": "Ebrystore Balance",
    "Mode Gelap": "Dark Mode",
    "Mode Terang": "Light Mode",
    "Bahasa": "Language",
  },
  ms: {
    "Beranda": "Utama",
    "Produk": "Produk",
    "Jasa": "Perkhidmatan",
    "Artikel": "Artikel",
    "Bantuan": "Bantuan",
    "Lainnya": "Lain-lain",
    "Cari...": "Cari...",
    "Masuk": "Log masuk",
    "Daftar": "Daftar",
    "Keluar": "Log keluar",
    "Akun saya": "Akaun saya",
    "Profil saya": "Profil saya",
    "Pesanan saya": "Pesanan saya",
    "Keranjang": "Troli",
    "Notifikasi": "Notifikasi",
    "Pesan": "Mesej",
    "Pengaturan": "Tetapan",
    "Buka Toko Gratis": "Buka Kedai Percuma",
    "Beli Sekarang": "Beli Sekarang",
    "Lihat semua": "Lihat semua",
    "Simpan": "Simpan",
    "Batal": "Batal",
    "Tutup": "Tutup",
    "Unduh": "Muat turun",
    "Isi Saldo": "Tambah Nilai",
  },
  ar: {
    "Beranda": "الرئيسية",
    "Produk": "المنتجات",
    "Jasa": "الخدمات",
    "Artikel": "المقالات",
    "Bantuan": "المساعدة",
    "Lainnya": "المزيد",
    "Cari...": "بحث...",
    "Masuk": "تسجيل الدخول",
    "Daftar": "إنشاء حساب",
    "Keluar": "تسجيل الخروج",
    "Akun saya": "حسابي",
    "Pesanan saya": "طلباتي",
    "Keranjang": "السلة",
    "Notifikasi": "الإشعارات",
    "Pesan": "الرسائل",
    "Pengaturan": "الإعدادات",
    "Beli Sekarang": "اشترِ الآن",
    "Simpan": "حفظ",
    "Batal": "إلغاء",
    "Tutup": "إغلاق",
  },
  ja: {
    "Beranda": "ホーム",
    "Produk": "商品",
    "Jasa": "サービス",
    "Artikel": "記事",
    "Bantuan": "ヘルプ",
    "Lainnya": "その他",
    "Cari...": "検索...",
    "Masuk": "ログイン",
    "Daftar": "新規登録",
    "Keluar": "ログアウト",
    "Akun saya": "マイアカウント",
    "Pesanan saya": "注文履歴",
    "Keranjang": "カート",
    "Notifikasi": "通知",
    "Pesan": "メッセージ",
    "Pengaturan": "設定",
    "Beli Sekarang": "今すぐ購入",
    "Simpan": "保存",
    "Batal": "キャンセル",
    "Tutup": "閉じる",
  },
  ko: {
    "Beranda": "홈",
    "Produk": "상품",
    "Jasa": "서비스",
    "Artikel": "아티클",
    "Bantuan": "도움말",
    "Lainnya": "더보기",
    "Cari...": "검색...",
    "Masuk": "로그인",
    "Daftar": "회원가입",
    "Keluar": "로그아웃",
    "Akun saya": "내 계정",
    "Pesanan saya": "내 주문",
    "Keranjang": "장바구니",
    "Notifikasi": "알림",
    "Pesan": "메시지",
    "Pengaturan": "설정",
    "Beli Sekarang": "지금 구매",
    "Simpan": "저장",
    "Batal": "취소",
    "Tutup": "닫기",
  },
  "zh-CN": {
    "Beranda": "首页",
    "Produk": "数字产品",
    "Jasa": "服务",
    "Artikel": "文章",
    "Bantuan": "帮助",
    "Lainnya": "更多",
    "Cari...": "搜索...",
    "Masuk": "登录",
    "Daftar": "注册",
    "Keluar": "退出登录",
    "Akun saya": "我的账户",
    "Pesanan saya": "我的订单",
    "Keranjang": "购物车",
    "Notifikasi": "通知",
    "Pesan": "消息",
    "Pengaturan": "设置",
    "Beli Sekarang": "立即购买",
    "Simpan": "保存",
    "Batal": "取消",
    "Tutup": "关闭",
  },
  es: {
    "Beranda": "Inicio",
    "Produk": "Productos",
    "Jasa": "Servicios",
    "Artikel": "Artículos",
    "Bantuan": "Ayuda",
    "Lainnya": "Más",
    "Cari...": "Buscar...",
    "Masuk": "Iniciar sesión",
    "Daftar": "Registrarse",
    "Keluar": "Cerrar sesión",
    "Akun saya": "Mi cuenta",
    "Pesanan saya": "Mis pedidos",
    "Keranjang": "Carrito",
    "Notifikasi": "Notificaciones",
    "Pesan": "Mensajes",
    "Pengaturan": "Configuración",
    "Beli Sekarang": "Comprar ahora",
    "Simpan": "Guardar",
    "Batal": "Cancelar",
    "Tutup": "Cerrar",
  },
  fr: {
    "Beranda": "Accueil",
    "Produk": "Produits",
    "Jasa": "Services",
    "Artikel": "Articles",
    "Bantuan": "Aide",
    "Lainnya": "Plus",
    "Cari...": "Rechercher...",
    "Masuk": "Se connecter",
    "Daftar": "S'inscrire",
    "Keluar": "Se déconnecter",
    "Akun saya": "Mon compte",
    "Pesanan saya": "Mes commandes",
    "Keranjang": "Panier",
    "Notifikasi": "Notifications",
    "Pesan": "Messages",
    "Pengaturan": "Paramètres",
    "Beli Sekarang": "Acheter maintenant",
    "Simpan": "Enregistrer",
    "Batal": "Annuler",
    "Tutup": "Fermer",
  },
  de: {
    "Beranda": "Startseite",
    "Produk": "Produkte",
    "Jasa": "Dienste",
    "Artikel": "Artikel",
    "Bantuan": "Hilfe",
    "Lainnya": "Mehr",
    "Cari...": "Suchen...",
    "Masuk": "Anmelden",
    "Daftar": "Registrieren",
    "Keluar": "Abmelden",
    "Akun saya": "Mein Konto",
    "Pesanan saya": "Meine Bestellungen",
    "Keranjang": "Warenkorb",
    "Notifikasi": "Benachrichtigungen",
    "Pesan": "Nachrichten",
    "Pengaturan": "Einstellungen",
    "Beli Sekarang": "Jetzt kaufen",
    "Simpan": "Speichern",
    "Batal": "Abbrechen",
    "Tutup": "Schließen",
  },
};
