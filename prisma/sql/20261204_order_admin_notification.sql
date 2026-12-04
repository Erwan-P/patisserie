ALTER TABLE public."Order"
  ADD COLUMN IF NOT EXISTS "adminNotificationPending" boolean NOT NULL DEFAULT false;
