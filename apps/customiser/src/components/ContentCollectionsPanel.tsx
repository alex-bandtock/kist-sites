import { useEffect, useState } from 'react';
import {
  archiveCmsEntry,
  createCmsEntry,
  listCmsEntries,
  listCmsRevisions,
  publishCmsEntry,
  rollbackCmsRevision,
  unpublishCmsEntry,
  updateCmsEntry,
} from '../api';
import type {
  CmsAssetDto,
  CmsEntryDto,
  CmsRevisionDto,
  CollectionBlueprintId,
  RichTextDocument,
} from '../types';
import { MediaPickerModal } from './MediaPickerModal';
import { RichTextEditor } from './RichTextEditor';

export interface ContentCollectionsPanelProps {
  siteId: string;
  locale: string;
  defaultLocale: string;
  initialCollectionId?: CollectionBlueprintId | null;
  initialEntrySlug?: string | null;
  onSelectPreviewPath: (path: string) => void;
  onContentMutated: () => void;
}

interface FieldSpec {
  id: string;
  label: string;
  kind: 'text' | 'textarea' | 'rich_text' | 'number' | 'boolean' | 'date' | 'datetime' | 'url' | 'email' | 'asset' | 'pdf';
  localized?: boolean;
  placeholder?: string;
  required?: boolean;
}

interface CollectionDef {
  id: CollectionBlueprintId;
  label: string;
  routeBase: string;
  titleField: string;
  fields: FieldSpec[];
}

const COLLECTIONS: CollectionDef[] = [
  {
    id: 'support_service',
    label: 'Services',
    routeBase: '/services',
    titleField: 'title',
    fields: [
      { id: 'title', label: 'Service Name', kind: 'text', localized: true, required: true },
      { id: 'summary', label: 'Short Summary', kind: 'textarea', localized: true },
      { id: 'details', label: 'Full Details', kind: 'rich_text', localized: true },
      { id: 'image', label: 'Service Image', kind: 'asset' },
      { id: 'serviceType', label: 'Service Type', kind: 'text', placeholder: 'e.g. advice, food, housing' },
      { id: 'openingHours', label: 'Opening Hours', kind: 'text', localized: true },
      { id: 'location', label: 'Location', kind: 'text' },
      { id: 'eligibility', label: 'Eligibility', kind: 'text', localized: true },
      { id: 'referralRequired', label: 'Referral Required', kind: 'boolean' },
      { id: 'contactPhone', label: 'Telephone', kind: 'text' },
      { id: 'contactEmail', label: 'Email', kind: 'email' },
    ],
  },
  {
    id: 'event',
    label: 'Events',
    routeBase: '/events',
    titleField: 'title',
    fields: [
      { id: 'title', label: 'Event Title', kind: 'text', localized: true, required: true },
      { id: 'summary', label: 'Summary', kind: 'textarea', localized: true },
      { id: 'body', label: 'Event Details', kind: 'rich_text', localized: true },
      { id: 'heroImage', label: 'Event Image', kind: 'asset' },
      { id: 'startDate', label: 'Start Date & Time', kind: 'datetime' },
      { id: 'endDate', label: 'End Date & Time', kind: 'datetime' },
      { id: 'venueName', label: 'Venue Name', kind: 'text' },
      { id: 'address', label: 'Venue Address', kind: 'textarea' },
      { id: 'isOnline', label: 'Online Event', kind: 'boolean' },
      { id: 'isFree', label: 'Free Entry', kind: 'boolean' },
      { id: 'accessibilityNotes', label: 'Accessibility Notes', kind: 'textarea', localized: true },
      { id: 'bookingUrl', label: 'Booking URL', kind: 'url' },
    ],
  },
  {
    id: 'news_story',
    label: 'News',
    routeBase: '/news',
    titleField: 'title',
    fields: [
      { id: 'title', label: 'Headline', kind: 'text', localized: true, required: true },
      { id: 'excerpt', label: 'Excerpt', kind: 'textarea', localized: true },
      { id: 'body', label: 'Story Body', kind: 'rich_text', localized: true },
      { id: 'featuredImage', label: 'Featured Image', kind: 'asset' },
      { id: 'publishDate', label: 'Publish Date', kind: 'date' },
      { id: 'category', label: 'Category', kind: 'text' },
      { id: 'featured', label: 'Featured Story', kind: 'boolean' },
    ],
  },
  {
    id: 'fundraising_appeal',
    label: 'Appeals',
    routeBase: '/appeals',
    titleField: 'title',
    fields: [
      { id: 'title', label: 'Appeal Title', kind: 'text', localized: true, required: true },
      { id: 'summary', label: 'Summary', kind: 'textarea', localized: true },
      { id: 'story', label: 'Appeal Story', kind: 'rich_text', localized: true },
      { id: 'heroImage', label: 'Hero Image', kind: 'asset' },
      { id: 'targetAmountGbp', label: 'Target Amount (£)', kind: 'number' },
      { id: 'raisedAmountGbp', label: 'Raised Amount (£)', kind: 'number' },
      { id: 'giftAidEligible', label: 'Gift Aid Eligible', kind: 'boolean' },
      { id: 'isUrgent', label: 'Urgent Appeal', kind: 'boolean' },
      { id: 'closingDate', label: 'Closing Date', kind: 'date' },
      { id: 'donateUrl', label: 'Donate URL', kind: 'url' },
    ],
  },
  {
    id: 'team_member',
    label: 'Team',
    routeBase: '/team',
    titleField: 'fullName',
    fields: [
      { id: 'fullName', label: 'Full Name', kind: 'text', required: true },
      { id: 'roleTitle', label: 'Role Title', kind: 'text', localized: true },
      { id: 'group', label: 'Group', kind: 'text', placeholder: 'trustee, staff, or volunteer' },
      { id: 'photo', label: 'Portrait Photo', kind: 'asset' },
      { id: 'bio', label: 'Biography', kind: 'rich_text', localized: true },
      { id: 'email', label: 'Email', kind: 'email' },
      { id: 'displayOrder', label: 'Display Order', kind: 'number' },
    ],
  },
  {
    id: 'policy_document',
    label: 'Policies',
    routeBase: '/policies',
    titleField: 'title',
    fields: [
      { id: 'title', label: 'Document Title', kind: 'text', localized: true, required: true },
      { id: 'documentType', label: 'Document Type', kind: 'text', placeholder: 'safeguarding, annual_report, privacy' },
      { id: 'summary', label: 'Summary', kind: 'textarea', localized: true },
      { id: 'documentFile', label: 'PDF Document', kind: 'pdf' },
      { id: 'effectiveDate', label: 'Effective Date', kind: 'date' },
      { id: 'reviewDate', label: 'Next Review Date', kind: 'date' },
      { id: 'financialYear', label: 'Financial Year', kind: 'text', placeholder: '2025–2026' },
    ],
  },
];

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function readFieldValue(fields: Record<string, unknown>, spec: FieldSpec, locale: string): unknown {
  const raw = fields[spec.id];
  if (spec.localized && raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (spec.kind === 'rich_text' && (raw as RichTextDocument).type === 'doc') {
      return raw;
    }
    return (raw as Record<string, unknown>)[locale];
  }
  return raw;
}

export function ContentCollectionsPanel({
  siteId,
  locale,
  defaultLocale,
  initialCollectionId,
  initialEntrySlug,
  onSelectPreviewPath,
  onContentMutated,
}: ContentCollectionsPanelProps) {
  const [activeCollectionId, setActiveCollectionId] = useState<CollectionBlueprintId>(
    initialCollectionId ?? 'event',
  );
  const [entries, setEntries] = useState<CmsEntryDto[]>([]);
  const [selected, setSelected] = useState<CmsEntryDto | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [slug, setSlug] = useState('');
  const [draftValues, setDraftValues] = useState<Record<string, unknown>>({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const [revisions, setRevisions] = useState<CmsRevisionDto[]>([]);
  const [showRevisions, setShowRevisions] = useState(false);
  const [mediaTarget, setMediaTarget] = useState<FieldSpec | null>(null);

  const collection = COLLECTIONS.find((c) => c.id === activeCollectionId)!;

  useEffect(() => {
    if (initialCollectionId && initialCollectionId !== activeCollectionId) {
      setActiveCollectionId(initialCollectionId);
    }
  }, [initialCollectionId]);

  async function loadEntries(autoSelectSlug?: string | null) {
    setLoading(true);
    setError(null);
    try {
      const res = await listCmsEntries(siteId, {
        contentType: activeCollectionId,
        q: search.trim() || undefined,
        limit: 50,
      });
      const list = res.items ?? [];
      setEntries(list);
      if (autoSelectSlug) {
        const match = list.find((item) => (item.slug || item.fields?.slug) === autoSelectSlug);
        if (match) {
          setSelected(match);
          setIsNew(false);
          hydrate(match, locale);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to load ${collection.label}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setSelected(null);
    setIsNew(false);
    setShowRevisions(false);
    setRevisions([]);
    setStatus(null);
    setError(null);
    onSelectPreviewPath(
      initialEntrySlug && initialCollectionId === activeCollectionId
        ? `${collection.routeBase}/${encodeURIComponent(initialEntrySlug)}`
        : collection.routeBase,
    );
    void loadEntries(initialCollectionId === activeCollectionId ? initialEntrySlug : null);
  }, [siteId, activeCollectionId, initialEntrySlug]);

  useEffect(() => {
    if (selected && !isNew) {
      hydrate(selected, locale);
    }
  }, [locale]);

  function hydrate(entry: CmsEntryDto | null, loc: string) {
    const f = entry?.fields ?? {};
    const next: Record<string, unknown> = {};
    for (const spec of collection.fields) {
      next[spec.id] = readFieldValue(f, spec, loc);
    }
    setDraftValues(next);
    setSlug(entry?.slug || (typeof f.slug === 'string' ? f.slug : ''));
  }

  function buildPayloadFields(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const spec of collection.fields) {
      const val = draftValues[spec.id];
      if (spec.localized) {
        if (val === undefined) continue;
        if (spec.kind === 'rich_text') {
          if (val) out[spec.id] = { [locale]: val };
        } else {
          const str = typeof val === 'string' ? val.trim() : '';
          out[spec.id] = { [locale]: str || null };
        }
      } else if (spec.kind === 'boolean') {
        out[spec.id] = Boolean(val);
      } else if (spec.kind === 'number') {
        out[spec.id] = val === '' || val === undefined || val === null ? null : Number(val);
      } else if (spec.kind === 'asset' || spec.kind === 'pdf') {
        out[spec.id] = val ?? null;
      } else {
        const str = typeof val === 'string' ? val.trim() : '';
        out[spec.id] = str || null;
      }
    }
    const cleanSlug = (slug.trim() || slugify(String(draftValues[collection.titleField] ?? ''))).toLowerCase();
    if (cleanSlug) out.slug = cleanSlug;
    return out;
  }

  async function save(publishAfter: boolean) {
    const titleVal = String(draftValues[collection.titleField] ?? '').trim();
    if (!titleVal && locale === defaultLocale) {
      setError(`${collection.fields[0]!.label} is required.`);
      return;
    }
    const cleanSlug = (slug.trim() || slugify(titleVal)).toLowerCase();
    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      const fields = buildPayloadFields();
      let saved: CmsEntryDto;
      if (isNew || !selected) {
        const res = await createCmsEntry(siteId, {
          contentType: activeCollectionId,
          slug: cleanSlug || undefined,
          fields,
          changeSummary: `Created ${collection.label} item via Kist Sites Editor`,
        });
        saved = res.entry;
      } else {
        const res = await updateCmsEntry(siteId, selected.id, {
          contentType: activeCollectionId,
          slug: cleanSlug || undefined,
          fields,
          changeSummary: `Updated ${collection.label} item (${locale}) via Kist Sites Editor`,
        });
        saved = res.entry;
      }
      if (publishAfter) {
        const pub = await publishCmsEntry(siteId, saved.id, 'Published from Kist Sites Editor');
        saved = pub.entry;
        setStatus('Saved and published live.');
      } else {
        setStatus('Draft saved (preview updated).');
      }
      setIsNew(false);
      setSelected(saved);
      setSlug(saved.slug || cleanSlug);
      await loadEntries();
      onContentMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save entry');
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusAction(action: 'unpublish' | 'archive') {
    if (!selected) return;
    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      const res =
        action === 'unpublish'
          ? await unpublishCmsEntry(siteId, selected.id)
          : await archiveCmsEntry(siteId, selected.id);
      setSelected(res.entry);
      setStatus(action === 'unpublish' ? 'Unpublished back to draft.' : 'Entry archived.');
      await loadEntries();
      onContentMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${action}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleOpenRevisions() {
    if (!selected) return;
    setShowRevisions((v) => !v);
    try {
      const res = await listCmsRevisions(siteId, selected.id);
      setRevisions(res.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load revisions');
    }
  }

  async function handleRollback(version: number) {
    if (!selected) return;
    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      const res = await rollbackCmsRevision(siteId, selected.id, version, false);
      setSelected(res.entry);
      hydrate(res.entry, locale);
      setStatus(`Rolled back to version ${version} as draft.`);
      await loadEntries();
      onContentMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rollback failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="ks-panel-stack">
      <div className="ks-subtabs" role="tablist" aria-label="Charity content types">
        {COLLECTIONS.map((col) => (
          <button
            key={col.id}
            type="button"
            role="tab"
            aria-selected={col.id === activeCollectionId}
            className={`ks-subtab ${col.id === activeCollectionId ? 'ks-subtab-active' : ''}`}
            onClick={() => setActiveCollectionId(col.id)}
          >
            {col.label}
          </button>
        ))}
      </div>

      <section className="ks-card">
        <div className="ks-section-head">
          <h2>{collection.label}</h2>
          <div className="ks-inline-actions">
            <input
              type="search"
              aria-label={`Search ${collection.label}`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${collection.label.toLowerCase()}…`}
            />
            <button type="button" className="ks-btn-secondary" onClick={() => void loadEntries()}>
              Search
            </button>
            <button
              type="button"
              className="ks-btn-primary"
              onClick={() => {
                setIsNew(true);
                setSelected(null);
                setShowRevisions(false);
                hydrate(null, locale);
                setStatus(null);
                setError(null);
              }}
            >
              + New
            </button>
          </div>
        </div>

        {loading ? (
          <p className="ks-muted">Loading {collection.label.toLowerCase()}…</p>
        ) : entries.length === 0 ? (
          <p className="ks-muted">No {collection.label.toLowerCase()} found yet.</p>
        ) : (
          <ul className="ks-entry-list">
            {entries.map((item) => {
              const titleSpec = collection.fields[0]!;
              const displayTitle =
                String(
                  readFieldValue(item.fields ?? {}, titleSpec, locale) ??
                    readFieldValue(item.fields ?? {}, titleSpec, defaultLocale) ??
                    item.slug ??
                    item.id,
                );
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`ks-entry-item ${!isNew && selected?.id === item.id ? 'ks-entry-item-active' : ''}`}
                    onClick={() => {
                      setIsNew(false);
                      setSelected(item);
                      setShowRevisions(false);
                      hydrate(item, locale);
                      setStatus(null);
                      setError(null);
                    }}
                  >
                    <strong>{displayTitle}</strong>
                    <span className={`ks-status-pill ks-status-${item.status}`}>{item.status}</span>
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
            <h2>{isNew ? `New ${collection.label}` : `Edit ${collection.label}`} ({locale})</h2>
            <div className="ks-inline-actions">
              {selected && <span className={`ks-status-pill ks-status-${selected.status}`}>{selected.status}</span>}
              {selected && (
                <button type="button" className="ks-btn-secondary" onClick={() => void handleOpenRevisions()}>
                  History
                </button>
              )}
            </div>
          </div>

          {error && <div className="ks-alert ks-alert-error" role="alert">{error}</div>}
          {status && <div className="ks-alert ks-alert-ok" role="status">{status}</div>}

          {showRevisions && (
            <div className="ks-revisions-box">
              <h3>Revision History</h3>
              {revisions.length === 0 ? (
                <p className="ks-muted">No revisions recorded yet.</p>
              ) : (
                <ul className="ks-entry-list">
                  {revisions.map((rev) => (
                    <li key={rev.id} className="ks-revision-row">
                      <span>
                        <strong>v{rev.version}</strong> — {rev.changeSummary || rev.action || 'Update'}
                      </span>
                      <button
                        type="button"
                        className="ks-btn-secondary"
                        disabled={saving}
                        onClick={() => void handleRollback(rev.version)}
                      >
                        Restore v{rev.version}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="ks-form-stack">
            <div className="ks-field">
              <label className="ks-label" htmlFor="col-slug">URL Slug</label>
              <input
                id="col-slug"
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="auto-generated from title"
              />
            </div>

            {collection.fields.map((spec) => {
              const val = draftValues[spec.id];
              const fieldId = `col-${spec.id}`;
              if (spec.kind === 'rich_text') {
                return (
                  <RichTextEditor
                    key={spec.id}
                    id={fieldId}
                    label={`${spec.label}${spec.localized ? ` (${locale})` : ''}`}
                    value={(val as RichTextDocument) ?? null}
                    onChange={(doc) => setDraftValues((prev) => ({ ...prev, [spec.id]: doc }))}
                  />
                );
              }
              if (spec.kind === 'boolean') {
                return (
                  <label key={spec.id} className="ks-checkbox">
                    <input
                      type="checkbox"
                      checked={Boolean(val)}
                      onChange={(e) => setDraftValues((prev) => ({ ...prev, [spec.id]: e.target.checked }))}
                    />
                    <span>{spec.label}</span>
                  </label>
                );
              }
              if (spec.kind === 'asset' || spec.kind === 'pdf') {
                const assetId =
                  val && typeof val === 'object' && (val as { _type?: string })._type === 'asset'
                    ? (val as { id: string }).id
                    : null;
                return (
                  <div key={spec.id} className="ks-field">
                    <span className="ks-label">{spec.label}</span>
                    <div className="ks-inline-actions">
                      <button type="button" className="ks-btn-secondary" onClick={() => setMediaTarget(spec)}>
                        {assetId ? 'Change file' : spec.kind === 'pdf' ? 'Choose PDF' : 'Choose image'}
                      </button>
                      {assetId && (
                        <>
                          <span className="ks-muted ks-xs">{assetId}</span>
                          <button type="button" className="ks-btn-secondary" onClick={() => setDraftValues((prev) => ({ ...prev, [spec.id]: null }))}>
                            Remove
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              }
              if (spec.kind === 'textarea') {
                return (
                  <div key={spec.id} className="ks-field">
                    <label className="ks-label" htmlFor={fieldId}>
                      {spec.label}{spec.localized ? ` (${locale})` : ''}
                    </label>
                    <textarea
                      id={fieldId}
                      rows={3}
                      value={typeof val === 'string' ? val : ''}
                      onChange={(e) => setDraftValues((prev) => ({ ...prev, [spec.id]: e.target.value }))}
                    />
                  </div>
                );
              }
              const inputType =
                spec.kind === 'datetime'
                  ? 'datetime-local'
                  : spec.kind === 'date'
                    ? 'date'
                    : spec.kind === 'number'
                      ? 'number'
                      : spec.kind === 'url'
                        ? 'url'
                        : spec.kind === 'email'
                          ? 'email'
                          : 'text';
              let strVal = val === undefined || val === null ? '' : String(val);
              if (spec.kind === 'date' && strVal.includes('T')) strVal = strVal.slice(0, 10);
              if (spec.kind === 'datetime' && strVal.length >= 16) strVal = strVal.slice(0, 16);
              return (
                <div key={spec.id} className="ks-field">
                  <label className="ks-label" htmlFor={fieldId}>
                    {spec.label}{spec.localized ? ` (${locale})` : ''}
                  </label>
                  <input
                    id={fieldId}
                    type={inputType}
                    value={strVal}
                    placeholder={spec.placeholder}
                    onChange={(e) => {
                      let nextVal = e.target.value;
                      if (spec.kind === 'datetime' && nextVal && !nextVal.endsWith('Z')) {
                        nextVal = `${nextVal}:00Z`;
                      }
                      setDraftValues((prev) => ({ ...prev, [spec.id]: nextVal }));
                    }}
                  />
                </div>
              );
            })}

            <div className="ks-inline-actions">
              <button type="button" className="ks-btn-secondary" disabled={saving} onClick={() => void save(false)}>
                {saving ? 'Saving…' : 'Save Draft'}
              </button>
              <button type="button" className="ks-btn-primary" disabled={saving} onClick={() => void save(true)}>
                {saving ? 'Publishing…' : 'Save & Publish'}
              </button>
              {selected?.status === 'published' && (
                <button type="button" className="ks-btn-secondary" disabled={saving} onClick={() => void handleStatusAction('unpublish')}>
                  Unpublish
                </button>
              )}
              {selected && selected.status !== 'archived' && (
                <button type="button" className="ks-btn-danger" disabled={saving} onClick={() => void handleStatusAction('archive')}>
                  Archive
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      <MediaPickerModal
        siteId={siteId}
        locale={locale}
        open={mediaTarget !== null}
        acceptMimePrefix={mediaTarget?.kind === 'pdf' ? 'application/pdf' : 'image/'}
        onClose={() => setMediaTarget(null)}
        onSelect={(asset: CmsAssetDto) => {
          if (mediaTarget) {
            setDraftValues((prev) => ({
              ...prev,
              [mediaTarget.id]: { _type: 'asset', id: asset.id },
            }));
          }
          setMediaTarget(null);
        }}
      />
    </div>
  );
}
