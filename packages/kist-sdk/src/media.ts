import type { KistAsset, ImageFit, ImageFormat, ImageTransformOptions } from './types.js';

const ALLOWED_FITS = new Set<ImageFit>(['cover', 'contain', 'inside', 'outside']);
const ALLOWED_FORMATS = new Set<ImageFormat>(['webp', 'avif', 'jpeg', 'png']);

function toPositiveInteger(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  const rounded = Math.round(value);
  return rounded > 0 ? rounded : null;
}

/**
 * Builds a resolved media URL and appends valid on-the-fly `sharp` transform
 * query parameters (`w`, `h`, `fit`, `q`, `fm`, `v`).
 *
 * Invalid/non-finite/non-positive dimensions or unsupported `fit`/`format` values
 * are safely ignored. When no transforms are supplied, zero extra query params are
 * appended (safe for PDFs and non-raster assets).
 */
export function getImageUrl(
  assetOrUrl: KistAsset | string,
  transforms?: ImageTransformOptions,
  baseUrl?: string,
): string {
  const rawUrl =
    typeof assetOrUrl === 'string'
      ? assetOrUrl.trim()
      : typeof assetOrUrl?.url === 'string'
        ? assetOrUrl.url.trim()
        : '';

  if (rawUrl.length === 0) {
    return '';
  }

  let resolved = rawUrl;
  const trimmedBase = typeof baseUrl === 'string' ? baseUrl.trim().replace(/\/+$/, '') : '';
  if (trimmedBase.length > 0 && rawUrl.startsWith('/') && !rawUrl.startsWith('//')) {
    resolved = `${trimmedBase}${rawUrl}`;
  }

  const hashIdx = resolved.indexOf('#');
  const withoutHash = hashIdx === -1 ? resolved : resolved.slice(0, hashIdx);
  const hashPart = hashIdx === -1 ? '' : resolved.slice(hashIdx);

  const queryIdx = withoutHash.indexOf('?');
  const pathPart = queryIdx === -1 ? withoutHash : withoutHash.slice(0, queryIdx);
  const queryPart = queryIdx === -1 ? '' : withoutHash.slice(queryIdx + 1);

  const params = new URLSearchParams(queryPart);

  if (transforms && typeof transforms === 'object') {
    const w = toPositiveInteger(transforms.width);
    if (w !== null) {
      params.set('w', String(w));
    }

    const h = toPositiveInteger(transforms.height);
    if (h !== null) {
      params.set('h', String(h));
    }

    if (typeof transforms.fit === 'string' && ALLOWED_FITS.has(transforms.fit as ImageFit)) {
      params.set('fit', transforms.fit);
    }

    const q = toPositiveInteger(transforms.quality);
    if (q !== null) {
      params.set('q', String(q));
    }

    if (
      typeof transforms.format === 'string' &&
      ALLOWED_FORMATS.has(transforms.format as ImageFormat)
    ) {
      params.set('fm', transforms.format);
    }

    if (typeof transforms.version === 'number' && Number.isFinite(transforms.version)) {
      params.set('v', String(transforms.version));
    } else if (typeof transforms.version === 'string' && transforms.version.trim().length > 0) {
      params.set('v', transforms.version.trim());
    }
  }

  const serializedQuery = params.toString();
  return serializedQuery.length > 0
    ? `${pathPart}?${serializedQuery}${hashPart}`
    : `${pathPart}${hashPart}`;
}
