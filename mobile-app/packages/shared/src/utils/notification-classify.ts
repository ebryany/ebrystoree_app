import type {
  NotificationCategoryDTO,
  NotificationIconKindDTO,
  NotificationSeverityDTO,
} from "../types/index.js";

/** Klasifikasi tipe notifikasi (dipakai API dan Realtime mobile agar konsisten). */
export interface NotificationClassification {
  category: NotificationCategoryDTO;
  iconKind: NotificationIconKindDTO;
  severity: NotificationSeverityDTO;
  ctaLabel: string | null;
  channelHint: string;
}

const POSITIVE_TOKENS = new Set([
  "paid",
  "completed",
  "complete",
  "delivered",
  "ready",
  "success",
  "successful",
  "approved",
  "verified",
  "credited",
  "received",
  "released",
  "transferred",
  "accepted",
  "settled",
  "earnings",
]);
const URGENT_TOKENS = new Set([
  "rejected",
  "debited",
  "overdue",
  "complaint",
  "dispute",
  "disputed",
  "suspended",
  "sanction",
  "banned",
]);
const WARNING_TOKENS = new Set([
  "cancelled",
  "canceled",
  "expired",
  "failed",
  "refused",
  "revision",
  "warning",
  "moderation",
  "removed",
]);

function tokenize(typeLower: string): Set<string> {
  return new Set(typeLower.split(/[^a-z0-9]+/).filter(Boolean));
}

function pickSeverity(tokens: Set<string>): NotificationSeverityDTO {
  for (const t of tokens) if (URGENT_TOKENS.has(t)) return "urgent";
  for (const t of tokens) if (WARNING_TOKENS.has(t)) return "warning";
  for (const t of tokens) if (POSITIVE_TOKENS.has(t)) return "positive";
  return "neutral";
}

export function classifyNotification(
  typeRaw: string,
  metadata: Record<string, unknown> | null,
  relatedType?: string | null,
): NotificationClassification {
  const t = typeRaw.toLowerCase();
  const rel = (relatedType ?? "").toLowerCase();
  const action = typeof metadata?.action === "string" ? metadata.action.toLowerCase() : "";
  const tokens = tokenize(t);

  if (action === "tip") {
    return {
      category: "finance",
      iconKind: "wallet",
      severity: "positive",
      ctaLabel: "Cek saldo",
      channelHint: "credit",
    };
  }

  // Moderasi & sanksi: pemberitahuan sistem yang penting, bukan aktivitas sosial biasa.
  if (t.includes("moderation") || t.includes("sanction")) {
    return {
      category: "system",
      iconKind: "moderation",
      severity: t.includes("sanction") ? "urgent" : "warning",
      ctaLabel: "Lihat detail",
      channelHint: "general",
    };
  }

  if (t.startsWith("social") || action === "hype") {
    let iconKind: NotificationIconKindDTO = "reply";
    if (t.startsWith("social.like") || t === "social.story_react" || action === "hype") {
      iconKind = "like";
    } else if (t.startsWith("social.follow")) {
      iconKind = "follow";
    } else if (t.startsWith("social.repost")) {
      iconKind = "repost";
    } else if (t.startsWith("social.mention")) {
      iconKind = "mention";
    }
    const isStory = t.startsWith("social.story_");
    return {
      category: "social",
      iconKind,
      severity: "neutral",
      ctaLabel: isStory ? "Lihat Story" : iconKind === "follow" ? "Lihat profil" : "Buka utas",
      channelHint: "social",
    };
  }

  if (
    t.includes("chat") ||
    t.includes("product_inquiry") ||
    t.includes("po_message") ||
    t.includes("message") ||
    rel === "product_inquiry"
  ) {
    return {
      category: "chat",
      iconKind: "chat",
      severity: "neutral",
      ctaLabel: "Balas chat",
      channelHint: "chat",
    };
  }

  const startsAsOrder =
    t.startsWith("order") ||
    t.startsWith("service") ||
    t.startsWith("academic") ||
    t.startsWith("po.") ||
    t.startsWith("po_") ||
    t.startsWith("custom_order");

  const isFinance =
    !startsAsOrder &&
    (t.includes("credit") ||
      t.includes("topup") ||
      t.includes("wallet") ||
      t.includes("payout") ||
      t.includes("withdraw") ||
      t.includes("saldo") ||
      t.includes("earning") ||
      t.includes("payment") ||
      t.includes("qris") ||
      t.includes("proof") ||
      t.includes("invoice") ||
      t.includes("refund"));
  if (isFinance) {
    const isWallet =
      t.includes("credit") ||
      t.includes("topup") ||
      t.includes("wallet") ||
      t.includes("payout") ||
      t.includes("withdraw") ||
      t.includes("saldo") ||
      t.includes("earning");
    return {
      category: "finance",
      iconKind: isWallet ? "wallet" : "payment",
      severity: pickSeverity(tokens),
      ctaLabel: "Cek saldo",
      channelHint: t.includes("payment") || t.includes("qris") || t.includes("refund") ? "payment" : "credit",
    };
  }

  const mentionsOrder = t.includes("order") || t.includes("pesanan") || t.includes("complaint");
  if (
    !startsAsOrder &&
    !mentionsOrder &&
    (t.startsWith("seller.") || t.startsWith("store.") || t.includes("store"))
  ) {
    const urgent = tokens.has("suspended") || tokens.has("rejected");
    return {
      category: "store",
      iconKind: "store",
      severity: urgent ? "urgent" : pickSeverity(tokens),
      ctaLabel: "Lihat toko",
      channelHint: "store",
    };
  }

  if (
    startsAsOrder ||
    t.includes("order") ||
    t.includes("service") ||
    t.includes("delivery") ||
    t.includes("pesanan") ||
    t.includes("complaint") ||
    t.includes("po_")
  ) {
    return {
      category: "order",
      iconKind: "order",
      severity: pickSeverity(tokens),
      ctaLabel: "Lihat pesanan",
      channelHint: "order",
    };
  }

  const sysSeverity: NotificationSeverityDTO =
    t.includes("suspend") || t.includes("reject") ? "urgent" : pickSeverity(tokens);
  return {
    category: "system",
    iconKind: t.includes("reject") || t.includes("suspend") ? "moderation" : "info",
    severity: sysSeverity,
    ctaLabel: null,
    channelHint: "general",
  };
}

