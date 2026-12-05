"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { boundedText } from "@/lib/security";
import { getCheckoutStatus } from "@/lib/checkout-session";

export async function updateProfile(name: string) {
  const session = await getServerSession(authOptions);
  
  if (!session?.user?.id) {
    return { error: "Non autorisé." };
  }

  try {
    const safeName = boundedText(name, "Nom", 100);
    await prisma.user.update({
      where: { id: session.user.id },
      data: { name: safeName },
    });
    
    revalidatePath("/profil");
    return { success: true };
  } catch (error) {
    console.error("Error updating profile:", error);
    return { error: "Erreur lors de la mise à jour du profil." };
  }
}

export async function deleteAccount() {
  const session = await getServerSession(authOptions);
  
  const userId = session?.user?.id;
  if (!userId) {
    return { error: "Non autorisé." };
  }

  try {
    const attempt = await prisma.checkoutAttempt.findUnique({ where: { userId } });
    if (attempt && attempt.expiresAt <= new Date()) await getCheckoutStatus(userId, { checkoutId: attempt.id });

    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, role: true, email: true } });
      if (!user) return { success: true };
      if (user.role === "ADMIN") return { error: "La suppression du compte administrateur est interdite." };
      const pending = await tx.checkoutAttempt.findUnique({ where: { userId } });
      if (pending) return { error: "Terminez ou annulez le paiement depuis votre panier avant de fermer votre compte." };
      const activeOrder = await tx.order.findFirst({
        where: { userId, status: { in: ["PAID", "PREPARING", "READY"] } },
        select: { id: true },
      });
      if (activeOrder) return { error: "Votre compte pourra être fermé après le retrait de vos commandes en cours." };
      await tx.order.deleteMany({ where: { userId: user.id } });
      await tx.account.deleteMany({ where: { userId: user.id } });
      await tx.session.deleteMany({ where: { userId: user.id } });
      if (user.email) await tx.verificationToken.deleteMany({ where: { identifier: user.email } });
      await tx.user.delete({ where: { id: user.id } });
      return { success: true };
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    console.error("Error deleting account:", error);
    return { error: "Erreur lors de la suppression du compte." };
  }
}
