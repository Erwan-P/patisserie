import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type Quantities = ReadonlyMap<string, number>;

export async function lockProducts(tx: Prisma.TransactionClient, ids: string[]) {
  if (!ids.length) return;
  await tx.$queryRaw`
    SELECT "id" FROM "Product" WHERE "id" IN (${Prisma.join(ids)})
    ORDER BY "id" FOR UPDATE
  `;
}

export async function reservedQuantities(tx: Prisma.TransactionClient, ids: string[], excludeCheckoutId?: string) {
  const reservations = await tx.checkoutReservation.groupBy({
    by: ["productId"],
    where: {
      productId: { in: ids },
      ...(excludeCheckoutId && { checkoutId: { not: excludeCheckoutId } }),
    },
    _sum: { quantity: true },
  });
  return new Map(reservations.map((item) => [item.productId, item._sum.quantity ?? 0]));
}

export class CheckoutUnavailable extends Error {}

export async function reserveCheckout(checkoutId: string, userId: string, quantities: Quantities) {
  return prisma.$transaction(async (tx) => {
    const ids = [...quantities.keys()].sort();
    await lockProducts(tx, ids);
    const paid = await tx.order.findUnique({
      where: { checkoutAttemptId: checkoutId, userId },
      select: { id: true },
    });
    if (paid) return { status: "paid" as const, orderId: paid.id };
    const active = await tx.checkoutAttempt.findUnique({ where: { userId }, select: { id: true } });
    if (active) return { status: "active" as const, checkoutId: active.id };
    const products = await tx.product.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, imageUrl: true, price: true, inventory: true, isAvailable: true },
      orderBy: { id: "asc" },
    });
    if (products.length !== ids.length) {
      throw new CheckoutUnavailable("Un article du panier n’est plus disponible.");
    }

    const reserved = await reservedQuantities(tx, ids);
    const items = products.map((product) => {
      const quantity = quantities.get(product.id)!;
      const cents = Math.round(product.price * 100);
      if (!product.isAvailable || product.inventory - (reserved.get(product.id) ?? 0) < quantity) {
        throw new CheckoutUnavailable(`Quantité indisponible pour « ${product.name} ». Ajustez votre panier.`);
      }
      if (!Number.isSafeInteger(cents) || cents <= 0) {
        throw new CheckoutUnavailable(`Le prix de « ${product.name} » doit être vérifié par la boutique.`);
      }
      return { id: product.id, name: product.name, imageUrl: product.imageUrl, quantity, cents };
    });

    await tx.checkoutAttempt.create({
      data: {
        id: checkoutId,
        userId,
        // A draft is never exposed to the browser. Release it if preparation was interrupted.
        expiresAt: new Date(Date.now() + 2 * 60_000),
        items: { create: items.map(({ id, quantity }) => ({ productId: id, quantity })) },
      },
    });
    return { status: "reserved" as const, items };
  });
}
