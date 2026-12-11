import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import {
  BricolageGrotesque_600SemiBold,
  BricolageGrotesque_700Bold,
  BricolageGrotesque_800ExtraBold,
} from "@expo-google-fonts/bricolage-grotesque";
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from "@expo-google-fonts/plus-jakarta-sans";
import {
  JetBrainsMono_500Medium,
  JetBrainsMono_600SemiBold,
} from "@expo-google-fonts/jetbrains-mono";
import type {
  NotificationItemDTO,
  StoryFeedResponseDTO,
  TerasPostDTO,
  UserBootstrapDTO,
} from "@ebrystore/shared";
import { ThemeProvider, useTheme } from "../theme/ThemeProvider";
import { configureGlobalTypography } from "../theme/configureText";
import { supabase } from "../services/supabase";
import { apiRequest, setCachedApiAccessToken } from "../services/api";
import {
  clearQueryDiskCache,
  hydrateQueryDiskCache,
  scheduleSaveQueryDiskCache,
} from "../services/queryCache";
import { useUserRealtimeBadges } from "../services/realtime";
import { usePushNotifications } from "../services/push";
import { initNotificationSounds } from "../services/sounds";
import { clearNativeGoogleCredentialState } from "../services/googleAuth";
import { useSessionStore } from "../store/sessionStore";
import { QuickCheckoutSheetHost } from "../components/QuickCheckoutSheet";
import { TopupBottomSheetHost } from "../components/TopupBottomSheet";
import { CheckoutTransitionOverlayHost } from "../components/CheckoutTransitionOverlay";
import { FeedbackHost } from "../components/FeedbackHost";
import { TerasMark } from "../components/BrandMarks";
import { FONTS } from "../theme/tokens";

configureGlobalTypography();

if (Platform.OS !== "web") {
  void SplashScreen.preventAutoHideAsync().catch(() => {});
  SplashScreen.setOptions({ duration: 240, fade: true });
}

function SessionBridge({ onHydrated }: { onHydrated: () => void }) {
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const setAuth = useSessionStore((s) => s.setAuth);
  const setBootstrap = useSessionStore((s) => s.setBootstrap);

  useEffect(() => {
    void initNotificationSounds();
  }, []);

  useEffect(() => {
    let active = true;
    void supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!active) return;
        const uid = data.session?.user?.id ?? null;
        setCachedApiAccessToken(data.session?.access_token ?? null);
        setAuth(uid);
        await hydrateQueryDiskCache(queryClient, uid);
        if (uid) {
          const cachedBoot = queryClient.getQueryData<UserBootstrapDTO>(["bootstrap", uid]);
          if (cachedBoot) setBootstrap(cachedBoot);
        }
      })
      .finally(() => {
        if (active) onHydrated();
      });

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      const nextUid = session?.user?.id ?? null;
      setCachedApiAccessToken(session?.access_token ?? null);
      setAuth(nextUid);
      if (event === "SIGNED_OUT" || !nextUid) {
        setBootstrap(null);
        queryClient.removeQueries({ queryKey: ["bootstrap"] });
        queryClient.removeQueries({ queryKey: ["buyer-orders"] });
        queryClient.removeQueries({ queryKey: ["notifications"] });
        void clearQueryDiskCache();
        if (event === "SIGNED_OUT") {
          void clearNativeGoogleCredentialState();
        }
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [setAuth, setBootstrap, queryClient, onHydrated]);

  useEffect(() => {
    const unsub = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.query.state.status === "success") {
        scheduleSaveQueryDiskCache(queryClient, userId);
      }
    });
    return () => unsub();
  }, [queryClient, userId]);

  const bootQ = useQuery({
    queryKey: ["bootstrap", userId],
    queryFn: async () => (await apiRequest<UserBootstrapDTO>("/v1/me/bootstrap")).data,
    enabled: Boolean(userId),
    staleTime: 30_000,
  });

  useEffect(() => {
    if (bootQ.data) setBootstrap(bootQ.data);
    else if (!userId) setBootstrap(null);
  }, [bootQ.data, userId, setBootstrap]);

  // Background prefetch Beranda Teras (Untuk Anda), Story Teras & Notifikasi agar instan saat buka
  useEffect(() => {
    const timer = setTimeout(() => {
      void queryClient.prefetchInfiniteQuery({
        queryKey: ["teras-feed", "for_you", "", "", userId] as const,
        initialPageParam: null as string | null,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
        queryFn: async () => {
          const res = await apiRequest<TerasPostDTO[]>("/v1/teras/feed?tab=for_you");
          const nextCursor =
            typeof res.meta?.nextCursor === "string" && res.meta.nextCursor
              ? res.meta.nextCursor
              : null;
          return { items: Array.isArray(res.data) ? res.data : [], nextCursor };
        },
        staleTime: 30_000,
      });
      if (userId) {
        void queryClient.prefetchQuery({
          queryKey: ["teras-stories", userId] as const,
          queryFn: async () => (await apiRequest<StoryFeedResponseDTO>("/v1/stories")).data,
          staleTime: 30_000,
        });
        void queryClient.prefetchInfiniteQuery({
          queryKey: ["notifications", "list", userId] as const,
          initialPageParam: null as string | null,
          getNextPageParam: (last) => last.nextCursor ?? undefined,
          queryFn: async () => {
            const res = await apiRequest<NotificationItemDTO[]>("/v1/notifications?limit=30");
            const cursor = res.meta?.nextCursor;
            const unread = res.meta?.unreadCount;
            return {
              items: Array.isArray(res.data) ? res.data : [],
              nextCursor: typeof cursor === "string" && cursor ? cursor : null,
              unreadCount: typeof unread === "number" ? unread : null,
            };
          },
          staleTime: 25_000,
        });
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [queryClient, userId]);

  useUserRealtimeBadges(userId);
  usePushNotifications(userId);
  return null;
}

function RootNavigator({
  fontsReady,
  appReady,
  onHydrated,
}: {
  fontsReady: boolean;
  appReady: boolean;
  onHydrated: () => void;
}) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isWideWebPreview = Platform.OS === "web" && width > 500;

  useEffect(() => {
    if (!appReady || Platform.OS === "web") return;
    void SplashScreen.hideAsync().catch(() => {});
  }, [appReady]);

  const innerContent = !appReady ? (
    <AppBootSplash />
  ) : (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: Platform.OS === "android" ? "slide_from_right" : "default",
          animationDuration: 200,
          freezeOnBlur: true,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="home" />
        <Stack.Screen name="catalog" />
        <Stack.Screen name="terasppob" />
        <Stack.Screen name="help" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(buyer)" />
        <Stack.Screen name="(seller)" />
        <Stack.Screen name="cart" />
        <Stack.Screen name="product/[slug]" />
        <Stack.Screen name="service/[id]" />
        <Stack.Screen name="store/[slug]" />
        <Stack.Screen name="user/[handle]" />
        <Stack.Screen name="thread/[id]" />
        <Stack.Screen name="order/[id]" />
        <Stack.Screen name="service-order/[id]" />
        <Stack.Screen name="chat/[id]" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="wallet" />
        <Stack.Screen name="onboarding-store" />
        <Stack.Screen name="po" />
        <Stack.Screen name="modals/compose-thread" options={{ presentation: "modal" }} />
        <Stack.Screen name="modals/omni-search" options={{ presentation: "modal" }} />
        <Stack.Screen
          name="modals/topup-sheet"
          options={{
            presentation: "transparentModal",
            animation: "slide_from_bottom",
            contentStyle: { backgroundColor: "transparent" },
          }}
        />
        <Stack.Screen name="modals/seller-product-form" options={{ presentation: "modal" }} />
        <Stack.Screen name="modals/seller-service-form" options={{ presentation: "modal" }} />
        <Stack.Screen name="modals/seller-store-form" options={{ presentation: "modal" }} />
      </Stack>
      <QuickCheckoutSheetHost />
      <TopupBottomSheetHost />
      <CheckoutTransitionOverlayHost />
      <FeedbackHost />
    </>
  );

  const stackNode = (
    <>
      <StatusBar style={isDark ? "light" : "dark"} />
      <SessionBridge onHydrated={onHydrated} />
      {innerContent}
    </>
  );

  if (!isWideWebPreview) {
    return stackNode;
  }

  return (
    <View
      style={[
        styles.desktopBackdrop,
        { backgroundColor: isDark ? "#050505" : "#F3F3F5" },
      ]}
    >
      <View
        style={[
          styles.phoneViewport,
          {
            backgroundColor: colors.background,
            borderColor: colors.border,
          },
        ]}
      >
        {stackNode}
      </View>
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    BricolageGrotesque_600SemiBold,
    BricolageGrotesque_700Bold,
    BricolageGrotesque_800ExtraBold,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    JetBrainsMono_500Medium,
    JetBrainsMono_600SemiBold,
  });

  const [sessionHydrated, setSessionHydrated] = useState(false);

  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            staleTime: 25_000,
            gcTime: 1000 * 60 * 30,
          },
        },
      }),
  );

  const fontsReady = fontsLoaded || Boolean(fontError);
  const appReady = fontsReady && sessionHydrated;

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <RootNavigator
            fontsReady={fontsReady}
            appReady={appReady}
            onHydrated={() => setSessionHydrated(true)}
          />
        </ThemeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

function AppBootSplash() {
  const { colors } = useTheme();
  const pulse = useRef(new Animated.Value(0.94)).current;
  const ringOpacity = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(pulse, {
            toValue: 1.04,
            duration: 850,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(pulse, {
            toValue: 0.94,
            duration: 850,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
        Animated.sequence([
          Animated.timing(ringOpacity, {
            toValue: 0.85,
            duration: 850,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(ringOpacity, {
            toValue: 0.35,
            duration: 850,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, ringOpacity]);

  return (
    <View style={[styles.bootRoot, { backgroundColor: colors.background }]}>
      <View style={styles.bootCenter}>
        <Animated.View
          style={[
            styles.bootHalo,
            {
              borderColor: colors.borderStrong,
              opacity: ringOpacity,
              transform: [{ scale: pulse }],
            },
          ]}
        >
          <View style={[styles.bootTile, { backgroundColor: colors.primary }]}>
            <TerasMark size={28} color={colors.primaryForeground} />
          </View>
        </Animated.View>
        <Text style={[styles.bootWordmark, { color: colors.foreground }]}>Teras</Text>
        <Text style={[styles.bootSub, { color: colors.mutedForeground }]}>
          Sosial · Marketplace · PPOB
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bootRoot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  bootCenter: {
    alignItems: "center",
    gap: 10,
  },
  bootHalo: {
    width: 82,
    height: 82,
    borderRadius: 28,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  bootTile: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  bootWordmark: {
    fontFamily: FONTS.displayExtra,
    fontSize: 22,
    letterSpacing: -0.5,
  },
  bootSub: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  desktopBackdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  phoneViewport: {
    flex: 1,
    width: "100%",
    maxWidth: 430,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    overflow: "hidden",
  },
});
