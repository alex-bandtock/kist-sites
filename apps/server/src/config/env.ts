import { z } from 'zod';

const hex64Schema = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{64}$/, 'Must be a 64-character hex string (32 bytes)');

const optionalSecretSchema = z.preprocess(
  (value) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  },
  z.string().min(32, 'Must be at least 32 characters when set').optional(),
);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

    PLATFORM_CONTROL_HOST: z.string().trim().min(1).default('sites.kistcms.org.uk'),
    PLATFORM_SUBDOMAIN_SUFFIX: z.string().trim().min(1).default('kistsites.org.uk'),
    DEFAULT_KIST_BASE_URL: z.string().trim().url().default('http://localhost:3000'),

    DATABASE_URL: z.string().trim().min(1),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(30).default(5),
    AUTO_MIGRATE: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),

    SITE_SECRETS_KEK: hex64Schema,
    PREVIEW_SIGNING_SECRET: hex64Schema,
    SESSION_SIGNING_SECRET: optionalSecretSchema,
    KIST_SITES_SSO_SECRET: optionalSecretSchema,
    PROVISIONING_API_SECRET: optionalSecretSchema,
    EDGE_PROXY_SECRET: optionalSecretSchema,

    CLOUDFLARE_ZONE_ID: z.string().trim().optional().default(''),
    CLOUDFLARE_API_TOKEN: z.string().trim().optional().default(''),
    CLOUDFLARE_FALLBACK_ORIGIN: z.string().trim().min(1).default('fallback.kistsites.org.uk'),

    CUSTOMISER_DIST_DIR: z.string().trim().min(1).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production' && !data.SESSION_SIGNING_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SIGNING_SECRET'],
        message: 'SESSION_SIGNING_SECRET is required in production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(raw: Record<string, string | undefined> = process.env): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}
