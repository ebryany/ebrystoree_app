import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { AuthzContext } from "./authz.server";

const id = z.string().uuid();
const amount = z.string().regex(/^[1-9][0-9]{0,15}$/);
const commands = z.discriminatedUnion("action", [
  z.object({ action: z.literal("connection") }),
  z.object({ action: z.literal("pause"), paused: z.boolean() }),
  z.object({
    action: z.literal("mapping"),
    slug: z.string().trim().min(1).max(120),
    sku: z.string().regex(/^[1-9][0-9]{0,39}$/),
    cap: amount,
  }),
  z.object({ action: z.literal("quote"), orderId: id }),
  z.object({ action: z.literal("approve"), orderId: id, total: amount }),
]);
export type LhieAdminCommand = z.infer<typeof commands>;

const stateSchema = z.object({
  paused: z.boolean(),
  generation: id,
  mapping: z
    .object({
      product_id: id,
      lhie_product_id: z.string(),
      max_cost_idr: z.string(),
      name: z.string(),
      slug: z.string(),
      available: z.boolean(),
      checked_at: z.string().nullable(),
    })
    .nullable(),
  jobs: z.array(
    z.object({
      order_id: id,
      order_number: z.string(),
      name: z.string(),
      state: z.enum(["awaiting_approval", "approved", "processing", "review"]),
      lhie_product_id: z.string(),
      max_cost_idr: z.string(),
      approved_amount: z.string().nullable(),
      supplier_invoice: z.string().nullable(),
      dispatched_at: z.string().nullable(),
      reason: z.string().nullable(),
    }),
  ),
});

async function permitted(context: AuthzContext) {
  const { assertPermission } = await import("./authz.server");
  try {
    await assertPermission(context, "settings.manage");
    await assertPermission(context, "payments.verify");
    return true;
  } catch {
    return false;
  }
}

const fail = (error: string) => ({ ok: false as const, error });
const forbidden = () =>
  fail("Anda memerlukan izin mengelola pengaturan dan memverifikasi pembayaran.");
const messages: Record<string, string> = {
  SUPPLIER_UNAVAILABLE:
    "SKU belum terverifikasi tersedia. Tunggu pengecekan worker atau periksa mapping.",
  SUPPLIER_PAUSED: "Pembelian sedang dijeda. Lanjutkan pembelian sebelum menyetujui debit.",
  SUPPLIER_PAUSE_REQUIRED: "Jeda pembelian sebelum mengubah mapping.",
  SUPPLIER_ONE_SKU: "Pilot hanya mendukung satu produk Ebrystore.",
  INVALID_SUPPLIER_MAPPING:
    "Pilih produk kode milik platform. Batas modal tidak boleh melebihi harga jual.",
  SUPPLIER_QUOTE_REQUIRED: "Kutipan berubah atau kedaluwarsa. Cek nominal lagi sebelum menyetujui.",
  SUPPLIER_COST_LIMIT: "Nominal melewati batas modal pesanan.",
  INVALID_STATE: "Pesanan ini tidak bisa disetujui lagi. Muat ulang antrean.",
};

export const loadLhieAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await permitted(context))) return forbidden();
    const { configuredLhieClient } = await import("./lhie-runtime.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("lhie_admin_state", {
      _actor_id: context.userId,
    });
    const state = stateSchema.safeParse(data);
    if (error || !state.success) return fail("Pengaturan supplier tidak dapat dimuat.");
    const { paused, mapping, jobs } = state.data;
    return {
      ok: true as const,
      state: { paused, mapping, jobs },
      configured: Boolean(configuredLhieClient()),
    };
  });

export const updateLhieAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => commands.parse(input))
  .handler(async ({ data, context }) => {
    if (!(await permitted(context))) return forbidden();
    const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
    const _actor_id = context.userId;
    const { configuredLhieClient, allowLhieRequest, purchasableIdr } =
      await import("./lhie-runtime.server");
    const connection = configuredLhieClient();
    const ok = { ok: true as const, action: "saved" as const };
    const write = (error: { message: string } | null) =>
      error
        ? fail(
            messages[error.message] ?? "Perubahan tidak dapat disimpan. Muat ulang dan coba lagi.",
          )
        : ok;
    try {
      if (data.action === "pause") {
        if (!data.paused && !connection)
          return fail("Aktifkan konfigurasi Lhie di backend sebelum melanjutkan pembelian.");
        return write(
          (await sb.rpc("lhie_admin_config", { _actor_id, _paused: data.paused })).error,
        );
      }
      if (data.action === "mapping") {
        const { data: product, error } = await sb
          .from("digital_products")
          .select("id")
          .eq("slug", data.slug)
          .is("deleted_at", null)
          .maybeSingle();
        if (error) return fail("Produk Ebrystore tidak dapat diperiksa.");
        if (!product) return fail("Slug produk Ebrystore tidak ditemukan.");
        return write(
          (
            await sb.rpc("lhie_admin_config", {
              _actor_id,
              _product_id: product.id,
              _lhie_product_id: data.sku,
              _max_cost_idr: data.cap,
            })
          ).error,
        );
      }
      if (!connection) return fail("Koneksi Lhie belum dikonfigurasi di backend.");
      const { client, fingerprint: _credential } = connection;
      if (data.action === "approve") {
        return write(
          (
            await sb.rpc("approve_lhie_purchase", {
              _actor_id,
              _order_id: data.orderId,
              _amount_idr: data.total,
              _credential,
            })
          ).error,
        );
      }
      if (!(await allowLhieRequest("admin")))
        return fail("Batas pengecekan Lhie tercapai. Coba lagi dalam satu menit.");
      if (data.action === "connection") {
        const wallet = await client.balance();
        return { ok: true as const, action: "connection" as const, wallet };
      }
      const { data: detail, error } = await sb.rpc("lhie_admin_state", {
        _actor_id,
        _order_id: data.orderId,
      });
      const state = stateSchema.safeParse(detail);
      if (error || !state.success) return fail("Pesanan tidak dapat diperiksa.");
      const job = state.data.jobs[0];
      if (state.data.paused || job?.state !== "awaiting_approval")
        return fail("Pesanan tidak sedang menunggu persetujuan, atau pembelian sedang dijeda.");
      const total = purchasableIdr(await client.product(job.lhie_product_id));
      if (!total) return fail("SKU Lhie tidak bisa dibeli dengan saldo IDR saat ini.");
      if (BigInt(total) > BigInt(job.max_cost_idr))
        return fail(
          `Kutipan Lhie Rp${BigInt(total).toLocaleString("id-ID")} melewati batas modal pesanan.`,
        );
      const recorded = await sb.rpc("lhie_record_quote", {
        _order_id: data.orderId,
        _amount_idr: total,
        _credential,
        _generation: state.data.generation,
      });
      if (recorded.error || !recorded.data)
        return fail("Kutipan tidak tersimpan. Muat ulang status pesanan.");
      return { ok: true as const, action: "quote" as const, orderId: data.orderId, total };
    } catch {
      return fail("Lhie tidak dapat diperiksa saat ini. Tidak ada debit dari pengecekan ini.");
    }
  });
