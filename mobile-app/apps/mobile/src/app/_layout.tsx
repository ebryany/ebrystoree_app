import React, { useEffect, useState } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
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
import type { UserBootstrapDTO } from "@ebrystore/shared";
import { ThemeProvider, useTheme } from "../theme/ThemeProvider";
import { supabase } from "../services/supabase";
import { apiRequest } from "../services/api";
import { useUserRealtimeBadges } from "../services/realtime";
import { usePushNotifications } from "../services/push";
import { useSessionStore } from "../store/sessionStore";
import { QuickCheckoutSheetHost } from "../components/QuickCheckoutSheet";
import { TopupBottomSheetHost } from "../components/TopupBottomSheet";
import { FeedbackHost } from "../components/FeedbackHost";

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
  const { width } = useWindowDimensions();
  const isWideWebPreview = Platform.OS === "web" && width > 500;

  const stackNode = (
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
        <Stack.Screen name="home" />
        <Stack.Screen name="catalog" />
        <Stack.Screen name="help" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(buyer)" />
        <Stack.Screen name="(seller)" />
        <Stack.Screen name="cart" />
        <Stack.Screen name="product/[slug]" />
        <Stack.Screen name="service/[id]" />
        <Stack.Screen name="store/[slug]" />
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
      <FeedbackHost />
    </>
  );

  if (!isWideWebPreview) {
    return stackNode;
  }

  // Saat dibuka lewat browser desktop (mis. localhost:8081 tanpa DevTools F12),
  // bingkai aplikasi di lebar ponsel native 430px agar proporsi identik APK Android/iOS.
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
  const [fontsLoaded] = useFonts({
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

  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, staleTime: 20_000 },
        },
      }),
  );

  void fontsLoaded;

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

const styles = StyleSheet.create({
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
