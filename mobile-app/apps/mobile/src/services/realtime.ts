import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";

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
        () => {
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
        () => {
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
