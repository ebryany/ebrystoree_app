import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { decodeAccount } from "./account-stock";

const authz = () => import("./authz.server");

type Ctx = { supabase: any; userId: string };

const BUCKET = "product-files";
const DEFAULT_MAX_MB = 100;

export type DeliveryChoice = "shared" | "unique" | "code" | "account";

/** Password akun tidak ikut dikirim ke daftar stok; cukup login untuk identifikasi. */
function maskStockRow(row: { id: string; code: string; status: string; created_at: string; assigned_at: string | null }) {
  const account = decodeAccount(row.code);
  return { ...row, code: account ? account.login : row.code, isAccount: Boolean(account) };
}

async function guard<T>(
  context: Ctx,
  permission: string,
  run: (helpers: Awaited<ReturnType<typeof authz>>) => Promise<T>,
): Promise<T | { forbidden: true; permission: string }> {
  const helpers = await authz();
  try {
    await helpers.assertPermission(context, permission);
  } catch {
    return { forbidden: true as const, permission };
  }
  return run(helpers);
}

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function maxUploadBytes(supabase: any): Promise<number> {
  const { data } = await supabase
    .from("system_settings")
    .select("value")
    .eq("key", "product_file_max_mb")
    .maybeSingle();
  const mb = Number(data?.value ?? DEFAULT_MAX_MB);
  return (Number.isFinite(mb) && mb > 0 ? mb : DEFAULT_MAX_MB) * 1024 * 1024;
}

function safeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120) || "file";
}

/** Pastikan mutasi file/stok lewat form admin hanya berlaku untuk produk platform non-reseller. */
async function assertPlatformProductEditable(sb: any, productId: string): Promise<string | null> {
  const { data: product, error } = await sb
    .from("digital_products")
    .select("id, store_id, reseller_catalog_id, deleted_at")
    .eq("id", productId)
    .maybeSingle();
  if (error || !product || product.deleted_at) return "Produk tidak ditemukan.";
  if (product.store_id != null) {
    return "Produk milik seller tidak dapat diubah berkas atau stoknya dari halaman ini.";
  }
  if (product.reseller_catalog_id != null) {
    return "Produk reseller otomatis dikelola melalui sistem supplier, bukan stok manual.";
  }
  return null;
}

/** Daftar berkas master sebuah produk (histori versi). */
export const listProductFiles = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ productId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "products.view", async () => {
      const sb = await admin();
      const { data: product } = await sb
        .from("digital_products")
        .select("delivery_mode, code_kind, available_stock")
        .eq("id", data.productId)
        .maybeSingle();
      const { data: rows, error } = await sb
        .from("digital_product_files")
        .select(
          "id, storage_path, original_name, mime_type, size_bytes, version, is_active, created_at, assigned_entitlement_id, assigned_at",
        )
        .eq("product_id", data.productId)
        .order("created_at", { ascending: false });
      const meta = {
        deliveryMode: (product?.delivery_mode === "code"
          ? product.code_kind === "account"
            ? "account"
            : "code"
          : (product?.delivery_mode ?? "shared")) as DeliveryChoice,
        availableStock: Number(product?.available_stock ?? 0),
      };
      if (error)
        return {
          forbidden: false as const,
          items: [],
          ...meta,
          error: "Berkas produk tidak dapat dimuat.",
        };
      return {
        forbidden: false as const,
        items: rows ?? [],
        ...meta,
        error: null as string | null,
      };
    }),
  );

/** Mengubah mode pengiriman: berkas bersama, stok berkas unik, kode/link, atau akun. */
export const setProductDeliveryMode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        mode: z.enum(["shared", "unique", "code", "account"]),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "products.update", async (helpers) => {
      const sb = await admin();
      const guardMsg = await assertPlatformProductEditable(sb, data.productId);
      if (guardMsg) return { ok: false as const, message: guardMsg };
      const isAccount = data.mode === "account";
      const { error } = await sb
        .from("digital_products")
        .update({
          delivery_mode: isAccount ? "code" : data.mode,
          code_kind: isAccount ? "account" : "code",
        })
        .eq("id", data.productId)
        .is("store_id", null)
        .is("reseller_catalog_id", null);
      if (error) return { ok: false as const, message: "Gagal mengubah mode pengiriman." };

      // Catatan: saat beralih ke mode unik, berkas yang sebelumnya dinonaktifkan
      // sengaja TIDAK diaktifkan ulang agar versi lama tidak ikut terjual.
      // Admin dapat mengaktifkan berkas lama secara manual dari dialog berkas.
      await helpers.writeAudit(context as Ctx, {
        action: "product.delivery_mode",
        entityType: "digital_product",
        entityId: data.productId,
        after: { delivery_mode: data.mode },
      });
      const messages: Record<DeliveryChoice, string> = {
        shared: "Mode berkas bersama aktif.",
        unique:
          "Mode stok unik aktif. Berkas nonaktif tidak ikut dijual, aktifkan manual bila ingin dijadikan stok.",
        code: "Mode kode/link aktif. Tambahkan stok kode di bawah.",
        account: "Mode akun aktif. Tambahkan stok akun di bawah.",
      };
      return { ok: true as const, message: messages[data.mode] };
    }),
  );

/** Menambah stok kode/akun produk (admin). Pesanan yang menunggu stok langsung dipenuhi. */
export const ingestProductStockCodes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        codes: z.array(z.string().min(1).max(2000)).min(1).max(500),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "products.update", async (helpers) => {
      const sb = await admin();
      const guardMsg = await assertPlatformProductEditable(sb, data.productId);
      if (guardMsg) return { ok: false as const, message: guardMsg };
      const { data: result, error } = await sb.rpc("ingest_stock_codes", {
        _product_id: data.productId,
        _codes: data.codes,
        _source: "admin",
      });
      if (error) {
        const notCode = error.message.includes("PRODUCT_NOT_CODE_MODE");
        return {
          ok: false as const,
          message: notCode ? "Ubah mode pengiriman ke Kode/Link atau Akun dulu." : "Stok gagal disimpan.",
        };
      }
      const r = result as { inserted: number; duplicate: number; fulfilled: number };
      await helpers.writeAudit(context as Ctx, {
        action: "product.stock_codes.ingest",
        entityType: "digital_product",
        entityId: data.productId,
        after: { inserted: r.inserted, duplicate: r.duplicate, fulfilled: r.fulfilled },
      });
      if (r.fulfilled > 0) {
        void import("./wa-dispatch.server")
          .then(({ dispatchWhatsAppOrders }) => dispatchWhatsAppOrders(10))
          .catch(() => {});
      }
      const parts = [`${r.inserted} stok ditambahkan`];
      if (r.duplicate) parts.push(`${r.duplicate} duplikat dilewati`);
      if (r.fulfilled) parts.push(`${r.fulfilled} pesanan yang menunggu langsung terkirim`);
      return { ok: true as const, message: `${parts.join(", ")}.` };
    }),
  );

/** Daftar stok kode/akun produk (admin). Isi akun tidak dikirim; hanya login untuk identifikasi. */
export const listProductStockCodes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ productId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "products.view", async () => {
      const sb = await admin();
      const { data: rows } = await sb
        .from("product_stock_codes")
        .select("id, code, status, created_at, assigned_at")
        .eq("product_id", data.productId)
        .order("created_at", { ascending: false })
        .limit(200);
      return { items: (rows ?? []).map(maskStockRow) };
    }),
  );

/** Hapus satu stok yang belum terjual (admin). */
export const deleteProductStockCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "products.update", async (helpers) => {
      const sb = await admin();
      const { data: codeRow } = await sb
        .from("product_stock_codes")
        .select("id, product_id, status")
        .eq("id", data.id)
        .maybeSingle();
      if (!codeRow) return { ok: false as const, message: "Stok tidak ditemukan." };
      const guardMsg = await assertPlatformProductEditable(sb, codeRow.product_id);
      if (guardMsg) return { ok: false as const, message: guardMsg };
      const { data: rows, error } = await sb
        .from("product_stock_codes")
        .delete()
        .eq("id", data.id)
        .eq("status", "available")
        .select("id");
      if (error || !rows?.length) return { ok: false as const, message: "Stok terjual tidak bisa dihapus." };
      await helpers.writeAudit(context as Ctx, {
        action: "product.stock_code.delete",
        entityType: "digital_product",
        entityId: codeRow.product_id,
        after: { stock_code_id: data.id },
      });
      return { ok: true as const, message: "Stok dihapus." };
    }),
  );

/** Membuat signed upload URL ke bucket privat product-files. */
export const createProductFileUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        filename: z.string().min(1).max(180),
        sizeBytes: z.number().int().positive(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "products.update", async () => {
      const sb = await admin();
      const guardMsg = await assertPlatformProductEditable(sb, data.productId);
      if (guardMsg) return { ok: false as const, message: guardMsg };
      const limit = await maxUploadBytes(sb);
      if (data.sizeBytes > limit) {
        return {
          ok: false as const,
          message: `Ukuran berkas melebihi batas ${Math.round(limit / 1024 / 1024)} MB.`,
        };
      }
      const path = `${data.productId}/${Date.now()}-${safeName(data.filename)}`;
      const { data: signed, error } = await sb.storage.from(BUCKET).createSignedUploadUrl(path);
      if (error || !signed) {
        console.error("[product-files] gagal membuat signed upload:", error?.message);
        return { ok: false as const, message: "Gagal menyiapkan unggahan. Coba lagi." };
      }
      return { ok: true as const, path, token: signed.token, bucket: BUCKET };
    }),
  );

/** Mencatat berkas yang sudah terunggah sebagai versi produk. */
export const registerProductFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        path: z.string().min(3).max(400),
        originalName: z.string().min(1).max(180),
        mimeType: z.string().max(120).nullable().optional(),
        sizeBytes: z.number().int().nonnegative(),
        version: z.string().min(1).max(40),
        makeActive: z.boolean().default(true),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "products.update", async (helpers) => {
      const sb = await admin();
      const guardMsg = await assertPlatformProductEditable(sb, data.productId);
      if (guardMsg) return { ok: false as const, message: guardMsg };
      if (!data.path.startsWith(`${data.productId}/`)) {
        return { ok: false as const, message: "Jalur berkas tidak valid." };
      }
      const { data: objects } = await sb.storage
        .from(BUCKET)
        .list(data.productId, { search: data.path.split("/").slice(1).join("/") });
      if (!objects || objects.length === 0) {
        return { ok: false as const, message: "Berkas belum terunggah sepenuhnya." };
      }
      // Metadata dari klien adalah klaim; ukuran dan tipe sebenarnya dibaca dari objek.
      const fileName = data.path.split("/").pop() ?? "";
      const object = objects.find((entry) => entry.name === fileName);
      const actualSize = Number((object?.metadata as { size?: number } | null)?.size ?? 0);
      const actualMime = String((object?.metadata as { mimetype?: string } | null)?.mimetype ?? "");
      if (actualSize < 1) {
        return { ok: false as const, message: "Ukuran berkas tidak dapat dibaca. Unggah ulang." };
      }
      if (data.sizeBytes !== actualSize) {
        return {
          ok: false as const,
          message: "Ukuran berkas tidak cocok dengan berkas yang diunggah.",
        };
      }

      const { data: product } = await sb
        .from("digital_products")
        .select("delivery_mode")
        .eq("id", data.productId)
        .maybeSingle();
      const unique = (product?.delivery_mode ?? "shared") === "unique";

      if (data.makeActive && !unique) {
        await sb
          .from("digital_product_files")
          .update({ is_active: false })
          .eq("product_id", data.productId);
      }

      const { data: inserted, error } = await sb
        .from("digital_product_files")
        .insert({
          product_id: data.productId,
          storage_path: data.path,
          original_name: data.originalName,
          mime_type: actualMime || data.mimeType || null,
          size_bytes: actualSize,
          version: data.version,
          is_active: unique ? true : data.makeActive,
        })
        .select("id")
        .single();

      if (error) {
        console.error("[product-files] gagal menyimpan berkas:", error.message);
        return { ok: false as const, message: "Gagal menyimpan berkas produk." };
      }

      if (data.makeActive && !unique) {
        await sb
          .from("digital_products")
          .update({ version: data.version })
          .eq("id", data.productId);
      }

      let fulfilled = 0;
      if (unique) {
        try {
          const { data: sweepCount } = await (sb as any).rpc("fulfill_waiting_unique_file_orders", {
            _product_id: data.productId,
          });
          fulfilled = Number(sweepCount ?? 0);
        } catch {
          // Sweep bersifat best-effort bila RPC belum terpasang di DB.
        }
      }

      await helpers.writeAudit(context as Ctx, {
        action: "product_file.upload",
        entityType: "digital_product",
        entityId: data.productId,
        after: {
          file_id: inserted?.id,
          version: data.version,
          size_bytes: data.sizeBytes,
          fulfilled,
        },
      });

      return {
        ok: true as const,
        message: unique
          ? fulfilled > 0
            ? `Berkas ${data.originalName} ditambahkan ke stok dan ${fulfilled} pesanan tertunda langsung terpenuhi.`
            : `Berkas ${data.originalName} ditambahkan ke stok.`
          : `Versi ${data.version} tersimpan.`,
      };
    }),
  );

/** Mengaktifkan atau menonaktifkan versi berkas. */
export const setProductFileActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ fileId: z.string().uuid(), isActive: z.boolean() }).parse(data),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "products.update", async (helpers) => {
      const sb = await admin();
      const { data: file } = await sb
        .from("digital_product_files")
        .select("id, product_id, version, assigned_entitlement_id")
        .eq("id", data.fileId)
        .maybeSingle();
      if (!file) return { ok: false as const, message: "Berkas tidak ditemukan." };
      const guardMsg = await assertPlatformProductEditable(sb, file.product_id);
      if (guardMsg) return { ok: false as const, message: guardMsg };
      if (file.assigned_entitlement_id) {
        return {
          ok: false as const,
          message: "Berkas ini sudah terkunci untuk pembeli dan tidak dapat diubah.",
        };
      }

      const { data: product } = await sb
        .from("digital_products")
        .select("delivery_mode")
        .eq("id", file.product_id)
        .maybeSingle();
      const unique = (product?.delivery_mode ?? "shared") === "unique";

      if (data.isActive && !unique) {
        await sb
          .from("digital_product_files")
          .update({ is_active: false })
          .eq("product_id", file.product_id);
        await sb
          .from("digital_products")
          .update({ version: file.version })
          .eq("id", file.product_id);
      }
      const { error } = await sb
        .from("digital_product_files")
        .update({ is_active: data.isActive })
        .eq("id", data.fileId);
      if (error) return { ok: false as const, message: "Gagal memperbarui status berkas." };

      let fulfilled = 0;
      if (data.isActive && unique) {
        try {
          const { data: sweepCount } = await (sb as any).rpc("fulfill_waiting_unique_file_orders", {
            _product_id: file.product_id,
          });
          fulfilled = Number(sweepCount ?? 0);
        } catch {
          // Sweep bersifat best-effort bila RPC belum terpasang di DB.
        }
      }

      await helpers.writeAudit(context as Ctx, {
        action: data.isActive ? "product_file.activate" : "product_file.deactivate",
        entityType: "digital_product",
        entityId: file.product_id,
        after: { file_id: data.fileId, fulfilled },
      });
      return {
        ok: true as const,
        message: data.isActive
          ? fulfilled > 0
            ? `Versi diaktifkan dan ${fulfilled} pesanan tertunda terpenuhi.`
            : "Versi diaktifkan."
          : "Versi dinonaktifkan.",
      };
    }),
  );

/** Menghapus versi berkas beserta objek storage-nya. */
export const deleteProductFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ fileId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "products.delete", async (helpers) => {
      const sb = await admin();
      const { data: file } = await sb
        .from("digital_product_files")
        .select("id, product_id, storage_path, assigned_entitlement_id")
        .eq("id", data.fileId)
        .maybeSingle();
      if (!file) return { ok: false as const, message: "Berkas tidak ditemukan." };
      const guardMsg = await assertPlatformProductEditable(sb, file.product_id);
      if (guardMsg) return { ok: false as const, message: guardMsg };
      if (file.assigned_entitlement_id) {
        return {
          ok: false as const,
          message: "Berkas sudah dimiliki pembeli dan tidak dapat dihapus.",
        };
      }

      await sb.storage.from(BUCKET).remove([file.storage_path]);
      const { error } = await sb.from("digital_product_files").delete().eq("id", data.fileId);
      if (error) return { ok: false as const, message: "Gagal menghapus berkas." };

      await helpers.writeAudit(context as Ctx, {
        action: "product_file.delete",
        entityType: "digital_product",
        entityId: file.product_id,
        after: { file_id: data.fileId, storage_path: file.storage_path },
      });
      return { ok: true as const, message: "Berkas dihapus." };
    }),
  );

/** Histori unduhan milik customer yang sedang login. */
export const listMyDownloadLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await (context as Ctx).supabase
      .from("download_logs")
      .select("id, entitlement_id, downloaded_at")
      .order("downloaded_at", { ascending: false })
      .limit(50);
    if (error) return { items: [], error: "Histori unduhan tidak dapat dimuat." as const };
    return { items: data ?? [], error: null };
  });
