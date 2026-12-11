import React from "react";
import { Tabs } from "expo-router";

/**
 * Layout ruang Pembeli / Teras:
 * Navigasi utama kini memakai Facebook Swipeable 6-Tab Top Shell (`FacebookTopShell`)
 * langsung di dalam `/(buyer)/teras`, sehingga tidak ada bottom bar ganda yang memakan layar.
 */
export default function BuyerTabLayout() {
  return (
    <Tabs
      initialRouteName="teras"
      screenOptions={{
        headerShown: false,
        lazy: true,
        freezeOnBlur: true,
      }}
      tabBar={() => null}
    >
      <Tabs.Screen name="index" options={{ href: null }} />
      <Tabs.Screen name="teras" options={{ title: "Teras" }} />
      <Tabs.Screen name="explore" options={{ href: null, title: "Jelajah" }} />
      <Tabs.Screen name="alerts" options={{ href: null, title: "Notifikasi" }} />
      <Tabs.Screen name="account" options={{ href: null, title: "Profil" }} />
      <Tabs.Screen name="chat" options={{ href: null, title: "Chat" }} />
      <Tabs.Screen name="orders" options={{ href: null, title: "Pesanan" }} />
    </Tabs>
  );
}
