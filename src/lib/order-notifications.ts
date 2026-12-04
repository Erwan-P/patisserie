import { after } from "next/server";
import { sendAdminOrderEmail, sendReceiptEmail } from "@/lib/email";
import type { fulfillCheckoutSession } from "@/lib/order-fulfillment";
import { prisma } from "@/lib/prisma";
import { normalizeEmail } from "@/lib/security";

type FulfilledOrder = Awaited<ReturnType<typeof fulfillCheckoutSession>>;

export function scheduleCustomerReceipt({ created, order, pickupDate, pickupTime }: FulfilledOrder) {
  if (!created) return;

  after(async () => {
    try {
      await sendReceiptEmail(order, pickupDate, pickupTime);
    } catch {
      console.error("Échec de l’envoi du récapitulatif client.", order.id);
    }
  });
}

export async function notifyAdminOfPaidOrder({ order, pickupDate, pickupTime }: FulfilledOrder) {
  if (!order.adminNotificationPending) return;

  await prisma.$transaction(async (tx) => {
    // Lock just this order while sending. On SMTP failure, roll back the flag
    // so the Stripe webhook can retry without a competing attempt sending it twice.
    const claimed = await tx.order.updateMany({
      where: { id: order.id, adminNotificationPending: true },
      data: { adminNotificationPending: false },
    });
    if (!claimed.count) return;

    const admins = await tx.user.findMany({ where: { role: "ADMIN" }, select: { email: true } });
    const emails = admins.map(({ email }) => normalizeEmail(email)).filter((email) => email !== null);
    await sendAdminOrderEmail([...new Set(emails)], order, pickupDate, pickupTime);
  }, { timeout: 25000 });
}
