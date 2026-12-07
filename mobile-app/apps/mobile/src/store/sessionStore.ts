import { create } from "zustand";
import type { UserBootstrapDTO } from "@ebrystore/shared";
import { useCartStore } from "./cartStore";

interface SessionState {
  initialized: boolean;
  userId: string | null;
  bootstrap: UserBootstrapDTO | null;
  hideSellerBalance: boolean;
  setAuth: (userId: string | null) => void;
  setBootstrap: (data: UserBootstrapDTO | null) => void;
  toggleHideSellerBalance: () => void;
  clearSession: () => void;
}

export const useSessionStore = create<SessionState>((set, get) => ({
  initialized: false,
  userId: null,
  bootstrap: null,
  hideSellerBalance: false,
  setAuth: (userId) => {
    set({ initialized: true, userId });
    void useCartStore.getState().syncOwner(userId);
  },
  setBootstrap: (bootstrap) => set({ bootstrap }),
  toggleHideSellerBalance: () => set((s) => ({ hideSellerBalance: !s.hideSellerBalance })),
  clearSession: () => {
    const prevUserId = get().userId;
    set({
      initialized: true,
      userId: null,
      bootstrap: null,
      hideSellerBalance: false,
    });
    void useCartStore.getState().purgeOnLogout(prevUserId);
  },
}));
