import { headers } from "next/headers";
import { NextResponse } from "next/server";
import Stripe from "stripe";
import { fulfillCheckoutSession } from "@/lib/order-fulfillment";
import { notifyAdminOfPaidOrder, scheduleCustomerReceipt } from "@/lib/order-notifications";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);

export async function POST(req: Request) {
  const body = await req.text();
  const headersList = await headers();
  const signature = headersList.get("Stripe-Signature");
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!signature || !webhookSecret) {
    return NextResponse.json({ error: "Webhook non configuré" }, { status: 400 });
  }
  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      webhookSecret
    );
  } catch (error: unknown) {
    console.error("Webhook signature verification failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Webhook Error" }, { status: 400 });
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.payment_status !== "paid") return NextResponse.json({ received: true });

    try {
      const result = await fulfillCheckoutSession(session);
      scheduleCustomerReceipt(result);
      await notifyAdminOfPaidOrder(result);
      
      console.log(`Commande ${result.order.id} validée avec succès via Webhook.`);
    } catch (err: unknown) {
      console.error("Échec du traitement du paiement ou de l’alerte admin.", session.id,
        err instanceof Error ? err.name : "UnknownError");
      // Retourner une erreur 500 indique à Stripe de réessayer plus tard
      return NextResponse.json({ error: "Erreur interne au traitement" }, { status: 500 });
    }
  }

  return NextResponse.json({ received: true });
}
