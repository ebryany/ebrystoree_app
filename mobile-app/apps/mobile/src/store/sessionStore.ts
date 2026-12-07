import { create } from "zustand";
import type { UserBootstrapDTO } from "@ebrystore/shared";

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

export const useSessionStore = create<SessionState>((set) => ({
  initialized: false,
  userId: null,
  bootstrap: null,
  hideSellerBalance: false,
  setAuth: (userId) => set({ initialized: true, userId }),
  setBootstrap: (bootstrap) => set({ bootstrap }),
  toggleHideSellerBalance: () => set((s) => ({ hideSellerBalance: !s.hideSellerBalance })),
  clearSession: () =>
    set({
      initialized: true,
      userId: null,
      bootstrap: null,
      hideSellerBalance: false,
    }),
}));
