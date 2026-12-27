import type { RichTextDocument, RichTextNode } from '@kist-cms/sdk';
import { z } from 'zod';

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const HTML_ENTITY_COLON_RE = /&colon;|&#0*58;|&#x0*3a;/i;
const SCHEME_PREFIX_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const ALLOWED_SCHEMES = new Set(['https', 'http', 'mailto', 'tel']);

export const SAFE_ASSET_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Validates that a URL used in page builder blocks or site navigation is safe.
 * Blocks control characters, backslashes, protocol-relative URLs (`//`),
 * HTML-entity colon bypasses, and unsafe schemes (`javascript:`, `data:`,
 * `vbscript:`, `file:`, `blob:`, `ftp:`, etc.).
 * Allows `https:`, `http:`, `mailto:`, `tel:`, root-relative `/...`, and `#...`.
 */
export function isSafeBlockUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  if (CONTROL_CHAR_RE.test(url)) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.includes('\\')) return false;
  if (HTML_ENTITY_COLON_RE.test(trimmed)) return false;
  if (trimmed.startsWith('//')) return false;

  if (trimmed.startsWith('/')) {
    return true;
  }
  if (trimmed.startsWith('#')) {
    return trimmed.length > 1;
  }

  const schemeMatch = SCHEME_PREFIX_RE.exec(trimmed);
  if (!schemeMatch) {
    return false;
  }
  const scheme = schemeMatch[1]!.toLowerCase();
  if (!ALLOWED_SCHEMES.has(scheme)) {
    return false;
  }

  if (scheme === 'http' || scheme === 'https') {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  // mailto: and tel: must have content after the scheme
  return trimmed.slice(scheme.length + 1).trim().length > 0;
}

const SafeBlockUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(isSafeBlockUrl, {
    message: 'URL must be a safe https:, http:, mailto:, tel:, root-relative (/), or anchor (#) URL',
  });

const RichTextMarkSchema = z.object({
  type: z.string().min(1),
  attrs: z.record(z.unknown()).optional(),
});

const RichTextNodeSchema: z.ZodType<RichTextNode> = z.lazy(() =>
  z.object({
    type: z.string().min(1),
    attrs: z.record(z.unknown()).optional(),
    content: z.array(RichTextNodeSchema).optional(),
    marks: z.array(RichTextMarkSchema).optional(),
    text: z.string().optional(),
  }),
);

export const RichTextDocumentSchema: z.ZodType<RichTextDocument> = z.object({
  type: z.literal('doc'),
  content: z.array(RichTextNodeSchema).optional(),
});

export const HeroBlockSchema = z.object({
  type: z.literal('hero'),
  heading: z.string().trim().min(1).max(200),
  intro: z.string().trim().max(600).optional(),
  ctaLabel: z.string().trim().min(1).max(80).optional(),
  ctaUrl: SafeBlockUrlSchema.optional(),
  imageAssetId: z
    .string()
    .trim()
    .regex(
      SAFE_ASSET_ID_RE,
      'imageAssetId must be 1–128 alphanumeric, underscore, or hyphen characters',
    )
    .optional(),
  imageAlt: z.string().trim().max(300).optional(),
});

export const RichTextBlockSchema = z.object({
  type: z.literal('rich_text'),
  heading: z.string().trim().min(1).max(200).optional(),
  body: RichTextDocumentSchema,
});

export const BlueprintFeedBlockSchema = z.object({
  type: z.literal('blueprint_feed'),
  heading: z.string().trim().min(1).max(200),
  contentType: z.enum(['event', 'news_story', 'support_service', 'fundraising_appeal']),
  limit: z.number().int().min(1).max(12).default(3),
});

export const CallToActionBlockSchema = z.object({
  type: z.literal('call_to_action'),
  heading: z.string().trim().min(1).max(200),
  body: z.string().trim().max(1000).optional(),
  variant: z.enum(['donate', 'volunteer', 'get_help', 'general']),
  ctaLabel: z.string().trim().min(1).max(80),
  ctaUrl: SafeBlockUrlSchema,
  showGiftAidBadge: z.boolean().optional(),
});

export const ImpactStatsBlockSchema = z.object({
  type: z.literal('impact_stats'),
  heading: z.string().trim().min(1).max(200),
  items: z
    .array(
      z.object({
        value: z.string().trim().min(1).max(40),
        label: z.string().trim().min(1).max(120),
        context: z.string().trim().max(200).optional(),
      }),
    )
    .min(1)
    .max(6),
});

export const FaqAccordionBlockSchema = z.object({
  type: z.literal('faq_accordion'),
  heading: z.string().trim().min(1).max(200),
  items: z
    .array(
      z.object({
        question: z.string().trim().min(1).max(240),
        answer: z.string().trim().min(1).max(2000),
      }),
    )
    .min(1)
    .max(30),
});

export const DocumentListBlockSchema = z.object({
  type: z.literal('document_list'),
  heading: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(100).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export const ContactPanelBlockSchema = z.object({
  type: z.literal('contact_panel'),
  heading: z.string().trim().min(1).max(200).optional(),
  intro: z.string().trim().max(600).optional(),
});

const BasePageSectionSchema = z.discriminatedUnion('type', [
  HeroBlockSchema,
  RichTextBlockSchema,
  BlueprintFeedBlockSchema,
  CallToActionBlockSchema,
  ImpactStatsBlockSchema,
  FaqAccordionBlockSchema,
  DocumentListBlockSchema,
  ContactPanelBlockSchema,
]);

export const PageSectionSchema = BasePageSectionSchema.superRefine((section, ctx) => {
  if (section.type === 'hero') {
    if (section.imageAssetId && (!section.imageAlt || section.imageAlt.trim().length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['imageAlt'],
        message: 'imageAlt is required when imageAssetId is provided (WCAG 1.1.1)',
      });
    }
    if (section.ctaLabel && !section.ctaUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ctaUrl'],
        message: 'ctaUrl is required when ctaLabel is provided',
      });
    }
  }
});

export type PageSection = z.infer<typeof PageSectionSchema>;
export type HeroBlock = z.infer<typeof HeroBlockSchema>;
export type RichTextBlockSection = z.infer<typeof RichTextBlockSchema>;
export type BlueprintFeedBlock = z.infer<typeof BlueprintFeedBlockSchema>;
export type CallToActionBlock = z.infer<typeof CallToActionBlockSchema>;
export type ImpactStatsBlock = z.infer<typeof ImpactStatsBlockSchema>;
export type FaqAccordionBlock = z.infer<typeof FaqAccordionBlockSchema>;
export type DocumentListBlock = z.infer<typeof DocumentListBlockSchema>;
export type ContactPanelBlock = z.infer<typeof ContactPanelBlockSchema>;

export const PageSectionsSchema = z.array(PageSectionSchema).max(30);

/**
 * Safely parses an unknown array of page sections for SSR rendering,
 * keeping only valid sections so malformed CMS data never breaks a page.
 */
export function parsePageSections(raw: unknown): PageSection[] {
  if (!Array.isArray(raw)) return [];
  const valid: PageSection[] = [];
  for (const item of raw) {
    const parsed = PageSectionSchema.safeParse(item);
    if (parsed.success) {
      valid.push(parsed.data);
    }
  }
  return valid;
}
