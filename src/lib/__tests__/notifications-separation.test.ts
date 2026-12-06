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
    const ticketSrc = readFileSync("src/components/ebry/order-receipt-ticket.tsx", "utf8");
    const socialToastSrc = readFileSync("src/components/threads/social-toast.tsx", "utf8");
    for (const src of [
      receiptSrc,
      ticketSrc,
      socialToastSrc,
      socialFeedSrc,
      pageSrc,
      bellSrc,
      toastSrc,
      backendSrc,
    ]) {
      expect(src).not.toContain("\u2014");
    }
  });

  it("memasang SocialSnackbar native standar Threads/IG di Teras tanpa toast AI slop", () => {
    const socialToastSrc = readFileSync("src/components/threads/social-toast.tsx", "utf8");
    const rootSrc = readFileSync("src/routes/__root.tsx", "utf8");
    const feedSrc = readFileSync("src/components/threads/threads-feed.tsx", "utf8");
    const profileViewSrc = readFileSync("src/components/threads/threads-profile-view.tsx", "utf8");
    const myProfileSrc = readFileSync("src/routes/_authenticated/dashboard.profil.tsx", "utf8");
    const threadDetailSrc = readFileSync(
      "src/routes/_authenticated/dashboard.thread.$id.tsx",
      "utf8",
    );

    expect(socialToastSrc).toContain('el.setAttribute("popover", "manual")');
    expect(socialToastSrc).toContain('role="region"');
    expect(socialToastSrc).toContain("ariaNotify");
    expect(socialToastSrc).toContain("onFocusCapture");
    expect(socialToastSrc).not.toContain("CheckCircle2");
    expect(rootSrc).toContain("<SocialSnackbarHost />");

    for (const src of [feedSrc, profileViewSrc, myProfileSrc, threadDetailSrc]) {
      expect(src).toContain("pushSocialToast");
      expect(src).not.toContain('toast.success(res.following ? "Sekarang mengikuti."');
    }
  });

  it("menampilkan Struk Tiket Resmi langsung di halaman detail pesanan, Quick Checkout, dan Saldo", () => {
    const ticketSrc = readFileSync("src/components/ebry/order-receipt-ticket.tsx", "utf8");
    const orderDetailSrc = readFileSync(
      "src/routes/_authenticated/dashboard.pesanan.$id.tsx",
      "utf8",
    );
    const quickCheckoutSrc = readFileSync("src/components/ebry/quick-checkout-sheet.tsx", "utf8");
    const saldoSrc = readFileSync("src/routes/_authenticated/dashboard.saldo.tsx", "utf8");

    expect(ticketSrc).toContain('role="status"');
    expect(ticketSrc).toContain("aria-describedby={codeId}");
    expect(ticketSrc).toContain("escapeHtml(");
    expect(ticketSrc).toContain("noopener,noreferrer");
    expect(ticketSrc).toContain("/brand/ebrystore-logo-mark.png");
    expect(receiptSrc).toContain("/brand/ebrystore-logo-mark.png");
    for (const src of [ticketSrc, receiptSrc, orderDetailSrc, quickCheckoutSrc]) {
      expect(src).not.toContain("#F4F6F9");
      expect(src).not.toContain("#EEF2FF");
      expect(src).not.toContain("#080B0F");
      expect(src).not.toContain("ring-8");
      expect(src).not.toContain("bg-emerald-700");
    }
    expect(orderDetailSrc).toContain("<OrderReceiptTicket");
    expect(quickCheckoutSrc).toContain("<OrderReceiptTicket");
    expect(saldoSrc).toContain("<TopupBottomSheet");
  });

  it("menerapkan TopupBottomSheet native <dialog> bottom-to-top standar marketplace tanpa AI slop", () => {
    const sheetSrc = readFileSync("src/components/ebry/topup-sheet-dialog.tsx", "utf8");
    const panelSrc = readFileSync("src/components/ebry/topup-panel.tsx", "utf8");
    const utilitySrc = readFileSync("src/components/threads/teras-utility-strip.tsx", "utf8");
    const profileSrc = readFileSync("src/components/threads/threads-profile-view.tsx", "utf8");
    const rightRailSrc = readFileSync("src/components/threads/threads-right-rail.tsx", "utf8");

    expect(sheetSrc).toContain("<dialog");
    expect(sheetSrc).toContain("dialog.showModal()");
    expect(sheetSrc).toContain('closedby: "any"');
    expect(sheetSrc).toContain("getBoundingClientRect()");
    expect(sheetSrc).toContain('returnValue = ""');
    expect(sheetSrc).toContain("data-closing");
    expect(sheetSrc).toContain("ebry-bottom-sheet-dialog");
    expect(sheetSrc).not.toContain('role="dialog"');
    expect(sheetSrc).not.toContain("aria-modal");
    expect(sheetSrc).not.toContain("\u2014");

    expect(panelSrc).toContain('role="radiogroup"');
    expect(panelSrc).toContain('role="radio"');
    expect(panelSrc).toContain("rounded-full");
    expect(panelSrc).not.toContain("\u2014");

    expect(utilitySrc).toContain("ebry-bottom-sheet-dialog");
    expect(profileSrc).toContain("<TopupBottomSheet");
    expect(rightRailSrc).toContain("<TopupBottomSheet");
  });

  it("menerapkan pop-up pengumuman admin bergaya SaaS 2026 bebas AI slop dengan pratinjau konsisten", () => {
    const popupSrc = readFileSync("src/components/ebry/announcement-popup.tsx", "utf8");
    const adminNotifSrc = readFileSync("src/routes/_authenticated/admin/notifikasi.tsx", "utf8");
    const sellerLayoutSrc = readFileSync("src/routes/_authenticated/seller.tsx", "utf8");

    expect(popupSrc).toContain("AnnouncementPopupCard");
    expect(popupSrc).toContain("isAdminBroadcastType");
    expect(popupSrc).toContain("<DialogTitle");
    expect(popupSrc).toContain("<DialogDescription");
    expect(popupSrc).toContain("/brand/ebrystore-logo-mark.png");
    expect(popupSrc).not.toContain("glass-glow");
    expect(popupSrc).not.toContain("blur-2xl");
    expect(popupSrc).not.toContain("bg-gradient-to-br");
    expect(popupSrc).not.toContain("Sparkle");
    expect(popupSrc).not.toContain("\u2014");

    expect(toastSrc).toContain("isAdminBroadcastType");
    expect(toastSrc).toContain("Ebrystore ·");
    expect(bellSrc).toContain("Baca selengkapnya");
    expect(adminNotifSrc).toContain("<AnnouncementPopupCard");
    expect(sellerLayoutSrc).toContain("<AnnouncementPopup />");
  });
});
