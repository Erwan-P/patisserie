BEGIN;

ALTER TABLE public."Order"
  ADD COLUMN IF NOT EXISTS "checkoutAttemptId" text,
  ADD COLUMN IF NOT EXISTS "stockReviewRequired" boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS "Order_checkoutAttemptId_key" ON public."Order" ("checkoutAttemptId");

CREATE TABLE IF NOT EXISTS public."CheckoutAttempt" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL UNIQUE REFERENCES public."User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "stripeSessionId" text UNIQUE,
  "expiresAt" timestamp(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "CheckoutAttempt_expiresAt_idx" ON public."CheckoutAttempt" ("expiresAt");

CREATE TABLE IF NOT EXISTS public."CheckoutReservation" (
  "checkoutId" text NOT NULL REFERENCES public."CheckoutAttempt" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "productId" text NOT NULL REFERENCES public."Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "quantity" integer NOT NULL CHECK ("quantity" BETWEEN 1 AND 50),
  PRIMARY KEY ("checkoutId", "productId")
);
CREATE INDEX IF NOT EXISTS "CheckoutReservation_productId_idx" ON public."CheckoutReservation" ("productId");

ALTER TABLE public."CheckoutAttempt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CheckoutReservation" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."CheckoutAttempt", public."CheckoutReservation" FROM PUBLIC, anon, authenticated;

COMMIT;
