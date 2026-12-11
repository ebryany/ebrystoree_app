import React from "react";
import { useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { TerasProfileDTO } from "@ebrystore/shared";

import { apiRequest } from "../../services/api";
import { useSessionStore } from "../../store/sessionStore";
import { TerasProfileScreenView } from "../../components/TerasProfileScreenView";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Layar Profil Publik Kreator (`/user/[handle]`):
 * Mendukung baik `@handle` maupun `userId` UUID, lengkap dengan Cover Banner,
 * Cincin Story aktif, tombol Ikuti/Chat Toko, Galeri 3-kolom, Kiriman, dan Etalase.
 */
export default function PublicCreatorProfileScreen() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const userId = useSessionStore((s) => s.userId);
  const queryClient = useQueryClient();

  const rawKey = decodeURIComponent(String(handle ?? "")).replace(/^@+/, "").trim();
  const queryParam = UUID_RE.test(rawKey)
    ? `userId=${encodeURIComponent(rawKey)}`
    : `handle=${encodeURIComponent(rawKey)}`;

  const profileQ = useQuery({
    queryKey: ["teras-public-profile", rawKey, userId],
    queryFn: async () =>
      (
        await apiRequest<TerasProfileDTO>(`/v1/teras/profile?${queryParam}`, {
          auth: Boolean(userId),
        })
      ).data,
    enabled: rawKey.length > 0,
  });

  return (
    <TerasProfileScreenView
      profileData={profileQ.data}
      loading={profileQ.isPending}
      error={profileQ.isError ? profileQ.error : null}
      refreshing={profileQ.isRefetching}
      showBack
      onRefresh={() => void profileQ.refetch()}
      onRefetchAll={() => {
        void queryClient.invalidateQueries({ queryKey: ["teras-public-profile", rawKey] });
      }}
    />
  );
}
