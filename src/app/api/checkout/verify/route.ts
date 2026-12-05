import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { isSameOriginRequest } from "@/lib/browser-request";
import { isCheckoutAttemptId, isStripeCheckoutId } from "@/lib/checkout-contract";
import { getCheckoutStatus } from "@/lib/checkout-session";
import { readJsonObject, RequestBodyError } from "@/lib/request-body";
import { publicRequestBudget } from "@/lib/request-security";

export async function POST(req: Request) {
  try {
    if (!isSameOriginRequest(req)) return NextResponse.json({ error: "Origine non autorisée." }, { status: 403 });
    const userId = (await getServerSession(authOptions))?.user?.id;
    if (!userId) return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
    if (!await publicRequestBudget("verify", userId, 20, 60000)) {
      return NextResponse.json({ error: "Trop de requêtes. Réessayez plus tard." }, { status: 429 });
    }

    const { checkoutId, sessionId, session_id, action } = await readJsonObject(req, 1024);
    const stripeId = sessionId ?? session_id;
    const reference = isCheckoutAttemptId(checkoutId) ? { checkoutId } :
      isStripeCheckoutId(stripeId) ? { sessionId: stripeId } : null;
    if (!reference || (action !== undefined && action !== "cancel" && action !== "resume")) {
      return NextResponse.json({ error: "Tentative de paiement invalide." }, { status: 400 });
    }
    const result = await getCheckoutStatus(userId, reference, { cancel: action === "cancel", resume: action === "resume" });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof RequestBodyError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("checkout.verify.failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Impossible de vérifier le paiement pour le moment." }, { status: 503 });
  }
}
