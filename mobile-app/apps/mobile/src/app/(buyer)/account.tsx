import React from "react";
import { useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { TerasProfileDTO } from "@ebrystore/shared";

import { apiRequest } from "../../services/api";
import { useSessionStore } from "../../store/sessionStore";
import { AuthScreenContent } from "../(auth)/login";
import { TerasProfileScreenView } from "../../components/TerasProfileScreenView";

/**
 * Profil Pengguna Sendiri (dipakai sebagai layar standalone `/(buyer)/account` maupun embedded di Tab 5 `Profil`).
 */
export function OwnProfilePane({
  embedded = false,
  initialTab = "threads",
}: {
  embedded?: boolean;
  initialTab?: "threads" | "gallery" | "etalase" | "saved";
}) {
  const userId = useSessionStore((s) => s.userId);
  const queryClient = useQueryClient();

  const profileQ = useQuery({
    queryKey: ["teras-profile", userId],
    queryFn: async () => (await apiRequest<TerasProfileDTO>("/v1/teras/profile")).data,
    enabled: Boolean(userId),
  });

  if (!userId) {
    return <AuthScreenContent embedded />;
  }

  return (
    <TerasProfileScreenView
      profileData={profileQ.data}
      loading={profileQ.isPending}
      error={profileQ.isError ? profileQ.error : null}
      refreshing={profileQ.isRefetching}
      showBack={!embedded}
      embedded={embedded}
      initialTab={initialTab}
      onRefresh={() => void profileQ.refetch()}
      onRefetchAll={() => {
        void queryClient.invalidateQueries({ queryKey: ["teras-profile", userId] });
      }}
    />
  );
}

export default function ThreadsProfileScreen() {
  const params = useLocalSearchParams<{ tab?: string }>();
  return (
    <OwnProfilePane
      embedded={false}
      initialTab={params.tab === "bookmarks" ? "saved" : "threads"}
    />
  );
}
