import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { combineGameTarget } from "./types";

const slug = z
  .string()
  .max(80)
  .regex(/^[a-z0-9-]+$/);
const operation = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("account"),
      slug,
      label: z.string().trim().min(1).max(32),
      uid: z.string().trim().min(1).max(80),
      zone: z.string().trim().max(32),
    })
    .strict(),
  z
    .object({
      action: z.literal("product"),
      slug,
      kind: z.enum(["watch", "favorite"]),
      sku: z.string().min(1).max(120),
    })
    .strict(),
  z.object({ action: z.literal("badge"), goal: z.enum(["1", "5", "20"]) }).strict(),
  z.object({ action: z.literal("remove"), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal("seen"), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal("read"), invoice: z.string().min(1).max(90) }).strict(),
]);

export type LibraryAction = z.infer<typeof operation>;
export type LibraryRow = {
  id: string;
  kind: "account" | "watch" | "favorite" | "notice" | "read" | "badge";
  item_key: string;
  created_at: string;
  seen: boolean;
  payload: {
    slug: string;
    name: string;
    uid?: string;
    zone?: string;
    sku?: string;
    price?: number;
    ready?: boolean;
    previous?: number;
    restocked?: boolean;
  };
};

export function orderReadKey(order: {
  invoice_number: string;
  payment_status: string;
  fulfillment_status: string;
  wallet_refund_state?: string | null;
}) {
  return [
    order.invoice_number,
    order.payment_status,
    order.fulfillment_status,
    order.wallet_refund_state,
  ].join(":");
}

export const getNataLibrary = createServerFn({ method: "POST" }).handler(async () => {
  const { readCurrentNataMember } = await import("./member.server");
  const member = await readCurrentNataMember();
  if (!member) throw new Error("Silakan masuk kembali.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as any;
  const [library, orders] = await Promise.all([
    db
      .from("nata_library")
      .select("id,kind,item_key,payload,seen,created_at")
      .eq("member_id", member.id)
      .order("created_at", { ascending: false })
      .limit(300),
    db
      .from("nata_orders")
      .select("id", { count: "exact", head: true })
      .eq("member_id", member.id)
      .eq("payment_status", "paid")
      .eq("fulfillment_status", "succeeded")
      .is("wallet_refund_state", null),
  ]);
  if (library.error || orders.error) throw new Error("Gagal memuat aktivitas.");
  return { owner: member.id, rows: library.data as LibraryRow[], count: Number(orders.count) };
});

export const changeNataLibrary = createServerFn({ method: "POST" })
  .validator((input: unknown) => operation.parse(input))
  .handler(async ({ data }) => {
    const { readCurrentNataMember } = await import("./member.server");
    const member = await readCurrentNataMember();
    if (!member) return { error: "Silakan masuk kembali." };
    const { checkNataRateLimit } = await import("./auth.server");
    if (!(await checkNataRateLimit("library.write", member.id, 40, 60)))
      return { error: "Tunggu sebentar sebelum mencoba lagi." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const table = () => db.from("nata_library");
    let result;
    if (data.action === "remove") {
      result = await table()
        .delete()
        .eq("member_id", member.id)
        .eq("id", data.id)
        .in("kind", ["watch", "favorite", "account"])
        .select("id")
        .single();
    } else if (data.action === "seen") {
      result = await table()
        .update({ seen: true })
        .eq("member_id", member.id)
        .eq("id", data.id)
        .eq("kind", "notice")
        .select("id")
        .single();
    } else {
      let kind: string = data.action;
      let key: string;
      let payload: Record<string, unknown> = {};
      if (data.action === "badge") key = data.goal;
      else if (data.action === "read") {
        const { data: order } = await db
          .from("nata_orders")
          .select("invoice_number,payment_status,fulfillment_status,wallet_refund_state")
          .eq("member_id", member.id)
          .eq("invoice_number", data.invoice)
          .maybeSingle();
        if (!order) return { error: "Pesanan tidak ditemukan." };
        key = orderReadKey(order);
      } else {
        const { data: game } = await db
          .from("nata_games")
          .select("*")
          .eq("slug", data.slug)
          .eq("is_active", true)
          .maybeSingle();
        if (!game) return { error: "Produk tidak tersedia." };
        if (data.action === "account") {
          const target = combineGameTarget(game.input_mode, data.uid, data.zone);
          if (game.category !== "game" || !target.ok)
            return { error: "Periksa ID dan server game." };
          if (
            game.input_mode === "user_id_and_server" &&
            !game.server_options?.some((s: { value: string }) => s.value === target.zoneId)
          )
            return { error: "Server game tidak tersedia." };
          key = JSON.stringify([data.slug, target.userId, target.zoneId]);
          payload = { slug: data.slug, name: data.label, uid: target.userId, zone: target.zoneId };
        } else {
          const { loadNataResolvedCatalog, matchSkusForGame } = await import("./digiflazz.server");
          const catalog = await loadNataResolvedCatalog();
          const sku = matchSkusForGame(game, catalog.items).find(
            (s) => s.buyer_sku_code === data.sku,
          );
          if (!sku) return { error: "Nominal sudah tidak tersedia. Muat ulang katalog." };
          kind = data.kind;
          key = JSON.stringify([data.slug, data.sku]);
          payload = {
            slug: data.slug,
            name: sku.display_name,
            sku: data.sku,
            price: sku.flash_sale?.promo_price_idr ?? sku.selling_price_idr,
            ready: catalog.serviceActive && !catalog.depositBlocked && sku.availability === "ready",
          };
        }
      }
      result = await table().insert({ member_id: member.id, kind, item_key: key, payload });
    }
    const err = result.error;
    if (err?.code === "23505") return { error: "Sudah tersimpan di akun Anda." };
    if (err?.message === "LIBRARY_FULL")
      return { error: "Batas 30 item tercapai. Hapus satu dahulu." };
    if (err?.message === "MISSION_LOCKED")
      return { error: "Transaksi berhasil belum cukup untuk lencana ini." };
    return { error: err ? "Perubahan gagal disimpan. Coba lagi." : null };
  });
