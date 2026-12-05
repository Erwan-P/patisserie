import { Prisma } from "@prisma/client";
import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { isCheckoutAttemptId } from "@/lib/checkout-contract";
import { lockProducts, reservedQuantities } from "@/lib/checkout-stock";

type CheckoutItem = {
  id: string;
  quantity: number;
  price: number;
};

function parseMetadata(session: Stripe.Checkout.Session) {
  const { userId, pickupDate, pickupTime, cartItems } = session.metadata ?? {};
  if (!userId || !pickupDate || !pickupTime || !cartItems) {
    throw new Error("Métadonnées de paiement incomplètes.");
  }

  let serializedItems = cartItems;
  for (let part = 1; session.metadata?.[`cartItems${part}`]; part++) {
    serializedItems += session.metadata[`cartItems${part}`];
  }
  const rawItems: unknown = JSON.parse(serializedItems);
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 25) {
    throw new Error("Panier de paiement invalide.");
  }

  const items = rawItems.map((item): CheckoutItem => {
    if (
      typeof item !== "object" || item === null ||
      typeof (item as CheckoutItem).id !== "string" ||
      !Number.isInteger((item as CheckoutItem).quantity) ||
      (item as CheckoutItem).quantity < 1 ||
      (item as CheckoutItem).quantity > 50 ||
      typeof (item as CheckoutItem).price !== "number" ||
      !Number.isFinite((item as CheckoutItem).price) ||
      (item as CheckoutItem).price < 0
    ) {
      throw new Error("Article de paiement invalide.");
    }
    return item as CheckoutItem;
  });

  if (!/^\d{4}-\d{2}-\d{2}$/.test(pickupDate) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(pickupTime)) {
    throw new Error("Créneau de retrait invalide.");
  }

  const pickupDateTime = new Date(`${pickupDate}T${pickupTime}:00Z`);
  if (Number.isNaN(pickupDateTime.getTime())) {
    throw new Error("Date de retrait invalide.");
  }

  return { userId, pickupDate, pickupTime, pickupDateTime, items };
}

export async function fulfillCheckoutSession(session: Stripe.Checkout.Session) {
  if (session.mode !== "payment" || session.currency !== "eur" || session.payment_status !== "paid" ||
      typeof session.amount_total !== "number" || !Number.isSafeInteger(session.amount_total) || session.amount_total <= 0) {
    throw new Error("Le paiement n'est pas confirmé.");
  }

  const metadata = parseMetadata(session);
  const checkoutId = session.metadata?.checkoutId;
  if (checkoutId && (!isCheckoutAttemptId(checkoutId) ||
      metadata.items.reduce((sum, item) => sum + Math.round(item.price * 100) * item.quantity, 0) !== session.amount_total)) {
    throw new Error("Le montant payé ne correspond pas à la commande.");
  }
  const total = session.amount_total / 100;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const ids = metadata.items.map(({ id }) => id);
        await lockProducts(tx, ids);
        const existingOrder = await tx.order.findUnique({
          where: { id: session.id },
          include: { items: { include: { product: true } }, user: true },
        });
        if (existingOrder) return { order: existingOrder, created: false, ...metadata };

        const reserved = await reservedQuantities(tx, ids, checkoutId);
        let stockReviewRequired = false;
        // Older Checkout Sessions can arrive without a reservation. Record the paid
        // order for the shop to resolve while protecting stock already reserved.
        for (const item of metadata.items) {
          const updated = await tx.product.updateMany({
            where: { id: item.id, inventory: { gte: item.quantity + (reserved.get(item.id) ?? 0) } },
            data: { inventory: { decrement: item.quantity }, sales: { increment: item.quantity } },
          });
          if (!updated.count) {
            stockReviewRequired = true;
            await tx.product.update({ where: { id: item.id }, data: { sales: { increment: item.quantity } } });
          }
        }

        const order = await tx.order.create({
          data: {
            id: session.id,
            userId: metadata.userId,
            status: "PAID",
            adminNotificationPending: true,
            checkoutAttemptId: checkoutId,
            stockReviewRequired,
            total,
            pickupDate: metadata.pickupDateTime,
            items: {
              create: metadata.items.map((item) => ({
                productId: item.id,
                quantity: item.quantity,
                price: item.price,
              })),
            },
          },
          include: { items: { include: { product: true } }, user: true },
        });
        if (checkoutId) {
          await tx.checkoutAttempt.deleteMany({ where: { id: checkoutId, userId: metadata.userId, stripeSessionId: session.id } });
        }

        return { order, created: true, ...metadata };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034" && attempt < 2) {
        continue;
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const order = await prisma.order.findUnique({
          where: { id: session.id },
          include: { items: { include: { product: true } }, user: true },
        });
        if (order) return { order, created: false, ...metadata };
      }
      throw error;
    }
  }

  throw new Error("Impossible de finaliser la commande après plusieurs tentatives.");
}
