export type KistEntryStatus = 'draft' | 'published' | 'archived';

export type KistFieldType =
  | 'short_text'
  | 'long_text'
  | 'rich_text'
  | 'number'
  | 'boolean'
  | 'datetime'
  | 'media'
  | 'reference'
  | 'select'
  | 'slug'
  | 'url_email'
  | 'json';

export interface KistSelectOption {
  value: string;
  label: string;
}

export interface KistFieldValidations {
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  min?: number;
  max?: number;
  integerOnly?: boolean;
  dateOnly?: boolean;
  minDate?: string;
  maxDate?: string;
  multiple?: boolean;
  allowedMimeTypes?: string[];
  maxSizeBytes?: number;
  requireAltText?: boolean;
  allowedContentTypes?: string[];
  maxItems?: number;
  options?: KistSelectOption[];
  sourceField?: string;
  kind?: 'url' | 'email' | 'either';
  maxBytes?: number;
  schemaHint?: string;
  placeholder?: string;
  allowedNodes?: string[];
}

export interface KistFieldDefinition {
  id: string;
  name: string;
  type: KistFieldType;
  required: boolean;
  localized: boolean;
  unique: boolean;
  helpText?: string;
  defaultValue?: unknown;
  validations?: KistFieldValidations;
}

export interface KistContentType {
  id: string;
  apiId: string;
  name: string;
  description: string | null;
  icon: string | null;
  isSingleton: boolean;
  displayField: string | null;
  blueprintId: string | null;
  fields: KistFieldDefinition[];
  createdAt: string;
  updatedAt: string;
}

export interface KistEntryLink {
  _type: 'entry';
  id: string;
}

export interface KistAssetLink {
  _type: 'asset';
  id: string;
}

export type KistLink = KistEntryLink | KistAssetLink;

export interface KistEntrySys {
  id: string;
  contentType: string;
  slug: string | null;
  status: KistEntryStatus;
  version: number;
  locale: string;
  resolvedLocales?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

export interface KistEntry<TFields = Record<string, unknown>> {
  sys: KistEntrySys;
  fields: TFields;
}

export interface KistAssetSys {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface KistAsset {
  sys: KistAssetSys;
  url: string;
  altText: string;
  isDecorative: boolean;
  title: string | null;
  description: string | null;
  focalPoint?: { x: number; y: number } | null;
}

export interface KistIncludes {
  entries: Record<string, KistEntry>;
  assets: Record<string, KistAsset>;
}

export interface KistCollectionSys {
  type: 'Array';
  space: string;
  locale: string;
  preview: boolean;
}

export interface KistCollectionResponse<TItem = KistEntry> {
  sys: KistCollectionSys;
  total: number;
  skip: number;
  limit: number;
  items: TItem[];
  includes: KistIncludes;
}

export interface KistAssetsResponse {
  sys: {
    type: 'Array';
    space: string;
    locale: string;
  };
  total: number;
  skip: number;
  limit: number;
  items: KistAsset[];
}

export interface RichTextMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface RichTextNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichTextNode[];
  marks?: RichTextMark[];
  text?: string;
}

export interface RichTextDocument {
  type: 'doc';
  content?: RichTextNode[];
}

export type KistFilterPrimitive = string | number | boolean;

export type KistFilterOperator =
  | 'eq'
  | 'ne'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'in'
  | 'contains';

export type KistFieldFilterValue =
  | KistFilterPrimitive
  | readonly KistFilterPrimitive[]
  | (Partial<Record<Exclude<KistFilterOperator, 'in'>, KistFilterPrimitive>> & {
      in?: readonly KistFilterPrimitive[] | string;
    });

export interface KistClientBaseConfig {
  baseUrl: string;
  space: string;
  preview?: boolean;
  defaultLocale?: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export type KistClientConfig =
  | (KistClientBaseConfig & { apiKey: string; accessToken?: string })
  | (KistClientBaseConfig & { apiKey?: string; accessToken: string });

export interface GetEntriesOptions {
  contentType?: string;
  locale?: string;
  preview?: boolean;
  include?: 0 | 1 | 2;
  hydrate?: boolean;
  q?: string;
  filters?: Record<string, KistFieldFilterValue>;
  order?: string;
  limit?: number;
  skip?: number;
  signal?: AbortSignal;
}

export interface GetEntryOptions {
  locale?: string;
  preview?: boolean;
  include?: 0 | 1 | 2;
  hydrate?: boolean;
  signal?: AbortSignal;
}

export interface GetAssetsOptions {
  locale?: string;
  mimeType?: string;
  q?: string;
  limit?: number;
  skip?: number;
  signal?: AbortSignal;
}

export interface GetAssetOptions {
  locale?: string;
  signal?: AbortSignal;
}

export type ImageFit = 'cover' | 'contain' | 'inside' | 'outside';
export type ImageFormat = 'webp' | 'avif' | 'jpeg' | 'png';

export interface ImageTransformOptions {
  width?: number;
  height?: number;
  fit?: ImageFit;
  quality?: number;
  format?: ImageFormat;
  version?: string | number;
}

export interface RichTextRenderOptions {
  headingLevelOffset?: number;
  imageBaseUrl?: string;
  imageTransform?: ImageTransformOptions;
  linkRel?: string;
}

export interface KistClient {
  getEntries<TFields = Record<string, unknown>>(
    options?: GetEntriesOptions,
  ): Promise<KistCollectionResponse<KistEntry<TFields>>>;
  getEntries<TFields = Record<string, unknown>>(
    contentType: string,
    options?: Omit<GetEntriesOptions, 'contentType'>,
  ): Promise<KistCollectionResponse<KistEntry<TFields>>>;

  getEntry<TFields = Record<string, unknown>>(
    id: string,
    options?: GetEntryOptions,
  ): Promise<KistEntry<TFields> | null>;

  getEntryBySlug<TFields = Record<string, unknown>>(
    contentType: string,
    slug: string,
    options?: GetEntryOptions,
  ): Promise<KistEntry<TFields> | null>;

  getSingleton<TFields = Record<string, unknown>>(
    apiId: string,
    options?: GetEntryOptions,
  ): Promise<KistEntry<TFields> | null>;

  getContentTypes(options?: { signal?: AbortSignal }): Promise<KistContentType[]>;

  getContentType(
    apiId: string,
    options?: { signal?: AbortSignal },
  ): Promise<KistContentType | null>;

  getAssets(options?: GetAssetsOptions): Promise<KistAssetsResponse>;

  getAsset(
    assetId: string,
    options?: GetAssetOptions,
  ): Promise<KistAsset | null>;

  getImageUrl(
    assetOrUrl: KistAsset | string,
    transforms?: ImageTransformOptions,
  ): string;

  withPreview(previewKey?: string): KistClient;
}
