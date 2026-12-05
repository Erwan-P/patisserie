"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { reconcileCheckout, verifyCheckout } from "@/lib/checkout-client";
import { CheckCircle2, XCircle } from "lucide-react";

export default function SuccesClient() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const sessionId = searchParams.get("session_id");
  const { data: session, status: sessionStatus } = useSession();
  const userId = session?.user?.id;
  
  const [verification, setVerification] = useState<{
    sessionId: string;
    userId: string;
    status: "success" | "pending" | "error";
    error?: string;
  } | null>(null);

  useEffect(() => {
    if (!sessionId || !userId) return;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    const reference = { sessionId, userId };

    const verifyOrder = async () => {
      try {
        attempts++;
        const data = await verifyCheckout({ sessionId }, undefined, controller.signal);
        if (controller.signal.aborted) return;
        await reconcileCheckout(userId, data);
        if (data.status === "paid") {
          setVerification({ ...reference, status: "success" });
        } else if (data.status === "preparing" || data.status === "processing") {
          if (attempts < 5) timer = setTimeout(verifyOrder, 3000);
          else setVerification({ ...reference, status: "pending" });
        } else {
          setVerification({
            ...reference, status: "error",
            error: "Le paiement n’a pas été confirmé. Vous pouvez vérifier son état depuis le panier.",
          });
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setVerification({
          ...reference, status: "error",
          error: error instanceof Error ? error.message : "Vérification indisponible.",
        });
      }
    };

    verifyOrder();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [sessionId, userId]);

  const current = verification && verification.sessionId === sessionId && verification.userId === userId ? verification : null;
  let errorMessage = current?.error;
  if (!sessionId) errorMessage = "Aucune session trouvée.";
  else if (!userId && sessionStatus !== "loading") errorMessage = "Reconnectez-vous pour retrouver votre commande.";
  const status = errorMessage ? "error" : current?.status ?? "loading";

  if (status === "loading") {
    return (
      <div className="space-y-6" role="status">
        <div className="w-16 h-16 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
        <h1 className="text-3xl font-serif font-bold animate-pulse">Validation de votre paiement...</h1>
        <p className="text-muted-foreground">Nous vérifions la confirmation de Stripe.</p>
      </div>
    );
  }

  if (status === "pending") {
    return (
      <div className="space-y-4 rounded-3xl border border-border p-8">
        <h1 className="text-3xl font-serif font-bold">Paiement en attente</h1>
        <p>La commande apparaîtra dans votre compte après confirmation du paiement.</p>
        <button type="button" onClick={() => router.push("/profil")} className="font-semibold underline">
          Voir mes commandes
        </button>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="space-y-6 bg-red-50 p-12 rounded-3xl">
        <XCircle className="w-20 h-20 text-destructive mx-auto" />
        <h1 className="text-3xl font-serif font-bold text-destructive">Erreur</h1>
        <p className="text-muted-foreground">{errorMessage}</p>
        <button 
          onClick={() => router.push("/panier")}
          className="mt-8 bg-foreground text-background px-8 py-4 rounded-full font-bold uppercase tracking-widest text-sm hover:bg-primary transition-all"
        >
          Retour au panier
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8 bg-background p-12 rounded-[40px] shadow-sm border border-border">
      <div className="w-24 h-24 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-8">
        <CheckCircle2 className="w-12 h-12 text-green-600" />
      </div>
      
      <h1 className="text-4xl font-serif font-bold">Commande validée !</h1>
      <p className="text-muted-foreground text-lg max-w-md mx-auto leading-relaxed">
        Merci pour votre commande. Vous pouvez retrouver le récapitulatif dans votre compte.
      </p>
      
      <div className="pt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
        <button 
          onClick={() => router.push("/profil")}
          className="w-full sm:w-auto bg-foreground text-background px-8 py-4 rounded-full font-bold uppercase tracking-widest text-sm hover:bg-primary transition-all shadow-lg"
        >
          Voir mes commandes
        </button>
        <button 
          onClick={() => router.push("/catalogue")}
          className="w-full sm:w-auto bg-transparent border-2 border-foreground text-foreground px-8 py-4 rounded-full font-bold uppercase tracking-widest text-sm hover:bg-foreground hover:text-background transition-all"
        >
          Retour à la boutique
        </button>
      </div>
    </div>
  );
}
