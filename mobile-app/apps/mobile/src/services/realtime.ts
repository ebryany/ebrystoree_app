import { useEffect } from "react";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  classifyNotification,
  resolveNotificationFallbackRoute,
  type NotificationCategoryDTO,
  type NotificationIconKindDTO,
} from "@ebrystore/shared";
import { supabase } from "./supabase";
import { markNotificationAlertPlayed, playAppSound, playNotificationCategoryCue } from "./sounds";
import { showToast } from "../components/FeedbackHost";

/** Notifikasi `order.created` milik pembeli dipicu oleh checkout yang baru ia jalankan sendiri. */
const SELF_TRIGGERED_TYPES = new Set(["order.created", "academic.order_created"]);

const CATEGORY_CHIP: Record<NotificationCategoryDTO, string> = {
  social: "Sosial",
  order: "Pesanan",
  finance: "Saldo",
  chat: "Chat",
  store: "Toko",
  system: "Info",
  transaction: "Pesanan",
};

function toastChip(
  category: NotificationCategoryDTO,
  iconKind: NotificationIconKindDTO,
  urgent: boolean,
): string {
  if (urgent && category === "system") return "Penting";
  if (iconKind === "payment") return "Pembayaran";
  return CATEGORY_CHIP[category];
}

function toastActionLabel(
  category: NotificationCategoryDTO,
  iconKind: NotificationIconKindDTO,
): string {
  switch (category) {
    case "order":
    case "transaction":
      return "Lihat pesanan";
    case "finance":
      return "Cek saldo";
    case "chat":
      return "Balas chat";
    case "store":
      return "Lihat toko";
    case "social":
      return iconKind === "follow" ? "Lihat profil" : "Buka utas";
    default:
      return "Lihat detail";
  }
}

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
              id?: string | null;
              title?: string | null;
              message?: string | null;
              body?: string | null;
              action_url?: string | null;
              type?: string | null;
              related_type?: string | null;
              related_id?: string | null;
              metadata?: Record<string, unknown> | null;
            } | null;
            const typeLower = String(row?.type ?? "").toLowerCase();
            const meta =
              row?.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
                ? row.metadata
                : null;
            const { category, iconKind, severity } = classifyNotification(
              typeLower,
              meta,
              row?.related_type ?? null,
            );

            // Banner `order.created` milik pembeli berasal dari checkout yang baru ia jalankan.
            let selfTriggered = false;
            let selfUnsure = false;
            if (SELF_TRIGGERED_TYPES.has(typeLower)) {
              const actorId = typeof meta?.actor_id === "string" ? meta.actor_id : null;
              const role = typeof meta?.recipient_role === "string" ? meta.recipient_role : null;
              if (actorId === userId || role === "buyer") selfTriggered = true;
              else if (!actorId && !role) selfUnsure = true;
            }

            if (!selfTriggered && row?.title) {
              // Suara dan haptik sekali saja per notifikasi, dan dilewati bila asal pemicunya tak pasti.
              if (!selfUnsure && markNotificationAlertPlayed(row.id ?? null)) {
                playNotificationCategoryCue(category, severity);
              }
              const targetRoute = resolveNotificationFallbackRoute({
                type: typeLower,
                relatedType: row.related_type ?? null,
                relatedId: row.related_id ?? null,
                actionUrl: row.action_url ?? null,
                metadata: meta,
              });
              const msgText = (row.message ?? row.body ?? "").trim();
              const urgent = severity === "urgent" || severity === "warning";
              showToast({
                title: String(row.title),
                message: msgText || undefined,
                kind: urgent ? "error" : severity === "positive" ? "success" : "info",
                badgeTone: iconKind,
                categoryLabel: toastChip(category, iconKind, urgent),
                silent: true,
                ...(targetRoute
                  ? {
                      actionLabel: toastActionLabel(category, iconKind),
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
