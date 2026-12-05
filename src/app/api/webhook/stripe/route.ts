import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { checkoutStripe, isStoreCheckout, releaseCheckout } from "@/lib/checkout-session";
import { readRequestBody, RequestBodyError } from "@/lib/request-body";
import { fulfillCheckoutSession } from "@/lib/order-fulfillment";
import { notifyAdminOfPaidOrder, scheduleCustomerReceipt } from "@/lib/order-notifications";

export async function POST(req: Request) {
  const signature = req.headers.get("stripe-signature");
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!signature || !webhookSecret) {
    return NextResponse.json({ error: "Webhook non configuré" }, { status: 400 });
  }
  let event: Stripe.Event;
  try {
    event = checkoutStripe().webhooks.constructEvent(
      await readRequestBody(req, 256 * 1024),
      signature,
      webhookSecret
    );
  } catch (error: unknown) {
    const status = error instanceof RequestBodyError ? error.status : 400;
    return NextResponse.json({ error: "Notification Stripe invalide." }, { status });
  }

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const session = event.data.object;
      if (!isStoreCheckout(session)) break;

      try {
        if (session.payment_status === "paid") {
          const result = await fulfillCheckoutSession(session);
          scheduleCustomerReceipt(result);
          await notifyAdminOfPaidOrder(result);
        } else if (event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed") {
          await releaseCheckout(session);
        }
      } catch (error) {
        console.error("checkout.webhook.failed", event.id, error instanceof Error ? error.name : "UnknownError");
        return NextResponse.json({ error: "Erreur interne au traitement." }, { status: 500 });
      }
      break;
    }
  }

  return NextResponse.json({ received: true });
}
