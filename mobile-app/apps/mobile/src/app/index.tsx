import React from "react";
import { Redirect } from "expo-router";
import { hasDismissedOnboarding } from "../lib/onboarding-state";
import { useSessionStore } from "../store/sessionStore";

/**
 * Rute masuk `/`:
 * - Pengguna sudah login atau sudah melewati onboarding -> Beranda Sosial Media Teras (`/(buyer)/teras`).
 * - Pengguna baru/tamu -> Layar Home Onboarding full-screen swipeable (`/(auth)/welcome`).
 */
export default function EntryScreen() {
  const userId = useSessionStore((s) => s.userId);
  if (userId || hasDismissedOnboarding()) {
    return <Redirect href={"/(buyer)/teras" as never} />;
  }
  return <Redirect href={"/(auth)/welcome" as never} />;
}
