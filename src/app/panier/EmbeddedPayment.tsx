"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { StripeEmbeddedCheckout } from "@stripe/stripe-js";

export default function EmbeddedPayment({
  clientSecret,
  publishableKey,
  onBack,
}: {
  clientSecret: string;
  publishableKey: string;
  onBack: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    heading.current?.focus();
    let disposed = false;
    let checkout: StripeEmbeddedCheckout | undefined;

    async function mountCheckout() {
      try {
        const { loadStripe } = await import("@stripe/stripe-js/pure");
        const stripe = await loadStripe(publishableKey, { locale: "fr" });
        if (disposed) return;
        if (!stripe || !container.current) throw new Error("Stripe indisponible.");
        const instance = await stripe.createEmbeddedCheckoutPage({ clientSecret });
        if (disposed) {
          instance.destroy();
          return;
        }
        checkout = instance;
        checkout.mount(container.current);
        setStatus("ready");
      } catch {
        checkout?.destroy();
        checkout = undefined;
        if (!disposed) setStatus("error");
      }
    }

    void mountCheckout();
    return () => {
      disposed = true;
      checkout?.destroy();
    };
  }, [clientSecret, publishableKey]);

  return (
    <section aria-labelledby="payment-title" className="space-y-6">
      <button type="button" onClick={onBack}
        className="inline-flex items-center gap-2 rounded-sm text-sm font-semibold text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-4">
        <ArrowLeft aria-hidden="true" className="size-4" />
        Retour au panier
      </button>
      <div className="rounded-3xl border border-border bg-background px-3 py-6 shadow-sm sm:px-8 sm:py-8">
        <h2 id="payment-title" ref={heading} tabIndex={-1}
          className="mb-5 text-center font-serif text-3xl font-bold text-foreground">
          Paiement
        </h2>
        {status === "loading" && <p role="status" className="text-center text-sm">Chargement du paiement sécurisé…</p>}
        {status === "error" && (
          <p role="alert" className="text-center text-sm">
            Le formulaire Stripe est indisponible. Revenez au panier pour réessayer.
          </p>
        )}
        <div ref={container} />
      </div>
    </section>
  );
}
