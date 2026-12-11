import { useSyncExternalStore } from "react";

/**
 * Pub/sub ringan untuk melacak ID kiriman aktif di viewport tanpa memicu
 * re-render pada FlashList atau seluruh layar Teras saat pengguna menggulir (60/120fps).
 */
let activeVisiblePostId: string | null = null;
const listeners = new Set<() => void>();

export function setActiveVisiblePostId(nextId: string | null): void {
  if (activeVisiblePostId === nextId) return;
  activeVisiblePostId = nextId;
  listeners.forEach((cb) => cb());
}

export function getActiveVisiblePostId(): string | null {
  return activeVisiblePostId;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Hanya re-render komponen ketika status visibilitas `postId` miliknya benar-benar berubah. */
export function useIsPostVisible(postId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => activeVisiblePostId === postId,
    () => false,
  );
}
