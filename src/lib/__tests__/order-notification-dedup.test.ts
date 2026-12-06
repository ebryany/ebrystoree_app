import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import {
  collapseRedundantOrderNotifications,
  isSelfInitiatedOrderCreatedNotification,
  resolveNotificationToastSlotId,
  resolvePushCollapseKey,
  shouldRenotifyPush,
} from "@/lib/order-notification-dedup";
import { dispatchSingleNotification } from "@/services/firebase-push/dispatcher";
import { generateVapidKeyPair } from "@/services/web-push/web-push-client.server";

describe("Anti-spam & deduplikasi notifikasi pesanan", () => {
  it("mengenali notifikasi self-initiated order.created dan academic.order_created", () => {
    expect(isSelfInitiatedOrderCreatedNotification("order.created")).toBe(true);
    expect(isSelfInitiatedOrderCreatedNotification("academic.order_created")).toBe(true);
    expect(isSelfInitiatedOrderCreatedNotification(" ORDER.CREATED ")).toBe(true);
    expect(isSelfInitiatedOrderCreatedNotification("order.paid")).toBe(false);
    expect(isSelfInitiatedOrderCreatedNotification("order.digital_ready")).toBe(false);
    expect(isSelfInitiatedOrderCreatedNotification("social.like")).toBe(false);
    expect(isSelfInitiatedOrderCreatedNotification(null)).toBe(false);
  });

  it("menyatukan slot toast per entitas order agar pembaruan beruntun mengganti kartu di tempat", () => {
    const slotPaid = resolveNotificationToastSlotId({
      id: "notif-1",
      relatedType: "order",
      relatedId: "ord-abc",
    });
    const slotReady = resolveNotificationToastSlotId({
      id: "notif-2",
      relatedType: "order",
      relatedId: "ord-abc",
    });
    const slotOtherOrder = resolveNotificationToastSlotId({
      id: "notif-3",
      relatedType: "order",
      relatedId: "ord-xyz",
    });
    const slotSocial1 = resolveNotificationToastSlotId({
      id: "notif-4",
      relatedType: "social_post",
      relatedId: "post-1",
    });
    const slotSocial2 = resolveNotificationToastSlotId({
      id: "notif-5",
      relatedType: "social_post",
      relatedId: "post-1",
    });

    expect(slotPaid).toBe("notif:entity:order:ord-abc");
    expect(slotReady).toBe("notif:entity:order:ord-abc");
    expect(slotOtherOrder).toBe("notif:entity:order:ord-xyz");
    expect(slotSocial1).toBe("notif:notif-4");
    expect(slotSocial2).toBe("notif:notif-5");
  });

  it("mengkolaps tonggak progres ganda per pesanan tanpa menyembunyikan alert penting atau penerima berbeda", () => {
    const rows = [
      { id: "n5", recipient_id: "buyer-1", type: "order.digital_ready", related_type: "order", related_id: "ord-1" },
      { id: "n4", recipient_id: "buyer-1", type: "credit_received", related_type: "order", related_id: "ord-1" },
      { id: "n3", recipient_id: "buyer-1", type: "order.paid", related_type: "order", related_id: "ord-1" },
      { id: "n2", recipient_id: "seller-1", type: "order.paid", related_type: "order", related_id: "ord-1" },
      { id: "n1", recipient_id: "buyer-1", type: "order.created", related_type: "order", related_id: "ord-1" },
      { id: "n0", recipient_id: "buyer-1", type: "order.created", related_type: "order", related_id: "ord-2" },
    ];

    const collapsed = collapseRedundantOrderNotifications(rows);
    expect(collapsed.map((r) => r.id)).toEqual(["n5", "n4", "n2", "n0"]);
  });

  it("menyatukan collapseKey OS push untuk satu order dan menonaktifkan renotify berulang khusus order", () => {
    expect(resolvePushCollapseKey("order", "ord-99", "ebry_payment")).toBe("order_ord-99");
    expect(resolvePushCollapseKey("order", "ord-99", "ebry_order")).toBe("order_ord-99");
    expect(resolvePushCollapseKey("product_inquiry", "thr-7", "ebry_chat")).toBe("ebry_chat_thr-7");
    expect(shouldRenotifyPush("order")).toBe(false);
    expect(shouldRenotifyPush("product_inquiry")).toBe(true);
  });

  it("melewati pengiriman OS push untuk order.created agar pembeli tidak kena spam saat checkout", async () => {
    const pair = generateVapidKeyPair();
    const webPushCfg = { ...pair, subject: "mailto:support@ebrystore.my.id" };
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    try {
      const res = await dispatchSingleNotification(
        {
          id: "notif-created-1",
          recipient_id: "buyer-1",
          type: "order.created",
          title: "Pesanan dibuat",
          message: "Pesanan EBRY-1 menunggu pembayaran.",
          related_type: "order",
          related_id: "ord-1",
        },
        {
          admin: {
            from: () => {
              throw new Error("Seharusnya tidak memanggil database untuk order.created");
            },
          },
          cfg: null,
          webPushCfg,
        },
      );
      expect(res).toEqual({ configured: true, sent: 0, failed: 0, skipped: 1 });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("menjaga kontrak bebas toast ganda dan cooldown suara di seluruh alur checkout", () => {
    const dedupSrc = readFileSync("src/lib/order-notification-dedup.ts", "utf8");
    const bellSrc = readFileSync("src/components/ebry/notification-bell.tsx", "utf8");
    const toastSrc = readFileSync("src/components/ebry/notification-toast.tsx", "utf8");
    const soundSrc = readFileSync("src/hooks/use-notification-sound.ts", "utf8");
    const checkoutProdukSrc = readFileSync(
      "src/routes/_authenticated/checkout.produk.$slug.tsx",
      "utf8",
    );
    const qrisSrc = readFileSync("src/components/ebry/qris-payment.tsx", "utf8");
    const manualSrc = readFileSync("src/components/ebry/manual-payment.tsx", "utf8");
    const swSrc = readFileSync("public/sw.js", "utf8");

    expect(bellSrc).toContain("isSelfInitiatedOrderCreatedNotification");
    expect(bellSrc).toContain("relatedId: payload.new.related_id");
    expect(toastSrc).toContain("resolveNotificationToastSlotId");
    expect(soundSrc).toContain("SOUND_COOLDOWN_MS");
    expect(checkoutProdukSrc).not.toContain("dibuat. Lanjutkan pembayaran.");
    expect(qrisSrc).not.toContain('toast.success("Pembayaran diterima. Terima kasih!")');
    expect(manualSrc).not.toContain('toast.success("Bukti terkirim.');
    expect(swSrc).toContain("renotify: Boolean(payload.tag && payload.renotify)");

    for (const src of [dedupSrc, bellSrc, toastSrc, soundSrc]) {
      expect(src).not.toContain("\u2014");
    }
  });
});
