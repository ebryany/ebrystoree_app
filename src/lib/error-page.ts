export type ErrorPageOptions = {
  status?: 401 | 403 | 404 | 429 | 500;
  title?: string;
  description?: string;
  requestId?: string;
};

export const SECURITY_DETERRENT_404_TITLE = "Halaman tidak ditemukan.";
export const SECURITY_DETERRENT_404_DESCRIPTION =
  "Maaf ya, jangan di-hack website saya, soalnya ini usaha buat makan sehari-hari. Halaman yang Anda tuju tidak tersedia; silakan kembali ke beranda.";

/** Jalur internal khusus SSR untuk merender halaman 404 anti-hack dengan shell React penuh. */
export const SECURITY_DETERRENT_SSR_PATH = "/_security-not-found";

const SECURITY_DETERRENT_EXACT_PATHS = new Set([
  SECURITY_DETERRENT_SSR_PATH,
  "/.env",
  "/.env.local",
  "/.env.production",
  "/.env.bak",
  "/.env.example",
  "/wp-login.php",
  "/wp-config.php",
  "/xmlrpc.php",
  "/phpmyadmin",
  "/pma",
  "/adminer.php",
  "/.git/config",
  "/.git/head",
  "/config.php",
  "/shell.php",
  "/eval-stdin.php",
  "/backup.sql",
  "/db.sql",
  "/mcp",
  "/.mcp",
  "/api/public/jobs",
]);

const SECURITY_DETERRENT_PREFIXES = [
  "/.env.",
  "/phpmyadmin/",
  "/pma/",
  "/.git/",
  "/_serverfn",
  "/.mcp/",
  "/api/public/jobs/",
  "/api/public/payments/webhook",
];

/**
 * Mengidentifikasi jalur pemindaian honeypot maupun endpoint internal non-UI
 * agar browser mendapat halaman 404 Ebrystore dengan pesan anti-hack ramah,
 * sementara salah ketik URL biasa tetap menerima pesan 404 netral.
 */
export function isSecurityDeterrentPath(pathname: string): boolean {
  const normalized = pathname.trim().toLowerCase().replace(/\/+$/, "") || "/";
  if (SECURITY_DETERRENT_EXACT_PATHS.has(normalized)) return true;
  return SECURITY_DETERRENT_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

const DEFAULTS: Record<401 | 403 | 404 | 429 | 500, { title: string; description: string }> = {
  401: {
    title: "Sesi diperlukan untuk melanjutkan.",
    description:
      "Silakan masuk terlebih dahulu ke akun Ebrystore Anda untuk mengakses halaman ini.",
  },
  403: {
    title: "Halaman tidak ditemukan.",
    description: "Halaman yang Anda cari tidak tersedia atau tautan yang Anda masukkan keliru.",
  },
  404: {
    title: "Halaman tidak ditemukan.",
    description: "Halaman yang Anda cari tidak tersedia atau tautan yang Anda masukkan keliru.",
  },
  429: {
    title: "Terlalu banyak permintaan.",
    description: "Silakan tunggu beberapa saat sebelum mencoba mengakses layanan kembali.",
  },
  500: {
    title: "Halaman belum dapat dimuat.",
    description: "Muat ulang halaman untuk mencoba lagi, atau kembali ke beranda.",
  },
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderErrorPage(options: ErrorPageOptions = {}): string {
  const status = options.status ?? 500;
  const fallback = DEFAULTS[status];
  const displayStatus = status === 403 ? 404 : status;
  const visualHeading = escapeHtml(options.title ?? fallback.title);
  const visualDescription = escapeHtml(options.description ?? fallback.description);
  const requestId = options.requestId ? escapeHtml(options.requestId) : null;
  const timestamp = escapeHtml(new Date().toISOString());

  const extraAction =
    status === 401
      ? `<a class="back-link" href="/auth">Masuk ke akun <span aria-hidden="true">&#8250;</span></a>`
      : status === 500 || status === 429
        ? `<button type="button" class="action-btn" onclick="location.reload()">Muat ulang halaman</button>`
        : "";

  const year = new Date().getFullYear();

  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <title>${visualHeading} | Ebrystore</title>
    <meta name="robots" content="noindex" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="light dark" />
    <style>
      :root {
        --bg-light: #f6f7f8;
        --bg-dark: #0f1419;
        --card-light: #ffffff;
        --card-dark: #141b22;
        --ink-light: #161e2e;
        --ink-dark: #f1f5f9;
        --muted-light: #525d68;
        --muted-dark: #94a3b8;
        --border-light: #e2e8f0;
        --border-dark: #26313f;
        --primary-light: #0f8f86;
        --primary-dark: #2dd4bf;
        --primary-ink-light: #ffffff;
        --primary-ink-dark: #042f2e;
        --link-light: #2563eb;
        --link-dark: #60a5fa;
        --bg: var(--bg-light);
        --card: var(--card-light);
        --ink: var(--ink-light);
        --muted: var(--muted-light);
        --border: var(--border-light);
        --primary: var(--primary-light);
        --primary-ink: var(--primary-ink-light);
        --link: var(--link-light);
        color-scheme: light dark;
      }
      @media (prefers-color-scheme: dark) {
        :root {
          --bg: var(--bg-dark);
          --card: var(--card-dark);
          --ink: var(--ink-dark);
          --muted: var(--muted-dark);
          --border: var(--border-dark);
          --primary: var(--primary-dark);
          --primary-ink: var(--primary-ink-dark);
          --link: var(--link-dark);
        }
      }
      @supports (color: light-dark(white, black)) {
        :root {
          --bg: light-dark(var(--bg-light), var(--bg-dark));
          --card: light-dark(var(--card-light), var(--card-dark));
          --ink: light-dark(var(--ink-light), var(--ink-dark));
          --muted: light-dark(var(--muted-light), var(--muted-dark));
          --border: light-dark(var(--border-light), var(--border-dark));
          --primary: light-dark(var(--primary-light), var(--primary-dark));
          --primary-ink: light-dark(var(--primary-ink-light), var(--primary-ink-dark));
          --link: light-dark(var(--link-light), var(--link-dark));
        }
      }
      * { box-sizing: border-box; }
      body { font: 16px/1.55 "Manrope", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: var(--bg); color: var(--ink); display: flex; flex-direction: column; min-height: 100dvh; margin: 0; }
      .visually-hidden:where(:not(:focus-within, :active)) { position: absolute !important; clip-path: inset(50%) !important; overflow: hidden !important; width: 1px !important; height: 1px !important; margin: -1px !important; padding: 0 !important; border: 0 !important; white-space: nowrap !important; }
      .skip-link:focus { position: fixed; left: 1rem; top: 1rem; z-index: 60; padding: 0.5rem 1rem; border-radius: 0.5rem; background: var(--primary); color: var(--primary-ink); font-size: 0.875rem; font-weight: 600; text-decoration: none; }
      .nav { position: sticky; top: 0; z-index: 40; background: var(--card); border-bottom: 1px solid var(--border); }
      .nav-inner { max-width: 80rem; margin: 0 auto; padding: 0 1.25rem; min-height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
      .brand { display: inline-flex; align-items: center; gap: 0.625rem; min-height: 44px; font-size: 1.0625rem; font-weight: 800; color: var(--ink); text-decoration: none; letter-spacing: -0.025em; }
      .brand-mark { display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 0.5rem; background: var(--primary); color: var(--primary-ink); flex-shrink: 0; }
      .nav-links { display: flex; align-items: center; gap: 0.25rem; flex-wrap: wrap; font-size: 0.875rem; font-weight: 500; }
      .nav-links a { display: inline-flex; align-items: center; min-height: 44px; padding: 0.375rem 0.75rem; border-radius: 0.5rem; color: var(--muted); text-decoration: none; }
      .nav-links a:hover { color: var(--ink); }
      .nav-cta { display: flex; align-items: center; gap: 0.5rem; }
      .btn-ghost, .btn-primary { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0 0.9rem; border-radius: 0.625rem; font-size: 0.875rem; font-weight: 600; text-decoration: none; }
      .btn-ghost { color: var(--ink); }
      .btn-ghost:hover { text-decoration: underline; }
      .btn-primary { background: var(--primary); color: var(--primary-ink); }
      .btn-primary:hover { opacity: 0.92; }
      main { flex: 1; display: grid; place-items: center; padding: 3.5rem 1.5rem; }
      .wrap { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2.5rem; max-width: 48rem; width: 100%; }
      @media (min-width: 768px) { .wrap { flex-direction: row; gap: 4rem; } }
      @media (max-width: 767px) { .nav-links { display: none; } }
      .art { width: min(17.5rem, 72vw); height: auto; flex-shrink: 0; color: var(--ink); }
      .copy { max-width: 24rem; text-align: left; }
      h1 { margin: 0; font-size: clamp(3rem, 6vw, 4rem); font-weight: 800; letter-spacing: -0.03em; line-height: 1; color: var(--ink); }
      h2 { margin: 0.75rem 0 0; font-size: 1.375rem; font-weight: 700; line-height: 1.3; color: var(--ink); }
      p { margin: 0.625rem 0 0; font-size: 0.96875rem; line-height: 1.55; color: var(--muted); }
      .actions { margin-top: 1.25rem; display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1.25rem; }
      .back-link, .action-btn { display: inline-flex; align-items: center; gap: 0.25rem; min-height: 44px; padding: 0.375rem 0; font: inherit; font-size: 0.9375rem; font-weight: 600; color: var(--link); text-decoration: none; background: transparent; border: 0; cursor: pointer; }
      .back-link:hover, .action-btn:hover { text-decoration: underline; }
      :where(a:any-link, button):focus-visible { outline: 2px solid var(--link); outline-offset: 3px; border-radius: 0.375rem; }
      .ref { margin-top: 1rem; font-size: 0.75rem; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .foot { background: var(--card); border-top: 1px solid var(--border); color: var(--muted); }
      .foot-inner { max-width: 80rem; margin: 0 auto; padding: 2.5rem 1.25rem 1.5rem; }
      .foot-grid { display: grid; gap: 2rem; grid-template-columns: 1fr; }
      @media (min-width: 1024px) { .foot-grid { grid-template-columns: minmax(0, 1.15fr) minmax(0, 2fr); gap: 3.5rem; } }
      .foot-brand { display: inline-flex; align-items: center; min-height: 44px; font-size: 1.375rem; font-weight: 800; letter-spacing: -0.03em; color: var(--ink); text-decoration: none; }
      .foot-desc { margin: 0.5rem 0 0; max-width: 24rem; font-size: 0.875rem; line-height: 1.6; color: var(--muted); }
      .foot-cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1.5rem; }
      @media (min-width: 640px) { .foot-cols { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
      .foot-col h3 { margin: 0 0 0.5rem; font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: var(--muted); }
      .foot-col ul { list-style: none; margin: 0; padding: 0; }
      .foot-col a { display: inline-flex; align-items: center; min-height: 44px; font-size: 0.875rem; color: var(--ink); opacity: 0.84; text-decoration: none; }
      .foot-col a:hover { opacity: 1; text-decoration: underline; }
      .foot-bottom { margin-top: 2rem; padding-top: 1.25rem; border-top: 1px solid var(--border); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; font-size: 0.75rem; color: var(--muted); }
      .foot-copy { font-weight: 600; color: var(--ink); opacity: 0.8; }
    </style>
  </head>
  <body>
    <a class="skip-link visually-hidden" href="#konten-utama">Lewati ke konten utama</a>
    <header class="nav">
      <div class="nav-inner">
        <a class="brand" href="/" aria-label="Ebrystore, beranda">
          <span class="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
              <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
              <path d="M3 6h18" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
          </span>
          <span>Ebrystore</span>
        </a>
        <nav class="nav-links" aria-label="Utama">
          <a href="/dashboard">Teras</a>
          <a href="/produk">Produk</a>
          <a href="/layanan">Jasa</a>
          <a href="/artikel">Artikel</a>
          <a href="/bantuan">Bantuan</a>
        </nav>
        <div class="nav-cta">
          <a class="btn-ghost" href="/auth">Masuk</a>
          <a class="btn-primary" href="/auth?mode=register">Daftar</a>
        </div>
      </div>
    </header>
    <main>
      <div class="wrap">
        <span class="visually-hidden">${status} · Ebrystore Security</span>
        <svg class="art" viewBox="0 0 320 250" fill="none" aria-hidden="true" focusable="false">
          <path d="M 38 222 C 36 211 44 202 53 204 C 55 191 66 185 74 193 C 80 183 92 185 96 197 L 96 222 Z" fill="currentColor" />
          <path d="M 212 190 C 222 179 238 183 242 196 C 252 193 263 201 262 213 C 266 215 268 219 266 222 L 212 222 Z" fill="currentColor" />
          <path d="M 24 222 L 95 222 M 248 222 L 274 222 M 282 222 L 288 222 M 297 222 L 310 222" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" />
          <path d="M 164 221 L 252 219 C 261 219 266 221 264 224 C 260 227 246 228 224 228 L 164 226 Z" fill="currentColor" />
          <path d="M 73 64 Q 80 73 86 81 M 64 95 L 78 96 M 62 120 Q 72 114 82 109" stroke="currentColor" stroke-width="4" stroke-linecap="round" />
          <path d="M 122 28 Q 160 27 198 30 L 196 42 Q 158 41 120 41 Z" fill="var(--card)" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M 120 41 L 196 42 L 168 79 Q 130 78 93 77 Z" fill="var(--card)" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M 196 42 L 218 75 L 168 79 Z" fill="var(--card)" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M 195 45 L 213 72 L 193 62 L 173 75 Z" fill="currentColor" />
          <path d="M 93 77 Q 130 78 168 79 L 168 87 Q 130 86 91 85 Z" fill="var(--card)" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M 168 79 L 218 75 L 220 83 L 168 87 Z" fill="var(--card)" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M 91 85 Q 130 86 168 87 L 166 221 Q 128 222 92 221 Q 91 153 91 85 Z" fill="var(--card)" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M 168 87 L 220 83 L 215 220 L 166 221 Z" fill="var(--card)" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M 128 60 C 128 70 154 74 157 60 L 156 56 L 129 56 Z" fill="currentColor" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" />
          <ellipse cx="143" cy="56" rx="14.5" ry="13.5" fill="var(--card)" stroke="currentColor" stroke-width="3.5" />
          <path d="M 104 114 Q 129 113 153 113 Q 154 136 154 158 Q 129 159 104 158 Q 104 136 104 114 Z" fill="var(--card)" stroke="currentColor" stroke-width="3" stroke-linejoin="round" />
          <path d="M 114 129 L 120 135 M 120 129 L 114 135 M 138 127 L 144 133 M 144 127 L 138 133" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" />
          <path d="M 112 149 Q 115.5 144 119 148 T 126 148 T 133 148 T 140 148 L 145 147" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M 104 176 L 142 176 M 104 190 L 131 190" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" />
          <path d="M 203 151 Q 202 180 201 206" stroke="currentColor" stroke-width="4.2" stroke-linecap="round" />
        </svg>
        <div class="copy">
          <h1 id="konten-utama" tabindex="-1"><span class="visually-hidden">Error </span>${displayStatus}</h1>
          <h2>${visualHeading}</h2>
          <p>${visualDescription}</p>
          <div class="actions">
            ${extraAction}
            <a class="back-link" href="/">Kembali ke beranda <span aria-hidden="true">&#8250;</span></a>
          </div>
          ${requestId ? `<div class="ref">Kode Referensi: ${requestId} · ${timestamp}</div>` : ""}
        </div>
      </div>
    </main>
    <footer class="foot">
      <div class="foot-inner">
        <div class="foot-grid">
          <div>
            <a class="foot-brand" href="/">Ebrystore</a>
            <p class="foot-desc">Ekosistem produk digital, jasa seller, Teras &amp; Klip, serta chat transaksi dalam satu platform terpadu.</p>
          </div>
          <div class="foot-cols">
            <nav class="foot-col" aria-label="Produk">
              <h3>Produk</h3>
              <ul>
                <li><a href="/produk">Katalog produk</a></li>
                <li><a href="/keranjang">Keranjang</a></li>
              </ul>
            </nav>
            <nav class="foot-col" aria-label="Layanan">
              <h3>Layanan</h3>
              <ul>
                <li><a href="/layanan">Jasa &amp; layanan</a></li>
                <li><a href="/dashboard">Teras</a></li>
              </ul>
            </nav>
            <nav class="foot-col" aria-label="Akun &amp; bantuan">
              <h3>Akun &amp; bantuan</h3>
              <ul>
                <li><a href="/bantuan">Pusat bantuan</a></li>
                <li><a href="/artikel">Artikel</a></li>
              </ul>
            </nav>
            <nav class="foot-col" aria-label="Kebijakan">
              <h3>Kebijakan</h3>
              <ul>
                <li><a href="/syarat-ketentuan">Syarat &amp; ketentuan</a></li>
                <li><a href="/kebijakan-privasi">Kebijakan privasi</a></li>
                <li><a href="/kebijakan-refund">Kebijakan refund</a></li>
              </ul>
            </nav>
          </div>
        </div>
        <div class="foot-bottom">
          <span class="foot-copy">&copy; ${year} Ebrystore</span>
          <span>Periksa detail produk, lingkup jasa, dan ketentuan transaksi sebelum memesan.</span>
        </div>
      </div>
    </footer>
  </body>
</html>`;
}
