import { createHash } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";

import {
  computePlatformRatingSummary,
  maskPublicBuyerName,
  normalizePlatformRatingTags,
  sanitizePublicOrderItemTitle,
  submitPlatformRatingSchema,
  type PlatformRatingSummary,
  type PublicPlatformRating,
  type PublicPlatformRatingsPayload,
  type PublicRecentOrder,
  type PublicRecentOrderKind,
} from "./community-proof";
import { serviceMediaUrl } from "./marketplace-service";
import { isRenderableImageUrl } from "./utils";

type UntypedClient = import("@supabase/supabase-js").SupabaseClient;

const EMPTY_SUMMARY: PlatformRatingSummary = computePlatformRatingSummary([]);

const PAID_ORDER_STATUSES = ["paid", "processing", "delivered", "completed"] as const;

async function getAdminDb(): Promise<UntypedClient> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as UntypedClient;
}

/**
 * Ambil ID pengguna login secara opsional dari header Authorization (tanpa menolak pengunjung publik).
 * Diverifikasi langsung terhadap Supabase Auth di server, tidak pernah percaya payload klien.
 */
async function getOptionalViewerId(): Promise<string | null> {
  try {
    const { getRequest } = await import("@tanstack/react-start/server");
    const authHeader = getRequest()?.headers?.get("authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
    const token = authHeader.slice(7).trim();
    if (!token || token.split(".").length !== 3) return null;
    const admin = await getAdminDb();
    const { data } = await admin.auth.getUser(token);
    return data?.user?.id ?? null;
  } catch {
    return null;
  }
}

function isMissingRelationError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = String(error.message ?? "");
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /platform_ratings/i.test(msg) && /(does not exist|Could not find the table)/i.test(msg)
  );
}

function hashClientIp(ip: string): string {
  const pepper = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "ebry-public-rating").slice(0, 16);
  return createHash("sha256").update(`${pepper}:${ip}`).digest("hex").slice(0, 32);
}

function mapPlatformRatingRow(row: Record<string, unknown>): PublicPlatformRating {
  return {
    id: String(row.id),
    reviewerName: String(row.reviewer_name ?? "Pengguna Ebrystore"),
    reviewerRole: typeof row.reviewer_role === "string" && row.reviewer_role.trim()
      ? row.reviewer_role.trim()
      : null,
    rating: Math.max(1, Math.min(5, Math.round(Number(row.rating ?? 5)))),
    comment: typeof row.comment === "string" && row.comment.trim() ? row.comment.trim() : null,
    tags: normalizePlatformRatingTags(row.tags),
    isVerifiedBuyer: Boolean(row.is_verified_buyer),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
  };
}

function resolveOrderKind(
  orderType: string | null | undefined,
  itemType: string | null | undefined,
): PublicRecentOrderKind {
  const combined = `${orderType ?? ""} ${itemType ?? ""}`.toLowerCase();
  if (combined.includes("ppob") || combined.includes("digiflazz") || combined.includes("pulsa")) {
    return "ppob";
  }
  if (combined.includes("service") || combined.includes("jasa") || combined.includes("po")) {
    return "service";
  }
  return "product";
}

/**
 * Daftar pembeli nyata terbaru di Ebrystore untuk notifikasi sosial saat scroll.
 * - Mengambil pesanan nyata non-test yang sudah dibayar/diproses/selesai.
 * - Privasi ketat: nama pembeli disamarkan ("Andi P."), nomor HP/PLN/email dibersihkan,
 *   dan tidak ada UUID order, nomor transaksi, maupun nominal yang dikirim ke browser.
 * - Dilindungi cache L1/L2 Valkey (SWR + Stale-on-Error) + Circuit Breaker.
 */
export const listPublicRecentOrders = createServerFn({ method: "GET" }).handler(async () => {
  const { getOrLoad } = await import("./server-cache.server");
  const { getCircuitBreaker } = await import("./circuit-breaker.server");
  const breaker = getCircuitBreaker("public:recent-orders", {
    failureThreshold: 4,
    openDurationMs: 20_000,
  });

  try {
    return await getOrLoad(
      "catalog:recent-orders",
      "v1",
      60_000,
      () =>
        breaker.execute(async () => {
          const admin = await getAdminDb();

          const { data: orderRows, error: orderErr } = await admin
            .from("orders")
            .select("id, user_id, status, order_type, paid_at, completed_at, created_at")
            .in("status", [...PAID_ORDER_STATUSES])
            .eq("is_test_data", false)
            .order("paid_at", { ascending: false, nullsFirst: false })
            .order("created_at", { ascending: false })
            .limit(24);

          if (orderErr) {
            console.error("[community-proof] listPublicRecentOrders orders gagal:", orderErr.message);
            return { items: [] as PublicRecentOrder[] };
          }

          const orders = (orderRows ?? []) as Array<{
            id: string;
            user_id: string | null;
            status: string;
            order_type: string | null;
            paid_at: string | null;
            completed_at: string | null;
            created_at: string;
          }>;

          if (orders.length === 0) {
            return { items: [] as PublicRecentOrder[] };
          }

          const orderIds = orders.map((o) => o.id);
          const userIds = Array.from(
            new Set(orders.map((o) => o.user_id).filter((id): id is string => Boolean(id))),
          );

          const [{ data: itemRows }, { data: profileRows }] = await Promise.all([
            admin
              .from("order_items")
              .select(
                "order_id, item_type, name_snapshot, product_id, marketplace_service_id, store_name_snapshot",
              )
              .in("order_id", orderIds),
            userIds.length > 0
              ? admin.from("profiles").select("id, full_name").in("id", userIds)
              : Promise.resolve({ data: [] as Array<{ id: string; full_name: string | null }> }),
          ]);

          const firstItemByOrder = new Map<
            string,
            {
              item_type: string | null;
              name_snapshot: string | null;
              product_id: string | null;
              marketplace_service_id: string | null;
              store_name_snapshot: string | null;
            }
          >();
          for (const row of (itemRows ?? []) as Array<{
            order_id: string;
            item_type: string | null;
            name_snapshot: string | null;
            product_id: string | null;
            marketplace_service_id: string | null;
            store_name_snapshot: string | null;
          }>) {
            if (!firstItemByOrder.has(row.order_id)) {
              firstItemByOrder.set(row.order_id, row);
            }
          }

          const profileNameById = new Map<string, string | null>();
          for (const p of (profileRows ?? []) as Array<{ id: string; full_name: string | null }>) {
            profileNameById.set(p.id, p.full_name);
          }

          const productIds = Array.from(
            new Set(
              Array.from(firstItemByOrder.values())
                .map((it) => it.product_id)
                .filter((id): id is string => Boolean(id)),
            ),
          );
          const serviceIds = Array.from(
            new Set(
              Array.from(firstItemByOrder.values())
                .map((it) => it.marketplace_service_id)
                .filter((id): id is string => Boolean(id)),
            ),
          );

          const [{ data: productRows }, { data: serviceRows }] = await Promise.all([
            productIds.length > 0
              ? admin
                  .from("digital_products")
                  .select("id, slug, thumbnail_url")
                  .in("id", productIds)
                  .eq("status", "published")
                  .eq("moderation_status", "approved")
                  .is("deleted_at", null)
              : Promise.resolve({
                  data: [] as Array<{ id: string; slug: string; thumbnail_url: string | null }>,
                }),
            serviceIds.length > 0
              ? admin
                  .from("marketplace_services")
                  .select("id, media, store:stores!inner(status)")
                  .in("id", serviceIds)
                  .eq("status", "approved")
                  .eq("store.status", "active")
              : Promise.resolve({
                  data: [] as Array<{ id: string; media: unknown }>,
                }),
          ]);

          const productMap = new Map<string, { slug: string; thumbnail_url: string | null }>();
          for (const p of (productRows ?? []) as Array<{
            id: string;
            slug: string;
            thumbnail_url: string | null;
          }>) {
            productMap.set(p.id, { slug: p.slug, thumbnail_url: p.thumbnail_url });
          }

          const serviceMap = new Map<string, { id: string; thumbnail_url: string | null }>();
          for (const s of (serviceRows ?? []) as Array<{ id: string; media: unknown }>) {
            const mediaList = Array.isArray(s.media)
              ? (s.media as Array<{ kind?: string; path?: string }>)
              : [];
            const cover = mediaList.find(
              (entry) => entry?.kind === "image" && typeof entry.path === "string" && entry.path.trim(),
            );
            serviceMap.set(s.id, {
              id: s.id,
              thumbnail_url: cover?.path ? serviceMediaUrl(cover.path) : null,
            });
          }

          const results: PublicRecentOrder[] = [];
          const seenKeys = new Set<string>();

          for (const order of orders) {
            const firstItem = firstItemByOrder.get(order.id);
            const itemKind = resolveOrderKind(order.order_type, firstItem?.item_type);
            const buyerName = maskPublicBuyerName(
              order.user_id ? profileNameById.get(order.user_id) : null,
            );
            const itemTitle = sanitizePublicOrderItemTitle(firstItem?.name_snapshot, itemKind);

            // Hindari duplikasi persis berurutan agar notifikasi tetap segar
            const dedupeKey = `${buyerName.toLowerCase()}::${itemTitle.toLowerCase()}`;
            if (seenKeys.has(dedupeKey)) continue;
            seenKeys.add(dedupeKey);

            let href: string | null = null;
            let thumbnailUrl: string | null = null;

            if (itemKind === "ppob") {
              href = "/terasppob";
            } else if (firstItem?.product_id && productMap.has(firstItem.product_id)) {
              const prod = productMap.get(firstItem.product_id)!;
              href = `/produk/${prod.slug}`;
              if (isRenderableImageUrl(prod.thumbnail_url)) {
                thumbnailUrl = prod.thumbnail_url;
              }
            } else if (
              firstItem?.marketplace_service_id &&
              serviceMap.has(firstItem.marketplace_service_id)
            ) {
              const svc = serviceMap.get(firstItem.marketplace_service_id)!;
              href = `/jasa/${svc.id}`;
              if (isRenderableImageUrl(svc.thumbnail_url)) {
                thumbnailUrl = svc.thumbnail_url;
              }
            }

            const storeName =
              itemKind === "ppob"
                ? "TerasPPOB"
                : firstItem?.store_name_snapshot?.trim()
                  ? firstItem.store_name_snapshot.trim().slice(0, 40)
                  : null;

            const occurredAt = order.paid_at ?? order.completed_at ?? order.created_at;
            const opaqueHash = createHash("sha256")
              .update(`recent:${order.id}:${occurredAt}`)
              .digest("hex")
              .slice(0, 12);

            results.push({
              id: `ord-${opaqueHash}`,
              buyerName,
              itemTitle,
              itemKind,
              storeName,
              href,
              thumbnailUrl,
              occurredAt,
            });

            if (results.length >= 12) break;
          }

          return { items: results };
        }, 5_000),
      { staleTtlMs: 300_000, timeoutMs: 5_500 },
    );
  } catch (err) {
    console.error(
      "[community-proof] listPublicRecentOrders gagal:",
      err instanceof Error ? err.message : err,
    );
    return { items: [] as PublicRecentOrder[] };
  }
});

/**
 * Ambil ringkasan agregat dan daftar penilaian publik terhadap Ebrystore untuk halaman Home.
 * Jika pemanggil sudah login, turut mengembalikan `myRating` agar bisa diperbarui ulang.
 */
export const getPublicPlatformRatings = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicPlatformRatingsPayload> => {
    const { getOrLoad } = await import("./server-cache.server");
    const { getCircuitBreaker } = await import("./circuit-breaker.server");
    const breaker = getCircuitBreaker("public:platform-ratings", {
      failureThreshold: 4,
      openDurationMs: 20_000,
    });

    let publicData: {
      summary: PlatformRatingSummary;
      items: PublicPlatformRating[];
      setupPending: boolean;
      error: string | null;
    } = {
      summary: EMPTY_SUMMARY,
      items: [],
      setupPending: false,
      error: null,
    };

    try {
      publicData = await getOrLoad(
        "catalog:platform-ratings",
        "v1",
        30_000,
        () =>
          breaker.execute(async () => {
            const admin = await getAdminDb();

            const [{ data: feedRows, error: feedErr }, { data: statRows, error: statErr }] =
              await Promise.all([
                admin
                  .from("platform_ratings")
                  .select(
                    "id, reviewer_name, reviewer_role, rating, comment, tags, is_verified_buyer, created_at, updated_at",
                  )
                  .eq("is_visible", true)
                  .order("created_at", { ascending: false })
                  .limit(24),
                admin
                  .from("platform_ratings")
                  .select("rating, is_verified_buyer")
                  .eq("is_visible", true)
                  .limit(2000),
              ]);

            if (isMissingRelationError(feedErr) || isMissingRelationError(statErr)) {
              return {
                summary: EMPTY_SUMMARY,
                items: [] as PublicPlatformRating[],
                setupPending: true,
                error: null,
              };
            }

            if (feedErr || statErr) {
              console.error(
                "[community-proof] getPublicPlatformRatings gagal:",
                feedErr?.message ?? statErr?.message,
              );
              return {
                summary: EMPTY_SUMMARY,
                items: [] as PublicPlatformRating[],
                setupPending: false,
                error: "Penilaian Ebrystore sedang tidak dapat dimuat.",
              };
            }

            const items = ((feedRows ?? []) as Record<string, unknown>[]).map(mapPlatformRatingRow);
            const summary = computePlatformRatingSummary(
              (statRows ?? []) as Array<{ rating: number; is_verified_buyer?: boolean }>,
            );

            return {
              summary,
              items,
              setupPending: false,
              error: null,
            };
          }, 5_000),
        {
          staleTtlMs: 180_000,
          timeoutMs: 5_500,
          shouldCache: (val) => !val.error && !val.setupPending,
        },
      );
    } catch (err) {
      console.error(
        "[community-proof] getPublicPlatformRatings exception:",
        err instanceof Error ? err.message : err,
      );
      publicData = {
        summary: EMPTY_SUMMARY,
        items: [],
        setupPending: false,
        error: "Penilaian Ebrystore sedang tidak dapat dimuat.",
      };
    }

    let myRating: PublicPlatformRating | null = null;
    if (!publicData.setupPending && !publicData.error) {
      const viewerId = await getOptionalViewerId();
      if (viewerId) {
        try {
          const admin = await getAdminDb();
          const { data: mine } = await admin
            .from("platform_ratings")
            .select(
              "id, reviewer_name, reviewer_role, rating, comment, tags, is_verified_buyer, created_at, updated_at",
            )
            .eq("user_id", viewerId)
            .maybeSingle();
          if (mine) {
            myRating = mapPlatformRatingRow(mine as Record<string, unknown>);
          }
        } catch {
          // Non-fatal: data publik tetap tampil
        }
      }
    }

    return {
      ...publicData,
      myRating,
    };
  },
);

/**
 * Kirim atau perbarui penilaian publik untuk platform Ebrystore.
 * - Terbuka untuk pengunjung publik (tanpa login) maupun pengguna login.
 * - Validasi skema Zod `.strict()`, honeypot anti-bot, rate limit fail-closed per IP,
 *   deduplikasi tamu 12 jam per hash IP, dan verifikasi status "Pembeli Terverifikasi"
 *   murni di server dari riwayat pesanan nyata.
 */
export const submitPublicPlatformRating = createServerFn({ method: "POST" })
  .validator((data: unknown) => submitPlatformRatingSchema.parse(data))
  .handler(async ({ data }) => {
    // Honeypot terisi oleh bot: kembalikan sukses sunyi tanpa menyimpan
    if (data.website && data.website.trim().length > 0) {
      return {
        ok: true as const,
        updated: false,
        item: null as PublicPlatformRating | null,
        error: null as string | null,
      };
    }

    const { requestClientIp } = await import("./client-ip.server");
    const { enforceRateLimit } = await import("./rate-limit.server");
    const ip = (await requestClientIp()) ?? "unknown";
    const limited = await enforceRateLimit(`ip:${ip}`, "platform.rating.public");
    if (limited) {
      return {
        ok: false as const,
        updated: false,
        item: null as PublicPlatformRating | null,
        error:
          limited.reason === "unavailable"
            ? limited.error
            : "Terlalu banyak pengiriman rating dari jaringan ini. Coba lagi nanti.",
      };
    }

    const admin = await getAdminDb();
    const viewerId = await getOptionalViewerId();
    const ipHash = hashClientIp(ip);

    if (viewerId) {
      // Cek status pembeli terverifikasi & apakah pengguna sudah punya rating
      const [{ data: paidOrder }, { data: existingRow, error: existErr }] = await Promise.all([
        admin
          .from("orders")
          .select("id")
          .eq("user_id", viewerId)
          .eq("is_test_data", false)
          .in("status", [...PAID_ORDER_STATUSES])
          .limit(1)
          .maybeSingle(),
        admin
          .from("platform_ratings")
          .select("id")
          .eq("user_id", viewerId)
          .maybeSingle(),
      ]);

      if (isMissingRelationError(existErr)) {
        return {
          ok: false as const,
          updated: false,
          item: null as PublicPlatformRating | null,
          error: "Fitur rating Ebrystore sedang disiapkan. Coba lagi sebentar lagi.",
        };
      }

      const isVerifiedBuyer = Boolean(paidOrder);
      const isUpdate = Boolean(existingRow);

      const { data: saved, error: upsertErr } = await admin
        .from("platform_ratings")
        .upsert(
          {
            user_id: viewerId,
            reviewer_name: data.reviewerName,
            reviewer_role: data.reviewerRole,
            rating: data.rating,
            comment: data.comment,
            tags: data.tags,
            is_verified_buyer: isVerifiedBuyer,
            is_visible: true,
            ip_hash: ipHash,
          },
          { onConflict: "user_id" },
        )
        .select(
          "id, reviewer_name, reviewer_role, rating, comment, tags, is_verified_buyer, created_at, updated_at",
        )
        .single();

      if (upsertErr || !saved) {
        console.error("[community-proof] submitPublicPlatformRating upsert gagal:", upsertErr?.message);
        return {
          ok: false as const,
          updated: false,
          item: null as PublicPlatformRating | null,
          error: "Penilaian gagal disimpan. Coba lagi.",
        };
      }

      const { clearServerCache } = await import("./server-cache.server");
      clearServerCache("catalog:platform-ratings");

      return {
        ok: true as const,
        updated: isUpdate,
        item: mapPlatformRatingRow(saved as Record<string, unknown>),
        error: null as string | null,
      };
    }

    // Jalur tamu publik: batasi 1 kiriman per hash IP dalam 12 jam untuk mencegah manipulasi skor
    const twelveHoursAgoIso = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
    const { data: recentGuest, error: guestCheckErr } = await admin
      .from("platform_ratings")
      .select("id")
      .eq("ip_hash", ipHash)
      .is("user_id", null)
      .gte("created_at", twelveHoursAgoIso)
      .limit(1)
      .maybeSingle();

    if (isMissingRelationError(guestCheckErr)) {
      return {
        ok: false as const,
        updated: false,
        item: null as PublicPlatformRating | null,
        error: "Fitur rating Ebrystore sedang disiapkan. Coba lagi sebentar lagi.",
      };
    }

    if (recentGuest) {
      return {
        ok: false as const,
        updated: false,
        item: null as PublicPlatformRating | null,
        error:
          "Kamu baru saja mengirim rating untuk Ebrystore. Masuk akun jika ingin memperbarui penilaianmu.",
      };
    }

    const { data: inserted, error: insertErr } = await admin
      .from("platform_ratings")
      .insert({
        user_id: null,
        reviewer_name: data.reviewerName,
        reviewer_role: data.reviewerRole,
        rating: data.rating,
        comment: data.comment,
        tags: data.tags,
        is_verified_buyer: false,
        is_visible: true,
        ip_hash: ipHash,
      })
      .select(
        "id, reviewer_name, reviewer_role, rating, comment, tags, is_verified_buyer, created_at, updated_at",
      )
      .single();

    if (insertErr || !inserted) {
      console.error("[community-proof] submitPublicPlatformRating insert gagal:", insertErr?.message);
      return {
        ok: false as const,
        updated: false,
        item: null as PublicPlatformRating | null,
        error: "Penilaian gagal disimpan. Coba lagi.",
      };
    }

    const { clearServerCache } = await import("./server-cache.server");
    clearServerCache("catalog:platform-ratings");

    return {
      ok: true as const,
      updated: false,
      item: mapPlatformRatingRow(inserted as Record<string, unknown>),
      error: null as string | null,
    };
  });
