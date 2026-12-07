import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { notificationDomain } from "@/components/ebry/notification-meta";
import { collapseRedundantOrderNotifications } from "@/lib/order-notification-dedup";

type Ctx = { supabase: any; userId: string };

export type OrderReceiptSnapshotDTO = {
  orderId: string;
  orderNumber: string;
  orderType: string;
  status: string;
  subtotal: number;
  adminFee: number;
  total: number;
  creditUsed: number;
  amountDue: number;
  paidAt: string | null;
  createdAt: string;
  itemName: string;
  itemQuantity: number;
  itemUnitPrice: number;
  paymentNumber: string | null;
  paymentMethod: string | null;
  paymentProvider: string | null;
  paymentStatus: string | null;
};

export type CreditReceiptSnapshotDTO = {
  ledgerId: string;
  amount: number;
  balanceAfter: number;
  kind: string;
  note: string | null;
  createdAt: string;
};

export type SocialActorSnapshotDTO = {
  actorId: string | null;
  handle: string | null;
  displayName: string;
  avatarUrl: string | null;
  verificationTier: string | null;
  isFollowing: boolean;
  action: "like" | "reply" | "quote" | "follow" | "repost" | "mention" | "info";
  postId: string | null;
  postExcerpt: string | null;
  postThumbUrl: string | null;
};

export type NotificationMetaDTO = Record<string, string | number | boolean | null>;

export type EnrichedNotificationDTO = {
  id: string;
  type: string;
  title: string;
  message: string;
  related_type: string | null;
  related_id: string | null;
  action_url?: string | null;
  metadata?: NotificationMetaDTO | null;
  read_at: string | null;
  created_at: string;
  domain: "pesanan" | "sosial";
  orderReceipt: OrderReceiptSnapshotDTO | null;
  creditReceipt: CreditReceiptSnapshotDTO | null;
  social: SocialActorSnapshotDTO | null;
};

function asMetaObj(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function toSerializableMeta(meta: Record<string, unknown>): NotificationMetaDTO | null {
  const out: NotificationMetaDTO = {};
  let hasEntry = false;
  for (const [k, v] of Object.entries(meta)) {
    if (
      typeof v === "string" ||
      (typeof v === "number" && Number.isFinite(v)) ||
      typeof v === "boolean" ||
      v === null
    ) {
      out[k] = v;
      hasEntry = true;
    }
  }
  return hasEntry ? out : null;
}

function asCleanString(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function inferSocialAction(
  type: string,
  metaAction: string | null,
): SocialActorSnapshotDTO["action"] {
  if (
    metaAction === "like" ||
    metaAction === "reply" ||
    metaAction === "quote" ||
    metaAction === "follow" ||
    metaAction === "repost" ||
    metaAction === "mention"
  ) {
    return metaAction;
  }
  const t = type.toLowerCase();
  if (t.startsWith("social.like")) return "like";
  if (t.startsWith("social.follow")) return "follow";
  if (t.startsWith("social.repost")) return "repost";
  if (t.startsWith("social.mention")) return "mention";
  if (t.startsWith("social.quote")) return "quote";
  if (t.startsWith("social.reply") || t === "social_thread") return "reply";
  return "info";
}

function extractFirstThumbUrl(media: unknown): string | null {
  if (!Array.isArray(media) || media.length === 0) return null;
  for (const entry of media) {
    if (!entry || typeof entry !== "object") continue;
    const m = entry as Record<string, unknown>;
    const candidate =
      (typeof m.thumbnailUrl === "string" && m.thumbnailUrl.trim()) ||
      (typeof m.posterUrl === "string" && m.posterUrl.trim()) ||
      (m.type !== "video" && typeof m.url === "string" && m.url.trim()) ||
      "";
    if (candidate.startsWith("/") || candidate.startsWith("https://")) {
      return candidate;
    }
  }
  return null;
}

/**
 * Muat daftar notifikasi akun terpisah antara domain `pesanan` (struk & transaksi marketplace)
 * dan domain `sosial` (aktivitas Teras lengkap dengan avatar aktor, pratinjau utas, & status ikuti).
 * Seluruh query dibatasi RLS atau kepemilikan `ctx.userId` (zero IDOR).
 */
export const listMyEnrichedNotifications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    const { data, error } = await ctx.supabase
      .from("notifications")
      .select("id, type, title, message, related_type, related_id, action_url, metadata, read_at, created_at")
      .order("created_at", { ascending: false })
      .limit(60);

    if (error) {
      return {
        items: [] as EnrichedNotificationDTO[],
        error: "Notifikasi tidak dapat dimuat." as const,
      };
    }

    const rawRows = collapseRedundantOrderNotifications(
      (data ?? []) as Array<{
        id: string;
        type: string;
        title: string;
        message: string;
        related_type: string | null;
        related_id: string | null;
        action_url: string | null;
        metadata: unknown;
        read_at: string | null;
        created_at: string;
      }>,
    );

    const orderIds = Array.from(
      new Set(
        rawRows
          .filter((r) => r.related_type === "order" && r.related_id)
          .map((r) => r.related_id as string),
      ),
    );
    const creditIds = Array.from(
      new Set(
        rawRows
          .filter((r) => r.related_type === "credit_ledger" && r.related_id)
          .map((r) => r.related_id as string),
      ),
    );
    const socialPostIds = Array.from(
      new Set(
        rawRows
          .map((r) => {
            const m = asMetaObj(r.metadata);
            if (typeof m.post_id === "string" && m.post_id) return m.post_id;
            if (r.related_type === "social_post" && r.related_id) return r.related_id;
            return null;
          })
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const socialActorIds = new Set<string>();
    for (const r of rawRows) {
      const m = asMetaObj(r.metadata);
      if (typeof m.actor_id === "string" && m.actor_id) socialActorIds.add(m.actor_id);
      if (r.related_type === "social_profile" && r.related_id) socialActorIds.add(r.related_id);
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sbAdmin = supabaseAdmin as any;

    // Batch fetch data pendukung (ketat scope user sendiri untuk transaksi, publik untuk profil/post Teras)
    const [ordersRes, paymentsRes, creditRes, postsRes] = await Promise.all([
      orderIds.length > 0
        ? ctx.supabase
            .from("orders")
            .select(
              "id, order_number, order_type, status, subtotal, admin_fee, total, credit_used, amount_due, paid_at, created_at, order_items(name_snapshot, quantity, unit_price, total)",
            )
            .in("id", orderIds)
            .eq("user_id", ctx.userId)
        : Promise.resolve({ data: [] }),
      orderIds.length > 0
        ? ctx.supabase
            .from("payments")
            .select("order_id, payment_number, method, provider, status, paid_at, created_at")
            .in("order_id", orderIds)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [] }),
      creditIds.length > 0
        ? ctx.supabase
            .from("credit_ledger")
            .select("id, direction, amount, source_type, source_id, reference, note, created_at")
            .or(`id.in.(${creditIds.join(",")}),source_id.in.(${creditIds.join(",")})`)
            .eq("user_id", ctx.userId)
        : Promise.resolve({ data: [] }),
      socialPostIds.length > 0
        ? sbAdmin
            .from("social_posts")
            .select("id, author_id, body, media")
            .in("id", socialPostIds)
            .is("deleted_at", null)
        : Promise.resolve({ data: [] }),
    ]);

    const postMap = new Map<
      string,
      { id: string; author_id: string; body: string | null; media: unknown }
    >();
    for (const p of (postsRes.data ?? []) as Array<{
      id: string;
      author_id: string;
      body: string | null;
      media: unknown;
    }>) {
      postMap.set(p.id, p);
      if (p.author_id && p.author_id !== ctx.userId) {
        socialActorIds.add(p.author_id);
      }
    }

    const actorIdList = Array.from(socialActorIds);
    const [profilesRes, followsRes] = await Promise.all([
      actorIdList.length > 0
        ? sbAdmin
            .from("social_profiles")
            .select("user_id, handle, display_name, avatar_url, verification_tier")
            .in("user_id", actorIdList)
        : Promise.resolve({ data: [] }),
      actorIdList.length > 0
        ? ctx.supabase
            .from("social_follows")
            .select("following_id")
            .eq("follower_id", ctx.userId)
            .in("following_id", actorIdList)
        : Promise.resolve({ data: [] }),
    ]);

    const profileMap = new Map<
      string,
      {
        user_id: string;
        handle: string | null;
        display_name: string | null;
        avatar_url: string | null;
        verification_tier: string | null;
      }
    >();
    for (const pr of (profilesRes.data ?? []) as Array<{
      user_id: string;
      handle: string | null;
      display_name: string | null;
      avatar_url: string | null;
      verification_tier: string | null;
    }>) {
      profileMap.set(pr.user_id, pr);
    }

    const followingSet = new Set<string>(
      ((followsRes.data ?? []) as Array<{ following_id: string }>).map((f) => f.following_id),
    );

    const paymentByOrder = new Map<
      string,
      {
        payment_number: string | null;
        method: string | null;
        provider: string | null;
        status: string | null;
      }
    >();
    for (const p of (paymentsRes.data ?? []) as Array<{
      order_id: string;
      payment_number: string | null;
      method: string | null;
      provider: string | null;
      status: string | null;
    }>) {
      if (!paymentByOrder.has(p.order_id)) {
        paymentByOrder.set(p.order_id, p);
      }
    }

    const orderMap = new Map<string, OrderReceiptSnapshotDTO>();
    for (const o of (ordersRes.data ?? []) as Array<{
      id: string;
      order_number: string;
      order_type: string;
      status: string;
      subtotal: number | string;
      admin_fee: number | string;
      total: number | string;
      credit_used: number | string;
      amount_due: number | string;
      paid_at: string | null;
      created_at: string;
      order_items: Array<{
        name_snapshot: string;
        quantity: number;
        unit_price: number | string;
      }> | null;
    }>) {
      const firstItem = o.order_items?.[0];
      const pay = paymentByOrder.get(o.id);
      orderMap.set(o.id, {
        orderId: o.id,
        orderNumber: o.order_number,
        orderType: o.order_type,
        status: o.status,
        subtotal: Number(o.subtotal ?? 0),
        adminFee: Number(o.admin_fee ?? 0),
        total: Number(o.total ?? 0),
        creditUsed: Number(o.credit_used ?? 0),
        amountDue: Number(o.amount_due ?? 0),
        paidAt: o.paid_at,
        createdAt: o.created_at,
        itemName: firstItem?.name_snapshot ?? "Produk Digital Ebrystore",
        itemQuantity: Number(firstItem?.quantity ?? 1),
        itemUnitPrice: Number(firstItem?.unit_price ?? o.subtotal ?? 0),
        paymentNumber: pay?.payment_number ?? null,
        paymentMethod: pay?.method ?? null,
        paymentProvider: pay?.provider ?? null,
        paymentStatus: pay?.status ?? null,
      });
    }

    const creditMap = new Map<string, CreditReceiptSnapshotDTO>();
    for (const c of (creditRes.data ?? []) as Array<{
      id: string;
      direction: string | null;
      amount: number | string;
      source_type: string | null;
      source_id: string | null;
      note: string | null;
      created_at: string;
    }>) {
      const dto: CreditReceiptSnapshotDTO = {
        ledgerId: c.id,
        amount: Number(c.amount ?? 0),
        balanceAfter: 0,
        kind: c.source_type ?? c.direction ?? "credit",
        note: c.note,
        createdAt: c.created_at,
      };
      creditMap.set(c.id, dto);
      if (c.source_id && !creditMap.has(c.source_id)) {
        creditMap.set(c.source_id, dto);
      }
    }

    const items: EnrichedNotificationDTO[] = rawRows.map((row) => {
      const domain = notificationDomain(row.type, row.related_type);
      const meta = asMetaObj(row.metadata);

      const orderReceipt =
        row.related_type === "order" && row.related_id
          ? (orderMap.get(row.related_id) ?? null)
          : null;

      const creditReceipt =
        row.related_type === "credit_ledger" && row.related_id
          ? (creditMap.get(row.related_id) ?? null)
          : null;

      let social: SocialActorSnapshotDTO | null = null;
      if (domain === "sosial") {
        const postId =
          asCleanString(meta.post_id) ??
          (row.related_type === "social_post" ? row.related_id : null);
        const post = postId ? postMap.get(postId) : undefined;
        const actorId =
          asCleanString(meta.actor_id) ??
          (row.related_type === "social_profile" ? row.related_id : null) ??
          (post && post.author_id !== ctx.userId ? post.author_id : null);
        const prof = actorId ? profileMap.get(actorId) : undefined;

        const inferredNameFromTitle =
          row.title.replace(
            /\s+(membalas|mengutip|menyukai|memposting ulang|mulai mengikuti|menyebut).*$/i,
            "",
          ).trim() || "Kreator Teras";

        social = {
          actorId,
          handle: prof?.handle ?? asCleanString(meta.actor_handle),
          displayName:
            prof?.display_name ||
            asCleanString(meta.actor_name) ||
            (prof?.handle ? `@${prof.handle}` : inferredNameFromTitle),
          avatarUrl: prof?.avatar_url ?? asCleanString(meta.actor_avatar),
          verificationTier: prof?.verification_tier ?? asCleanString(meta.actor_verified_tier),
          isFollowing: actorId ? followingSet.has(actorId) : false,
          action: inferSocialAction(row.type, asCleanString(meta.action)),
          postId,
          postExcerpt:
            asCleanString(meta.post_excerpt) ??
            (post?.body ? post.body.slice(0, 140) : null),
          postThumbUrl:
            asCleanString(meta.post_thumb_url) ?? (post ? extractFirstThumbUrl(post.media) : null),
        };
      }

      return {
        id: row.id,
        type: row.type,
        title: row.title,
        message: row.message,
        related_type: row.related_type,
        related_id: row.related_id,
        action_url: row.action_url ?? null,
        metadata: toSerializableMeta(meta),
        read_at: row.read_at,
        created_at: row.created_at,
        domain,
        orderReceipt,
        creditReceipt,
        social,
      };
    });

    return { items, error: null };
  });

/**
 * Tandai semua notifikasi pada satu domain saja (`pesanan` atau `sosial`) sebagai sudah dibaca
 * sehingga membaca notifikasi Teras tidak ikut menghapus tanda belum dibaca pada pesanan.
 */
export const markNotificationDomainRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ domain: z.enum(["pesanan", "sosial"]) }).strict().parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { data: unreadRows, error } = await ctx.supabase
      .from("notifications")
      .select("id, type, related_type")
      .eq("recipient_id", ctx.userId)
      .is("read_at", null)
      .limit(200);

    if (error || !unreadRows || unreadRows.length === 0) {
      return { ok: !error, updated: 0 };
    }

    const matchingIds = (unreadRows as Array<{ id: string; type: string; related_type: string | null }>)
      .filter((r) => notificationDomain(r.type, r.related_type) === data.domain)
      .map((r) => r.id);

    if (matchingIds.length === 0) return { ok: true, updated: 0 };

    const { error: updErr } = await ctx.supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("recipient_id", ctx.userId)
      .in("id", matchingIds);

    return { ok: !updErr, updated: updErr ? 0 : matchingIds.length };
  });
