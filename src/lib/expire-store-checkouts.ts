import "server-only";
import { checkoutStripe, getCheckoutStatus, isStoreCheckout } from "./checkout-session";

export async function expireStoreCheckouts() {
  for await (const session of checkoutStripe().checkout.sessions.list({ status: "open", limit: 100 })) {
    const userId = session.metadata?.userId;
    if (userId && isStoreCheckout(session)) await getCheckoutStatus(userId, { sessionId: session.id }, { cancel: true });
  }
}
