CREATE TABLE IF NOT EXISTS "sites" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "subdomain" text NOT NULL,
  "kist_base_url" text NOT NULL,
  "kist_space_slug" text NOT NULL,
  "kist_delivery_key_enc" text NOT NULL,
  "kist_preview_key_enc" text NOT NULL,
  "kist_webhook_secret_enc" text NOT NULL,
  "default_locale" text DEFAULT 'en-GB' NOT NULL,
  "enabled_locales" jsonb DEFAULT '["en-GB"]'::jsonb NOT NULL,
  "theme_config" jsonb DEFAULT '{"themeId":"cairn","primaryColor":"#1E4D3B","accentColor":"#8C3B2B","showDonateCta":true,"donateCtaLabel":"Donate","enabledSections":{"services":true,"events":true,"news":true,"appeals":true,"team":true,"policies":true}}'::jsonb NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "sites_subdomain_uidx" ON "sites" ("subdomain");
CREATE UNIQUE INDEX IF NOT EXISTS "sites_space_slug_uidx" ON "sites" ("kist_space_slug");

CREATE TABLE IF NOT EXISTS "custom_domains" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "site_id" uuid NOT NULL REFERENCES "sites"("id") ON DELETE CASCADE,
  "hostname" text NOT NULL,
  "is_canonical" boolean DEFAULT false NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "cloudflare_hostname_id" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "custom_domains_hostname_uidx" ON "custom_domains" ("hostname");
CREATE INDEX IF NOT EXISTS "custom_domains_site_id_idx" ON "custom_domains" ("site_id");

CREATE TABLE IF NOT EXISTS "webhook_deliveries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "delivery_id" text NOT NULL,
  "site_id" uuid NOT NULL REFERENCES "sites"("id") ON DELETE CASCADE,
  "event" text NOT NULL,
  "purged_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "webhook_deliveries_delivery_id_uidx" ON "webhook_deliveries" ("delivery_id");
CREATE INDEX IF NOT EXISTS "webhook_deliveries_site_id_idx" ON "webhook_deliveries" ("site_id");
