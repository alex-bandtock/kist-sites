import { useEffect, useState } from 'react';
import { listCmsEntries, publishCmsEntry, updateCmsEntry } from '../api';
import type { CollectionBlueprintId, NavItemConfig, PageSection, SiteThemeConfig } from '../types';

export type PreviewLinkTarget =
  | { kind: 'donate_cta'; label: string; href: string }
  | { kind: 'nav_item'; navIndex: number; label: string; href: string }
  | {
      kind: 'block_cta';
      pageSlug: string;
      blockIndex: number;
      blockType: string;
      label: string;
      href: string;
    }
  | {
      kind: 'entry_link';
      collectionId: CollectionBlueprintId;
      entrySlug: string;
      label: string;
      href: string;
    }
  | { kind: 'brand_link'; label: string; href: string }
  | {
      kind: 'generic_link';
      label: string;
      href: string;
      suggestedTab?: 'profile' | 'pages' | 'content' | 'appearance';
      collectionId?: CollectionBlueprintId;
    };

export interface LinkEditorModalProps {
  target: PreviewLinkTarget;
  siteId: string;
  locale: string;
  canManageDesign: boolean;
  themeDraft: SiteThemeConfig;
  onSaveTheme: (nextDraft: SiteThemeConfig) => Promise<void>;
  onContentMutated: () => void;
  onJumpToTarget: (opts: {
    tab: 'profile' | 'pages' | 'content' | 'appearance';
    pageSlug?: string;
    blockIndex?: number;
    collectionId?: CollectionBlueprintId;
    entrySlug?: string;
  }) => void;
  onClose: () => void;
}

const DEFAULT_NAV_TEMPLATES: Array<{ id: string; href: string; label: string }> = [
  { id: 'home', href: '/', label: 'Home' },
  { id: 'services', href: '/services', label: 'Services' },
  { id: 'events', href: '/events', label: 'Events' },
  { id: 'news', href: '/news', label: 'News' },
  { id: 'appeals', href: '/appeals', label: 'Appeals' },
  { id: 'team', href: '/team', label: 'Team' },
  { id: 'policies', href: '/policies', label: 'Policies' },
  { id: 'contact', href: '/contact', label: 'Contact' },
];

const QUICK_ROUTES = [
  { label: 'Home', href: '/' },
  { label: 'Services', href: '/services' },
  { label: 'Events', href: '/events' },
  { label: 'News', href: '/news' },
  { label: 'Appeals', href: '/appeals' },
  { label: 'Team', href: '/team' },
  { label: 'Policies', href: '/policies' },
  { label: 'About', href: '/about' },
  { label: 'Contact', href: '/contact' },
];

function getTargetHeading(target: PreviewLinkTarget): string {
  switch (target.kind) {
    case 'donate_cta':
      return 'Edit Donate CTA Button';
    case 'nav_item':
      return 'Edit Navigation Link';
    case 'block_cta':
      return 'Edit Page Block Button';
    case 'entry_link':
      return 'Edit Content Card Link';
    case 'brand_link':
      return 'Edit Header Brand Link';
    case 'generic_link':
      return 'Edit Link';
  }
}

export function LinkEditorModal({
  target,
  siteId,
  locale,
  canManageDesign,
  themeDraft,
  onSaveTheme,
  onContentMutated,
  onJumpToTarget,
  onClose,
}: LinkEditorModalProps) {
  const [label, setLabel] = useState(target.label || '');
  const [href, setHref] = useState(target.href || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLabel(target.label || '');
    setHref(target.href || '');
    setError(null);
  }, [target]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const isThemeLink =
    target.kind === 'donate_cta' || target.kind === 'nav_item' || target.kind === 'brand_link';
  const canSaveDirectly =
    target.kind === 'block_cta' ||
    target.kind === 'entry_link' ||
    (isThemeLink && canManageDesign);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmedLabel = label.trim();
    const trimmedHref = href.trim();

    if (!trimmedLabel) {
      setError('Enter a label for this link or button.');
      return;
    }

    setSaving(true);
    try {
      if (target.kind === 'donate_cta') {
        await onSaveTheme({
          ...themeDraft,
          showDonateCta: true,
          donateCtaLabel: trimmedLabel,
        });
        onClose();
        return;
      }

      if (target.kind === 'brand_link') {
        await onSaveTheme({
          ...themeDraft,
          headerWordmark: trimmedLabel,
        });
        onClose();
        return;
      }

      if (target.kind === 'nav_item') {
        if (!trimmedHref) {
          setError('Enter a destination URL (for example /services or https://...).');
          setSaving(false);
          return;
        }
        const existingNav: NavItemConfig[] =
          themeDraft.navItems && themeDraft.navItems.length > 0
            ? themeDraft.navItems.map((n) => ({ ...n, labels: { ...n.labels } }))
            : DEFAULT_NAV_TEMPLATES.map((tpl) => ({
                id: tpl.id,
                href: tpl.href,
                labels: { [locale]: tpl.label, 'en-GB': tpl.label },
                visible: true,
              }));
        const idx = Math.min(Math.max(0, target.navIndex), existingNav.length - 1);
        const item = existingNav[idx]!;
        existingNav[idx] = {
          ...item,
          href: trimmedHref,
          labels: {
            ...item.labels,
            [locale]: trimmedLabel,
          },
        };
        await onSaveTheme({
          ...themeDraft,
          navItems: existingNav,
        });
        onClose();
        return;
      }

      if (target.kind === 'block_cta') {
        if (!trimmedHref) {
          setError('Enter a destination URL (for example /appeals or https://...).');
          setSaving(false);
          return;
        }
        const res = await listCmsEntries(siteId, { contentType: 'page', limit: 50 });
        const page = (res.items ?? []).find((p) => p.slug === target.pageSlug);
        if (!page) {
          setError(`Could not find page "${target.pageSlug}" in Kist CMS.`);
          setSaving(false);
          return;
        }
        const rawSections = page.fields?.sections;
        const localizedList = Array.isArray(rawSections)
          ? ([...rawSections] as PageSection[])
          : rawSections && typeof rawSections === 'object'
            ? ([...(((rawSections as Record<string, unknown>)[locale] as PageSection[] | undefined) ?? [])])
            : [];
        const currentBlock = localizedList[target.blockIndex];
        if (!currentBlock || (currentBlock.type !== 'hero' && currentBlock.type !== 'call_to_action')) {
          setError('That page block no longer exists or does not have an editable button.');
          setSaving(false);
          return;
        }
        localizedList[target.blockIndex] = {
          ...currentBlock,
          ctaLabel: trimmedLabel,
          ctaUrl: trimmedHref,
        };
        await updateCmsEntry(siteId, page.id, {
          fields: {
            sections: {
              [locale]: localizedList,
            },
          },
          changeSummary: `Updated button "${trimmedLabel}" from live preview`,
        });
        await publishCmsEntry(siteId, page.id, 'Published button update from live preview');
        onContentMutated();
        onClose();
        return;
      }

      if (target.kind === 'entry_link') {
        const res = await listCmsEntries(siteId, { contentType: target.collectionId, limit: 50 });
        const entry = (res.items ?? []).find((item) => item.slug === target.entrySlug);
        if (!entry) {
          setError('Could not find this content item in Kist CMS.');
          setSaving(false);
          return;
        }
        await updateCmsEntry(siteId, entry.id, {
          slug: trimmedHref ? trimmedHref.split('/').filter(Boolean).pop() || entry.slug : entry.slug,
          fields: {
            title: { [locale]: trimmedLabel },
          },
          changeSummary: `Updated link title "${trimmedLabel}" from live preview`,
        });
        await publishCmsEntry(siteId, entry.id, 'Published title update from live preview');
        onContentMutated();
        onClose();
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save link update');
    } finally {
      setSaving(false);
    }
  }

  function handleOpenFullEditor() {
    if (target.kind === 'block_cta') {
      onJumpToTarget({ tab: 'pages', pageSlug: target.pageSlug, blockIndex: target.blockIndex });
    } else if (target.kind === 'entry_link') {
      onJumpToTarget({ tab: 'content', collectionId: target.collectionId, entrySlug: target.entrySlug });
    } else if (target.kind === 'donate_cta' || target.kind === 'nav_item' || target.kind === 'brand_link') {
      onJumpToTarget({ tab: canManageDesign ? 'appearance' : 'profile' });
    } else {
      onJumpToTarget({
        tab:
          target.suggestedTab === 'appearance' && !canManageDesign
            ? 'profile'
            : (target.suggestedTab ?? 'profile'),
        collectionId: target.collectionId,
      });
    }
    onClose();
  }

  return (
    <div
      className="ks-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ks-modal" role="dialog" aria-modal="true" aria-labelledby="link-editor-title">
        <div className="ks-modal-header">
          <h2 id="link-editor-title">{getTargetHeading(target)}</h2>
          <button type="button" className="ks-btn ks-btn-secondary ks-btn-small" onClick={onClose}>
            Close
          </button>
        </div>

        {error && (
          <div className="ks-alert ks-alert-error" role="alert">
            {error}
          </div>
        )}

        {!canSaveDirectly ? (
          <div className="ks-form-stack">
            <p className="ks-help">
              {isThemeLink
                ? 'Navigation, header wordmark, and Donate button settings are managed by charity administrators under Appearance & Brand.'
                : 'This link is generated automatically from your charity site settings or content collections.'}
            </p>
            <div className="ks-field">
              <span className="ks-label">Current label</span>
              <div className="ks-file-pill">{target.label || '(untitled)'}</div>
            </div>
            <div className="ks-field">
              <span className="ks-label">Destination</span>
              <div className="ks-file-pill">{target.href || '/'}</div>
            </div>
            <div className="ks-inline-actions">
              <button type="button" className="ks-btn ks-btn-primary" onClick={handleOpenFullEditor}>
                Open editor section
              </button>
              <button type="button" className="ks-btn ks-btn-secondary" onClick={onClose}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <form className="ks-form-stack" onSubmit={(e) => void handleSave(e)}>
            <div className="ks-field">
              <label htmlFor="link-editor-label">
                {target.kind === 'brand_link' ? 'Header wordmark' : 'Label'} ({locale})
              </label>
              <input
                id="link-editor-label"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                required
              />
            </div>

            {target.kind !== 'donate_cta' && target.kind !== 'brand_link' && (
              <div className="ks-field">
                <label htmlFor="link-editor-href">Destination URL</label>
                <input
                  id="link-editor-href"
                  type="text"
                  value={href}
                  onChange={(e) => setHref(e.target.value)}
                  placeholder="/services or https://..."
                  required
                />
                {(target.kind === 'nav_item' || target.kind === 'block_cta') && (
                  <div className="ks-inline-actions" aria-label="Quick destination routes">
                    {QUICK_ROUTES.map((route) => (
                      <button
                        key={route.href}
                        type="button"
                        className="ks-btn ks-btn-secondary ks-btn-small"
                        onClick={() => setHref(route.href)}
                      >
                        {route.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {target.kind === 'donate_cta' && (
              <p className="ks-help">
                The Donate destination URL is managed in your <strong>Charity Profile</strong> settings in Kist CMS.
              </p>
            )}

            <div className="ks-inline-actions">
              <button type="submit" className="ks-btn ks-btn-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save & Publish'}
              </button>
              <button type="button" className="ks-btn ks-btn-secondary" onClick={handleOpenFullEditor}>
                Open full editor
              </button>
              <button type="button" className="ks-btn ks-btn-secondary" onClick={onClose}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
