import { raw } from 'hono/html';
import type { KistAsset, KistEntry } from '@kist-cms/sdk';
import {
  buildProxiedMediaUrl,
  type EventFields,
  type FundraisingAppealFields,
  type NewsStoryFields,
  type OrgProfileFields,
  type PageFields,
  type PolicyDocumentFields,
  type SupportServiceFields,
} from '../kist/blueprinted.js';
import { localizedPath } from '../kist/urls.js';
import { renderNormalizedRichText } from './headings.js';
import {
  isSafeBlockUrl,
  parsePageSections,
  SAFE_ASSET_ID_RE,
  type PageSection,
} from './schema.js';

export interface PageBlocksData {
  org: OrgProfileFields | null;
  locale: string;
  defaultLocale: string;
  services?: KistEntry<SupportServiceFields>[];
  events?: KistEntry<EventFields>[];
  news?: KistEntry<NewsStoryFields>[];
  appeals?: KistEntry<FundraisingAppealFields>[];
  policies?: KistEntry<PolicyDocumentFields>[];
}

function formatUkDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/London',
  });
}

function formatFileSize(bytes: number | undefined): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

function formatFileType(asset: KistAsset | undefined): string {
  if (!asset?.sys) return 'FILE';
  const mime = (asset.sys.mimeType || '').toLowerCase();
  if (mime === 'application/pdf') return 'PDF';
  if (mime.includes('wordprocessingml') || mime === 'application/msword') return 'DOCX';
  if (mime.includes('spreadsheetml') || mime === 'application/vnd.ms-excel') return 'XLSX';
  if (mime === 'text/csv') return 'CSV';
  if (mime === 'text/plain') return 'TXT';
  const extMatch = /\.([a-z0-9]{2,5})$/i.exec(asset.sys.filename || '');
  if (extMatch) return extMatch[1]!.toUpperCase();
  return 'FILE';
}

function formatDocumentBadge(asset: KistAsset | undefined): string {
  const typeLabel = formatFileType(asset);
  const sizeLabel = formatFileSize(asset?.sys?.sizeBytes);
  return sizeLabel ? `${typeLabel}, ${sizeLabel}` : typeLabel;
}

function resolveBlockHref(
  url: string,
  locale: string,
  defaultLocale: string,
): { href: string; isExternal: boolean } {
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) {
    return { href: localizedPath(trimmed, locale, defaultLocale), isExternal: false };
  }
  const isExternal = /^https?:\/\//i.test(trimmed);
  return { href: trimmed, isExternal };
}

function formatPhone(raw: unknown): { display: string; tel: string } | null {
  if (raw === null || raw === undefined) return null;
  const str =
    typeof raw === 'string'
      ? raw.trim()
      : typeof raw === 'number' && Number.isFinite(raw)
        ? String(raw)
        : '';
  if (!str) return null;
  return { display: str, tel: str.replace(/\s+/g, '') };
}

export function PageBlocksRenderer(props: {
  sections: PageSection[];
  data: PageBlocksData;
}) {
  const { sections, data } = props;
  const { org, locale, defaultLocale } = data;
  const link = (p: string) => localizedPath(p, locale, defaultLocale);

  return (
    <>
      {sections.map((section, idx) => {
        const headingId = `ks-block-${idx}-heading`;

        switch (section.type) {
          case 'hero': {
            const safeCta =
              section.ctaLabel && section.ctaUrl && isSafeBlockUrl(section.ctaUrl)
                ? resolveBlockHref(section.ctaUrl, locale, defaultLocale)
                : null;
            const hasImage = Boolean(
              section.imageAssetId &&
                SAFE_ASSET_ID_RE.test(section.imageAssetId) &&
                section.imageAlt,
            );
            return (
              <section
                key={idx}
                class="ks-block ks-block-hero"
                aria-labelledby={headingId}
                data-kist-block-index={String(idx)}
                data-kist-block-type={section.type}
              >
                <div class={hasImage ? 'ks-hero-grid' : undefined}>
                  <div class="ks-hero-copy">
                    <h2 id={headingId}>{section.heading}</h2>
                    {section.intro ? <p class="ks-hero-lead">{section.intro}</p> : null}
                    {safeCta ? (
                      <div class="ks-hero-actions">
                        <a
                          class="ks-btn"
                          href={safeCta.href}
                          target={safeCta.isExternal ? '_blank' : undefined}
                          rel={safeCta.isExternal ? 'noopener noreferrer' : undefined}
                        >
                          {section.ctaLabel}
                          {safeCta.isExternal ? (
                            <span class="ks-sr-only"> (opens in a new tab)</span>
                          ) : null}
                        </a>
                      </div>
                    ) : null}
                  </div>
                  {hasImage ? (
                    <div class="ks-block-hero-media ks-hero-media">
                      <img
                        src={`/_media/${encodeURIComponent(section.imageAssetId!)}?w=1200&fmt=webp`}
                        alt={section.imageAlt}
                        loading="lazy"
                      />
                    </div>
                  ) : null}
                </div>
              </section>
            );
          }

          case 'rich_text': {
            const minLevel = section.heading ? 3 : 2;
            const safeHtml = renderNormalizedRichText(section.body, minLevel);
            if (!safeHtml && !section.heading) return null;
            if (section.heading) {
              return (
                <section
                  key={idx}
                  class="ks-block ks-block-rich-text"
                  aria-labelledby={headingId}
                  data-kist-block-index={String(idx)}
                  data-kist-block-type={section.type}
                >
                  <h2 id={headingId}>{section.heading}</h2>
                  {safeHtml ? <div class="ks-prose">{raw(safeHtml)}</div> : null}
                </section>
              );
            }
            return (
              <div key={idx} class="ks-block ks-block-rich-text" data-kist-block-index={String(idx)} data-kist-block-type={section.type}>
                <div class="ks-prose">{raw(safeHtml)}</div>
              </div>
            );
          }

          case 'blueprint_feed': {
            const limit = section.limit;
            return (
              <section key={idx} class="ks-block ks-block-feed" aria-labelledby={headingId} data-kist-block-index={String(idx)} data-kist-block-type={section.type}>
                <h2 id={headingId}>{section.heading}</h2>
                {section.contentType === 'event' ? (
                  (data.events ?? []).length === 0 ? (
                    <p class="ks-meta">No upcoming events listed yet.</p>
                  ) : (
                    <div class="ks-grid">
                      {(data.events ?? []).slice(0, limit).map((item) => (
                        <article key={item.sys.id} class="ks-card">
                          {item.fields.startDate ? (
                            <p class="ks-meta">{formatUkDate(item.fields.startDate)}</p>
                          ) : null}
                          <h3>
                            <a href={link(`/events/${item.fields.slug}`)}>{item.fields.title}</a>
                          </h3>
                          {item.fields.summary ? <p>{item.fields.summary}</p> : null}
                          {item.fields.venueName ? (
                            <p class="ks-meta">{item.fields.venueName}</p>
                          ) : null}
                        </article>
                      ))}
                    </div>
                  )
                ) : section.contentType === 'news_story' ? (
                  (data.news ?? []).length === 0 ? (
                    <p class="ks-meta">No news stories published yet.</p>
                  ) : (
                    <div class="ks-grid">
                      {(data.news ?? []).slice(0, limit).map((item) => (
                        <article key={item.sys.id} class="ks-card">
                          {item.fields.publishDate ? (
                            <p class="ks-meta">{formatUkDate(item.fields.publishDate)}</p>
                          ) : null}
                          <h3>
                            <a href={link(`/news/${item.fields.slug}`)}>{item.fields.title}</a>
                          </h3>
                          {item.fields.excerpt ? <p>{item.fields.excerpt}</p> : null}
                        </article>
                      ))}
                    </div>
                  )
                ) : section.contentType === 'support_service' ? (
                  (data.services ?? []).length === 0 ? (
                    <p class="ks-meta">No services published yet.</p>
                  ) : (
                    <div class="ks-grid">
                      {(data.services ?? []).slice(0, limit).map((item) => (
                        <article key={item.sys.id} class="ks-card">
                          {item.fields.serviceType ? (
                            <span class="ks-badge">{item.fields.serviceType}</span>
                          ) : null}
                          <h3>
                            <a href={link(`/services/${item.fields.slug}`)}>{item.fields.title}</a>
                          </h3>
                          {item.fields.summary ? <p>{item.fields.summary}</p> : null}
                          {item.fields.openingHours ? (
                            <p class="ks-meta">Hours: {item.fields.openingHours}</p>
                          ) : null}
                        </article>
                      ))}
                    </div>
                  )
                ) : (data.appeals ?? []).length === 0 ? (
                  <p class="ks-meta">No active fundraising appeals right now.</p>
                ) : (
                  <div class="ks-grid">
                    {(data.appeals ?? []).slice(0, limit).map((item) => {
                      const f = item.fields;
                      const pct =
                        typeof f.targetAmountGbp === 'number' &&
                        Number.isFinite(f.targetAmountGbp) &&
                        f.targetAmountGbp > 0 &&
                        typeof f.raisedAmountGbp === 'number' &&
                        Number.isFinite(f.raisedAmountGbp)
                          ? Math.max(
                              0,
                              Math.min(100, Math.round((f.raisedAmountGbp / f.targetAmountGbp) * 100)),
                            )
                          : null;
                      return (
                        <article key={item.sys.id} class="ks-card">
                          {f.isUrgent ? (
                            <span class="ks-badge ks-badge-urgent">Urgent appeal</span>
                          ) : null}
                          <h3>
                            <a href={link(`/appeals/${f.slug}`)}>{f.title}</a>
                          </h3>
                          {f.summary ? <p>{f.summary}</p> : null}
                          {pct !== null ? (
                            <div>
                              <div class="ks-meta">
                                £{f.raisedAmountGbp?.toLocaleString('en-GB')} raised of £
                                {f.targetAmountGbp?.toLocaleString('en-GB')} ({pct}%)
                              </div>
                              <progress
                                class="ks-progress"
                                value={pct}
                                max={100}
                                aria-label={`${f.title} fundraising progress`}
                              >
                                {pct}%
                              </progress>
                            </div>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          }

          case 'call_to_action': {
            const safeCta = isSafeBlockUrl(section.ctaUrl)
              ? resolveBlockHref(section.ctaUrl, locale, defaultLocale)
              : null;
            return (
              <section
                key={idx}
                class={`ks-block ks-block-cta ks-cta-${section.variant}`}
                aria-labelledby={headingId}
                data-kist-block-index={String(idx)}
                data-kist-block-type={section.type}
              >
                {section.showGiftAidBadge ? (
                  <p class="ks-giftaid-badge">UK Gift Aid Eligible</p>
                ) : null}
                <h2 id={headingId}>{section.heading}</h2>
                {section.body ? <p>{section.body}</p> : null}
                {safeCta ? (
                  <p>
                    <a
                      class={section.variant === 'donate' ? 'ks-btn ks-btn-accent' : 'ks-btn'}
                      href={safeCta.href}
                      target={safeCta.isExternal ? '_blank' : undefined}
                      rel={safeCta.isExternal ? 'noopener noreferrer' : undefined}
                    >
                      {section.ctaLabel}
                      {safeCta.isExternal ? (
                        <span class="ks-sr-only"> (opens in a new tab)</span>
                      ) : null}
                    </a>
                  </p>
                ) : null}
              </section>
            );
          }

          case 'impact_stats': {
            return (
              <section key={idx} class="ks-block ks-block-stats" aria-labelledby={headingId} data-kist-block-index={String(idx)} data-kist-block-type={section.type}>
                <h2 id={headingId}>{section.heading}</h2>
                <dl class="ks-stats-list">
                  {section.items.map((item, itemIdx) => (
                    <div key={itemIdx} class="ks-stat-item">
                      <dt class="ks-stat-label">{item.label}</dt>
                      <dd class="ks-stat-value">{item.value}</dd>
                      {item.context ? <dd class="ks-stat-context">{item.context}</dd> : null}
                    </div>
                  ))}
                </dl>
              </section>
            );
          }

          case 'faq_accordion': {
            return (
              <section key={idx} class="ks-block ks-block-faq" aria-labelledby={headingId} data-kist-block-index={String(idx)} data-kist-block-type={section.type}>
                <h2 id={headingId}>{section.heading}</h2>
                <div class="ks-faq-list">
                  {section.items.map((item, itemIdx) => (
                    <details key={itemIdx} class="ks-faq-item">
                      <summary>{item.question}</summary>
                      <p>{item.answer}</p>
                    </details>
                  ))}
                </div>
              </section>
            );
          }

          case 'document_list': {
            const allPolicies = data.policies ?? [];
            const filtered = section.category
              ? allPolicies.filter(
                  (p) =>
                    (p.fields.documentType || '').toLowerCase() ===
                    section.category!.toLowerCase(),
                )
              : allPolicies;
            const visibleDocs = filtered.slice(0, section.limit ?? 20);
            return (
              <section key={idx} class="ks-block ks-block-documents" aria-labelledby={headingId} data-kist-block-index={String(idx)} data-kist-block-type={section.type}>
                <h2 id={headingId}>{section.heading}</h2>
                {visibleDocs.length === 0 ? (
                  <p class="ks-meta">No documents available in this category yet.</p>
                ) : (
                  <ul class="ks-doc-list">
                    {visibleDocs.map((doc) => {
                      const docUrl = buildProxiedMediaUrl(doc.fields.documentFile);
                      const fileBadge = formatDocumentBadge(doc.fields.documentFile);
                      return (
                        <li key={doc.sys.id} class="ks-doc-item">
                          <div>
                            <h3>{doc.fields.title}</h3>
                            {doc.fields.summary ? <p>{doc.fields.summary}</p> : null}
                            <div class="ks-doc-meta">
                              <span class="ks-badge">{fileBadge}</span>
                              {doc.fields.documentType ? (
                                <span class="ks-meta">{doc.fields.documentType}</span>
                              ) : null}
                              {doc.fields.effectiveDate ? (
                                <span class="ks-meta">
                                  Effective {formatUkDate(doc.fields.effectiveDate)}
                                </span>
                              ) : null}
                            </div>
                          </div>
                          {docUrl ? (
                            <a
                              class="ks-btn ks-btn-outline"
                              href={docUrl}
                              aria-label={`Download ${doc.fields.title} (${fileBadge})`}
                            >
                              Download ({fileBadge})
                            </a>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          }

          case 'contact_panel': {
            return (
              <section key={idx} class="ks-block ks-block-contact" aria-labelledby={headingId} data-kist-block-index={String(idx)} data-kist-block-type={section.type}>
                <h2 id={headingId}>{section.heading || 'Contact Us'}</h2>
                {section.intro ? <p>{section.intro}</p> : null}
                <div class="ks-card">
                  <ul class="ks-contact-list">
                    {org?.address ? (
                      <li>
                        <strong>Address:</strong> {org.address}
                        {org.postcode ? `, ${org.postcode}` : ''}
                      </li>
                    ) : null}
                    {(() => {
                      const phone = formatPhone(org?.phone);
                      return phone ? (
                        <li>
                          <strong>Telephone:</strong>{' '}
                          <a href={`tel:${phone.tel}`}>{phone.display}</a>
                        </li>
                      ) : null;
                    })()}
                    {org?.email ? (
                      <li>
                        <strong>Email:</strong> <a href={`mailto:${org.email}`}>{org.email}</a>
                      </li>
                    ) : null}
                    {org?.safeguardingContactEmail ? (
                      <li>
                        <strong>Safeguarding contact:</strong>{' '}
                        <a href={`mailto:${org.safeguardingContactEmail}`}>
                          {org.safeguardingLeadName || org.safeguardingContactEmail}
                        </a>
                      </li>
                    ) : null}
                  </ul>
                </div>
              </section>
            );
          }
        }
      })}
    </>
  );
}

export function CustomPage(props: {
  page: KistEntry<PageFields>;
  data: PageBlocksData;
}) {
  const { page, data } = props;
  const sections = parsePageSections(page.fields.sections);
  const homeHref = localizedPath('/', data.locale, data.defaultLocale);
  return (
    <article data-kist-page-slug={page.sys.slug || page.fields.slug || ""}>
      <nav class="ks-breadcrumb" aria-label="Breadcrumb">
        <ol>
          <li>
            <a href={homeHref}>Home</a>
          </li>
          <li aria-current="page">{page.fields.title}</li>
        </ol>
      </nav>
      <h1>{page.fields.title}</h1>
      {page.fields.summary ? <p class="ks-hero-lead">{page.fields.summary}</p> : null}
      <PageBlocksRenderer sections={sections} data={data} />
    </article>
  );
}
