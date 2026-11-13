import "server-only";
import Stripe from "stripe";

export async function expireStoreCheckouts() {
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);
  const checkoutIds: string[] = [];
  for await (const session of stripe.checkout.sessions.list({ status: "open", limit: 100 })) {
    const metadata = session.metadata;
    // Match both existing and new checkout sessions created by this storefront.
    if (session.mode === "payment" && metadata?.userId && metadata.pickupDate &&
        metadata.pickupTime && metadata.cartItems) checkoutIds.push(session.id);
  }

  for (const id of checkoutIds) {
    try {
      await stripe.checkout.sessions.expire(id);
    } catch (error) {
      const current = await stripe.checkout.sessions.retrieve(id);
      if (current.status === "open") throw error;
    }
  }
}
