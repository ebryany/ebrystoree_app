import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getLiveMetrics } from "@/lib/natagamestore/live.functions";
import {
  formatIdr,
  formatNataPaymentStatusLabel,
  formatNataFulfillmentStatusLabel,
  resolveNataHref,
} from "@/lib/natagamestore/types";
import { useNataLive } from "../use-nata-live";

export function LiveCenter() {
  const [hours, setHours] = useState<1 | 24 | 168>(24);
  const [provider, setProvider] = useState<"all" | "nata_member_balance" | "nata_shopeepay_qris">(
    "all",
  );
  const [slug, setSlug] = useState("");
  const [paused, setPaused] = useState(false);
  const query = useQuery({
    queryKey: ["nata-live", hours, provider],
    queryFn: () => getLiveMetrics({ data: { hours, provider } }),
    retry: false,
    refetchInterval: paused ? false : 30000,
    refetchOnWindowFocus: !paused,
    gcTime: 0,
  });
  const online = useNataLive(
    paused ? null : { type: "admin" },
    () => void query.refetch({ cancelRefetch: false }),
  );
  const groups = query.data?.groups ?? [];
  const current = groups.find((g) => g.slug === (slug || null));
  const orders = query.data?.latest.filter((o) => !slug || o.game_slug === slug).slice(0, 8) ?? [];
  return (
    <section className="nata-library" aria-label="Live Command Center">
      <header>
        <div>
          <h2 className="text-lg font-bold">Live Command Center</h2>
          <p role="status">
            {paused
              ? "Pembaruan dijeda"
              : online
                ? "Terhubung ke Realtime"
                : "Pembaruan berkala setiap 30 detik"}
            {query.dataUpdatedAt > 0 &&
              ` · ${new Date(query.dataUpdatedAt).toLocaleTimeString("id-ID", { timeZone: "Asia/Makassar" })} WITA`}
          </p>
        </div>
        <button type="button" onClick={() => setPaused(!paused)}>
          {paused ? "Lanjutkan" : "Jeda"}
        </button>
      </header>
      <div className="grid gap-2 sm:grid-cols-3">
        <select
          className="nata-input"
          aria-label="Rentang monitor"
          value={hours}
          onChange={(e) => {
            setSlug("");
            setHours(Number(e.target.value) as typeof hours);
          }}
        >
          <option value={1}>1 jam terakhir</option>
          <option value={24}>24 jam terakhir</option>
          <option value={168}>7 hari terakhir</option>
        </select>
        <select
          aria-label="Metode pembayaran"
          className="nata-input"
          value={provider}
          onChange={(e) => {
            setSlug("");
            setProvider(e.target.value as typeof provider);
          }}
        >
          <option value="all">Semua pembayaran</option>
          <option value="nata_member_balance">Saldo member</option>
          <option value="nata_shopeepay_qris">QRIS</option>
        </select>
        <select
          aria-label="Game atau layanan"
          className="nata-input"
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
        >
          <option value="">Semua layanan</option>
          {groups.map(
            (g) =>
              g.slug && (
                <option key={g.slug} value={g.slug}>
                  {g.name}
                </option>
              ),
          )}
        </select>
      </div>
      {query.isError ? (
        <p role="alert">
          Data belum tersedia.{" "}
          <button type="button" onClick={() => void query.refetch()}>
            Coba lagi
          </button>
        </p>
      ) : query.isPending ? (
        <p>Memuat transaksi…</p>
      ) : !current?.total ? (
        <p>Belum ada transaksi untuk filter ini.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 py-3 sm:grid-cols-4">
            {Object.entries({
              "Omzet terkirim": formatIdr(current.revenue),
              "Laba tercatat": formatIdr(current.profit),
              "Terkirim dari lunas": `${current.success} / ${current.paid_count}`,
              "Rata-rata lunas hingga terkirim":
                current.seconds == null ? "Belum ada data" : `${current.seconds} detik`,
              "Menunggu pembayaran": current.waiting,
              "Sedang diproses": current.processing,
              "Gagal atau perlu tinjauan": current.attention,
              "Refund ke saldo": current.refunded,
            }).map(([label, value]) => (
              <div key={label}>
                <p>{label}</p>
                <strong className="text-lg">{value}</strong>
              </div>
            ))}
          </div>
          {current.missing > 0 && (
            <p>
              Laba belum mencakup {current.missing} pesanan yang belum memiliki data keuntungan.
            </p>
          )}
          <details>
            <summary>Keberhasilan per layanan · Pilih untuk melihat pesanan</summary>
            <button type="button" onClick={() => setSlug("")}>
              Semua layanan
            </button>
            {groups.map(
              (g) =>
                g.slug && (
                  <button
                    className="nata-product-bar"
                    key={g.slug}
                    type="button"
                    aria-pressed={slug === g.slug}
                    onClick={() => setSlug(g.slug ?? "")}
                  >
                    <span>{g.name}</span>
                    <progress
                      aria-label={`Terkirim ${g.name}`}
                      max={g.paid_count || 1}
                      value={g.success}
                    />
                    {g.paid_count
                      ? `${Math.round((g.success * 100) / g.paid_count)}% · ${g.success}/${g.paid_count}`
                      : "Belum lunas"}
                  </button>
                ),
            )}
          </details>
          <strong>Pesanan terbaru</strong>
          <div className="nata-library-list">
            {orders.map((o) => (
              <article key={o.invoice_number}>
                <div>
                  <a
                    href={resolveNataHref(
                      `/admin/pesanan?q=${encodeURIComponent(o.invoice_number)}`,
                    )}
                  >
                    {o.invoice_number}
                  </a>{" "}
                  · {o.product_name}
                </div>
                <span>
                  {o.wallet_refund_state === "credited"
                    ? "Saldo dikembalikan"
                    : o.payment_status === "paid"
                      ? formatNataFulfillmentStatusLabel(o.fulfillment_status)
                      : formatNataPaymentStatusLabel(o.payment_status)}
                </span>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
