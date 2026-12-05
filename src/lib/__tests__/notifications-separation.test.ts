import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  notificationDomain,
  notificationHref,
  notificationTone,
  socialNotificationKind,
} from "@/components/ebry/notification-meta";

describe("Pemisahan domain notifikasi Pesanan vs Sosial Media Teras", () => {
  it("mengelompokkan seluruh event sosial Teras ke domain sosial", () => {
    expect(notificationDomain("social.like", "social_post")).toBe("sosial");
    expect(notificationDomain("social.reply", "social_post")).toBe("sosial");
    expect(notificationDomain("social.quote", "social_post")).toBe("sosial");
    expect(notificationDomain("social.repost", "social_post")).toBe("sosial");
    expect(notificationDomain("social.mention", "social_post")).toBe("sosial");
    expect(notificationDomain("social.follow", "social_profile")).toBe("sosial");
    expect(notificationDomain("social_thread", "social_post")).toBe("sosial");
    expect(notificationDomain("unknown", "social_governance")).toBe("sosial");
  });

  it("mengelompokkan event order, pembayaran, saldo, refund, dan toko ke domain pesanan", () => {
    expect(notificationDomain("order.paid", "order")).toBe("pesanan");
    expect(notificationDomain("order.completed", "order")).toBe("pesanan");
    expect(notificationDomain("payment.verified", "payment")).toBe("pesanan");
    expect(notificationDomain("credit.topup", "credit_ledger")).toBe("pesanan");
    expect(notificationDomain("refund.approved", "refund")).toBe("pesanan");
    expect(notificationDomain("payout.completed", "payout")).toBe("pesanan");
    expect(notificationDomain("store.new_product", "product")).toBe("pesanan");
    expect(notificationDomain("service.delivered", "order")).toBe("pesanan");
  });

  it("memetakan sub-kategori aktivitas sosial secara akurat", () => {
    expect(socialNotificationKind("social.like")).toBe("like");
    expect(socialNotificationKind("social.follow")).toBe("follow");
    expect(socialNotificationKind("social.reply")).toBe("reply");
    expect(socialNotificationKind("social.quote")).toBe("reply");
    expect(socialNotificationKind("social_thread")).toBe("reply");
    expect(socialNotificationKind("social.repost")).toBe("repost_mention");
    expect(socialNotificationKind("social.mention")).toBe("repost_mention");
    expect(socialNotificationKind("order.paid")).toBe("other");
  });

  it("menetapkan rute klik yang tepat untuk order, utas Teras, dan profil pengikut", () => {
    expect(
      notificationHref({ type: "order.paid", related_type: "order", related_id: "ord-123" }, false),
    ).toEqual({ to: "/dashboard/pesanan/$id", params: { id: "ord-123" } });

    expect(
      notificationHref(
        { type: "social.reply", related_type: "social_post", related_id: "post-456" },
        false,
      ),
    ).toEqual({ to: "/dashboard/thread/$id", params: { id: "post-456" } });

    expect(
      notificationHref(
        {
          type: "social.follow",
          related_type: "social_profile",
          related_id: "user-789",
          metadata: { actor_handle: "ebrydev" },
        },
        false,
      ),
    ).toEqual({ to: "/u/$handle", params: { handle: "ebrydev" } });

    expect(
      notificationHref(
        { type: "social.follow", related_type: "social_profile", related_id: "user-789" },
        false,
      ),
    ).toEqual({ to: "/dashboard/profil" });
  });

  it("memberikan label tone spesifik untuk tiap aksi sosial Teras", () => {
    expect(notificationTone("social.like").label).toBe("Suka");
    expect(notificationTone("social.follow").label).toBe("Pengikut baru");
    expect(notificationTone("social.repost").label).toBe("Repost");
    expect(notificationTone("social.mention").label).toBe("Sebutan");
    expect(notificationTone("social.reply").label).toBe("Balasan Teras");
  });
});

describe("Kontrak aksesibilitas & keamanan notifikasi terpisah", () => {
  const receiptSrc = readFileSync("src/components/ebry/order-receipt-notification-card.tsx", "utf8");
  const socialFeedSrc = readFileSync("src/components/ebry/social-activity-feed.tsx", "utf8");
  const pageSrc = readFileSync("src/routes/_authenticated/dashboard.notifikasi.tsx", "utf8");
  const bellSrc = readFileSync("src/components/ebry/notification-bell.tsx", "utf8");
  const toastSrc = readFileSync("src/components/ebry/notification-toast.tsx", "utf8");
  const backendSrc = readFileSync("src/lib/notifications.functions.ts", "utf8");

  it("mematuhi pedoman copy-button (role=status di luar tombol, tidak disabled, escape HTML cetak PDF)", () => {
    expect(receiptSrc).toContain('role="status"');
    expect(receiptSrc).toContain("aria-describedby={codeId}");
    expect(receiptSrc).toContain("escapeHtml(");
    expect(receiptSrc).toContain("noopener,noreferrer");
    expect(receiptSrc).not.toMatch(/disabled=\{state === "copied"\}/);
  });

  it("mematuhi pedoman tabs (tablist, aria-selected, ebry-saas-tab border-block-end)", () => {
    for (const src of [pageSrc, socialFeedSrc, bellSrc]) {
      expect(src).toContain('role="tablist"');
      expect(src).toContain('role="tab"');
      expect(src).toContain("aria-selected=");
      expect(src).toContain("ebry-saas-tab");
    }
  });

  it("menegakkan isolasi kepemilikan user (zero IDOR) pada query backend notifikasi", () => {
    expect(backendSrc).toContain("requireSupabaseAuth");
    expect(backendSrc).toContain('.eq("user_id", ctx.userId)');
    expect(backendSrc).toContain('.eq("recipient_id", ctx.userId)');
    expect(backendSrc).toContain('z.object({ domain: z.enum(["pesanan", "sosial"]) }).strict()');
  });

  it("bebas dari karakter em dash pada seluruh file antarmuka notifikasi baru", () => {
    for (const src of [receiptSrc, socialFeedSrc, pageSrc, bellSrc, toastSrc, backendSrc]) {
      expect(src).not.toContain("\u2014");
    }
  });
});
