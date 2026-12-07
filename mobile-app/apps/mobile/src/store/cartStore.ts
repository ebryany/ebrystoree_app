import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";

export interface CartItem {
  key: string;
  productId: string;
  slug: string;
  name: string;
  variantId: string | null;
  variantName: string | null;
  unitPrice: number;
  basePrice: number;
  quantity: number;
  maxQty: number;
  deliveryMode: string;
  thumbnailUrl: string | null;
  storeName: string;
  storeSlug: string | null;
}

interface WebStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getWebSessionStorage(): WebStorageLike | null {
  if (Platform.OS !== "web") return null;
  try {
    const g = globalThis as unknown as { sessionStorage?: WebStorageLike };
    return g.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function storageKeyFor(ownerKey: string): string {
  const safeOwner = ownerKey.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64) || "guest";
  return `ebry_mobile_cart_${safeOwner}`;
}

async function readPersistedCart(ownerKey: string): Promise<CartItem[]> {
  const key = storageKeyFor(ownerKey);
  try {
    const raw =
      Platform.OS === "web"
        ? (getWebSessionStorage()?.getItem(key) ?? null)
        : await SecureStore.getItemAsync(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is CartItem =>
        Boolean(x && typeof x.key === "string" && typeof x.productId === "string"),
    );
  } catch {
    return [];
  }
}

async function writePersistedCart(ownerKey: string, items: CartItem[]): Promise<void> {
  const key = storageKeyFor(ownerKey);
  try {
    const serialized = JSON.stringify(items);
    if (Platform.OS === "web") {
      if (items.length === 0) getWebSessionStorage()?.removeItem(key);
      else getWebSessionStorage()?.setItem(key, serialized);
      return;
    }
    if (items.length === 0) await SecureStore.deleteItemAsync(key);
    else await SecureStore.setItemAsync(key, serialized);
  } catch {
    // Abaikan kegagalan storage perangkat penuh tanpa merusak sesi
  }
}

interface AddCartInput {
  productId: string;
  slug: string;
  name: string;
  variantId?: string | null;
  variantName?: string | null;
  unitPrice: number;
  basePrice?: number;
  quantity?: number;
  deliveryMode?: string;
  thumbnailUrl?: string | null;
  storeName?: string;
  storeSlug?: string | null;
}

interface CartState {
  ownerKey: string;
  items: CartItem[];
  syncOwner: (userId: string | null) => Promise<void>;
  addItem: (input: AddCartInput) => void;
  setQuantity: (itemKey: string, quantity: number) => void;
  removeItem: (itemKey: string) => void;
  clearCart: () => void;
  purgeOnLogout: (previousUserId: string | null) => Promise<void>;
}

export const useCartStore = create<CartState>((set, get) => ({
  ownerKey: "guest",
  items: [],

  syncOwner: async (userId) => {
    const nextOwner = userId ?? "guest";
    if (get().ownerKey === nextOwner && get().items.length > 0) return;
    const loaded = await readPersistedCart(nextOwner);
    set({ ownerKey: nextOwner, items: loaded });
  },

  addItem: (input) => {
    const deliveryMode = input.deliveryMode ?? "file";
    const maxQty = deliveryMode === "code" || deliveryMode === "unique" ? 1 : 10;
    const variantId = input.variantId ?? null;
    const key = `${input.productId}:${variantId ?? "base"}`;
    const addQty = Math.max(1, Math.min(maxQty, input.quantity ?? 1));

    const current = get().items;
    const idx = current.findIndex((it) => it.key === key);
    let next: CartItem[];
    if (idx >= 0) {
      next = current.map((it, i) =>
        i === idx
          ? {
              ...it,
              unitPrice: input.unitPrice,
              basePrice: input.basePrice ?? input.unitPrice,
              maxQty,
              quantity: Math.min(maxQty, it.quantity + addQty),
            }
          : it,
      );
    } else {
      next = [
        ...current,
        {
          key,
          productId: input.productId,
          slug: input.slug,
          name: input.name,
          variantId,
          variantName: input.variantName ?? null,
          unitPrice: input.unitPrice,
          basePrice: input.basePrice ?? input.unitPrice,
          quantity: addQty,
          maxQty,
          deliveryMode,
          thumbnailUrl: input.thumbnailUrl ?? null,
          storeName: input.storeName ?? "Ebrystore",
          storeSlug: input.storeSlug ?? null,
        },
      ];
    }
    set({ items: next });
    void writePersistedCart(get().ownerKey, next);
  },

  setQuantity: (itemKey, quantity) => {
    const current = get().items;
    const next =
      quantity <= 0
        ? current.filter((it) => it.key !== itemKey)
        : current.map((it) =>
            it.key === itemKey
              ? { ...it, quantity: Math.max(1, Math.min(it.maxQty, quantity)) }
              : it,
          );
    set({ items: next });
    void writePersistedCart(get().ownerKey, next);
  },

  removeItem: (itemKey) => {
    const next = get().items.filter((it) => it.key !== itemKey);
    set({ items: next });
    void writePersistedCart(get().ownerKey, next);
  },

  clearCart: () => {
    const owner = get().ownerKey;
    set({ items: [] });
    void writePersistedCart(owner, []);
  },

  purgeOnLogout: async (previousUserId) => {
    if (previousUserId) {
      await writePersistedCart(previousUserId, []);
    }
    await writePersistedCart("guest", []);
    set({ ownerKey: "guest", items: [] });
  },
}));
