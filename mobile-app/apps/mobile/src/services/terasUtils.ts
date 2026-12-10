import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { useNavigation } from "expo-router";
import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import type { TerasPostDTO } from "@ebrystore/shared";

/** True selama layar pemilik komponen sedang fokus (tab/stack aktif). */
export function useScreenFocused(): boolean {
  const navigation = useNavigation();
  const [focused, setFocused] = useState(() => navigation.isFocused());
  useEffect(() => {
    setFocused(navigation.isFocused());
    const offFocus = navigation.addListener("focus", () => setFocused(true));
    const offBlur = navigation.addListener("blur", () => setFocused(false));
    return () => {
      offFocus();
      offBlur();
    };
  }, [navigation]);
  return focused;
}

/** True selama aplikasi berada di latar depan. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setActive(s === "active"));
    return () => sub.remove();
  }, []);
  return active;
}

export type TerasEngageAction = "like" | "bookmark" | "repost";

/** Satu halaman feed Teras: `data` dan `meta.nextCursor` dari endpoint /v1/teras/feed. */
export interface TerasFeedPage {
  items: TerasPostDTO[];
  nextCursor: string | null;
}

export function terasThreadUrl(postId: string): string {
  return `https://app.ebrystore.my.id/dashboard/thread/${postId}`;
}

/** Waktu relatif ringkas dalam Bahasa Indonesia: "baru saja", "5 mnt", "3 j", "2 h", "12 Mar". */
export function formatRelativeId(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const diff = Math.max(0, now - t);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "baru saja";
  if (min < 60) return `${min} mnt`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} j`;
  const day = Math.floor(hour / 24);
  if (day < 7) return `${day} h`;
  return new Date(t).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
}

/** Sisa waktu catatan 24 jam, mis. "Berakhir dalam 5 jam". */
export function formatNoteRemaining(expiresAt: string | null | undefined): string | null {
  if (!expiresAt) return null;
  const t = new Date(expiresAt).getTime();
  if (Number.isNaN(t)) return null;
  const ms = t - Date.now();
  if (ms <= 0) return "Sudah berakhir";
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 1) return `Berakhir dalam ${hours} jam`;
  const mins = Math.max(1, Math.floor(ms / 60_000));
  return `Berakhir dalam ${mins} menit`;
}

/** Terapkan toggle suka/simpan/repost secara lokal (optimistis). */
export function applyEngageToPost(p: TerasPostDTO, action: TerasEngageAction): TerasPostDTO {
  if (action === "like") {
    const next = !p.likedByMe;
    return { ...p, likedByMe: next, likesCount: Math.max(0, p.likesCount + (next ? 1 : -1)) };
  }
  if (action === "bookmark") {
    return { ...p, bookmarkedByMe: !p.bookmarkedByMe };
  }
  const next = !p.repostedByMe;
  return {
    ...p,
    repostedByMe: next,
    repostsCount: Math.max(0, (p.repostsCount ?? 0) + (next ? 1 : -1)),
  };
}

const POST_CACHE_ROOTS = ["teras-feed", "teras-thread", "teras-inline-replies"] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function mapPostList(
  list: TerasPostDTO[],
  postId: string,
  patch: (p: TerasPostDTO) => TerasPostDTO,
): TerasPostDTO[] {
  let changed = false;
  const next = list.map((p) => {
    if (p.id !== postId) return p;
    changed = true;
    return patch(p);
  });
  return changed ? next : list;
}

/**
 * Ubah satu kiriman di semua cache Teras yang menyimpannya. Mengenali empat bentuk:
 * array biasa, `InfiniteData<{items}>`, detail utas `{post, replies}` dan array balasan.
 */
export function patchPostInTerasCaches(
  qc: QueryClient,
  postId: string,
  patch: (p: TerasPostDTO) => TerasPostDTO,
): void {
  for (const root of POST_CACHE_ROOTS) {
    qc.setQueriesData({ queryKey: [root] }, (old: unknown) => {
      if (Array.isArray(old)) return mapPostList(old as TerasPostDTO[], postId, patch);
      if (!isRecord(old)) return old;
      if (Array.isArray(old.pages)) {
        const data = old as unknown as InfiniteData<TerasFeedPage>;
        let changed = false;
        const pages = data.pages.map((page) => {
          const items = mapPostList(page.items, postId, patch);
          if (items !== page.items) changed = true;
          return items === page.items ? page : { ...page, items };
        });
        return changed ? { ...data, pages } : old;
      }
      if (isRecord(old.post) && Array.isArray(old.replies)) {
        const detail = old as unknown as { post: TerasPostDTO; replies: TerasPostDTO[] };
        const post = detail.post.id === postId ? patch(detail.post) : detail.post;
        const replies = mapPostList(detail.replies, postId, patch);
        if (post === detail.post && replies === detail.replies) return old;
        return { ...detail, post, replies };
      }
      return old;
    });
  }
}

export type TerasCacheSnapshot = Array<[readonly unknown[], unknown]>;

export function snapshotTerasCaches(qc: QueryClient): TerasCacheSnapshot {
  const out: TerasCacheSnapshot = [];
  for (const root of POST_CACHE_ROOTS) {
    for (const [key, data] of qc.getQueriesData({ queryKey: [root] })) {
      out.push([key, data]);
    }
  }
  return out;
}

export function restoreTerasCaches(qc: QueryClient, snapshot: TerasCacheSnapshot | undefined): void {
  if (!snapshot) return;
  for (const [key, data] of snapshot) qc.setQueryData(key, data);
}

/** Hapus satu kiriman dari semua cache feed dan balasan (setelah dihapus di server). */
export function removePostFromTerasCaches(qc: QueryClient, postId: string): void {
  for (const root of ["teras-feed", "teras-inline-replies"] as const) {
    qc.setQueriesData({ queryKey: [root] }, (old: unknown) => {
      if (Array.isArray(old)) {
        const next = (old as TerasPostDTO[]).filter((p) => p.id !== postId);
        return next.length === old.length ? old : next;
      }
      if (isRecord(old) && Array.isArray(old.pages)) {
        const data = old as unknown as InfiniteData<TerasFeedPage>;
        return {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.filter((p) => p.id !== postId),
          })),
        };
      }
      return old;
    });
  }
}
