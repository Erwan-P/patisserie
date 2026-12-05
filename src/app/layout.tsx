import type { Metadata } from "next";
import { connection } from "next/server";
import { headers } from "next/headers";
import { Inter, Playfair_Display } from "next/font/google";
import "./globals.css";
import clsx from "clsx";
import Clear2faOnLeave from "@/components/Clear2faOnLeave";
import { getSiteAssetUrl } from "@/lib/storage";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const playfair = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-playfair",
  display: "swap",
});

import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import SeasonalEffect from "@/components/home/SeasonalEffect";
import { currentPickupDay } from "@/lib/pickup-date";

export const metadata: Metadata = {
  title: "La Maison Sucrée | Pâtisserie d'Exception",
  description: "Commandez en ligne nos pâtisseries artisanales. Click & Collect et livraison.",
  icons: {
    icon: getSiteAssetUrl("logo.jpg"),
    apple: getSiteAssetUrl("logo.jpg"),
  },
};

import { getSettings } from "@/actions/settings";
import { AuthProvider } from "@/components/providers/AuthProvider";
import CheckoutSync from "@/components/providers/CheckoutSync";

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await connection();
  const nonce = (await headers()).get("x-nonce") || undefined;
  const settings = await getSettings();
  const seasons = ["winter", "spring", "summer", "autumn"] as const;
  const month = currentPickupDay().getUTCMonth();
  const season = seasons[Math.floor(((month + 1) % 12) / 3)];

  return (
    <html lang="fr" className={clsx(inter.variable, playfair.variable)}>
      <body className="antialiased min-h-[100lvh] flex flex-col">
        <AuthProvider nonce={nonce}>
          <CheckoutSync />
          <Clear2faOnLeave />
          <Header logoUrl={getSiteAssetUrl("logo.jpg")} />
          <div className="relative isolate flex flex-1 flex-col">
            <main className="flex-grow">{children}</main>
            <Footer settings={settings} />
            {settings.seasonalEffects && <SeasonalEffect season={season} />}
          </div>
        </AuthProvider>
      </body>
    </html>
  );
}
