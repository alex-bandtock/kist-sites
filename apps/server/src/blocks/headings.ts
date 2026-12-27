import {
  renderRichTextToHtml,
  type RichTextDocument,
  type RichTextNode,
  type RichTextRenderOptions,
} from '@kist-cms/sdk';

const MAX_WALK_DEPTH = 32;

/**
 * Pure, immutable TipTap AST heading-hierarchy normalizer.
 *
 * Guarantees WCAG 1.3.1 / 2.4.6 heading structure:
 * - Never mutates the input document.
 * - Strictly reserves `<h1>` for the page title (`effectiveMin` clamped to `[2, 6]`).
 * - Walks all container nodes depth-first with a recursion depth guard (32).
 * - Prevents any skipped heading levels (e.g. `h1 -> h4` becomes `h2 -> h3` when `minLevel = 2`,
 *   or `h3 -> h4` when `minLevel = 3`).
 */
function hasNonWhitespaceText(node: RichTextNode, depth = 0): boolean {
  if (!node || typeof node !== 'object' || depth > MAX_WALK_DEPTH) {
    return false;
  }
  if (typeof node.text === 'string' && node.text.trim().length > 0) {
    return true;
  }
  if (Array.isArray(node.content)) {
    return node.content.some((child) => hasNonWhitespaceText(child, depth + 1));
  }
  return false;
}

export function normalizeRichTextHeadings(
  doc: RichTextDocument | null | undefined,
  minLevel = 2,
): RichTextDocument | null {
  if (!doc || typeof doc !== 'object' || doc.type !== 'doc') {
    return null;
  }

  const effectiveMin = Math.min(
    6,
    Math.max(2, Number.isFinite(minLevel) ? Math.trunc(minLevel) : 2),
  );

  let prevLevel = effectiveMin - 1;

  function walk(node: RichTextNode, depth: number): RichTextNode | null {
    if (!node || typeof node !== 'object') {
      return node;
    }
    if (depth > MAX_WALK_DEPTH) {
      return { ...node };
    }

    if (node.type === 'heading') {
      if (!hasNonWhitespaceText(node)) {
        return null;
      }

      const rawLevel =
        typeof node.attrs?.level === 'number' && Number.isFinite(node.attrs.level)
          ? Math.trunc(node.attrs.level)
          : effectiveMin;
      const clamped = Math.min(6, Math.max(effectiveMin, Math.min(rawLevel, prevLevel + 1)));
      prevLevel = clamped;

      const nextChildren = Array.isArray(node.content)
        ? node.content
            .map((child) => walk(child, depth + 1))
            .filter((child): child is RichTextNode => child !== null)
        : undefined;
      const nextNode: RichTextNode = {
        ...node,
        attrs: {
          ...(node.attrs ?? {}),
          level: clamped,
        },
      };
      if (nextChildren !== undefined) {
        nextNode.content = nextChildren;
      }
      return nextNode;
    }

    const nextChildren = Array.isArray(node.content)
      ? node.content
          .map((child) => walk(child, depth + 1))
          .filter((child): child is RichTextNode => child !== null)
      : undefined;
    const cloned: RichTextNode = { ...node };
    if (nextChildren !== undefined) {
      cloned.content = nextChildren;
    }
    return cloned;
  }

  const result: RichTextDocument = {
    ...doc,
    type: 'doc',
  };
  if (Array.isArray(doc.content)) {
    result.content = doc.content
      .map((child) => walk(child, 1))
      .filter((child): child is RichTextNode => child !== null);
  }
  return result;
}

/**
 * Normalizes heading levels in a TipTap RichTextDocument and renders sanitized HTML.
 */
export function renderNormalizedRichText(
  doc: RichTextDocument | null | undefined,
  minLevel = 2,
  options?: RichTextRenderOptions,
): string {
  const normalized = normalizeRichTextHeadings(doc, minLevel);
  if (!normalized) return '';
  return renderRichTextToHtml(normalized, {
    ...options,
    headingLevelOffset: 0,
  });
}
