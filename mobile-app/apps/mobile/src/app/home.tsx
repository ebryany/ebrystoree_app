import React from "react";
import { Redirect } from "expo-router";
import { hasDismissedOnboarding } from "../lib/onboarding-state";
import { useSessionStore } from "../store/sessionStore";

/**
 * Rute `/home`:
 * - Pengguna sudah login atau sudah melewati onboarding di sesi ini -> Beranda Sosial Media Teras (`/(buyer)/teras`)
 * - Kunjungan pertama (tamu) -> Layar Home Onboarding full-screen swipeable (`/(auth)/welcome`)
 */
export default function PublicHomeScreen() {
  const userId = useSessionStore((s) => s.userId);
  if (userId || hasDismissedOnboarding()) {
    return <Redirect href={"/(buyer)/teras" as never} />;
  }
  return <Redirect href={"/(auth)/welcome" as never} />;
}
