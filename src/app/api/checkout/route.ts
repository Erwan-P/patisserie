import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { isSameOriginRequest } from "@/lib/browser-request";
import { isCheckoutAttemptId } from "@/lib/checkout-contract";
import { checkoutPayment, checkoutStripe, getCheckoutStatus, pruneExpiredReservations, stripePublishableKey } from "@/lib/checkout-session";
import { CheckoutUnavailable, reserveCheckout } from "@/lib/checkout-stock";
import { ORDERS_PAUSED_MESSAGE } from "@/lib/order-pause";
import { pickupSlots } from "@/lib/pickup-slots";
import { prisma } from "@/lib/prisma";
import { RequestBodyError, readJsonObject } from "@/lib/request-body";
import { publicRequestBudget } from "@/lib/request-security";

function getPublicBaseUrl(req: Request) {
  if (process.env.NEXTAUTH_URL) return new URL(process.env.NEXTAUTH_URL).origin;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return new URL(req.url).origin;
}

function cartQuantities(items: unknown) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 25) {
    throw new RequestBodyError("Le panier doit contenir entre 1 et 25 articles différents.", 400);
  }
  const quantities = new Map<string, number>();
  for (const item of items) {
    const id: unknown = item?.product?.id;
    const quantity: unknown = item?.quantity;
    if (typeof id !== "string" || !id || id.length > 100 ||
        typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      throw new RequestBodyError("Le panier contient un article ou une quantité invalide.", 400);
    }
    const total = (quantities.get(id) ?? 0) + quantity;
    if (total > 50) throw new RequestBodyError("Quantité maximale dépassée.", 400);
    quantities.set(id, total);
  }
  return quantities;
}

export async function POST(req: Request) {
  try {
    if (!isSameOriginRequest(req)) return NextResponse.json({ error: "Origine non autorisée." }, { status: 403 });
    const user = (await getServerSession(authOptions))?.user;
    if (!user?.id || !user.email) {
      return NextResponse.json({ error: "Vous devez être connecté pour commander." }, { status: 401 });
    }
    if (!await publicRequestBudget("checkout", user.id, 12, 60000)) {
      return NextResponse.json({ error: "Trop de requêtes. Réessayez plus tard." }, { status: 429 });
    }

    const { checkoutId, items, pickupDate, pickupTime, acceptedTerms } = await readJsonObject(req, 32768);
    if (!isCheckoutAttemptId(checkoutId)) throw new RequestBodyError("Tentative de paiement invalide. Actualisez le panier.", 400);
    if (acceptedTerms !== true) throw new RequestBodyError("Veuillez accepter les conditions de vente.", 400);
    const quantities = cartQuantities(items);

    const previous = await prisma.checkoutAttempt.findUnique({ where: { userId: user.id }, select: { id: true } });
    if (previous) {
      const status = await getCheckoutStatus(user.id, { checkoutId: previous.id }, { resume: previous.id === checkoutId });
      if (previous.id === checkoutId || !["expired", "missing"].includes(status.status)) {
        return NextResponse.json(status);
      }
    }
    const existingOrder = await prisma.order.findFirst({
      where: { checkoutAttemptId: checkoutId, userId: user.id },
      select: { id: true },
    });
    if (existingOrder) return NextResponse.json({ status: "paid", checkoutId, sessionId: existingOrder.id, orderId: existingOrder.id });

    const settings = await prisma.storeSettings.findUnique({ where: { id: "MAIN" } });
    if (!settings) return NextResponse.json({ error: "Les horaires de la boutique ne sont pas configurés." }, { status: 503 });
    if (settings.isVacationMode || settings.ordersPaused) {
      return NextResponse.json({
        error: settings.isVacationMode ? "La boutique est fermée pour congés." : ORDERS_PAUSED_MESSAGE,
        code: "ORDERS_PAUSED",
      }, { status: 503 });
    }
    if (typeof pickupDate !== "string" || typeof pickupTime !== "string" ||
        !pickupSlots(settings, pickupDate).includes(pickupTime)) {
      throw new RequestBodyError("Ce créneau de retrait n’est plus disponible. Choisissez un autre créneau.", 400);
    }

    await pruneExpiredReservations([...quantities.keys()]);
    let reservation;
    try {
      reservation = await reserveCheckout(checkoutId, user.id, quantities);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        // A concurrent request already opened a checkout for this account.
        const active = await prisma.checkoutAttempt.findUnique({ where: { userId: user.id }, select: { id: true } });
        if (active) return NextResponse.json({ status: "preparing", checkoutId: active.id });
      }
      throw error;
    }
    if (reservation.status === "paid") {
      return NextResponse.json({ status: "paid", checkoutId, sessionId: reservation.orderId, orderId: reservation.orderId });
    }
    if (reservation.status === "active") {
      const activeId = reservation.checkoutId;
      return NextResponse.json(await getCheckoutStatus(user.id, { checkoutId: activeId }, { resume: activeId === checkoutId }),
        { headers: { "Cache-Control": "no-store" } });
    }
    const reserved = reservation.items;

    try {
      const stripe = checkoutStripe();
      const baseUrl = getPublicBaseUrl(req);
      const returnUrl = `${baseUrl}/commande/succes?session_id={CHECKOUT_SESSION_ID}`;
      const cart = JSON.stringify(reserved.map(({ id, quantity, cents }) => ({ id, quantity, price: cents / 100 })));
      const cartMetadata: Record<string, string> = { cartItems: cart.slice(0, 450) };
      for (let offset = 450; offset < cart.length; offset += 450) {
        cartMetadata[`cartItems${offset / 450}`] = cart.slice(offset, offset + 450);
      }

      const session = await stripe.checkout.sessions.create({
        line_items: reserved.map(({ name, imageUrl, cents, quantity }) => ({
          price_data: {
            currency: "eur",
            product_data: { name, images: imageUrl ? [new URL(imageUrl, baseUrl).toString()] : [] },
            unit_amount: cents,
          },
          quantity,
        })),
        mode: "payment",
        expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
        ...(stripePublishableKey()
          ? { ui_mode: "embedded_page", return_url: returnUrl, redirect_on_completion: "always" }
          : { success_url: returnUrl, cancel_url: `${baseUrl}/panier` }),
        branding_settings: { background_color: "#FDFBF7", button_color: "#2D2321", border_style: "rounded", font_family: "inter" },
        locale: "fr",
        customer_email: user.email,
        metadata: { checkoutId, userId: user.id, pickupDate, pickupTime, ...cartMetadata },
      }, { idempotencyKey: `patisserie-checkout-${checkoutId}` });

      const attached = await prisma.checkoutAttempt.updateMany({
        where: { id: checkoutId, userId: user.id, stripeSessionId: null },
        data: { stripeSessionId: session.id, expiresAt: new Date(session.expires_at * 1000) },
      });
      if (!attached.count) {
        await stripe.checkout.sessions.expire(session.id);
        throw new CheckoutUnavailable("La réservation a expiré. Vous pouvez réessayer depuis le panier.");
      }

      const current = await prisma.storeSettings.findUnique({
        where: { id: "MAIN" }, select: { ordersPaused: true, isVacationMode: true },
      });
      if (!current || current.ordersPaused || current.isVacationMode) {
        return NextResponse.json(await getCheckoutStatus(user.id, { checkoutId }, { cancel: true }));
      }
      return NextResponse.json(checkoutPayment(session), { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      // Only a draft without a published Stripe session can safely be released here.
      await prisma.checkoutAttempt.deleteMany({ where: { id: checkoutId, userId: user.id, stripeSessionId: null } });
      throw error;
    }
  } catch (error) {
    if (error instanceof RequestBodyError || error instanceof CheckoutUnavailable) {
      return NextResponse.json({ error: error.message }, { status: error instanceof RequestBodyError ? error.status : 409 });
    }
    console.error("checkout.create.failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Impossible de préparer le paiement. Vérifiez son état dans le panier." }, { status: 500 });
  }
}
