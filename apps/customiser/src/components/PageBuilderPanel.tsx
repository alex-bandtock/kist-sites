import { useEffect, useState } from 'react';
import {
  bootstrapCmsBlueprints,
  convertHomepageToPage,
  createCmsEntry,
  listCmsEntries,
  publishCmsEntry,
  unpublishCmsEntry,
  updateCmsEntry,
} from '../api';
import type { CmsAssetDto, CmsEntryDto, PageSection, RichTextDocument } from '../types';
import { getAssetAltText, MediaPickerModal } from './MediaPickerModal';
import { RichTextEditor } from './RichTextEditor';

export interface PageBuilderPanelProps {
  siteId: string;
  locale: string;
  defaultLocale: string;
  initialSelectSlug?: string | null;
  focusBlockIndex?: number | null;
  onSelectPreviewPath: (path: string) => void;
  onHomePagePresenceChanged: (exists: boolean) => void;
  onContentMutated: () => void;
}

const BLOCK_LABELS: Record<PageSection['type'], string> = {
  hero: 'Hero Banner',
  rich_text: 'Rich Text',
  blueprint_feed: 'Live Blueprint Feed',
  call_to_action: 'Call to Action',
  impact_stats: 'Impact Stats',
  faq_accordion: 'FAQ Accordion',
  document_list: 'Policy Document List',
  contact_panel: 'Contact Panel',
};

function createDefaultBlock(type: PageSection['type']): PageSection {
  switch (type) {
    case 'hero':
      return { type: 'hero', heading: 'New Hero Heading', intro: '' };
    case 'rich_text':
      return {
        type: 'rich_text',
        heading: '',
        body: { type: 'doc', content: [{ type: 'paragraph' }] },
      };
    case 'blueprint_feed':
      return {
        type: 'blueprint_feed',
        heading: 'Upcoming Events',
        contentType: 'event',
        limit: 3,
      };
    case 'call_to_action':
      return {
        type: 'call_to_action',
        heading: 'Support our work',
        body: '',
        variant: 'donate',
        ctaLabel: 'Donate now',
        ctaUrl: '/appeals',
        showGiftAidBadge: true,
      };
    case 'impact_stats':
      return {
        type: 'impact_stats',
        heading: 'Our Impact',
        items: [{ value: '1,200+', label: 'People supported' }],
      };
    case 'faq_accordion':
      return {
        type: 'faq_accordion',
        heading: 'Frequently Asked Questions',
        items: [{ question: 'Who can access support?', answer: 'Everyone in our community.' }],
      };
    case 'document_list':
      return { type: 'document_list', heading: 'Policies & Reports', limit: 10 };
    case 'contact_panel':
      return { type: 'contact_panel', heading: 'Contact Us', intro: '' };
  }
}

function readLocStr(fields: Record<string, unknown>, key: string, locale: string): string {
  const val = fields[key];
  if (typeof val === 'string') return val;
  if (val && typeof val === 'object') {
    const v = (val as Record<string, unknown>)[locale];
    return typeof v === 'string' ? v : '';
  }
  return '';
}

function readLocSections(fields: Record<string, unknown>, locale: string): PageSection[] {
  const val = fields.sections;
  if (Array.isArray(val)) return val as PageSection[];
  if (val && typeof val === 'object') {
    const v = (val as Record<string, unknown>)[locale];
    if (Array.isArray(v)) return v as PageSection[];
  }
  return [];
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function PageBuilderPanel({
  siteId,
  locale,
  defaultLocale,
  initialSelectSlug,
  focusBlockIndex,
  onSelectPreviewPath,
  onHomePagePresenceChanged,
  onContentMutated,
}: PageBuilderPanelProps) {
  const [pages, setPages] = useState<CmsEntryDto[]>([]);
  const [selected, setSelected] = useState<CmsEntryDto | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [converting, setConverting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [summary, setSummary] = useState('');
  const [showInNav, setShowInNav] = useState(false);
  const [sections, setSections] = useState<PageSection[]>([]);
  const [newBlockType, setNewBlockType] = useState<PageSection['type']>('hero');
  const [mediaTargetIdx, setMediaTargetIdx] = useState<number | null>(null);

  function hydrateEditor(entry: CmsEntryDto | null, loc: string) {
    if (!entry) {
      setTitle('');
      setSlug('');
      setSummary('');
      setShowInNav(false);
      setSections([createDefaultBlock('hero')]);
      return;
    }
    const f = entry.fields ?? {};
    setTitle(readLocStr(f, 'title', loc));
    setSlug(entry.slug || (typeof f.slug === 'string' ? f.slug : ''));
    setSummary(readLocStr(f, 'summary', loc));
    setShowInNav(Boolean(f.showInNav));
    setSections(readLocSections(f, loc));
    const entrySlug = entry.slug || (typeof f.slug === 'string' ? f.slug : '');
    if (entrySlug) {
      onSelectPreviewPath(entrySlug === 'home' ? '/' : `/${entrySlug}`);
    }
  }

  async function loadPages(preferSlug?: string | null) {
    setLoading(true);
    setError(null);
    try {
      let res = await listCmsEntries(siteId, { contentType: 'page', limit: 100 });
      const list = res.items ?? [];
      setPages(list);
      const hasHome = list.some((p) => (p.slug || p.fields?.slug) === 'home');
      onHomePagePresenceChanged(hasHome);
      if (preferSlug) {
        const match = list.find((p) => (p.slug || p.fields?.slug) === preferSlug);
        if (match) {
          setIsNew(false);
          setSelected(match);
          hydrateEditor(match, locale);
        }
      }
    } catch {
      try {
        await bootstrapCmsBlueprints(siteId);
        const retry = await listCmsEntries(siteId, { contentType: 'page', limit: 100 });
        setPages(retry.items ?? []);
        onHomePagePresenceChanged((retry.items ?? []).some((p) => (p.slug || p.fields?.slug) === 'home'));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load pages from Kist CMS.');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPages(initialSelectSlug);
  }, [siteId, initialSelectSlug]);

  useEffect(() => {
    if (selected && !isNew) {
      hydrateEditor(selected, locale);
    }
  }, [locale]);

  useEffect(() => {
    if (focusBlockIndex === null || focusBlockIndex === undefined || loading || !selected) return;
    const el = document.querySelector(`[data-editor-block-index="${focusBlockIndex}"]`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [focusBlockIndex, loading, selected]);

  const hasHomePage = pages.some((p) => (p.slug || p.fields?.slug) === 'home');

  async function handleConvertHomepage() {
    setConverting(true);
    setError(null);
    setStatus(null);
    try {
      const res = await convertHomepageToPage(siteId);
      setStatus('Homepage converted to an editable page at "/".');
      await loadPages('home');
      setSelected(res.entry);
      setIsNew(false);
      hydrateEditor(res.entry, locale);
      onSelectPreviewPath('/');
      onContentMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert homepage');
    } finally {
      setConverting(false);
    }
  }

  function updateSection(idx: number, next: PageSection) {
    setSections((prev) => prev.map((s, i) => (i === idx ? next : s)));
  }

  function moveSection(idx: number, delta: -1 | 1) {
    setSections((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item!);
      return copy;
    });
  }

  function removeSection(idx: number) {
    setSections((prev) => prev.filter((_, i) => i !== idx));
  }

  async function save(publishAfter: boolean) {
    const cleanSlug = (slug.trim() || slugify(title)).toLowerCase();
    if (!title.trim() && locale === defaultLocale) {
      setError('Page title is required.');
      return;
    }
    if (!cleanSlug) {
      setError('URL slug is required.');
      return;
    }

    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      const fields: Record<string, unknown> = {
        title: { [locale]: title.trim() },
        slug: cleanSlug,
        summary: { [locale]: summary.trim() || null },
        sections: { [locale]: sections },
        showInNav,
      };
      let saved: CmsEntryDto;
      if (isNew || !selected) {
        const res = await createCmsEntry(siteId, {
          contentType: 'page',
          slug: cleanSlug,
          fields,
          changeSummary: `Created page "${cleanSlug}" via Kist Sites Page Builder`,
        });
        saved = res.entry;
      } else {
        const res = await updateCmsEntry(siteId, selected.id, {
          contentType: 'page',
          slug: cleanSlug,
          fields,
          changeSummary: `Updated page "${cleanSlug}" (${locale}) via Kist Sites Page Builder`,
        });
        saved = res.entry;
      }
      if (publishAfter) {
        const pub = await publishCmsEntry(siteId, saved.id, 'Published from Kist Sites Page Builder');
        saved = pub.entry;
        setStatus('Page saved and published.');
      } else {
        setStatus('Draft saved (preview updated).');
      }
      setIsNew(false);
      setSelected(saved);
      setSlug(cleanSlug);
      await loadPages(cleanSlug);
      onSelectPreviewPath(cleanSlug === 'home' ? '/' : `/${cleanSlug}`);
      onContentMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save page');
    } finally {
      setSaving(false);
    }
  }

  async function handleUnpublish() {
    if (!selected) return;
    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      const res = await unpublishCmsEntry(siteId, selected.id);
      setSelected(res.entry);
      setStatus('Page unpublished back to draft.');
      await loadPages(selected.slug || undefined);
      onContentMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unpublish page');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="ks-panel-stack">
      <section className="ks-card">
        <div className="ks-section-head">
          <h2>Pages</h2>
          <div className="ks-inline-actions">
            <button
              type="button"
              className="ks-btn ks-btn-primary"
              onClick={() => {
                setIsNew(true);
                setSelected(null);
                hydrateEditor(null, locale);
                setStatus(null);
                setError(null);
              }}
            >
              + New Page
            </button>
          </div>
        </div>

        {loading ? (
          <p className="ks-muted">Loading pages…</p>
        ) : (
          <ul className="ks-entry-list">
            {!hasHomePage && (
              <li className="ks-entry-item">
                <span>
                  <strong>Homepage</strong>{' '}
                  <span className="ks-muted ks-xs">
                    / · Auto-populated default
                  </span>
                </span>
                <button
                  type="button"
                  className="ks-btn ks-btn-secondary ks-btn-small"
                  disabled={converting}
                  onClick={() => void handleConvertHomepage()}
                >
                  {converting ? 'Converting…' : 'Convert to page'}
                </button>
              </li>
            )}
            {pages.length === 0 && hasHomePage && (
              <li className="ks-help">No custom pages yet. Create a new page above.</li>
            )}
            {pages.map((p) => {
              const pSlug = p.slug || String(p.fields?.slug ?? '');
              const pTitle = readLocStr(p.fields ?? {}, 'title', locale) || readLocStr(p.fields ?? {}, 'title', defaultLocale) || pSlug;
              const isActive = !isNew && selected?.id === p.id;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className={`ks-entry-item ${isActive ? 'ks-entry-item-active' : ''}`}
                    onClick={() => {
                      setIsNew(false);
                      setSelected(p);
                      hydrateEditor(p, locale);
                      setStatus(null);
                      setError(null);
                    }}
                  >
                    <span>
                      <strong>{pTitle}</strong>{' '}
                      <code className="ks-xs">{pSlug === 'home' ? '/' : `/${pSlug}`}</code>
                    </span>
                    <span className={`ks-status-pill ks-status-${p.status}`}>{p.status}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {(isNew || selected) && (
        <section className="ks-card">
          <div className="ks-section-head">
            <h2>{isNew ? 'New Page' : `Editing: ${slug === 'home' ? 'Homepage (/)' : `/${slug}`}`} ({locale})</h2>
            {selected && <span className={`ks-status-pill ks-status-${selected.status}`}>{selected.status}</span>}
          </div>

          {error && <div className="ks-alert ks-alert-error" role="alert">{error}</div>}
          {status && <div className="ks-alert ks-alert-ok" role="status">{status}</div>}

          <div className="ks-form-stack">
            <div className="ks-row-grid">
              <div className="ks-field">
                <label className="ks-label" htmlFor="pg-title">Page Title</label>
                <input
                  id="pg-title"
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (isNew && !slug) setSlug(slugify(e.target.value));
                  }}
                />
              </div>
              <div className="ks-field">
                <label className="ks-label" htmlFor="pg-slug">URL Slug</label>
                <input
                  id="pg-slug"
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="volunteer (or home for /)"
                />
              </div>
            </div>

            <div className="ks-field">
              <label className="ks-label" htmlFor="pg-summary">Meta Summary ({locale})</label>
              <textarea id="pg-summary" rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} />
            </div>

            <label className="ks-checkbox">
              <input type="checkbox" checked={showInNav} onChange={(e) => setShowInNav(e.target.checked)} />
              <span>Show in site navigation</span>
            </label>

            <hr className="ks-divider" />

            <div className="ks-section-head">
              <h3>Page Sections ({sections.length})</h3>
              <div className="ks-inline-actions">
                <select
                  aria-label="Choose section block type"
                  value={newBlockType}
                  onChange={(e) => setNewBlockType(e.target.value as PageSection['type'])}
                >
                  {(Object.keys(BLOCK_LABELS) as PageSection['type'][]).map((t) => (
                    <option key={t} value={t}>{BLOCK_LABELS[t]}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="ks-btn-secondary"
                  onClick={() => setSections((prev) => [...prev, createDefaultBlock(newBlockType)])}
                >
                  + Add block
                </button>
              </div>
            </div>

            {sections.map((section, idx) => (
              <div
                key={idx}
                data-editor-block-index={idx}
                className={`ks-block-card ${focusBlockIndex === idx ? 'ks-block-card-focused' : ''}`}
              >
                <div className="ks-section-head">
                  <strong>{BLOCK_LABELS[section.type]}</strong>
                  <div className="ks-inline-actions">
                    <button type="button" className="ks-btn-secondary" disabled={idx === 0} onClick={() => moveSection(idx, -1)} aria-label="Move block up">
                      ↑
                    </button>
                    <button type="button" className="ks-btn-secondary" disabled={idx === sections.length - 1} onClick={() => moveSection(idx, 1)} aria-label="Move block down">
                      ↓
                    </button>
                    <button type="button" className="ks-btn-danger" onClick={() => removeSection(idx)}>
                      Remove
                    </button>
                  </div>
                </div>

                {section.type === 'hero' && (
                  <div className="ks-form-stack">
                    <input type="text" aria-label="Hero heading" placeholder="Heading" value={section.heading} onChange={(e) => updateSection(idx, { ...section, heading: e.target.value })} />
                    <textarea rows={2} aria-label="Hero intro" placeholder="Short intro" value={section.intro ?? ''} onChange={(e) => updateSection(idx, { ...section, intro: e.target.value })} />
                    <div className="ks-row-grid">
                      <input type="text" aria-label="Hero CTA label" placeholder="Button label (optional)" value={section.ctaLabel ?? ''} onChange={(e) => updateSection(idx, { ...section, ctaLabel: e.target.value || undefined })} />
                      <input type="text" aria-label="Hero CTA URL" placeholder="/services or https://..." value={section.ctaUrl ?? ''} onChange={(e) => updateSection(idx, { ...section, ctaUrl: e.target.value || undefined })} />
                    </div>
                    <div className="ks-inline-actions">
                      <button type="button" className="ks-btn-secondary" onClick={() => setMediaTargetIdx(idx)}>
                        {section.imageAssetId ? 'Change hero image' : 'Add hero image'}
                      </button>
                      {section.imageAssetId && (
                        <>
                          <input
                            type="text"
                            aria-label="Hero image alt text"
                            placeholder="Required alt text"
                            value={section.imageAlt ?? ''}
                            onChange={(e) => updateSection(idx, { ...section, imageAlt: e.target.value })}
                          />
                          <button type="button" className="ks-btn-secondary" onClick={() => updateSection(idx, { ...section, imageAssetId: undefined, imageAlt: undefined })}>
                            Clear
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {section.type === 'rich_text' && (
                  <div className="ks-form-stack">
                    <input type="text" aria-label="Section heading" placeholder="Optional heading (H2)" value={section.heading ?? ''} onChange={(e) => updateSection(idx, { ...section, heading: e.target.value || undefined })} />
                    <RichTextEditor
                      label="Body text"
                      value={section.body}
                      onChange={(body: RichTextDocument) => updateSection(idx, { ...section, body })}
                    />
                  </div>
                )}

                {section.type === 'blueprint_feed' && (
                  <div className="ks-row-grid">
                    <input type="text" aria-label="Feed heading" placeholder="Section heading" value={section.heading} onChange={(e) => updateSection(idx, { ...section, heading: e.target.value })} />
                    <select aria-label="Feed content type" value={section.contentType} onChange={(e) => updateSection(idx, { ...section, contentType: e.target.value as 'event' | 'news_story' | 'support_service' | 'fundraising_appeal' })}>
                      <option value="event">Events</option>
                      <option value="news_story">News</option>
                      <option value="support_service">Services</option>
                      <option value="fundraising_appeal">Appeals</option>
                    </select>
                    <input type="number" min={1} max={12} aria-label="Feed item limit" value={section.limit} onChange={(e) => updateSection(idx, { ...section, limit: Math.min(12, Math.max(1, Number(e.target.value) || 3)) })} />
                  </div>
                )}

                {section.type === 'call_to_action' && (
                  <div className="ks-form-stack">
                    <input type="text" aria-label="CTA heading" placeholder="Heading" value={section.heading} onChange={(e) => updateSection(idx, { ...section, heading: e.target.value })} />
                    <textarea rows={2} aria-label="CTA body" placeholder="Supporting copy" value={section.body ?? ''} onChange={(e) => updateSection(idx, { ...section, body: e.target.value })} />
                    <div className="ks-row-grid">
                      <input type="text" aria-label="CTA button label" placeholder="Button label" value={section.ctaLabel} onChange={(e) => updateSection(idx, { ...section, ctaLabel: e.target.value })} />
                      <input type="text" aria-label="CTA URL" placeholder="/appeals or https://..." value={section.ctaUrl} onChange={(e) => updateSection(idx, { ...section, ctaUrl: e.target.value })} />
                      <select aria-label="CTA variant" value={section.variant} onChange={(e) => updateSection(idx, { ...section, variant: e.target.value as 'donate' | 'volunteer' | 'get_help' | 'general' })}>
                        <option value="donate">Donate</option>
                        <option value="volunteer">Volunteer</option>
                        <option value="get_help">Get Help</option>
                        <option value="general">General</option>
                      </select>
                    </div>
                  </div>
                )}

                {section.type === 'impact_stats' && (
                  <div className="ks-form-stack">
                    <input type="text" aria-label="Stats heading" placeholder="Heading" value={section.heading} onChange={(e) => updateSection(idx, { ...section, heading: e.target.value })} />
                    {section.items.map((stat, si) => (
                      <div key={si} className="ks-row-grid">
                        <input type="text" aria-label="Stat value" placeholder="e.g. 1,200+" value={stat.value} onChange={(e) => {
                          const items = section.items.map((x, j) => (j === si ? { ...x, value: e.target.value } : x));
                          updateSection(idx, { ...section, items });
                        }} />
                        <input type="text" aria-label="Stat label" placeholder="e.g. Parcels delivered" value={stat.label} onChange={(e) => {
                          const items = section.items.map((x, j) => (j === si ? { ...x, label: e.target.value } : x));
                          updateSection(idx, { ...section, items });
                        }} />
                        <button type="button" className="ks-btn-secondary" disabled={section.items.length <= 1} onClick={() => updateSection(idx, { ...section, items: section.items.filter((_, j) => j !== si) })}>
                          Remove
                        </button>
                      </div>
                    ))}
                    {section.items.length < 6 && (
                      <button type="button" className="ks-btn-secondary" onClick={() => updateSection(idx, { ...section, items: [...section.items, { value: '', label: '' }] })}>
                        + Add stat
                      </button>
                    )}
                  </div>
                )}

                {section.type === 'faq_accordion' && (
                  <div className="ks-form-stack">
                    <input type="text" aria-label="FAQ heading" placeholder="Heading" value={section.heading} onChange={(e) => updateSection(idx, { ...section, heading: e.target.value })} />
                    {section.items.map((faq, fi) => (
                      <div key={fi} className="ks-form-stack">
                        <input type="text" aria-label="FAQ question" placeholder="Question" value={faq.question} onChange={(e) => {
                          const items = section.items.map((x, j) => (j === fi ? { ...x, question: e.target.value } : x));
                          updateSection(idx, { ...section, items });
                        }} />
                        <textarea rows={2} aria-label="FAQ answer" placeholder="Answer" value={faq.answer} onChange={(e) => {
                          const items = section.items.map((x, j) => (j === fi ? { ...x, answer: e.target.value } : x));
                          updateSection(idx, { ...section, items });
                        }} />
                        <button type="button" className="ks-btn-secondary" disabled={section.items.length <= 1} onClick={() => updateSection(idx, { ...section, items: section.items.filter((_, j) => j !== fi) })}>
                          Remove question
                        </button>
                      </div>
                    ))}
                    <button type="button" className="ks-btn-secondary" onClick={() => updateSection(idx, { ...section, items: [...section.items, { question: '', answer: '' }] })}>
                      + Add question
                    </button>
                  </div>
                )}

                {section.type === 'document_list' && (
                  <div className="ks-row-grid">
                    <input type="text" aria-label="Documents heading" placeholder="Heading" value={section.heading} onChange={(e) => updateSection(idx, { ...section, heading: e.target.value })} />
                    <input type="number" min={1} max={50} aria-label="Document limit" value={section.limit ?? 10} onChange={(e) => updateSection(idx, { ...section, limit: Math.min(50, Math.max(1, Number(e.target.value) || 10)) })} />
                  </div>
                )}

                {section.type === 'contact_panel' && (
                  <div className="ks-form-stack">
                    <input type="text" aria-label="Contact heading" placeholder="Heading (optional)" value={section.heading ?? ''} onChange={(e) => updateSection(idx, { ...section, heading: e.target.value || undefined })} />
                    <textarea rows={2} aria-label="Contact intro" placeholder="Intro (auto-uses Charity Profile contact details)" value={section.intro ?? ''} onChange={(e) => updateSection(idx, { ...section, intro: e.target.value || undefined })} />
                  </div>
                )}
              </div>
            ))}

            <div className="ks-inline-actions">
              <button type="button" className="ks-btn-secondary" disabled={saving} onClick={() => void save(false)}>
                {saving ? 'Saving…' : 'Save Draft'}
              </button>
              <button type="button" className="ks-btn-primary" disabled={saving} onClick={() => void save(true)}>
                {saving ? 'Publishing…' : 'Save & Publish'}
              </button>
              {selected?.status === 'published' && (
                <button type="button" className="ks-btn-secondary" disabled={saving} onClick={() => void handleUnpublish()}>
                  Unpublish
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      <MediaPickerModal
        siteId={siteId}
        locale={locale}
        open={mediaTargetIdx !== null}
        acceptMimePrefix="image/"
        onClose={() => setMediaTargetIdx(null)}
        onSelect={(asset: CmsAssetDto) => {
          if (mediaTargetIdx === null) return;
          const target = sections[mediaTargetIdx];
          if (target?.type === 'hero') {
            updateSection(mediaTargetIdx, {
              ...target,
              imageAssetId: asset.id,
              imageAlt: getAssetAltText(asset, locale) || asset.title || asset.filename,
            });
          }
          setMediaTargetIdx(null);
        }}
      />
    </div>
  );
}
