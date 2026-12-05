import { after } from "next/server";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { fulfillCheckoutSession } from "@/lib/order-fulfillment";
import { notifyAdminOfPaidOrder, scheduleCustomerReceipt } from "@/lib/order-notifications";
import { isCheckoutAttemptId, stripeCheckoutState, type CheckoutPayment, type CheckoutReference, type CheckoutStatus } from "./checkout-contract";

let client: Stripe | undefined;

export function checkoutStripe() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe indisponible.");
  return client ??= new Stripe(key, { timeout: 7000, maxNetworkRetries: 1 });
}

export function stripePublishableKey() {
  const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim();
  const publicMode = key?.match(/^pk_(test|live)_/)?.[1];
  const secretMode = process.env.STRIPE_SECRET_KEY?.match(/^(?:sk|rk)_(test|live)_/)?.[1];
  return publicMode && publicMode === secretMode ? key : undefined;
}

export function checkoutPayment(session: Stripe.Checkout.Session): CheckoutPayment {
  const reference = { status: "open" as const, checkoutId: session.metadata?.checkoutId, sessionId: session.id };
  const publishableKey = stripePublishableKey();
  if (publishableKey && session.client_secret) {
    return { ...reference, clientSecret: session.client_secret, publishableKey };
  }
  if (session.url) return { ...reference, url: session.url };
  throw new Error("Session Stripe indisponible.");
}

export function isStoreCheckout(session: Stripe.Checkout.Session) {
  const metadata = session.metadata;
  return session.mode === "payment" && Boolean(
    metadata?.userId && metadata.cartItems && metadata.pickupDate && metadata.pickupTime,
  );
}

export async function releaseCheckout(session: Stripe.Checkout.Session) {
  const { checkoutId, userId } = session.metadata ?? {};
  if (!isCheckoutAttemptId(checkoutId) || !userId) return;
  await prisma.checkoutAttempt.deleteMany({
    where: { id: checkoutId, stripeSessionId: session.id, userId },
  });
}

type CheckoutAccess = {
  cancel?: boolean;
  resume?: boolean;
};

async function inspectStripeCheckout(userId: string, sessionId: string, access: CheckoutAccess): Promise<CheckoutStatus | CheckoutPayment> {
  const stripe = checkoutStripe();
  const retrieve = () => stripe.checkout.sessions.retrieve(sessionId, { expand: ["payment_intent"] });
  let session;
  try {
    session = await retrieve();
  } catch (error) {
    if (error instanceof Stripe.errors.StripeInvalidRequestError && error.code === "resource_missing") {
      return { status: "missing" };
    }
    throw error;
  }
  if (!isStoreCheckout(session) || session.metadata?.userId !== userId) return { status: "missing" };

  if (access.resume) {
    const shop = await prisma.storeSettings.findUnique({
      where: { id: "MAIN" },
      select: { isVacationMode: true, ordersPaused: true },
    });
    if (!shop || shop.isVacationMode || shop.ordersPaused) access = { cancel: true };
  }

  if (access.cancel && stripeCheckoutState(session) === "open") {
    try {
      session = await stripe.checkout.sessions.expire(sessionId);
    } catch (error) {
      // Payment may have won the race against the expiration request.
      session = await retrieve();
      if (stripeCheckoutState(session) === "open") throw error;
    }
  }

  const reference = { checkoutId: session.metadata?.checkoutId, sessionId };
  const state = stripeCheckoutState(session);
  if (state === "paid") {
    const result = await fulfillCheckoutSession(session);
    scheduleCustomerReceipt(result);
    after(async () => {
      try {
        await notifyAdminOfPaidOrder(result);
      } catch {
        console.error("Échec de l’envoi de l’alerte admin.", result.order.id);
      }
    });
    return { ...reference, status: state, orderId: result.order.id };
  }
  if (state === "expired") await releaseCheckout(session);
  if (state === "open" && access.resume) return checkoutPayment(session);
  return { ...reference, status: state };
}

export async function getCheckoutStatus(userId: string, reference: CheckoutReference, access: CheckoutAccess = {}) {
  const { checkoutId, sessionId } = reference;
  if (!checkoutId && !sessionId) return { status: "missing" as const };
  const order = await prisma.order.findFirst({
    where: { userId, ...(sessionId ? { id: sessionId } : { checkoutAttemptId: checkoutId }) },
    select: { id: true, checkoutAttemptId: true },
  });
  if (order) {
    return { status: "paid" as const, orderId: order.id, sessionId: order.id, checkoutId: order.checkoutAttemptId ?? undefined };
  }
  if (sessionId) return inspectStripeCheckout(userId, sessionId, access);

  const attempt = await prisma.checkoutAttempt.findFirst({ where: { userId, id: checkoutId } });
  if (!attempt) return { checkoutId, status: "missing" as const };
  if (attempt.stripeSessionId) return inspectStripeCheckout(userId, attempt.stripeSessionId, access);

  if (attempt.expiresAt <= new Date()) {
    const removed = await prisma.checkoutAttempt.deleteMany({ where: { id: attempt.id, stripeSessionId: null } });
    if (removed.count) return { checkoutId, status: "expired" as const };
  }
  return { checkoutId, status: "preparing" as const };
}

export async function pruneExpiredReservations(productIds: string[]) {
  const candidates = await prisma.checkoutAttempt.findMany({
    where: { expiresAt: { lte: new Date() }, items: { some: { productId: { in: productIds } } } },
    select: { id: true, userId: true },
    orderBy: { expiresAt: "asc" },
    take: 8,
  });
  const checks = await Promise.allSettled(candidates.map(async (candidate) => {
    const state = await getCheckoutStatus(candidate.userId, { checkoutId: candidate.id }, { cancel: true });
    if (state.status === "processing") {
      // Leave the hold in place while Stripe is settling. Recheck it later.
      await prisma.checkoutAttempt.updateMany({
        where: { id: candidate.id },
        data: { expiresAt: new Date(Date.now() + 2 * 60_000) },
      });
    }
  }));
  if (checks.some((check) => check.status === "rejected")) console.warn("checkout.reservation.refresh.failed");
}
