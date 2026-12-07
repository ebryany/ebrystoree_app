import React, { useEffect, useState } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import type { UserBootstrapDTO } from "@ebrystore/shared";
import { ThemeProvider, useTheme } from "../theme/ThemeProvider";
import { supabase } from "../services/supabase";
import { apiRequest } from "../services/api";
import { useUserRealtimeBadges } from "../services/realtime";
import { usePushNotifications } from "../services/push";
import { useSessionStore } from "../store/sessionStore";

function SessionBridge() {
  const userId = useSessionStore((s) => s.userId);
  const setAuth = useSessionStore((s) => s.setAuth);
  const setBootstrap = useSessionStore((s) => s.setBootstrap);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setAuth(data.session?.user?.id ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuth(session?.user?.id ?? null);
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [setAuth]);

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

  useUserRealtimeBadges(userId);
  usePushNotifications(userId);
  return null;
}

function RootNavigator() {
  const { colors, isDark } = useTheme();
  return (
    <>
      <StatusBar style={isDark ? "light" : "dark"} />
      <SessionBridge />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(buyer)" />
        <Stack.Screen name="(seller)" />
        <Stack.Screen name="product/[slug]" />
        <Stack.Screen name="order/[id]" />
        <Stack.Screen name="chat/[id]" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="wallet" />
        <Stack.Screen name="onboarding-store" />
        <Stack.Screen name="po" />
        <Stack.Screen name="modals/compose-thread" options={{ presentation: "modal" }} />
        <Stack.Screen name="modals/omni-search" options={{ presentation: "modal" }} />
        <Stack.Screen name="modals/topup-sheet" options={{ presentation: "modal" }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, staleTime: 20_000 },
        },
      }),
  );

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <RootNavigator />
        </ThemeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
