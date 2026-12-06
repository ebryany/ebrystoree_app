import {
  extractTestimonialStoragePath,
  normalizeStoredTestimonialProofs,
  TESTIMONIAL_PROOF_SETTING_KEY,
  toPublicTestimonialProof,
  type PublicTestimonialProof,
  type TestimonialProofRecord,
} from "./testimonial-proofs";

const PUBLIC_TTL_MS = 30_000;

type PublicProofsPayload = {
  items: PublicTestimonialProof[];
  total: number;
};

let publicCache: { at: number; value: PublicProofsPayload } | null = null;
let publicInflight: Promise<PublicProofsPayload> | null = null;

export function clearPublicTestimonialProofsCache() {
  publicCache = null;
  publicInflight = null;
}

/** Baca daftar penuh bukti testimoni (khusus admin sesudah validasi RBAC). */
export async function readAdminTestimonialProofs(): Promise<{
  items: TestimonialProofRecord[];
  updatedAt: string | null;
}> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await (supabaseAdmin as any)
    .from("system_settings")
    .select("value, updated_at")
    .eq("key", TESTIMONIAL_PROOF_SETTING_KEY)
    .maybeSingle();

  if (error) {
    console.error("[testimonial-proofs] gagal membaca setting admin:", error.message);
    throw new Error("Bukti testimoni tidak dapat dimuat.");
  }

  return {
    items: normalizeStoredTestimonialProofs(data?.value),
    updatedAt: typeof data?.updated_at === "string" ? data.updated_at : null,
  };
}

/** Simpan daftar bukti testimoni secara privat (`is_public = false`) lalu segarkan cache publik. */
export async function writeTestimonialProofs(items: TestimonialProofRecord[]): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await (supabaseAdmin as any).from("system_settings").upsert(
    {
      key: TESTIMONIAL_PROOF_SETTING_KEY,
      value: items,
      description: "Daftar bukti testimoni resmi Ebrystore untuk halaman Home",
      is_public: false,
    },
    { onConflict: "key" },
  );

  if (error) {
    console.error("[testimonial-proofs] gagal menyimpan setting:", error.message);
    throw new Error("Bukti testimoni gagal disimpan.");
  }
  clearPublicTestimonialProofsCache();
}

/** Hapus file gambar bukti yang tidak lagi dipakai item mana pun (khusus prefix `testimonials/proofs/`). */
export async function removeOrphanedTestimonialImage(
  candidateUrl: string | null | undefined,
  remainingItems: ReadonlyArray<TestimonialProofRecord>,
): Promise<void> {
  if (!candidateUrl) return;
  const trimmed = candidateUrl.trim();
  if (!trimmed || remainingItems.some((item) => item.image_url === trimmed)) return;
  const storagePath = extractTestimonialStoragePath(trimmed);
  if (!storagePath) return;

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.storage.from("catalog-images").remove([storagePath]);
  } catch (e) {
    console.warn(
      "[testimonial-proofs] gagal membersihkan file storage yatim:",
      (e as Error).message,
    );
  }
}

async function fetchPublicTestimonialProofs(): Promise<PublicProofsPayload> {
  try {
    const { items } = await readAdminTestimonialProofs();
    const active = items.filter((item) => item.is_active).map(toPublicTestimonialProof);
    return { items: active, total: active.length };
  } catch (e) {
    console.error("[testimonial-proofs] gagal membaca data publik:", (e as Error).message);
    return { items: [], total: 0 };
  }
}

/** Pembacaan publik untuk Halaman Home dengan cache 30 detik + singleflight anti-stampede. */
export async function readPublicTestimonialProofs(): Promise<PublicProofsPayload> {
  if (publicCache && Date.now() - publicCache.at < PUBLIC_TTL_MS) return publicCache.value;
  if (publicInflight) return publicInflight;

  publicInflight = fetchPublicTestimonialProofs()
    .then((value) => {
      publicCache = { at: Date.now(), value };
      return value;
    })
    .finally(() => {
      publicInflight = null;
    });

  return publicInflight;
}
