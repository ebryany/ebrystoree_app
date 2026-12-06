import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  MAX_TESTIMONIAL_PROOFS,
  sortTestimonialProofs,
  testimonialProofInputSchema,
  type TestimonialProofRecord,
} from "./testimonial-proofs";

type Ctx = { supabase: any; userId: string };

const authz = () => import("./authz.server");
const storage = () => import("./testimonial-proofs.server");
const limiter = () => import("./rate-limit.server");

async function guard<T>(context: Ctx, permission: string, run: () => Promise<T>) {
  const helpers = await authz();
  try {
    await helpers.assertPermission(context, permission);
  } catch {
    return { forbidden: true as const, permission };
  }
  return run();
}

/* --------------------------- Publik (Home) --------------------------- */

export const listPublicTestimonialProofs = createServerFn({ method: "GET" }).handler(async () => {
  const { readPublicTestimonialProofs } = await storage();
  return readPublicTestimonialProofs();
});

/* --------------------------- Admin CRUD --------------------------- */

export const listAdminTestimonialProofs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    guard(context as Ctx, "settings.website.view", async () => {
      try {
        const { readAdminTestimonialProofs } = await storage();
        const { items, updatedAt } = await readAdminTestimonialProofs();
        return { items, updatedAt, error: null };
      } catch {
        return {
          items: [] as TestimonialProofRecord[],
          updatedAt: null,
          error: "Bukti testimoni tidak dapat dimuat.",
        };
      }
    }),
  );

const uploadProofPayload = z
  .object({
    name: z.string().trim().min(1).max(200),
    data: z.string().min(1).max(4_200_000),
  })
  .strict();

export const uploadTestimonialProofImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => uploadProofPayload.parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "settings.website.update", async () => {
      const rl = await (await limiter()).enforceRateLimit(
        (context as Ctx).userId,
        "admin.testimonial.upload",
      );
      if (rl) return { ok: false as const, error: rl.error };

      const { persistCatalogImage } = await import("./banner-upload.server");
      const result = await persistCatalogImage(data.data, "testimonials/proofs");
      if (!result.ok) return { ok: false as const, error: result.error };
      return { ok: true as const, url: result.url, error: null };
    }),
  );

export const saveTestimonialProof = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => testimonialProofInputSchema.parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "settings.website.update", async () => {
      const rl = await (await limiter()).enforceRateLimit(
        (context as Ctx).userId,
        "admin.testimonial.write",
      );
      if (rl) return { ok: false as const, error: rl.error };

      const store = await storage();
      const helpers = await authz();
      const { items } = await store.readAdminTestimonialProofs();
      const nowIso = new Date().toISOString();

      const existingIdx = data.id ? items.findIndex((row) => row.id === data.id) : -1;
      let nextItems: TestimonialProofRecord[];
      let savedRecord: TestimonialProofRecord;
      let previousImageUrl: string | null = null;

      if (existingIdx >= 0) {
        const before = items[existingIdx];
        previousImageUrl = before.image_url !== data.imageUrl ? before.image_url : null;
        savedRecord = {
          ...before,
          customer_name: data.customerName,
          customer_role: data.customerRole,
          product_name: data.productName,
          category: data.category,
          channel: data.channel,
          rating: data.rating,
          quote: data.quote,
          image_url: data.imageUrl,
          proof_date: data.proofDate,
          is_featured: data.isFeatured,
          is_active: data.isActive,
          sort_order: data.sortOrder ?? before.sort_order,
          updated_at: nowIso,
        };
        nextItems = items.map((row, idx) => (idx === existingIdx ? savedRecord : row));
      } else {
        if (items.length >= MAX_TESTIMONIAL_PROOFS) {
          return {
            ok: false as const,
            error: `Maksimal ${MAX_TESTIMONIAL_PROOFS} bukti testimoni. Hapus item lama sebelum menambah yang baru.`,
          };
        }
        const nextOrder =
          data.sortOrder ??
          (items.length > 0 ? Math.max(...items.map((r) => r.sort_order)) + 1 : 0);
        savedRecord = {
          id: crypto.randomUUID(),
          customer_name: data.customerName,
          customer_role: data.customerRole,
          product_name: data.productName,
          category: data.category,
          channel: data.channel,
          rating: data.rating,
          quote: data.quote,
          image_url: data.imageUrl,
          proof_date: data.proofDate,
          is_featured: data.isFeatured,
          is_active: data.isActive,
          sort_order: nextOrder,
          created_at: nowIso,
          updated_at: nowIso,
        };
        nextItems = [...items, savedRecord];
      }

      const sorted = sortTestimonialProofs(nextItems);
      try {
        await store.writeTestimonialProofs(sorted);
      } catch {
        return { ok: false as const, error: "Bukti testimoni gagal disimpan." };
      }

      if (previousImageUrl) {
        await store.removeOrphanedTestimonialImage(previousImageUrl, sorted);
      }

      await helpers.writeAudit(context as Ctx, {
        action: existingIdx >= 0 ? "testimonial_proof_updated" : "testimonial_proof_created",
        entityType: "testimonial_proof",
        entityId: savedRecord.id,
        after: {
          customer_name: savedRecord.customer_name,
          product_name: savedRecord.product_name,
          category: savedRecord.category,
          channel: savedRecord.channel,
          is_featured: savedRecord.is_featured,
          is_active: savedRecord.is_active,
        },
        reason: existingIdx >= 0 ? "Memperbarui bukti testimoni Home" : "Menambah bukti testimoni Home",
      });

      return {
        ok: true as const,
        item: savedRecord,
        message:
          existingIdx >= 0
            ? "Bukti testimoni berhasil diperbarui."
            : "Bukti testimoni berhasil ditambahkan.",
      };
    }),
  );

const toggleProofPayload = z
  .object({
    id: z.string().uuid(),
    field: z.enum(["isActive", "isFeatured"]),
    value: z.boolean(),
  })
  .strict();

export const toggleTestimonialProof = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => toggleProofPayload.parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "settings.website.update", async () => {
      const rl = await (await limiter()).enforceRateLimit(
        (context as Ctx).userId,
        "admin.testimonial.write",
      );
      if (rl) return { ok: false as const, error: rl.error };

      const store = await storage();
      const helpers = await authz();
      const { items } = await store.readAdminTestimonialProofs();
      const target = items.find((row) => row.id === data.id);
      if (!target) return { ok: false as const, error: "Bukti testimoni tidak ditemukan." };

      const nowIso = new Date().toISOString();
      const updated: TestimonialProofRecord = {
        ...target,
        is_active: data.field === "isActive" ? data.value : target.is_active,
        is_featured: data.field === "isFeatured" ? data.value : target.is_featured,
        updated_at: nowIso,
      };
      const sorted = sortTestimonialProofs(
        items.map((row) => (row.id === data.id ? updated : row)),
      );

      try {
        await store.writeTestimonialProofs(sorted);
      } catch {
        return { ok: false as const, error: "Status bukti testimoni gagal diperbarui." };
      }

      await helpers.writeAudit(context as Ctx, {
        action: "testimonial_proof_toggled",
        entityType: "testimonial_proof",
        entityId: target.id,
        before: { is_active: target.is_active, is_featured: target.is_featured },
        after: { is_active: updated.is_active, is_featured: updated.is_featured },
        reason: `field=${data.field}`,
      });

      return { ok: true as const, item: updated };
    }),
  );

const deleteProofPayload = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

export const deleteTestimonialProof = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => deleteProofPayload.parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "settings.website.update", async () => {
      const rl = await (await limiter()).enforceRateLimit(
        (context as Ctx).userId,
        "admin.testimonial.write",
      );
      if (rl) return { ok: false as const, error: rl.error };

      const store = await storage();
      const helpers = await authz();
      const { items } = await store.readAdminTestimonialProofs();
      const target = items.find((row) => row.id === data.id);
      if (!target) return { ok: false as const, error: "Bukti testimoni tidak ditemukan." };

      const remaining = items.filter((row) => row.id !== data.id);
      try {
        await store.writeTestimonialProofs(remaining);
      } catch {
        return { ok: false as const, error: "Bukti testimoni gagal dihapus." };
      }

      await store.removeOrphanedTestimonialImage(target.image_url, remaining);

      await helpers.writeAudit(context as Ctx, {
        action: "testimonial_proof_deleted",
        entityType: "testimonial_proof",
        entityId: target.id,
        before: {
          customer_name: target.customer_name,
          product_name: target.product_name,
        },
        reason: "Menghapus bukti testimoni Home",
      });

      return { ok: true as const, message: "Bukti testimoni berhasil dihapus." };
    }),
  );
