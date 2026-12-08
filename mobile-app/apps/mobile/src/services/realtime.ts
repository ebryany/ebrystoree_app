import { useEffect } from "react";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { resolveMobileDeepLink } from "@ebrystore/shared";
import { supabase } from "./supabase";
import { playAppSound } from "./sounds";
import { showToast } from "../components/FeedbackHost";

/**
 * Langganan Supabase Realtime khusus ruang percakapan aktif (pesan baru & baca).
 * Otomatis membersihkan channel saat unmount agar hemat baterai dan RAM.
 */
export function useChatThreadRealtime(inquiryId: string | null | undefined) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!inquiryId) return;
    const channel = supabase
      .channel(`mobile-chat-${inquiryId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "product_inquiry_messages",
          filter: `inquiry_id=eq.${inquiryId}`,
        },
        (payload) => {
          if (payload.eventType === "INSERT") {
            playAppSound("notification", { volume: 0.55 });
          }
          void queryClient.invalidateQueries({ queryKey: ["chat-messages", inquiryId] });
          void queryClient.invalidateQueries({ queryKey: ["chat-list"] });
          void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [inquiryId, queryClient]);
}

/**
 * Langganan Realtime global tipis untuk badge notifikasi, chat, dan struk digital.
 * Memutar suara chime + banner notifikasi saat ada pemberitahuan baru masuk.
 */
export function useUserRealtimeBadges(userId: string | null | undefined) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`mobile-badges-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${userId}`,
        },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const row = payload.new as {
              title?: string | null;
              message?: string | null;
              body?: string | null;
              action_url?: string | null;
              type?: string | null;
            } | null;
            const kindType = String(row?.type ?? "").toLowerCase();
            const isPaymentEvent =
              kindType.includes("paid") ||
              kindType.includes("topup") ||
              kindType.includes("completed");
            const badgeTone = kindType.startsWith("social.like")
              ? "like"
              : kindType.startsWith("social.follow")
                ? "follow"
                : kindType.startsWith("social.repost")
                  ? "repost"
                  : kindType.startsWith("social")
                    ? "reply"
                    : kindType.includes("chat") || kindType.includes("inquiry")
                      ? "chat"
                      : kindType.includes("topup") || kindType.includes("credit") || kindType.includes("wallet")
                        ? "wallet"
                        : kindType.includes("order") || kindType.includes("paid")
                          ? "order"
                          : "info";
            playAppSound(isPaymentEvent ? "success" : "notification");
            if (row?.title) {
              const targetRoute = resolveMobileDeepLink(row.action_url ?? null);
              const msgText = (row.message ?? row.body ?? "").trim();
              showToast({
                title: String(row.title),
                message: msgText || undefined,
                kind: isPaymentEvent ? "success" : "info",
                badgeTone,
                silent: true,
                ...(targetRoute
                  ? {
                      actionLabel: "Ketuk untuk melihat",
                      onAction: () => router.push(targetRoute as never),
                    }
                  : {}),
              });
            }
          }
          void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
          void queryClient.invalidateQueries({ queryKey: ["notifications"] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "digital_order_receipts",
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
          void queryClient.invalidateQueries({ queryKey: ["order-detail"] });
          void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "product_inquiries",
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
          void queryClient.invalidateQueries({ queryKey: ["chat-list"] });
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [queryClient, userId]);
}
