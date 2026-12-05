import type Stripe from "stripe";

export type CheckoutReference = {
  checkoutId?: string;
  sessionId?: string;
};

export type CheckoutStatus = CheckoutReference & (
  | { status: "preparing" | "processing" | "open" | "expired" | "missing" }
  | { status: "paid"; orderId: string }
);

export type CheckoutPayment = CheckoutReference & { status: "open" } & (
  | { clientSecret: string; publishableKey: string }
  | { url: string }
);

export function isCheckoutAttemptId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
}

export function isStripeCheckoutId(value: unknown): value is string {
  return typeof value === "string" && /^cs_[A-Za-z0-9_]{10,250}$/.test(value);
}

export function stripeCheckoutState(session: Pick<Stripe.Checkout.Session, "payment_status" | "status" | "payment_intent">) {
  if (session.payment_status === "paid") return "paid";
  if (session.status === "expired") return "expired";
  const intent = typeof session.payment_intent === "object" ? session.payment_intent?.status : undefined;
  if (session.status === "complete") {
    return intent === "canceled" || intent === "requires_payment_method" ? "expired" : "processing";
  }
  if (intent === "processing" || intent === "succeeded" || intent === "requires_capture") return "processing";
  return session.status === "open" ? "open" : "processing";
}
