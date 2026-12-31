import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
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
      .channel(`mobile-chat:${inquiryId}`, { config: { private: true } })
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
 * Menyegarkan detail order saat status order, pembayaran, receipt digital,
 * atau histori status berubah. Polling provider pembayaran tetap dipakai
 * sebagai fallback provider.
 */
export function useOrderRealtime(orderId: string | null | undefined) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!orderId) return;
    const refreshOrder = () => {
      void queryClient.invalidateQueries({ queryKey: ["order-detail", orderId] });
      void queryClient.invalidateQueries({ queryKey: ["order-payment", orderId] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-entitlements"] });
      void queryClient.invalidateQueries({ queryKey: ["ppob-history"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    };
    const channel = supabase
      .channel(`mobile-order:${orderId}`, { config: { private: true } })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders", filter: `id=eq.${orderId}` },
        refreshOrder,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "payments", filter: `order_id=eq.${orderId}` },
        refreshOrder,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "digital_order_receipts",
          filter: `order_id=eq.${orderId}`,
        },
        refreshOrder,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "order_status_histories",
          filter: `order_id=eq.${orderId}`,
        },
        refreshOrder,
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [orderId, queryClient]);
}

/**
 * Presence & indikator mengetik realtime 1:1 dengan website (`src/hooks/use-chat-typing.ts`).
 * - Menggunakan kanal privat `chat-typing:<inquiryId>` dan `peerKey` buram (SEC-010).
 * - `partnerOnlineInThread` hanya bernilai `true` saat lawan bicara benar-benar membuka thread ini.
 */
export function useChatThreadPresence(
  inquiryId: string | null | undefined,
  selfId: string | null | undefined,
  enabled = true,
) {
  const [partnerOnlineInThread, setPartnerOnlineInThread] = useState(false);
  const [partnerActivity, setPartnerActivity] = useState<"typing" | "recording" | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSentRef = useRef(0);
  const peerKeyRef = useRef<string>(
    `peer:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
  );

  useEffect(() => {
    setPartnerOnlineInThread(false);
    setPartnerActivity(null);
    if (!enabled || !inquiryId || !selfId) return;

    const peerKey = peerKeyRef.current;
    const ch = supabase.channel(`chat-typing:${inquiryId}`, {
      config: { private: true, broadcast: { self: false }, presence: { key: peerKey } },
    });
    channelRef.current = ch;

    ch.on("broadcast" as any, { event: "typing" } as any, (payload: any) => {
      const from = payload?.payload?.peerKey as string | undefined;
      if (!from || from === peerKey) return;
      const act =
        payload?.payload?.activity === "recording"
          ? "recording"
          : payload?.payload?.activity === "idle"
            ? null
            : "typing";
      setPartnerActivity(act);
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
      if (act) {
        clearTimerRef.current = setTimeout(() => setPartnerActivity(null), 3000);
      }
    });

    ch.on("presence" as any, { event: "sync" } as any, () => {
      const others = Object.keys(ch.presenceState()).filter((k) => k !== peerKey);
      setPartnerOnlineInThread(others.length > 0);
      if (others.length === 0) setPartnerActivity(null);
    });

    const isVisibleNow = () => {
      if (Platform.OS === "web") {
        const g = globalThis as { document?: { visibilityState?: string } };
        return !g.document || g.document.visibilityState === "visible";
      }
      return AppState.currentState === "active";
    };

    const syncTrack = () => {
      if (isVisibleNow()) void ch.track({ at: Date.now() });
      else void ch.untrack();
    };

    ch.subscribe((status) => {
      if (status === "SUBSCRIBED") syncTrack();
    });

    const appSub = AppState.addEventListener("change", () => syncTrack());
    const webDoc =
      Platform.OS === "web"
        ? (globalThis as {
            document?: {
              addEventListener?: (ev: string, fn: () => void) => void;
              removeEventListener?: (ev: string, fn: () => void) => void;
            };
          }).document
        : undefined;
    webDoc?.addEventListener?.("visibilitychange", syncTrack);

    return () => {
      appSub.remove();
      webDoc?.removeEventListener?.("visibilitychange", syncTrack);
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
      channelRef.current = null;
      setPartnerOnlineInThread(false);
      setPartnerActivity(null);
      void supabase.removeChannel(ch);
    };
  }, [inquiryId, selfId, enabled]);

  const sendTyping = useCallback(() => {
    const ch = channelRef.current;
    if (!ch) return;
    const now = Date.now();
    if (now - lastSentRef.current < 2000) return;
    lastSentRef.current = now;
    void ch.send({
      type: "broadcast",
      event: "typing",
      payload: { peerKey: peerKeyRef.current, activity: "typing" },
    });
  }, []);

  return {
    partnerOnlineInThread,
    partnerTyping: partnerActivity === "typing",
    partnerRecording: partnerActivity === "recording",
    sendTyping,
  };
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
      .channel(`mobile-badges:${userId}`, { config: { private: true } })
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
