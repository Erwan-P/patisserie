ALTER TABLE "StoreSettings"
  ADD COLUMN IF NOT EXISTS "ordersPaused" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "seasonalEffects" boolean NOT NULL DEFAULT false;
