"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { getVerifiedAdminSession } from "@/lib/admin-auth";
import { validateSettings } from "@/lib/validation";
import { expireStoreCheckouts } from "@/lib/expire-store-checkouts";

export async function getSettings() {
  const settings = await prisma.storeSettings.findUnique({ where: { id: "MAIN" } });
  if (settings) return settings;

  return prisma.storeSettings.upsert({
    where: { id: "MAIN" },
    update: { id: "MAIN" },
    create: {
      id: "MAIN",
      phone: "+33 1 23 45 67 89",
      email: "contact@lamaisonsucree.fr",
      address: "15 Place Vendôme, 75001 Paris, France",
      isVacationMode: false,
      hoursMonday: "Fermé",
      hoursTuesday: "08:00 - 19:30",
      hoursWednesday: "08:00 - 19:30",
      hoursThursday: "08:00 - 19:30",
      hoursFriday: "08:00 - 19:30",
      hoursSaturday: "08:30 - 20:00",
      hoursSunday: "08:30 - 14:00",
    },
  });
}

export async function updateSettings(data: {
  phone: string;
  email: string;
  address: string;
  isVacationMode: boolean;
  ordersPaused: boolean;
  seasonalEffects: boolean;
  hoursMonday: string;
  hoursTuesday: string;
  hoursWednesday: string;
  hoursThursday: string;
  hoursFriday: string;
  hoursSaturday: string;
  hoursSunday: string;
}) {
  const session = await getVerifiedAdminSession();
  if (!session) {
    throw new Error("Non autorisé.");
  }

  const safeData = validateSettings(data);
  const settings = await prisma.storeSettings.upsert({
    where: { id: "MAIN" },
    update: safeData,
    create: {
      id: "MAIN",
      ...safeData
    }
  });

  revalidatePath("/", "layout"); // Revalidate entire app
  if (settings.ordersPaused || settings.isVacationMode) {
    try {
      await expireStoreCheckouts();
    } catch (error) {
      console.error("checkout.pause.failed", error instanceof Error ? error.name : "UnknownError");
      return { openCheckoutsWarning: true };
    }
  }
  return { openCheckoutsWarning: false };
}
