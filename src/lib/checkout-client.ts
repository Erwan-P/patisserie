import type { CheckoutPayment, CheckoutReference, CheckoutStatus } from "./checkout-contract";
import { useCartStore } from "./store";

type CheckoutResponse = CheckoutStatus | CheckoutPayment;

export async function verifyCheckout(
  reference: CheckoutReference,
  action?: "cancel" | "resume",
  signal?: AbortSignal,
) {
  const response = await fetch("/api/checkout/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...reference, action }),
    signal,
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Impossible de vérifier le paiement pour le moment.");
  return await response.json() as CheckoutResponse;
}

export async function reconcileCheckout(userId: string, result: CheckoutResponse, requestedId?: string) {
  // Another tab can already have reconciled this checkout or updated the cart.
  await useCartStore.persist?.rehydrate();
  const cart = useCartStore.getState();
  if (requestedId && result.checkoutId && result.checkoutId !== requestedId) {
    cart.followCheckout(userId, requestedId, result.checkoutId);
  }
  cart.applyCheckoutStatus(userId, result);
}
