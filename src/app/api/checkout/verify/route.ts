import { isSameOriginRequest } from "@/lib/browser-request";
import { publicRequestBudget } from "@/lib/request-security";
import { after, NextResponse } from "next/server";
import Stripe from "stripe";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { fulfillCheckoutSession } from "@/lib/order-fulfillment";
import { notifyAdminOfPaidOrder, scheduleCustomerReceipt } from "@/lib/order-notifications";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);

export async function POST(req: Request) {
  try {
    const authSession = await getServerSession(authOptions);
    if (!authSession?.user?.id) {
      return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
    }

    if (!isSameOriginRequest(req)) return NextResponse.json({ error: "Origine non autorisée." }, { status: 403 });
    if (!req.headers.get("content-type")?.startsWith("application/json")) return NextResponse.json({ error: "Format non autorisé." }, { status: 415 });
    if (Number(req.headers.get("content-length") || 0) > 32768) return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
    if (!await publicRequestBudget("verify", authSession.user.id, 20, 60000)) return NextResponse.json({ error: "Trop de requêtes. Réessayez plus tard." }, { status: 429 });
    const { session_id } = await req.json();

    if (typeof session_id !== "string" || !/^cs_[A-Za-z0-9_]{10,250}$/.test(session_id)) {
      return NextResponse.json({ error: "Session ID manquant." }, { status: 400 });
    }

    const checkoutSession = await stripe.checkout.sessions.retrieve(session_id);

    if (checkoutSession.metadata?.userId !== authSession.user.id) {
      return NextResponse.json({ error: "Non autorisé." }, { status: 403 });
    }

    if (checkoutSession.payment_status !== "paid") {
      if (checkoutSession.status !== "complete") {
        return NextResponse.json({ error: "Le paiement n’a pas été terminé. Vous pouvez reprendre depuis le panier." }, { status: 409 });
      }
      return NextResponse.json({ success: false, status: "processing" });
    }

    const result = await fulfillCheckoutSession(checkoutSession);

    scheduleCustomerReceipt(result);
    after(async () => {
      try {
        await notifyAdminOfPaidOrder(result);
      } catch {
        console.error("Échec de l’envoi de l’alerte admin.", result.order.id);
      }
    });

    console.log(`Commande ${result.order.id} validée via vérification directe Stripe.`);
    return NextResponse.json({ success: true, orderId: result.order.id });

  } catch (error: unknown) {
    console.error("Verification error:", error);
    return NextResponse.json({ error: "Impossible de vérifier la commande." }, { status: 500 });
  }
}
