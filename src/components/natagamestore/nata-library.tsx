import { useState } from "react";
import { getNataMemberState } from "@/lib/natagamestore/storefront.functions";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  changeNataLibrary,
  getNataLibrary,
  orderReadKey,
  type LibraryAction,
  type LibraryRow,
} from "@/lib/natagamestore/library.functions";
import {
  formatIdr,
  formatNataFulfillmentStatusLabel,
  formatNataPaymentStatusLabel,
  resolveNataHref,
  type NataGuestOrderView,
  type NataPublicSku,
} from "@/lib/natagamestore/types";

function useLibrary(owner: string) {
  const qc = useQueryClient();
  const queryKey = ["nata-library", owner];
  const q = useQuery({
    queryKey,
    queryFn: async () => {
      const data = await getNataLibrary();
      if (data.owner !== owner) throw new Error("Sesi berubah");
      return data;
    },
    retry: false,
    staleTime: 15000,
    refetchInterval: 60000,
    gcTime: 0,
  });
  const m = useMutation({
    mutationFn: (data: LibraryAction) => changeNataLibrary({ data }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey });
    },
  });
  const feedback = q.isError ? (
    <p role="alert">
      Aktivitas belum termuat.{" "}
      <button type="button" onClick={() => void q.refetch()}>
        Coba lagi
      </button>
    </p>
  ) : q.isLoading ? (
    <p role="status">Memuat aktivitas…</p>
  ) : m.isPending ? (
    <p role="status">Menyimpan…</p>
  ) : m.isError || m.data?.error ? (
    <p role="alert">{m.data?.error || "Gagal menyimpan. Coba lagi."}</p>
  ) : m.isSuccess ? (
    <p role="status">Perubahan tersimpan.</p>
  ) : null;
  return {
    rows: q.data?.rows ?? [],
    count: q.data?.count ?? 0,
    busy: m.isPending || !q.data,
    save: m.mutate,
    feedback,
  };
}

const levels = ["Bronze", "Silver", "Gold", "Platinum"];
const missions = [
  ["1", "Pembelian pertama"],
  ["5", "Pelanggan setia"],
  ["20", "Andalan Nata"],
] as const;

export function NataMissions({ owner }: { owner: string }) {
  const { rows, count, save, busy, feedback } = useLibrary(owner);
  const [onlyNew, setOnlyNew] = useState(false);
  const index = missions.filter(([goal]) => count >= Number(goal)).length;
  const next = Number(missions[index]?.[0] ?? 20);
  return (
    <section className="nata-library" aria-label="Misi member">
      <header>
        <strong>Member {levels[index]}</strong>
        <span>{count} transaksi berhasil</span>
      </header>
      <progress aria-label="Progres level" value={Math.min(next, count)} max={next} />
      <p>
        {index === 3
          ? "Level tertinggi tercapai."
          : `${next - count} transaksi lagi untuk ${levels[index + 1]}.`}{" "}
        Hanya pesanan lunas yang berhasil tanpa refund yang dihitung.
      </p>
      <header>
        <strong>Koleksi lencana</strong>
        <button type="button" aria-pressed={onlyNew} onClick={() => setOnlyNew(!onlyNew)}>
          {onlyNew ? "Tampilkan semua" : "Belum diklaim"}
        </button>
      </header>
      {missions.map(([goal, title]) => {
        const claimed = rows.some((r) => r.kind === "badge" && r.item_key === goal);
        if (onlyNew && claimed) return null;
        return (
          <article key={goal}>
            <div>
              <strong>{title}</strong>
              <p>{goal} transaksi berhasil</p>
            </div>
            {claimed ? (
              <strong>✓ Dikoleksi</strong>
            ) : (
              <button
                type="button"
                disabled={busy || count < Number(goal)}
                onClick={() => save({ action: "badge", goal })}
              >
                {count >= Number(goal) ? "Klaim lencana" : `${count} / ${goal}`}
              </button>
            )}
          </article>
        );
      })}
      {onlyNew && rows.filter((r) => r.kind === "badge").length === 3 && (
        <p>Semua lencana sudah dikoleksi.</p>
      )}
      {feedback}
    </section>
  );
}

function productLink(slug: string, sku?: string) {
  return resolveNataHref(
    `/topup/${encodeURIComponent(slug)}${sku ? `?sku=${encodeURIComponent(sku)}` : ""}`,
  );
}

export function Reorder({ order, owner }: { order: NataGuestOrderView; owner: string }) {
  if (
    order.payment_status !== "paid" ||
    order.fulfillment_status !== "succeeded" ||
    order.wallet_refund_state
  )
    return null;
  return (
    <a
      className="inline-flex min-h-11 items-center font-bold underline"
      href={productLink(order.game_slug, order.buyer_sku_code)}
      onClick={() => {
        try {
          sessionStorage.setItem(
            "nata-repeat",
            JSON.stringify({ owner, invoice: order.invoice_number, at: Date.now() }),
          );
        } catch {
          /* Checkout remains editable without storage. */
        }
      }}
    >
      Beli lagi
    </a>
  );
}

export function MemberLibrary({ owner, orders }: { owner: string; orders: NataGuestOrderView[] }) {
  const { rows, busy, save, feedback } = useLibrary(owner);
  const [open, setOpen] = useState(false);
  useQuery({
    queryKey: ["nata-member-state"],
    queryFn: () => getNataMemberState(),
    enabled: open,
    refetchInterval: 60000,
    staleTime: 15000,
  });
  const [tab, setTab] = useState<"inbox" | "saved" | "watch">("inbox");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const read = new Set(rows.filter((r) => r.kind === "read").map((r) => r.item_key));
  const notices = rows.filter((r) => r.kind === "notice");
  const unread =
    notices.filter((r) => !r.seen).length + orders.filter((o) => !read.has(orderReadKey(o))).length;
  const saved = rows.filter((r) =>
    tab === "watch" ? r.kind === "watch" : r.kind === "account" || r.kind === "favorite",
  );
  const link = (r: LibraryRow) => productLink(r.payload.slug, r.payload.sku);
  const shown = unreadOnly ? unread : notices.length + orders.length;
  return (
    <details className="nata-library" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Notifikasi ({unread} baru) · Favorit & pantauan</summary>
      <header>
        {(
          [
            ["inbox", "Kotak masuk"],
            ["saved", "Tersimpan"],
            ["watch", "Pantauan"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </header>
      {feedback}
      {tab === "inbox" ? (
        <>
          <label>
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => setUnreadOnly(e.target.checked)}
            />{" "}
            Hanya yang belum dibaca
          </label>
          <div className="nata-library-list">
            {!shown && !busy && <p>Tidak ada pemberitahuan {unreadOnly ? "baru" : "saat ini"}.</p>}
            {notices
              .filter((r) => !unreadOnly || !r.seen)
              .map((r) => (
                <article key={r.id}>
                  <div>
                    <a href={link(r)}>{r.payload.name}</a>
                    <p>
                      {r.payload.restocked
                        ? "Tersedia kembali"
                        : `Turun dari ${formatIdr(r.payload.previous ?? 0)}`}{" "}
                      · {formatIdr(r.payload.price ?? 0)}
                    </p>
                    <time>{new Date(r.created_at).toLocaleString("id-ID")}</time>
                  </div>
                  {!r.seen && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => save({ action: "seen", id: r.id })}
                    >
                      Tandai dibaca
                    </button>
                  )}
                </article>
              ))}
            {orders.map((o) => {
              const seen = read.has(orderReadKey(o));
              if (unreadOnly && seen) return null;
              return (
                <article key={o.invoice_number}>
                  <div>
                    <a href={resolveNataHref(`/invoice/${o.invoice_number}`)}>{o.product_name}</a>
                    <p>
                      {o.invoice_number} ·{" "}
                      {o.wallet_refund_state === "credited"
                        ? "Saldo dikembalikan"
                        : o.payment_status === "paid"
                          ? formatNataFulfillmentStatusLabel(o.fulfillment_status)
                          : formatNataPaymentStatusLabel(o.payment_status)}
                    </p>
                  </div>
                  {!seen && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => save({ action: "read", invoice: o.invoice_number })}
                    >
                      Tandai dibaca
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </>
      ) : (
        <div className="nata-library-list">
          {!saved.length && !busy && (
            <p>
              {tab === "watch"
                ? "Pilih Pantau di halaman top-up untuk mendapat kabar saat harga turun atau produk kembali tersedia."
                : "Simpan akun game atau pilih favorit di halaman top-up."}
            </p>
          )}
          {saved.map((r) => (
            <article key={r.id}>
              <div>
                <a href={link(r)}>{r.payload.name}</a>
                <p>
                  {r.payload.slug} ·{" "}
                  {r.kind === "account"
                    ? [r.payload.uid, r.payload.zone].filter(Boolean).join(" / ")
                    : r.kind === "favorite"
                      ? "Favorit"
                      : r.payload.ready
                        ? formatIdr(r.payload.price ?? 0)
                        : "Belum tersedia"}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => save({ action: "remove", id: r.id })}
              >
                {r.kind === "watch" ? "Berhenti" : "Hapus"}
              </button>
            </article>
          ))}
        </div>
      )}
    </details>
  );
}

export function QuickAccounts({
  owner,
  slug,
  uid,
  zone,
  valid,
  pick,
}: {
  owner: string;
  slug: string;
  uid: string;
  zone: string;
  valid: boolean;
  pick: (uid: string, zone: string) => void;
}) {
  const { rows, save, busy, feedback } = useLibrary(owner);
  const [label, setLabel] = useState("");
  const accounts = rows.filter((r) => r.kind === "account" && r.payload.slug === slug);
  return (
    <details className="nata-library">
      <summary>Akun game tersimpan ({accounts.length})</summary>
      {accounts.map(({ id, payload: p }) => (
        <article key={id}>
          <div>
            <strong>{p.name}</strong>
            <p>{[p.uid, p.zone].filter(Boolean).join(" / ")}</p>
          </div>
          <button
            type="button"
            aria-pressed={uid === p.uid && zone === p.zone}
            onClick={() => pick(p.uid ?? "", p.zone ?? "")}
          >
            Pakai akun
          </button>
        </article>
      ))}
      <p>Isi ID dan server di formulir, lalu beri nama akun untuk pembelian berikutnya.</p>
      <input
        className="nata-input"
        aria-label="Nama akun game"
        placeholder="Nama akun game"
        value={label}
        maxLength={32}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
        }}
        onChange={(e) => setLabel(e.target.value)}
      />
      <button
        type="button"
        disabled={!valid || !label.trim() || busy}
        onClick={() => save({ action: "account", slug, label, uid, zone })}
      >
        Simpan akun
      </button>
      {feedback}
    </details>
  );
}

export function ProductTools({
  owner,
  slug,
  skus,
  selected,
}: {
  owner: string;
  slug: string;
  skus: NataPublicSku[];
  selected: string | null;
}) {
  const { rows, busy, save, feedback } = useLibrary(owner);
  const [picked, setPicked] = useState("");
  const sku = picked || selected || "";
  return (
    <details className="nata-library">
      <summary>Favorit & pantau harga atau stok</summary>
      <select
        className="nata-input"
        value={sku}
        aria-label="Nominal yang dipantau"
        onChange={(e) => setPicked(e.target.value)}
      >
        <option value="">Pilih nominal</option>
        {skus.map((s) => (
          <option key={s.buyer_sku_code} value={s.buyer_sku_code}>
            {s.display_name} ·{" "}
            {s.availability === "ready"
              ? formatIdr(s.flash_sale?.promo_price_idr ?? s.selling_price_idr)
              : "Belum tersedia"}
          </option>
        ))}
      </select>
      <header>
        {(["favorite", "watch"] as const).map((kind) => {
          const existing = rows.find(
            (r) => r.kind === kind && r.payload.slug === slug && r.payload.sku === sku,
          );
          return (
            <button
              type="button"
              key={kind}
              aria-pressed={Boolean(existing)}
              disabled={busy || !sku}
              onClick={() =>
                save(
                  existing
                    ? { action: "remove", id: existing.id }
                    : { action: "product", kind, slug, sku },
                )
              }
            >
              {kind === "favorite"
                ? existing
                  ? "Hapus favorit"
                  : "Tambah favorit"
                : existing
                  ? "Berhenti pantau"
                  : "Pantau"}
            </button>
          );
        })}
      </header>
      <p>Kabar harga turun dan stok tersedia akan muncul di Profil → Notifikasi.</p>
      {feedback}
    </details>
  );
}
