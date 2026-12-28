import { useState } from "react";
import {
  formatNataFulfillmentStatusLabel,
  formatNataPaymentStatusLabel,
} from "@/lib/natagamestore/types";

type Order = {
  buyer_sku_code: string;
  game_name: string;
  product_name: string;
  payment_status: string;
  fulfillment_status: string;
  created_at: string;
  paid_at: string | null;
  dispatched_at: string | null;
  completed_at: string | null;
};

export function deliveryStats(orders: Order[]) {
  const bySku = new Map<string, { code: string; label: string; paid: number; success: number }>();
  for (const o of orders) {
    if (o.payment_status !== "paid") continue;
    const code = o.buyer_sku_code;
    const item = bySku.get(code) ?? {
      code,
      label: `${o.game_name} · ${o.product_name}`,
      paid: 0,
      success: 0,
    };
    item.paid++;
    if (o.fulfillment_status === "succeeded") item.success++;
    bySku.set(code, item);
  }
  return Array.from(bySku.values()).sort((a, b) => b.paid - a.paid);
}

export function DeliveryChart({
  orders,
  product,
  onProduct,
}: {
  orders: Order[];
  product: string;
  onProduct: (code: string) => void;
}) {
  const [lowFirst, setLowFirst] = useState(false);
  const items = deliveryStats(orders);
  if (lowFirst) items.sort((a, b) => a.success / a.paid - b.success / b.paid);
  const paid = items.reduce((s, i) => s + i.paid, 0);
  const success = items.reduce((s, i) => s + i.success, 0);
  return (
    <section className="nata-library" aria-label="Keberhasilan pengiriman">
      <header>
        <h2 className="font-bold text-base">Berapa pesanan lunas yang sudah terkirim?</h2>
        {product ? (
          <button type="button" onClick={() => onProduct("")}>
            Semua produk
          </button>
        ) : (
          items.length > 1 && (
            <button type="button" aria-pressed={lowFirst} onClick={() => setLowFirst(!lowFirst)}>
              {lowFirst ? "Urutkan berdasarkan volume" : "Keberhasilan terendah dulu"}
            </button>
          )
        )}
      </header>
      {paid ? (
        <>
          <strong>
            {success} dari {paid} lunas · {Math.round((success / paid) * 100)}% terkirim
          </strong>
          <p>
            Mengikuti filter dan maksimal 100 pesanan terbaru. Pesanan yang masih diproses ikut
            dihitung. Pilih baris untuk memfilter tabel.
          </p>
          <div className="nata-library-list">
            {items.map((i) => (
              <button
                key={i.code}
                type="button"
                className="nata-product-bar"
                aria-pressed={product === i.code}
                onClick={() => onProduct(product ? "" : i.code)}
              >
                <span>{i.label}</span>
                <progress max={i.paid} value={i.success} aria-label={`Terkirim ${i.label}`} />
                <strong>
                  {i.success}/{i.paid} · {Math.round((i.success / i.paid) * 100)}%
                </strong>
              </button>
            ))}
          </div>
        </>
      ) : (
        <p>Belum ada pembayaran lunas untuk filter ini.</p>
      )}
    </section>
  );
}

export function OrderTimeline({ order }: { order: Order }) {
  const steps = [
    ["Pesanan dibuat", order.created_at],
    ["Pembayaran diterima", order.paid_at],
    ["Dikirim ke pemasok", order.dispatched_at],
    [formatNataFulfillmentStatusLabel(order.fulfillment_status), order.completed_at],
  ] as const;
  return (
    <section className="nata-library">
      <h3 className="font-bold">Kronologi transaksi</h3>
      <p>
        {formatNataPaymentStatusLabel(order.payment_status)} ·{" "}
        {formatNataFulfillmentStatusLabel(order.fulfillment_status)}
      </p>
      <ol>
        {steps.map(
          ([label, time]) =>
            time && (
              <li key={label} className="flex flex-wrap justify-between gap-1 py-1">
                <span>{label}</span>
                <time dateTime={time}>
                  {new Date(time).toLocaleString("id-ID", { timeZone: "Asia/Makassar" })} WITA
                </time>
              </li>
            ),
        )}
      </ol>
      {order.paid_at &&
        order.dispatched_at &&
        Date.parse(order.dispatched_at) >= Date.parse(order.paid_at) && (
          <p>
            Lunas sampai dikirim ke pemasok:{" "}
            {((Date.parse(order.dispatched_at) - Date.parse(order.paid_at)) / 1000).toFixed(2)}{" "}
            detik.
          </p>
        )}
    </section>
  );
}
