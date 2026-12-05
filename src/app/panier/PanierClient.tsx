"use client";

import { useCartStore } from "@/lib/store";
import { useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Trash2, Plus, Minus, Calendar, CreditCard, Phone } from "lucide-react";
import { useRouter } from "next/navigation";
import type { StoreSettings } from "@prisma/client";
import { reconcileCheckout, verifyCheckout } from "@/lib/checkout-client";
import type { CheckoutPayment, CheckoutStatus } from "@/lib/checkout-contract";
import { ORDERS_PAUSED_MESSAGE } from "@/lib/order-pause";
import { currentPickupDay, pickupDayKey, shiftPickupDay } from "@/lib/pickup-date";
import { pickupSlots } from "@/lib/pickup-slots";
import EmbeddedPayment from "./EmbeddedPayment";

const pickupLabel = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long", day: "numeric", month: "long", timeZone: "UTC",
});

export default function PanierClient({ userId, settings, placeholderUrl }: {
  userId: string;
  settings: StoreSettings | null;
  placeholderUrl: string;
}) {
  const cart = useCartStore();
  const { updateQuantity, removeItem, setPickupSlot } = cart;
  const ownsCart = !cart.ownerId || cart.ownerId === userId;
  const items = ownsCart ? cart.items : [];
  const { pickupDate, pickupTime, pendingCheckout, lastPaidOrder } = ownsCart
    ? cart
    : { pickupDate: null, pickupTime: null, pendingCheckout: null, lastPaidOrder: null };
  const [loading, setLoading] = useState(false);
  const [cgvAccepted, setCgvAccepted] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [payment, setPayment] = useState<{ checkoutId: string; clientSecret: string; publishableKey: string } | null>(null);
  const working = useRef(false);
  const router = useRouter();
  const ordersPaused = settings?.ordersPaused && !settings.isVacationMode;
  const orderingDisabled = !settings || settings.isVacationMode || settings.ordersPaused;

  const total = items.reduce((acc, item) => acc + item.product.price * item.quantity, 0);
  const now = new Date();
  const today = currentPickupDay(now);
  const availableDates = Array.from({ length: 14 })
    .map((_, i) => shiftPickupDay(today, i + 1))
    .filter((date) => pickupSlots(settings, pickupDayKey(date), now).length > 0);
  const dynamicTimeSlots = pickupSlots(settings, pickupDate, now);
  const validPickupTime = pickupTime && dynamicTimeSlots.includes(pickupTime);

  async function runCheckout(task: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setLoading(true);
    setCheckoutError("");
    try {
      await task();
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : "Le paiement est momentanément indisponible.");
    } finally {
      working.current = false;
      setLoading(false);
    }
  }

  async function showCheckout(result: CheckoutStatus | CheckoutPayment, checkoutId?: string) {
    await reconcileCheckout(userId, result, checkoutId);
    const active = useCartStore.getState().pendingCheckout;
    if (!active || active.checkoutId !== result.checkoutId || result.status !== "open") return;
    if ("clientSecret" in result) setPayment({ checkoutId: active.checkoutId, clientSecret: result.clientSecret, publishableKey: result.publishableKey });
    if ("url" in result) window.location.assign(result.url);
  }

  function handleCheckout() {
    if (orderingDisabled || !cgvAccepted || !validPickupTime) return;
    void runCheckout(async () => {
      await useCartStore.persist?.rehydrate();
      useCartStore.getState().claimCart(userId);
      const cart = useCartStore.getState();
      if (cart.pendingCheckout || !cart.items.length || !cart.pickupDate || !cart.pickupTime) return;
      const checkoutId = crypto.randomUUID();
      cart.beginCheckout(userId, checkoutId);

      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checkoutId,
          acceptedTerms: true,
          items: cart.items.map(({ product, quantity }) => ({ product: { id: product.id }, quantity })),
          pickupDate: cart.pickupDate,
          pickupTime: cart.pickupTime,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status < 500 || data.code === "ORDERS_PAUSED") {
          useCartStore.getState().discardCheckout(userId, checkoutId);
        }
        if (data.code === "ORDERS_PAUSED") router.refresh();
        throw new Error(data.error || "Impossible de préparer le paiement.");
      }
      await showCheckout(data, checkoutId);
    });
  }

  function checkPending(action?: "resume" | "cancel") {
    const checkout = useCartStore.getState().pendingCheckout;
    if (!checkout) return;
    void runCheckout(async () => {
      const result = await verifyCheckout({ checkoutId: checkout.checkoutId }, action);
      await showCheckout(result);
    });
  }

  if (payment && pendingCheckout?.checkoutId === payment.checkoutId && !orderingDisabled) {
    return <EmbeddedPayment {...payment} onBack={() => {
      setPayment(null);
      checkPending();
    }} />;
  }
  const checkoutNotice = (
    <>
      {lastPaidOrder && (
        <p role="status" className="mb-6 rounded-2xl border border-border bg-background p-4 text-sm">
          Paiement confirmé. <Link className="font-semibold underline" href="/profil">Voir mes commandes</Link>
        </p>
      )}
      {pendingCheckout && (
        <section aria-label="Suivi du paiement" className="mb-6 rounded-2xl border border-border bg-background p-4 text-sm">
          <p role="status">
            {loading || pendingCheckout.status !== "open"
              ? "Vérification du paiement en cours…"
              : "Un paiement est déjà ouvert pour vos articles sélectionnés au moment de la commande."}
          </p>
          {!loading && pendingCheckout.status === "open" && (
            <div className="mt-3 flex flex-wrap gap-4">
              {!orderingDisabled && <button type="button" onClick={() => checkPending("resume")} className="font-semibold underline">Reprendre le paiement</button>}
              <button type="button" onClick={() => checkPending("cancel")} className="font-semibold underline">Annuler le paiement</button>
            </div>
          )}
        </section>
      )}
      {checkoutError && <p role="alert" className="mb-6 rounded-2xl border border-border p-4 text-sm">{checkoutError}</p>}
    </>
  );

  if (items.length === 0) {
    return (
      <>
      {checkoutNotice}
      <div className="bg-muted p-12 rounded-3xl text-center flex flex-col items-center justify-center">
        <h2 className="text-2xl font-serif font-bold mb-4">Votre panier est vide</h2>
        <p className="text-muted-foreground mb-8">Découvrez nos créations et laissez-vous tenter.</p>
        <button 
          onClick={() => router.push("/catalogue")}
          className="bg-foreground text-background px-8 py-4 rounded-full font-bold uppercase tracking-widest text-sm hover:bg-primary hover:text-white transition-all shadow-lg"
        >
          Découvrir la collection
        </button>
      </div>
      </>
    );
  }

  return (
    <>
    {checkoutNotice}
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">
      <div className="lg:col-span-2 space-y-8">
        <div className="bg-background rounded-[40px] shadow-sm border border-border overflow-hidden">
          <div className="p-6 md:p-8 space-y-6">
            {items.map((item) => (
              <div key={item.product.id} className="flex flex-col sm:flex-row items-start sm:items-center gap-6 pb-6 border-b border-border last:border-0 last:pb-0">
                <div className="relative w-24 h-24 rounded-2xl overflow-hidden bg-muted flex-shrink-0">
                  <Image 
                    src={item.product.imageUrl || placeholderUrl}
                    alt={item.product.name} 
                    fill 
                    className="object-cover"
                  />
                </div>
                <div className="flex-grow space-y-1">
                  <h3 className="font-bold font-serif text-xl">{item.product.name}</h3>
                  <p className="text-muted-foreground text-sm">{item.product.price.toFixed(2)} € / unité</p>
                </div>
                <div className="flex items-center gap-4">
                  <div className="flex items-center gap-3 bg-muted px-3 py-2 rounded-full">
                    <button type="button" aria-label={`Retirer une unité de ${item.product.name}`} onClick={() => updateQuantity(item.product.id, item.quantity - 1)} className="w-8 h-8 flex items-center justify-center rounded-full bg-background hover:bg-foreground hover:text-background transition-colors">
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="w-4 text-center font-bold">{item.quantity}</span>
                    <button 
                      type="button"
                      aria-label={`Ajouter une unité de ${item.product.name}`}
                      onClick={() => updateQuantity(item.product.id, item.quantity + 1)} 
                      disabled={item.quantity >= item.product.inventory}
                      className="w-8 h-8 flex items-center justify-center rounded-full bg-background hover:bg-foreground hover:text-background transition-colors disabled:opacity-50"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="w-20 text-right font-bold text-lg">
                    {(item.product.price * item.quantity).toFixed(2)} €
                  </div>
                  <button type="button" aria-label={`Supprimer ${item.product.name} du panier`} onClick={() => removeItem(item.product.id)} className="w-10 h-10 flex items-center justify-center rounded-full bg-muted text-destructive hover:bg-destructive hover:text-white transition-colors">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {!orderingDisabled && (
          <div className="bg-background rounded-[40px] shadow-sm border border-border p-6 md:p-8">
            <h2 className="text-2xl font-serif font-bold mb-6 flex items-center gap-3">
              <Calendar className="w-6 h-6 text-primary" />
              Retrait en boutique
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <label htmlFor="pickup-date" className="block text-sm font-bold uppercase tracking-widest text-muted-foreground h-5">Date de retrait</label>
                <select
                  id="pickup-date"
                  value={availableDates.some((date) => pickupDayKey(date) === pickupDate) ? pickupDate ?? "" : ""}
                  onChange={(e) => {
                    setPickupSlot(e.target.value, ""); // Reset time when date changes
                  }}
                  className="w-full bg-muted border-none p-4 rounded-xl font-medium focus:ring-2 focus:ring-primary focus:outline-none appearance-none"
                >
                  <option value="" disabled>Sélectionner une date</option>
                  {availableDates.map((date) => (
                    <option key={pickupDayKey(date)} value={pickupDayKey(date)}>
                      {pickupLabel.format(date)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-3">
                <label htmlFor="pickup-time" className="block text-sm font-bold uppercase tracking-widest text-muted-foreground h-5">Heure de retrait</label>
                <select
                  id="pickup-time"
                  value={validPickupTime ? pickupTime : ""}
                  onChange={(e) => setPickupSlot(pickupDate || "", e.target.value)}
                  disabled={!pickupDate || dynamicTimeSlots.length === 0}
                  className="w-full bg-muted border-none p-4 rounded-xl font-medium focus:ring-2 focus:ring-primary focus:outline-none appearance-none disabled:opacity-50"
                >
                  <option value="" disabled>
                    {!pickupDate ? "Choisissez d'abord une date" : dynamicTimeSlots.length === 0 ? "Aucun créneau disponible" : "Sélectionner une heure"}
                  </option>
                  {dynamicTimeSlots.map((time) => (
                    <option key={time} value={time}>{time}</option>
                  ))}
                </select>
              </div>
            </div>
            <p className="text-sm text-muted-foreground mt-4">
              * Les commandes sont à retirer à notre boutique : {settings?.address}
            </p>
          </div>
        )}
      </div>

      <div className="space-y-6">
        <div className="bg-foreground text-background rounded-[40px] p-8 shadow-xl sticky top-32">
          <h2 className="text-2xl font-serif font-bold mb-8">Récapitulatif</h2>
          
          <div className="space-y-4 mb-8">
            <div className="flex justify-between text-sm">
              <span className="opacity-70">Sous-total</span>
              <span className="font-bold">{total.toFixed(2)} €</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="opacity-70">Frais de préparation</span>
              <span className="font-bold">0.00 €</span>
            </div>
            <div className="w-full h-[1px] bg-white/20 my-4" />
            <div className="flex justify-between items-end">
              <span className="uppercase tracking-widest text-xs font-bold opacity-70">Total TTC</span>
              <span className="text-3xl font-light font-serif">{total.toFixed(2)} <span className="text-xl">€</span></span>
            </div>
          </div>

          {ordersPaused ? (
            <div className="group relative">
              <a href={`tel:${settings.phone.replace(/[^\d+]/g, "")}`} aria-describedby="order-pause-info"
                className="flex w-full items-center justify-center gap-3 rounded-full bg-primary py-5 text-sm font-bold uppercase tracking-widest text-white focus-visible:outline-2 focus-visible:outline-offset-4">
                <Phone className="size-5" aria-hidden="true" />
                Appeler
              </a>
              <p id="order-pause-info" className="mt-3 text-sm leading-relaxed md:pointer-events-none md:absolute md:inset-x-0 md:bottom-full md:z-10 md:mt-0 md:rounded-xl md:border md:border-border md:bg-background md:p-3 md:text-foreground md:opacity-0 md:shadow-lg md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                {ORDERS_PAUSED_MESSAGE}
              </p>
            </div>
          ) : orderingDisabled ? (
            <p className="text-sm">Les commandes en ligne sont momentanément indisponibles.</p>
          ) : !pendingCheckout && (
            <>
              <div className="mb-6">
                <label className="flex items-start gap-3 cursor-pointer group">
                  <div className="relative flex items-center justify-center mt-1">
                    <input
                      type="checkbox"
                      checked={cgvAccepted}
                      onChange={(e) => setCgvAccepted(e.target.checked)}
                      className="w-5 h-5 border-2 border-primary rounded-md appearance-none checked:bg-primary transition-colors cursor-pointer"
                    />
                    <svg className={`absolute w-3 h-3 text-white pointer-events-none transition-opacity ${cgvAccepted ? 'opacity-100' : 'opacity-0'}`} viewBox="0 0 14 10" fill="none">
                      <path d="M1 5L4.5 8.5L13 1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </div>
                  <span className="text-sm opacity-80 group-hover:opacity-100 transition-opacity">
                    J’accepte les <a href="/legal#cgv" target="_blank" rel="noopener noreferrer" className="underline font-bold hover:text-primary transition-colors">Conditions Générales de Vente</a> et je m’engage à venir récupérer ma commande à la date et heure choisies.
                  </span>
                </label>
              </div>

              <button
                type="button"
                onClick={handleCheckout}
                disabled={loading || !validPickupTime || !cgvAccepted}
                className="w-full bg-primary hover:bg-primary/90 text-white py-5 rounded-full font-bold uppercase tracking-widest text-sm transition-all shadow-lg flex items-center justify-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? (
                  <span className="animate-pulse">Chargement...</span>
                ) : (
                  <>
                    <CreditCard className="w-5 h-5" />
                    Passer au paiement
                  </>
                )}
              </button>

              <div className="mt-6 flex items-center justify-center gap-2 opacity-50 text-xs">
                Paiement sécurisé par Stripe
              </div>
            </>
          )}
        </div>
      </div>
    </div>
    </>
  );
}
