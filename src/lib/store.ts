import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Product } from "@prisma/client";
import type { CheckoutReference, CheckoutStatus } from "./checkout-contract";

export interface CartItem {
  product: Product;
  quantity: number;
  lineId?: string;
}

type PendingCheckout = CheckoutReference & {
  checkoutId: string;
  startedAt: number;
  status: "preparing" | "open" | "processing";
  quantities: Record<string, number>;
};

const emptyCart = {
  items: [] as CartItem[],
  pickupDate: null,
  pickupTime: null,
  pendingCheckout: null,
  lastPaidOrder: null,
};

export const cartStorageKey = "lamaisonsucree-cart";

function cartLineKey(item: CartItem) {
  return item.lineId ?? item.product.id;
}

interface CartState {
  items: CartItem[];
  pickupDate: string | null;
  pickupTime: string | null;
  ownerId: string | null;
  pendingCheckout: PendingCheckout | null;
  lastPaidOrder: string | null;
  addItem: (product: Product, quantity?: number) => void;
  removeItem: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  setPickupSlot: (date: string, time: string) => void;
  claimCart: (userId: string) => void;
  beginCheckout: (userId: string, checkoutId: string) => void;
  followCheckout: (userId: string, fromId: string, checkoutId: string) => void;
  applyCheckoutStatus: (userId: string, result: CheckoutStatus) => void;
  discardCheckout: (userId: string, checkoutId: string) => void;
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      ...emptyCart,
      ownerId: null,
      
      addItem: (product, quantity = 1) => {
        const currentItems = get().items;
        const existingItem = currentItems.find((item) => item.product.id === product.id);
        
        if (existingItem) {
          set({
            lastPaidOrder: null,
            items: currentItems.map((item) => 
              item.product.id === product.id 
                ? { ...item, quantity: item.quantity + quantity } 
                : item
            )
          });
        } else {
          set({ items: [...currentItems, { product, quantity, lineId: crypto.randomUUID() }], lastPaidOrder: null });
        }
      },
      
      removeItem: (productId) => {
        get().updateQuantity(productId, 0);
      },
      
      updateQuantity: (productId, quantity) => {
        set((state) => {
          const item = state.items.find((line) => line.product.id === productId);
          if (!item) return state;
          const items = quantity > 0
            ? state.items.map((line) => line === item ? { ...line, quantity } : line)
            : state.items.filter((line) => line !== item);
          const checkout = state.pendingCheckout;
          const key = cartLineKey(item);
          if (!checkout || !(checkout.quantities[key] > quantity)) return { items };
          return {
            items,
            pendingCheckout: { ...checkout, quantities: { ...checkout.quantities, [key]: Math.max(0, quantity) } },
          };
        });
      },
      
      clearCart: () => set({ ...emptyCart, ownerId: null }),
      
      setPickupSlot: (date, time) => set({ pickupDate: date, pickupTime: time }),
      claimCart: (userId) => set((state) => {
        if (state.ownerId === userId) return state;
        if (!state.ownerId) return { ownerId: userId };
        return { ...emptyCart, ownerId: userId };
      }),
      beginCheckout: (userId, checkoutId) => set((state) => {
        if (state.ownerId !== userId || state.pendingCheckout) return state;
        return {
          lastPaidOrder: null,
          pendingCheckout: {
            checkoutId,
            startedAt: Date.now(),
            status: "preparing",
            quantities: Object.fromEntries(state.items.map((item) => [cartLineKey(item), item.quantity])),
          },
        };
      }),
      followCheckout: (userId, fromId, checkoutId) => set((state) => {
        if (state.ownerId !== userId || state.pendingCheckout?.checkoutId !== fromId) return state;
        return { pendingCheckout: { checkoutId, startedAt: Date.now(), status: "preparing", quantities: {} } };
      }),
      applyCheckoutStatus: (userId, result) => set((state) => {
        if (state.ownerId !== userId || !state.pendingCheckout) return state;
        const checkout = state.pendingCheckout;
        if (checkout.checkoutId !== result.checkoutId && (!checkout.sessionId || checkout.sessionId !== result.sessionId)) {
          return state;
        }
        if (result.status === "paid") {
          const items = state.items
            .map((item) => ({ ...item, quantity: item.quantity - (checkout.quantities[cartLineKey(item)] ?? 0) }))
            .filter((item) => item.quantity > 0);
          const pickup = items.length ? {} : { pickupDate: null, pickupTime: null };
          return { ...pickup, items, pendingCheckout: null, lastPaidOrder: result.orderId };
        }
        if (result.status === "expired" || (result.status === "missing" && Date.now() - checkout.startedAt > 120_000)) {
          return { pendingCheckout: null };
        }
        if (result.status === "open" || result.status === "processing" || result.status === "preparing") {
          // A verify request started earlier cannot move a payment out of processing.
          const status = checkout.status === "processing" ? checkout.status : result.status;
          const sessionId = result.sessionId ?? checkout.sessionId;
          if (status !== checkout.status || sessionId !== checkout.sessionId) {
            return { pendingCheckout: { ...checkout, sessionId, status } };
          }
        }
        return state;
      }),
      discardCheckout: (userId, checkoutId) => set((state) => (
        state.ownerId === userId && state.pendingCheckout?.checkoutId === checkoutId
          ? { pendingCheckout: null } : state
      )),
    }),
    {
      name: cartStorageKey,
    }
  )
);
