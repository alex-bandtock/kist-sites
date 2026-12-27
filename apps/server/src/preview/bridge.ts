function escapeAttr(val: string): string {
  return val
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

const BRIDGE_CSS = `
html[data-kist-edit-mode="true"] a[href],
html[data-kist-edit-mode="true"] .ks-btn,
html[data-kist-edit-mode="true"] [data-kist-block-index],
html[data-kist-edit-mode="true"] .ks-card,
html[data-kist-edit-mode="true"] .ks-hero,
html[data-kist-edit-mode="true"] .ks-brand,
html[data-kist-edit-mode="true"] .ks-doc-item,
html[data-kist-edit-mode="true"] .ks-footer {
  cursor: pointer;
}

html[data-kist-edit-mode="true"] [data-kist-hover="true"] {
  outline: 2px dashed #1b4d3e !important;
  outline-offset: 2px !important;
  background-color: rgba(27, 77, 62, 0.05) !important;
}

#kist-preview-hover-badge {
  position: fixed;
  z-index: 2147483647;
  pointer-events: none;
  display: none;
  padding: 3px 8px;
  border-radius: 4px;
  background: #143d30;
  color: #ffffff;
  font-family: system-ui, -apple-system, sans-serif;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.22);
  white-space: nowrap;
}

html[data-kist-edit-mode="true"] #kist-preview-hover-badge[data-visible="true"] {
  display: block;
}
`;

function buildBridgeJs(params: {
  siteId: string;
  previewPath: string;
  initialEditMode: boolean;
}): string {
  const configJson = JSON.stringify({
    siteId: params.siteId,
    previewPath: params.previewPath,
    initialEditMode: params.initialEditMode,
  }).replaceAll('<', '\\u003c');

  return `
(() => {
  const cfg = ${configJson};
  const PARENT_ORIGIN = window.location.origin;
  let editMode = Boolean(cfg.initialEditMode);
  document.documentElement.dataset.kistEditMode = editMode ? 'true' : 'false';

  const badge = document.createElement('div');
  badge.id = 'kist-preview-hover-badge';
  badge.setAttribute('aria-hidden', 'true');
  document.body.appendChild(badge);

  let hoveredEl = null;

  function clearHover() {
    if (hoveredEl) {
      hoveredEl.removeAttribute('data-kist-hover');
      hoveredEl = null;
    }
    badge.removeAttribute('data-visible');
  }

  function routeToCollection(pathname) {
    const clean = pathname.replace(/^\\/(gd|cy)(?=\\/|$)/, '') || '/';
    let m = clean.match(/^\\/services(?:\\/([^/?#]+))?$/);
    if (m) return { collectionId: 'support_service', entrySlug: m[1] ? decodeURIComponent(m[1]) : undefined };
    m = clean.match(/^\\/events(?:\\/([^/?#]+))?$/);
    if (m) return { collectionId: 'event', entrySlug: m[1] ? decodeURIComponent(m[1]) : undefined };
    m = clean.match(/^\\/news(?:\\/([^/?#]+))?$/);
    if (m) return { collectionId: 'news_story', entrySlug: m[1] ? decodeURIComponent(m[1]) : undefined };
    m = clean.match(/^\\/appeals(?:\\/([^/?#]+))?$/);
    if (m) return { collectionId: 'fundraising_appeal', entrySlug: m[1] ? decodeURIComponent(m[1]) : undefined };
    if (clean === '/team') return { collectionId: 'team_member' };
    if (clean === '/policies') return { collectionId: 'policy_document' };
    return null;
  }

  function stripPreviewPrefix(href) {
    if (!href) return '';
    try {
      const u = new URL(href, window.location.origin);
      if (u.origin !== window.location.origin) return href;
      const prefix = '/_admin/preview/' + encodeURIComponent(cfg.siteId);
      if (u.pathname.startsWith(prefix + '/')) {
        return u.pathname.slice(prefix.length) + u.search + u.hash;
      }
      if (u.pathname === prefix) {
        return (u.searchParams.get('path') || '/') + u.hash;
      }
      return u.pathname + u.search + u.hash;
    } catch {
      return href;
    }
  }

  function getActivePageSlug() {
    const pageArticle = document.querySelector('[data-kist-page-slug]');
    if (pageArticle) {
      const slug = pageArticle.getAttribute('data-kist-page-slug');
      if (slug) return slug;
    }
    const clean = (cfg.previewPath || '/').replace(/^\\/(gd|cy)(?=\\/|$)/, '') || '/';
    if (clean === '/') return 'home';
    return clean.slice(1).split('/')[0] || '';
  }

  function classifyLink(el) {
    const hrefAttr = el.getAttribute('href') || '';
    const textClone = el.cloneNode(true);
    textClone.querySelectorAll?.('.ks-sr-only').forEach((n) => n.remove());
    const label = (textClone.textContent || '').trim();

    if (el.closest('.ks-nav') && el.classList.contains('ks-btn-accent')) {
      return {
        kind: 'donate_cta',
        label,
        href: hrefAttr,
      };
    }

    const nav = el.closest('.ks-nav');
    if (nav && el.tagName === 'A') {
      const navLinks = Array.from(nav.querySelectorAll('a:not(.ks-btn-accent)'));
      const navIndex = navLinks.indexOf(el);
      if (navIndex >= 0) {
        return {
          kind: 'nav_item',
          navIndex,
          label,
          href: stripPreviewPrefix(hrefAttr),
        };
      }
    }

    const blockEl = el.closest('[data-kist-block-index]');
    if (blockEl) {
      const blockIndex = Number.parseInt(blockEl.getAttribute('data-kist-block-index') || '-1', 10);
      const blockType = blockEl.getAttribute('data-kist-block-type') || '';
      const pageSlug = getActivePageSlug();
      if (blockIndex >= 0 && (blockType === 'hero' || blockType === 'call_to_action')) {
        return {
          kind: 'block_cta',
          pageSlug,
          blockIndex,
          blockType,
          label,
          href: stripPreviewPrefix(hrefAttr),
        };
      }
    }

    const normHref = stripPreviewPrefix(hrefAttr).split('?')[0].split('#')[0];
    const colMatch = routeToCollection(normHref);
    if (colMatch && colMatch.entrySlug) {
      return {
        kind: 'entry_link',
        collectionId: colMatch.collectionId,
        entrySlug: colMatch.entrySlug,
        label,
        href: normHref,
      };
    }

    if (el.closest('.ks-brand')) {
      return {
        kind: 'brand_link',
        label,
        href: '/',
      };
    }

    return {
      kind: 'generic_link',
      label,
      href: stripPreviewPrefix(hrefAttr),
      suggestedTab: colMatch ? 'content' : el.closest('.ks-footer') ? 'appearance' : 'profile',
      collectionId: colMatch ? colMatch.collectionId : undefined,
    };
  }

  function classifyContent(target) {
    const blockEl = target.closest('[data-kist-block-index]');
    if (blockEl) {
      const blockIndex = Number.parseInt(blockEl.getAttribute('data-kist-block-index') || '-1', 10);
      const blockType = blockEl.getAttribute('data-kist-block-type') || '';
      return {
        tab: 'pages',
        label: 'Edit ' + (blockType ? blockType.replaceAll('_', ' ') : 'block'),
        pageSlug: getActivePageSlug(),
        blockIndex: blockIndex >= 0 ? blockIndex : undefined,
      };
    }

    const card = target.closest('.ks-card, .ks-doc-item');
    if (card) {
      const link = card.querySelector('a[href]');
      if (link) {
        const norm = stripPreviewPrefix(link.getAttribute('href') || '').split('?')[0].split('#')[0];
        const col = routeToCollection(norm);
        if (col) {
          return {
            tab: 'content',
            label: 'Edit ' + col.collectionId.replaceAll('_', ' '),
            collectionId: col.collectionId,
            entrySlug: col.entrySlug,
          };
        }
      }
      const pageCol = routeToCollection(cfg.previewPath || '/');
      if (pageCol) {
        return {
          tab: 'content',
          label: 'Edit ' + pageCol.collectionId.replaceAll('_', ' '),
          collectionId: pageCol.collectionId,
          entrySlug: pageCol.entrySlug,
        };
      }
    }

    if (target.closest('.ks-brand, .ks-header, .ks-footer')) {
      return {
        tab: 'appearance',
        label: 'Edit header & footer',
      };
    }

    const currentCol = routeToCollection(cfg.previewPath || '/');
    if (currentCol) {
      return {
        tab: 'content',
        label: 'Edit ' + currentCol.collectionId.replaceAll('_', ' '),
        collectionId: currentCol.collectionId,
        entrySlug: currentCol.entrySlug,
      };
    }

    const hasPage = document.querySelector('[data-kist-page-slug]');
    if (hasPage) {
      return {
        tab: 'pages',
        label: 'Edit page',
        pageSlug: getActivePageSlug(),
      };
    }

    return {
      tab: 'profile',
      label: 'Edit Charity Profile',
    };
  }

  function pickHighlightTarget(raw) {
    if (!(raw instanceof Element)) return null;
    const linkOrBtn = raw.closest('a[href], .ks-btn');
    if (linkOrBtn) {
      const info = classifyLink(linkOrBtn);
      const label =
        info.kind === 'donate_cta'
          ? 'Edit Donate button'
          : info.kind === 'nav_item'
            ? 'Edit nav link'
            : info.kind === 'block_cta'
              ? 'Edit block button'
              : info.kind === 'brand_link'
                ? 'Edit site name / logo'
                : 'Edit link';
      return { el: linkOrBtn, label };
    }
    const editable = raw.closest('[data-kist-block-index], .ks-card, .ks-doc-item, .ks-hero, .ks-header, .ks-footer, main');
    if (editable) {
      const info = classifyContent(editable);
      return { el: editable, label: info.label };
    }
    return null;
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== PARENT_ORIGIN) return;
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'kist-preview:set-edit-mode') {
      editMode = Boolean(data.enabled);
      document.documentElement.dataset.kistEditMode = editMode ? 'true' : 'false';
      if (!editMode) clearHover();
    }
  });

  function normalizeEventTarget(target) {
    if (target instanceof Element) return target;
    if (target && target.parentElement instanceof Element) return target.parentElement;
    return null;
  }

  document.addEventListener('mousemove', (e) => {
    if (!editMode) return;
    const picked = pickHighlightTarget(normalizeEventTarget(e.target));
    if (!picked) {
      clearHover();
      return;
    }
    if (hoveredEl !== picked.el) {
      clearHover();
      hoveredEl = picked.el;
      hoveredEl.setAttribute('data-kist-hover', 'true');
    }
    badge.textContent = picked.label;
    badge.setAttribute('data-visible', 'true');
    const x = Math.min(e.clientX + 12, window.innerWidth - 190);
    const y = Math.min(e.clientY + 14, window.innerHeight - 36);
    badge.style.left = Math.max(8, x) + 'px';
    badge.style.top = Math.max(8, y) + 'px';
  }, { passive: true });

  document.addEventListener('mouseleave', () => clearHover());

  document.addEventListener('auxclick', (e) => {
    if (!editMode) return;
    const raw = normalizeEventTarget(e.target);
    if (!raw) return;
    if (raw.closest('a[href], .ks-btn, img')) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  document.addEventListener('click', (e) => {
    const raw = normalizeEventTarget(e.target);
    if (!raw) return;

    const linkOrBtn = raw.closest('a[href], .ks-btn');

    if (editMode) {
      if (linkOrBtn) {
        e.preventDefault();
        e.stopPropagation();
        window.parent.postMessage(
          { type: 'kist-preview:edit-link', target: classifyLink(linkOrBtn) },
          PARENT_ORIGIN,
        );
        return;
      }

      if (raw.closest('header, main, footer')) {
        e.preventDefault();
        e.stopPropagation();
        window.parent.postMessage(
          { type: 'kist-preview:edit-target', target: classifyContent(raw) },
          PARENT_ORIGIN,
        );
        return;
      }
      return;
    }

    // Browse mode: make all internal links navigate cleanly inside the preview iframe
    const anchor = raw.closest('a[href]');
    if (!anchor) return;
    const rawHref = anchor.getAttribute('href') || '';
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
      return;
    }
    try {
      const resolved = new URL(rawHref, window.location.origin);
      if (resolved.origin !== window.location.origin) {
        e.preventDefault();
        window.open(resolved.toString(), '_blank', 'noopener,noreferrer');
        return;
      }
      e.preventDefault();
      let nextPath = resolved.pathname || '/';
      const prefix = '/_admin/preview/' + encodeURIComponent(cfg.siteId);
      if (nextPath.startsWith(prefix + '/')) {
        nextPath = nextPath.slice(prefix.length) || '/';
      } else if (nextPath === prefix) {
        nextPath = resolved.searchParams.get('path') || '/';
      }
      // Strip trailing slash on locale roots like /gd/ -> /gd
      if (nextPath.length > 1 && nextPath.endsWith('/')) {
        nextPath = nextPath.slice(0, -1);
      }
      window.parent.postMessage(
        { type: 'kist-preview:navigate', path: nextPath },
        PARENT_ORIGIN,
      );
    } catch {
      // Leave unparseable href untouched
    }
  }, true);
})();
`;
}

export function injectPreviewBridge(
  html: string,
  params: {
    siteId: string;
    previewPath: string;
    cspNonce: string;
    initialEditMode: boolean;
  },
): string {
  const safeNonce = escapeAttr(params.cspNonce);
  const snippet = `<style nonce="${safeNonce}">${BRIDGE_CSS}</style><script nonce="${safeNonce}">${buildBridgeJs({
    siteId: params.siteId,
    previewPath: params.previewPath,
    initialEditMode: params.initialEditMode,
  })}</script>`;

  if (html.includes('</body>')) {
    return html.replace('</body>', `${snippet}</body>`);
  }
  return html + snippet;
}
