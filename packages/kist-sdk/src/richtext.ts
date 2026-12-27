import { getImageUrl } from './media.js';
import type {
  RichTextDocument,
  RichTextMark,
  RichTextNode,
  RichTextRenderOptions,
} from './types.js';

const MAX_RENDER_DEPTH = 32;
const SAFE_CODE_LANG_RE = /^[a-zA-Z0-9_+-]{1,32}$/;
const SAFE_REL_RE = /^[a-zA-Z0-9 -]+$/;

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Strict URL allowlist sanitizer for TipTap links (`allowContactSchemes = true`)
 * and images (`allowContactSchemes = false`).
 *
 * Blocks control characters (\x00-\x1f, \x7f), protocol-relative URLs (//),
 * backslash bypasses (/\, \/, \), dangerous schemes (javascript:, data:,
 * vbscript:, file:, blob:, ftp:), HTML-entity colon tricks, etc.
 */
export function sanitizeRichTextUrl(raw: unknown, allowContactSchemes: boolean): string | null {
  if (typeof raw !== 'string') {
    return null;
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }

  // Reject any ASCII control characters (including \x00, \t, \n, \r, \x7f)
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }

  const probe = trimmed.replace(/[\u0000-\u001f\u007f\s]+/g, '');
  if (probe.length === 0) {
    return null;
  }

  // Reject protocol-relative URLs and backslash bypasses
  if (/^[/\\]{2}/.test(probe) || probe.startsWith('\\') || probe.includes('\\')) {
    return null;
  }

  // Reject HTML entity colon tricks (defense-in-depth)
  const lowerTrimmed = trimmed.toLowerCase();
  if (lowerTrimmed.includes('&colon;') || /&#x?0*(?:58|3a);?/i.test(lowerTrimmed)) {
    return null;
  }

  // Root-relative path: /foo/bar
  if (probe.startsWith('/')) {
    return trimmed;
  }

  // Fragment or query-relative URLs: links only
  if (probe.startsWith('#') || probe.startsWith('?')) {
    return allowContactSchemes ? trimmed : null;
  }

  // Check for explicit URI scheme
  const schemeEnd = probe.search(/[:/?#\\]/);
  if (schemeEnd !== -1 && probe[schemeEnd] === ':') {
    const scheme = probe.slice(0, schemeEnd).toLowerCase();
    if (scheme === 'https' || scheme === 'http') {
      return trimmed;
    }
    if (allowContactSchemes && (scheme === 'mailto' || scheme === 'tel')) {
      return trimmed;
    }
    return null;
  }

  // Relative path with no scheme (e.g. "events/harvest-supper" or "./report.pdf")
  if (probe.includes(':')) {
    return null;
  }

  return trimmed;
}

function buildSafeLinkRel(customRel?: string): string {
  const tokens = new Set<string>();
  if (typeof customRel === 'string' && SAFE_REL_RE.test(customRel.trim())) {
    for (const token of customRel.trim().split(/\s+/)) {
      if (token.length > 0) {
        tokens.add(token);
      }
    }
  }
  tokens.add('noopener');
  tokens.add('noreferrer');
  return Array.from(tokens).join(' ');
}

function renderTextWithMarks(
  text: string,
  marks: readonly RichTextMark[] | undefined,
  options: RichTextRenderOptions,
): string {
  let html = escapeHtml(text);
  if (!Array.isArray(marks) || marks.length === 0) {
    return html;
  }

  const seenMarks = new Set<string>();
  let hasAppliedLink = false;

  for (const mark of marks) {
    if (!mark || typeof mark !== 'object' || typeof mark.type !== 'string') {
      continue;
    }

    if (mark.type === 'link') {
      if (hasAppliedLink) {
        continue;
      }
      const attrs = mark.attrs && typeof mark.attrs === 'object' ? mark.attrs : undefined;
      const safeHref = sanitizeRichTextUrl(attrs?.href, true);
      if (safeHref === null) {
        // Omit unsafe <a> wrapper; keep escaped inner text intact
        continue;
      }
      hasAppliedLink = true;
      const target = attrs?.target === '_blank' ? '_blank' : null;
      if (target === '_blank') {
        const rel = buildSafeLinkRel(options.linkRel);
        html = `<a href="${escapeHtml(safeHref)}" target="_blank" rel="${escapeHtml(rel)}">${html}</a>`;
      } else {
        html = `<a href="${escapeHtml(safeHref)}">${html}</a>`;
      }
      continue;
    }

    if (seenMarks.has(mark.type)) {
      continue;
    }
    seenMarks.add(mark.type);

    switch (mark.type) {
      case 'bold':
        html = `<strong>${html}</strong>`;
        break;
      case 'italic':
        html = `<em>${html}</em>`;
        break;
      case 'underline':
        html = `<u>${html}</u>`;
        break;
      case 'strike':
        html = `<s>${html}</s>`;
        break;
      case 'code':
        html = `<code>${html}</code>`;
        break;
      default:
        // Unknown marks are ignored; inner text remains safely escaped
        break;
    }
  }

  return html;
}

function renderChildren(
  nodes: readonly RichTextNode[] | undefined,
  options: RichTextRenderOptions,
  depth: number,
): string {
  if (!Array.isArray(nodes) || nodes.length === 0) {
    return '';
  }
  let out = '';
  for (const child of nodes) {
    out += renderNode(child, options, depth);
  }
  return out;
}

function renderNode(
  node: RichTextNode | null | undefined,
  options: RichTextRenderOptions,
  depth: number,
): string {
  if (depth > MAX_RENDER_DEPTH || !node || typeof node !== 'object' || typeof node.type !== 'string') {
    return '';
  }

  const attrs = node.attrs && typeof node.attrs === 'object' ? node.attrs : undefined;

  switch (node.type) {
    case 'doc':
      return renderChildren(node.content, options, depth + 1);

    case 'text':
      if (typeof node.text !== 'string') {
        return '';
      }
      return renderTextWithMarks(node.text, node.marks, options);

    case 'paragraph':
      return `<p>${renderChildren(node.content, options, depth + 1)}</p>`;

    case 'heading': {
      const rawLevel = typeof attrs?.level === 'number' && Number.isFinite(attrs.level)
        ? Math.trunc(attrs.level)
        : 2;
      const offset =
        typeof options.headingLevelOffset === 'number' &&
        Number.isFinite(options.headingLevelOffset)
          ? Math.trunc(options.headingLevelOffset)
          : 0;
      const level = Math.min(6, Math.max(1, rawLevel + offset));
      return `<h${level}>${renderChildren(node.content, options, depth + 1)}</h${level}>`;
    }

    case 'bulletList':
      return `<ul>${renderChildren(node.content, options, depth + 1)}</ul>`;

    case 'orderedList': {
      const start =
        typeof attrs?.start === 'number' && Number.isInteger(attrs.start) && attrs.start > 1
          ? ` start="${attrs.start}"`
          : '';
      return `<ol${start}>${renderChildren(node.content, options, depth + 1)}</ol>`;
    }

    case 'listItem':
      return `<li>${renderChildren(node.content, options, depth + 1)}</li>`;

    case 'blockquote':
      return `<blockquote>${renderChildren(node.content, options, depth + 1)}</blockquote>`;

    case 'codeBlock': {
      const rawLang = typeof attrs?.language === 'string' ? attrs.language.trim() : '';
      const classAttr =
        rawLang.length > 0 && SAFE_CODE_LANG_RE.test(rawLang)
          ? ` class="language-${escapeHtml(rawLang)}"`
          : '';
      return `<pre><code${classAttr}>${renderChildren(node.content, options, depth + 1)}</code></pre>`;
    }

    case 'hardBreak':
      return '<br>';

    case 'horizontalRule':
      return '<hr>';

    case 'image': {
      const safeSrc = sanitizeRichTextUrl(attrs?.src, false);
      if (safeSrc === null) {
        return '';
      }

      const finalSrc =
        options.imageBaseUrl || options.imageTransform
          ? getImageUrl(safeSrc, options.imageTransform, options.imageBaseUrl)
          : safeSrc;

      if (finalSrc.length === 0) {
        return '';
      }

      const alt = typeof attrs?.alt === 'string' ? attrs.alt : '';
      let tag = `<img src="${escapeHtml(finalSrc)}" alt="${escapeHtml(alt)}"`;

      if (typeof attrs?.title === 'string' && attrs.title.length > 0) {
        tag += ` title="${escapeHtml(attrs.title)}"`;
      }

      if (typeof attrs?.width === 'number' && Number.isInteger(attrs.width) && attrs.width > 0) {
        tag += ` width="${attrs.width}"`;
      }

      if (typeof attrs?.height === 'number' && Number.isInteger(attrs.height) && attrs.height > 0) {
        tag += ` height="${attrs.height}"`;
      }

      tag += '>';
      return tag;
    }

    case 'table':
      return `<table>${renderChildren(node.content, options, depth + 1)}</table>`;

    case 'tableRow':
      return `<tr>${renderChildren(node.content, options, depth + 1)}</tr>`;

    case 'tableHeader':
      return `<th>${renderChildren(node.content, options, depth + 1)}</th>`;

    case 'tableCell':
      return `<td>${renderChildren(node.content, options, depth + 1)}</td>`;

    default:
      // Strict allowlist: unknown nodes are completely dropped
      return '';
  }
}

/**
 * Renders a TipTap ProseMirror JSON document to safe HTML using a strict
 * node, mark, attribute, and URI scheme allowlist. Zero runtime dependencies.
 */
export function renderRichTextToHtml(
  doc: RichTextDocument | null | undefined,
  options: RichTextRenderOptions = {},
): string {
  if (!doc || typeof doc !== 'object' || doc.type !== 'doc') {
    return '';
  }
  return renderNode(doc, options, 0);
}
