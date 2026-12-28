import { formatIdr, type NataGameItem } from "@/lib/natagamestore/types";
import { homeHref as resolveNataHref } from "@/lib/natagamestore/home-href";
import { startingPrice } from "@/lib/natagamestore/home-discovery";
import { NataGameAppIcon } from "./nata-game-artwork";

export function NataHomeFeature({
  game,
  en,
  loading,
  ready,
}: {
  game?: NataGameItem;
  en: boolean;
  loading: boolean;
  ready: boolean;
}) {
  const price = game && ready ? startingPrice(game) : null;
  return (
    <div className="nh-feature" aria-busy={loading}>
      <div className="nh-product">
        {game && (
          <div aria-hidden="true" className="nh-cover">
            <NataGameAppIcon
              slug={game.slug}
              category={game.category}
              name={game.name}
              coverUrl={game.cover_url}
              accentHex={game.accent_hex}
              priority
            />
          </div>
        )}
        <div aria-live="polite">
          <p>{game?.publisher || (en ? "Digital services" : "Layanan digital")}</p>
          <h1>{game?.name || (en ? "Game top-ups and vouchers" : "Top up game dan voucher")}</h1>
          {price ? (
            <p className="nata-num">
              {en ? "From" : "Mulai"} <strong>{formatIdr(price)}</strong>
            </p>
          ) : (
            <p>
              {loading
                ? en
                  ? "Loading prices…"
                  : "Memuat harga…"
                : game
                  ? en
                    ? "Currently unavailable"
                    : "Belum tersedia"
                  : null}
            </p>
          )}
        </div>
      </div>
      <div className="nh-actions">
        {price && game ? (
          <a className="nata-btn-primary" href={resolveNataHref(`/topup/${game.slug}`)}>
            {en ? "Choose amount" : "Pilih nominal"}
          </a>
        ) : null}
        <a className="nata-btn-secondary" href="#etalase">
          {en ? "Browse catalog" : "Lihat katalog"}
        </a>
      </div>
    </div>
  );
}

export function NataOrderHelp({ en, qris }: { en: boolean; qris: boolean }) {
  return (
    <section className="nh-order-help" aria-labelledby="nh-order-help">
      <div>
        <h2 className="nh-section-title" id="nh-order-help">
          {en ? "Before you pay" : "Sebelum membayar"}
        </h2>
        <p>
          {en
            ? "Choose an amount, check the destination and review your total."
            : "Pilih nominal, periksa ID atau nomor tujuan, lalu cek total tagihan."}
        </p>
        <a href={resolveNataHref("/daftar-harga")}>{en ? "Compare prices" : "Bandingkan harga"}</a>
      </div>
      <div>
        {qris && (
          <details>
            <summary>
              {en ? "How do I pay with QRIS?" : "Bagaimana cara membayar dengan QRIS?"}
            </summary>
            <p>
              {en
                ? "Scan the invoice QR code with your banking or wallet app. Match the exact total, including the unique code."
                : "Pindai QR di invoice lewat aplikasi bank atau dompet digital. Cocokkan nominalnya dengan total invoice, termasuk kode unik."}
            </p>
          </details>
        )}
        <details>
          <summary>
            {en ? "Can I track a guest order?" : "Bagaimana cara melacak pesanan tanpa akun?"}
          </summary>
          <p>
            {en
              ? "Keep your invoice number. Enter it on the tracking page and follow the verification steps."
              : "Simpan nomor invoice. Masukkan nomor itu di halaman pelacakan dan ikuti langkah verifikasi."}
          </p>
          <a href={resolveNataHref("/lacak")}>{en ? "Track order" : "Lacak pesanan"}</a>
        </details>
        <details>
          <summary>
            {en ? "Payment sent but still pending?" : "Sudah bayar, tetapi pesanan masih diproses?"}
          </summary>
          <p>
            {en
              ? "Check the invoice before paying again. Keep your payment receipt if you need support."
              : "Periksa status invoice sebelum membayar lagi. Simpan bukti pembayaran jika perlu menghubungi bantuan."}
          </p>
        </details>
      </div>
    </section>
  );
}
