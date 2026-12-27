ALTER TABLE "custom_domains"
  ADD COLUMN IF NOT EXISTS "ssl_status" text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS "verification_txt_name" text,
  ADD COLUMN IF NOT EXISTS "verification_txt_value" text,
  ADD COLUMN IF NOT EXISTS "last_checked_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "last_error" text,
  ADD COLUMN IF NOT EXISTS "dns_verified_at" timestamp with time zone;

CREATE UNIQUE INDEX IF NOT EXISTS "custom_domains_one_canonical_per_site_uidx"
  ON "custom_domains" ("site_id")
  WHERE "is_canonical" = true;
