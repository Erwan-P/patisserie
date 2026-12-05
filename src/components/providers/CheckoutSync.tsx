"use client";

import { useEffect } from "react";
import { useSession } from "next-auth/react";
import { usePathname } from "next/navigation";
import { reconcileCheckout, verifyCheckout } from "@/lib/checkout-client";
import { cartStorageKey, useCartStore } from "@/lib/store";

export default function CheckoutSync() {
  const userId = useSession().data?.user?.id;
  const pathname = usePathname();
  const ownerId = useCartStore((state) => state.ownerId);
  const checkoutId = useCartStore((state) => state.pendingCheckout?.checkoutId);

  useEffect(() => {
    if (userId) useCartStore.getState().claimCart(userId);
  }, [userId]);

  useEffect(() => {
    function syncCart(event: StorageEvent) {
      if (event.key === cartStorageKey) void useCartStore.persist?.rehydrate();
    }
    window.addEventListener("storage", syncCart);
    return () => window.removeEventListener("storage", syncCart);
  }, []);

  useEffect(() => {
    if (!userId || userId !== ownerId || !checkoutId || pathname === "/commande/succes") return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let checking = false;

    async function check() {
      if (checking || document.visibilityState === "hidden" || controller.signal.aborted) return;
      const current = useCartStore.getState().pendingCheckout;
      if (!current || current.checkoutId !== checkoutId || !userId) return;
      clearTimeout(timer);
      checking = true;
      try {
        const result = await verifyCheckout({ checkoutId: current.checkoutId }, undefined, controller.signal);
        if (!controller.signal.aborted) await reconcileCheckout(userId, result);
      } catch {
        // A temporary connection failure leaves the pending checkout intact.
      } finally {
        checking = false;
        if (!controller.signal.aborted) timer = setTimeout(check, 8_000);
      }
    }

    void check();
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [checkoutId, ownerId, pathname, userId]);

  return null;
}
