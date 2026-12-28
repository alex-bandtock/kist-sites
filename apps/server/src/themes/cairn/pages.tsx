import { raw } from 'hono/html';
import type { KistEntry, RichTextDocument } from '@kist-cms/sdk';
import { renderNormalizedRichText } from '../../blocks/headings.js';
import { isSafeBlockUrl } from '../../blocks/schema.js';
import {
  buildProxiedMediaUrl,
  type EventFields,
  type FundraisingAppealFields,
  type NewsStoryFields,
  type OrgProfileFields,
  type PolicyDocumentFields,
  type SupportServiceFields,
  type TeamMemberFields,
} from '../../kist/blueprinted.js';
import { localizedPath } from '../../kist/urls.js';

function RichTextBlock({
  doc,
  minLevel = 2,
}: {
  doc: RichTextDocument | undefined;
  minLevel?: number;
}) {
  if (!doc) return null;
  const safeHtml = renderNormalizedRichText(doc, minLevel);
  if (!safeHtml) return null;
  return <div class="ks-prose">{raw(safeHtml)}</div>;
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

const SERVICE_TYPE_LABELS: Record<string, string> = {
  food_pantry: 'Food Pantry',
  advice: 'Advice & Support',
  wellbeing: 'Wellbeing',
  youth: 'Youth',
  housing: 'Housing',
  other: 'Community Support',
};

const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  annual_report: 'Annual Report',
  accounts: 'Annual Accounts',
  safeguarding: 'Safeguarding Policy',
  privacy: 'Privacy Notice',
  equality: 'Equality & Diversity',
  governance: 'Governance & Constitution',
};

function formatEnumLabel(value: string | undefined, map: Record<string, string>): string | null {
  if (!value) return null;
  if (map[value]) return map[value]!;
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function Breadcrumb({ items }: { items: Array<{ label: string; href?: string }> }) {
  return (
    <nav class="ks-breadcrumb" aria-label="Breadcrumb">
      <ol>
        {items.map((item, idx) => (
          <li key={idx} aria-current={idx === items.length - 1 ? 'page' : undefined}>
            {item.href && idx < items.length - 1 ? (
              <a href={item.href}>{item.label}</a>
            ) : (
              item.label
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function HomePage(props: {
  org: OrgProfileFields | null;
  services: KistEntry<SupportServiceFields>[];
  events: KistEntry<EventFields>[];
  news: KistEntry<NewsStoryFields>[];
  appeals: KistEntry<FundraisingAppealFields>[];
  locale: string;
  defaultLocale: string;
}) {
  const { org, services, events, news, appeals, locale, defaultLocale } = props;
  const link = (p: string) => localizedPath(p, locale, defaultLocale);
  const safeDonateUrl =
    org?.donateUrl && isSafeBlockUrl(org.donateUrl) ? org.donateUrl.trim() : null;
  const orgPhone = formatPhone(org?.phone);
  const heroAsset = services[0]?.fields.image ?? news[0]?.fields.featuredImage ?? null;
  const heroImgUrl = buildProxiedMediaUrl(heroAsset, { width: 960, format: 'webp' });

  return (
    <>
      <section class="ks-hero" aria-labelledby="hero-heading">
        <div class={heroImgUrl ? 'ks-hero-grid' : undefined}>
          <div class="ks-hero-copy">
            <h1 id="hero-heading">{org?.name || 'Welcome'}</h1>
            {org?.tagline ? <p class="ks-hero-lead">{org.tagline}</p> : null}
            <div class="ks-hero-actions">
              <a class="ks-btn" href={link('/services')}>
                Explore our services
              </a>
              {orgPhone ? (
                <a class="ks-btn ks-btn-outline" href={`tel:${orgPhone.tel}`}>
                  Call {orgPhone.display}
                </a>
              ) : safeDonateUrl ? (
                <a
                  class="ks-btn ks-btn-accent"
                  href={safeDonateUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Support our work
                  <span class="ks-sr-only"> (opens in a new tab)</span>
                </a>
              ) : (
                <a class="ks-btn ks-btn-outline" href={link('/contact')}>
                  Get in touch
                </a>
              )}
            </div>
          </div>
          {heroImgUrl ? (
            <div class="ks-hero-media">
              <img
                src={heroImgUrl}
                alt={heroAsset?.altText || `${org?.name || 'Charity'} community session`}
              />
            </div>
          ) : null}
        </div>
      </section>

      {services.length > 0 ? (
        <section aria-labelledby="services-heading">
          <div class="ks-section-head">
            <h2 id="services-heading">Support &amp; Services</h2>
            <a class="ks-section-more" href={link('/services')}>
              View all services <span aria-hidden="true">→</span>
            </a>
          </div>
          <div class="ks-grid">
            {services.slice(0, 3).map((item) => {
              const imgUrl = buildProxiedMediaUrl(item.fields.image, { width: 640, format: 'webp' });
              return (
                <article key={item.sys.id} class="ks-card">
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={item.fields.image?.altText || item.fields.title}
                      loading="lazy"
                    />
                  ) : null}
                  {item.fields.serviceType ? (
                    <span class="ks-badge">
                      {formatEnumLabel(item.fields.serviceType, SERVICE_TYPE_LABELS)}
                    </span>
                  ) : null}
                  <h3>
                    <a href={link(`/services/${item.fields.slug}`)}>{item.fields.title}</a>
                  </h3>
                  {item.fields.summary ? <p>{item.fields.summary}</p> : null}
                  {item.fields.openingHours ? (
                    <p class="ks-meta">Hours: {item.fields.openingHours}</p>
                  ) : null}
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {news.length > 0 ? (
        <section aria-labelledby="news-heading">
          <div class="ks-section-head">
            <h2 id="news-heading">Latest News &amp; Stories</h2>
            <a class="ks-section-more" href={link('/news')}>
              Read all stories <span aria-hidden="true">→</span>
            </a>
          </div>
          <div class="ks-grid">
            {news.slice(0, 3).map((item) => {
              const imgUrl = buildProxiedMediaUrl(item.fields.featuredImage, { width: 640, format: 'webp' });
              return (
                <article key={item.sys.id} class="ks-card">
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={item.fields.featuredImage?.altText || item.fields.title}
                      loading="lazy"
                    />
                  ) : null}
                  <p class="ks-meta">{formatUkDate(item.fields.publishDate)}</p>
                  <h3>
                    <a href={link(`/news/${item.fields.slug}`)}>{item.fields.title}</a>
                  </h3>
                  {item.fields.excerpt ? <p>{item.fields.excerpt}</p> : null}
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {events.length > 0 ? (
        <section aria-labelledby="events-heading">
          <div class="ks-section-head">
            <h2 id="events-heading">Upcoming Sessions &amp; Events</h2>
            <a class="ks-section-more" href={link('/events')}>
              View all events <span aria-hidden="true">→</span>
            </a>
          </div>
          <div class="ks-grid">
            {events.slice(0, 3).map((item) => {
              const imgUrl = buildProxiedMediaUrl(item.fields.heroImage, { width: 640, format: 'webp' });
              return (
                <article key={item.sys.id} class="ks-card">
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={item.fields.heroImage?.altText || item.fields.title}
                      loading="lazy"
                    />
                  ) : null}
                  <p class="ks-meta">{formatUkDate(item.fields.startDate)}</p>
                  <h3>
                    <a href={link(`/events/${item.fields.slug}`)}>{item.fields.title}</a>
                  </h3>
                  {item.fields.summary ? <p>{item.fields.summary}</p> : null}
                  {item.fields.venueName ? (
                    <p class="ks-meta">{item.fields.venueName}</p>
                  ) : null}
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {appeals.length > 0 ? (
        <section aria-labelledby="appeals-heading">
          <div class="ks-section-head">
            <h2 id="appeals-heading">Support Our Work</h2>
            <a class="ks-section-more" href={link('/appeals')}>
              View all appeals <span aria-hidden="true">→</span>
            </a>
          </div>
          <div class="ks-grid">
            {appeals.slice(0, 3).map((item) => {
              const f = item.fields;
              const imgUrl = buildProxiedMediaUrl(f.heroImage, { width: 640, format: 'webp' });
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
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={f.heroImage?.altText || f.title}
                      loading="lazy"
                    />
                  ) : null}
                  {f.isUrgent ? <span class="ks-badge ks-badge-urgent">Urgent appeal</span> : null}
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
        </section>
      ) : null}
    </>
  );
}

export function ServicesListPage(props: {
  services: KistEntry<SupportServiceFields>[];
  locale: string;
  defaultLocale: string;
}) {
  const link = (p: string) => localizedPath(p, props.locale, props.defaultLocale);
  return (
    <>
      <Breadcrumb items={[{ label: 'Home', href: link('/') }, { label: 'Support & Services' }]} />
      <h1>Support &amp; Services</h1>
      {props.services.length === 0 ? (
        <p>No services published yet.</p>
      ) : (
        <div class="ks-grid">
          {props.services.map((item) => {
            const imgUrl = buildProxiedMediaUrl(item.fields.image, { width: 640, format: 'webp' });
            return (
              <article key={item.sys.id} class="ks-card">
                {imgUrl ? (
                  <img
                    src={imgUrl}
                    alt={item.fields.image?.altText || item.fields.title}
                    loading="lazy"
                  />
                ) : null}
                {item.fields.serviceType ? (
                  <span class="ks-badge">
                    {formatEnumLabel(item.fields.serviceType, SERVICE_TYPE_LABELS)}
                  </span>
                ) : null}
                <h2>
                  <a href={link(`/services/${item.fields.slug}`)}>{item.fields.title}</a>
                </h2>
                {item.fields.summary ? <p>{item.fields.summary}</p> : null}
                {item.fields.location ? <p class="ks-meta">{item.fields.location}</p> : null}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

export function ServiceDetailPage({
  service,
  locale = 'en-GB',
  defaultLocale = 'en-GB',
}: {
  service: KistEntry<SupportServiceFields>;
  locale?: string;
  defaultLocale?: string;
}) {
  const f = service.fields;
  const link = (p: string) => localizedPath(p, locale, defaultLocale);
  const imgUrl = buildProxiedMediaUrl(f.image, { width: 1080, format: 'webp' });
  return (
    <article>
      <Breadcrumb
        items={[
          { label: 'Home', href: link('/') },
          { label: 'Support & Services', href: link('/services') },
          { label: f.title },
        ]}
      />
      <h1>{f.title}</h1>
      {f.summary ? <p class="ks-hero-lead">{f.summary}</p> : null}
      {imgUrl ? (
        <img
          class="ks-detail-hero-img"
          src={imgUrl}
          alt={f.image?.altText || f.title}
        />
      ) : null}
      <dl class="ks-card ks-info-grid">
        {f.openingHours ? (
          <div>
            <dt><strong>Opening hours</strong></dt>
            <dd>{f.openingHours}</dd>
          </div>
        ) : null}
        {f.location ? (
          <div>
            <dt><strong>Location</strong></dt>
            <dd>{f.location}</dd>
          </div>
        ) : null}
        {f.eligibility ? (
          <div>
            <dt><strong>Eligibility</strong></dt>
            <dd>{f.eligibility}</dd>
          </div>
        ) : null}
        {(() => {
          const phone = formatPhone(f.contactPhone);
          return phone ? (
            <div>
              <dt><strong>Telephone</strong></dt>
              <dd><a href={`tel:${phone.tel}`}>{phone.display}</a></dd>
            </div>
          ) : null;
        })()}
        {f.contactEmail ? (
          <div>
            <dt><strong>Email</strong></dt>
            <dd><a href={`mailto:${f.contactEmail}`}>{f.contactEmail}</a></dd>
          </div>
        ) : null}
      </dl>
      <RichTextBlock doc={f.details} />
      <p class="ks-back-link">
        <a href={link('/services')}>
          <span aria-hidden="true">←</span> Back to all services
        </a>
      </p>
    </article>
  );
}

export function EventsListPage(props: {
  events: KistEntry<EventFields>[];
  locale: string;
  defaultLocale: string;
}) {
  const link = (p: string) => localizedPath(p, props.locale, props.defaultLocale);
  return (
    <>
      <Breadcrumb items={[{ label: 'Home', href: link('/') }, { label: 'Events' }]} />
      <h1>Events</h1>
      {props.events.length === 0 ? (
        <p>No upcoming events listed yet.</p>
      ) : (
        <div class="ks-grid">
          {props.events.map((item) => {
            const imgUrl = buildProxiedMediaUrl(item.fields.heroImage, { width: 640, format: 'webp' });
            return (
              <article key={item.sys.id} class="ks-card">
                {imgUrl ? (
                  <img
                    src={imgUrl}
                    alt={item.fields.heroImage?.altText || item.fields.title}
                    loading="lazy"
                  />
                ) : null}
                <p class="ks-meta">{formatUkDate(item.fields.startDate)}</p>
                <h2>
                  <a href={link(`/events/${item.fields.slug}`)}>{item.fields.title}</a>
                </h2>
                {item.fields.summary ? <p>{item.fields.summary}</p> : null}
                {item.fields.venueName ? (
                  <p class="ks-meta">{item.fields.venueName}</p>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

export function EventDetailPage({
  event,
  locale = 'en-GB',
  defaultLocale = 'en-GB',
}: {
  event: KistEntry<EventFields>;
  locale?: string;
  defaultLocale?: string;
}) {
  const f = event.fields;
  const link = (p: string) => localizedPath(p, locale, defaultLocale);
  const imgUrl = buildProxiedMediaUrl(f.heroImage, { width: 960, format: 'webp' });
  const safeBookingUrl =
    f.bookingUrl && isSafeBlockUrl(f.bookingUrl) ? f.bookingUrl.trim() : null;
  return (
    <article>
      <Breadcrumb
        items={[
          { label: 'Home', href: link('/') },
          { label: 'Events', href: link('/events') },
          { label: f.title },
        ]}
      />
      <h1>{f.title}</h1>
      <p class="ks-meta">
        {formatUkDate(f.startDate)}
        {f.venueName ? ` · ${f.venueName}` : ''}
        {f.isOnline ? ' · Online event' : ''}
        {f.isFree ? ' · Free entry' : ''}
      </p>
      {imgUrl ? (
        <img class="ks-detail-hero-img" src={imgUrl} alt={f.heroImage?.altText || f.title} />
      ) : null}
      {f.summary ? <p class="ks-hero-lead">{f.summary}</p> : null}
      {f.accessibilityNotes ? (
        <div class="ks-card" role="note" aria-label="Accessibility information">
          <h2>Accessibility</h2>
          <p>{f.accessibilityNotes}</p>
        </div>
      ) : null}
      <RichTextBlock doc={f.body} />
      {safeBookingUrl ? (
        <p>
          <a class="ks-btn" href={safeBookingUrl} target="_blank" rel="noopener noreferrer">
            Book a place
            <span class="ks-sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      ) : null}
      <p class="ks-back-link">
        <a href={link('/events')}>
          <span aria-hidden="true">←</span> Back to all events
        </a>
      </p>
    </article>
  );
}

export function NewsListPage(props: {
  stories: KistEntry<NewsStoryFields>[];
  locale: string;
  defaultLocale: string;
}) {
  const link = (p: string) => localizedPath(p, props.locale, props.defaultLocale);
  return (
    <>
      <Breadcrumb items={[{ label: 'Home', href: link('/') }, { label: 'News & Stories' }]} />
      <h1>News &amp; Stories</h1>
      {props.stories.length === 0 ? (
        <p>No news stories published yet.</p>
      ) : (
        <div class="ks-grid">
          {props.stories.map((item) => {
            const imgUrl = buildProxiedMediaUrl(item.fields.featuredImage, { width: 640, format: 'webp' });
            return (
              <article key={item.sys.id} class="ks-card">
                {imgUrl ? (
                  <img
                    src={imgUrl}
                    alt={item.fields.featuredImage?.altText || item.fields.title}
                    loading="lazy"
                  />
                ) : null}
                <p class="ks-meta">{formatUkDate(item.fields.publishDate)}</p>
                <h2>
                  <a href={link(`/news/${item.fields.slug}`)}>{item.fields.title}</a>
                </h2>
                {item.fields.excerpt ? <p>{item.fields.excerpt}</p> : null}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

export function NewsDetailPage({
  story,
  locale = 'en-GB',
  defaultLocale = 'en-GB',
}: {
  story: KistEntry<NewsStoryFields>;
  locale?: string;
  defaultLocale?: string;
}) {
  const f = story.fields;
  const link = (p: string) => localizedPath(p, locale, defaultLocale);
  const imgUrl = buildProxiedMediaUrl(f.featuredImage, { width: 960, format: 'webp' });
  return (
    <article>
      <Breadcrumb
        items={[
          { label: 'Home', href: link('/') },
          { label: 'News & Stories', href: link('/news') },
          { label: f.title },
        ]}
      />
      <h1>{f.title}</h1>
      {f.publishDate ? <p class="ks-meta">Published {formatUkDate(f.publishDate)}</p> : null}
      {imgUrl ? <img class="ks-detail-hero-img" src={imgUrl} alt={f.featuredImage?.altText || f.title} /> : null}
      {f.excerpt ? <p class="ks-hero-lead">{f.excerpt}</p> : null}
      <RichTextBlock doc={f.body} />
      <p class="ks-back-link">
        <a href={link('/news')}>
          <span aria-hidden="true">←</span> Back to all stories
        </a>
      </p>
    </article>
  );
}

export function AppealsListPage(props: {
  appeals: KistEntry<FundraisingAppealFields>[];
  locale: string;
  defaultLocale: string;
}) {
  const link = (p: string) => localizedPath(p, props.locale, props.defaultLocale);
  return (
    <>
      <Breadcrumb items={[{ label: 'Home', href: link('/') }, { label: 'Fundraising Appeals' }]} />
      <h1>Fundraising Appeals</h1>
      {props.appeals.length === 0 ? (
        <p>No active fundraising appeals right now.</p>
      ) : (
        <div class="ks-grid">
          {props.appeals.map((item) => {
            const imgUrl = buildProxiedMediaUrl(item.fields.heroImage, { width: 640, format: 'webp' });
            return (
              <article key={item.sys.id} class="ks-card">
                {imgUrl ? (
                  <img
                    src={imgUrl}
                    alt={item.fields.heroImage?.altText || item.fields.title}
                    loading="lazy"
                  />
                ) : null}
                {item.fields.isUrgent ? (
                  <span class="ks-badge ks-badge-urgent">Urgent</span>
                ) : null}
                <h2>
                  <a href={link(`/appeals/${item.fields.slug}`)}>{item.fields.title}</a>
                </h2>
                {item.fields.summary ? <p>{item.fields.summary}</p> : null}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

export function AppealDetailPage({
  appeal,
  org,
  locale = 'en-GB',
  defaultLocale = 'en-GB',
}: {
  appeal: KistEntry<FundraisingAppealFields>;
  org: OrgProfileFields | null;
  locale?: string;
  defaultLocale?: string;
}) {
  const f = appeal.fields;
  const link = (p: string) => localizedPath(p, locale, defaultLocale);
  const imgUrl = buildProxiedMediaUrl(f.heroImage, { width: 960, format: 'webp' });
  const rawDonateUrl = f.donateUrl || org?.donateUrl;
  const donateUrl =
    rawDonateUrl && isSafeBlockUrl(rawDonateUrl) ? rawDonateUrl.trim() : null;
  return (
    <article>
      <Breadcrumb
        items={[
          { label: 'Home', href: link('/') },
          { label: 'Fundraising Appeals', href: link('/appeals') },
          { label: f.title },
        ]}
      />
      <h1>{f.title}</h1>
      {imgUrl ? <img class="ks-detail-hero-img" src={imgUrl} alt={f.heroImage?.altText || f.title} /> : null}
      {f.summary ? <p class="ks-hero-lead">{f.summary}</p> : null}
      <RichTextBlock doc={f.story} />
      {f.giftAidEligible && org?.giftAidDeclaration ? (
        <div class="ks-card">
          <h2>UK Gift Aid</h2>
          <p>{org.giftAidDeclaration}</p>
        </div>
      ) : null}
      {donateUrl ? (
        <p>
          <a
            class="ks-btn ks-btn-accent"
            href={donateUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Donate to this appeal
            <span class="ks-sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      ) : null}
      <p class="ks-back-link">
        <a href={link('/appeals')}>
          <span aria-hidden="true">←</span> Back to all appeals
        </a>
      </p>
    </article>
  );
}

export function TeamPage({
  members,
  locale = 'en-GB',
  defaultLocale = 'en-GB',
}: {
  members: KistEntry<TeamMemberFields>[];
  locale?: string;
  defaultLocale?: string;
}) {
  const link = (p: string) => localizedPath(p, locale, defaultLocale);
  const staff = members.filter((m) => m.fields.group === 'staff');
  const volunteerLeads = members.filter((m) => m.fields.group === 'volunteer_lead');
  const trustees = members.filter((m) => m.fields.group === 'trustee');
  const other = members.filter(
    (m) => m.fields.group !== 'staff' && m.fields.group !== 'volunteer_lead' && m.fields.group !== 'trustee',
  );
  const groups: Array<{ id: string; title: string; list: KistEntry<TeamMemberFields>[] }> = [
    ...(staff.length > 0 ? [{ id: 'team-staff', title: 'Our Staff', list: staff }] : []),
    ...(volunteerLeads.length > 0 ? [{ id: 'team-volunteers', title: 'Volunteer Leads', list: volunteerLeads }] : []),
    ...(trustees.length > 0 ? [{ id: 'team-trustees', title: 'Our Trustees', list: trustees }] : []),
    ...(other.length > 0 ? [{ id: 'team-other', title: 'Team Members', list: other }] : []),
  ];

  return (
    <>
      <Breadcrumb items={[{ label: 'Home', href: link('/') }, { label: 'Trustees & Team' }]} />
      <h1>Trustees &amp; Team</h1>
      {members.length === 0 ? (
        <p>Team details coming soon.</p>
      ) : (
        groups.map((grp) => (
          <section key={grp.id} aria-labelledby={grp.id}>
            <h2 id={grp.id}>{grp.title}</h2>
            <div class="ks-grid">
              {grp.list.map((m) => {
                const imgUrl = buildProxiedMediaUrl(m.fields.photo, { width: 480, format: 'webp' });
                return (
                  <article key={m.sys.id} class="ks-card ks-card-team">
                    {imgUrl ? (
                      <img
                        src={imgUrl}
                        alt={m.fields.photo?.altText || m.fields.fullName}
                        loading="lazy"
                      />
                    ) : null}
                    <h3>{m.fields.fullName}</h3>
                    {m.fields.roleTitle ? <p class="ks-meta">{m.fields.roleTitle}</p> : null}
                    <RichTextBlock doc={m.fields.bio} minLevel={4} />
                  </article>
                );
              })}
            </div>
          </section>
        ))
      )}
    </>
  );
}

export function PoliciesPage({
  policies,
  locale = 'en-GB',
  defaultLocale = 'en-GB',
}: {
  policies: KistEntry<PolicyDocumentFields>[];
  locale?: string;
  defaultLocale?: string;
}) {
  const link = (p: string) => localizedPath(p, locale, defaultLocale);
  return (
    <>
      <Breadcrumb items={[{ label: 'Home', href: link('/') }, { label: 'Policies & Annual Reports' }]} />
      <h1>Policies &amp; Annual Reports</h1>
      {policies.length === 0 ? (
        <p>No policy documents published yet.</p>
      ) : (
        <div class="ks-grid">
          {policies.map((p) => {
            const docUrl = buildProxiedMediaUrl(p.fields.documentFile);
            return (
              <article key={p.sys.id} class="ks-card">
                {p.fields.documentType ? (
                  <span class="ks-badge">
                    {formatEnumLabel(p.fields.documentType, DOCUMENT_TYPE_LABELS)}
                  </span>
                ) : null}
                <h2>{p.fields.title}</h2>
                {p.fields.summary ? <p>{p.fields.summary}</p> : null}
                {p.fields.effectiveDate ? (
                  <p class="ks-meta">Effective: {formatUkDate(p.fields.effectiveDate)}</p>
                ) : null}
                {docUrl ? (
                  <p>
                    <a class="ks-btn ks-btn-outline" href={docUrl}>
                      Download document (PDF)
                    </a>
                  </p>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

export function AboutPage({
  org,
  locale = 'en-GB',
  defaultLocale = 'en-GB',
}: {
  org: OrgProfileFields | null;
  locale?: string;
  defaultLocale?: string;
}) {
  const link = (p: string) => localizedPath(p, locale, defaultLocale);
  return (
    <article>
      <Breadcrumb items={[{ label: 'Home', href: link('/') }, { label: 'About Us' }]} />
      <h1>About {org?.name || 'Us'}</h1>
      {org?.tagline ? <p class="ks-hero-lead">{org.tagline}</p> : null}
      <RichTextBlock doc={org?.about} minLevel={2} />
      {org?.safeguardingPolicySummary ? (
        <section aria-labelledby="safeguarding-heading">
          <h2 id="safeguarding-heading">Safeguarding</h2>
          <RichTextBlock doc={org.safeguardingPolicySummary} minLevel={3} />
        </section>
      ) : null}
    </article>
  );
}

export function ContactPage({
  org,
  locale = 'en-GB',
  defaultLocale = 'en-GB',
}: {
  org: OrgProfileFields | null;
  locale?: string;
  defaultLocale?: string;
}) {
  const link = (p: string) => localizedPath(p, locale, defaultLocale);
  const phone = formatPhone(org?.phone);
  return (
    <article>
      <Breadcrumb items={[{ label: 'Home', href: link('/') }, { label: 'Contact Us' }]} />
      <h1>Contact Us</h1>
      <p class="ks-hero-lead">
        We are always happy to have a friendly chat about how we can help. Reach us by phone, email,
        or in person at our office.
      </p>
      <div class="ks-grid">
        <div class="ks-card">
          <h2>Get in touch</h2>
          <ul class="ks-contact-list">
            {phone ? (
              <li>
                <strong>Telephone:</strong> <a href={`tel:${phone.tel}`}>{phone.display}</a>
              </li>
            ) : null}
            {org?.email ? (
              <li>
                <strong>Email:</strong> <a href={`mailto:${org.email}`}>{org.email}</a>
              </li>
            ) : null}
            {org?.address ? (
              <li>
                <strong>Office address:</strong> {org.address}
                {org.postcode ? `, ${org.postcode}` : ''}
              </li>
            ) : null}
          </ul>
        </div>
        <div class="ks-card">
          <h2>Helpful links &amp; safeguarding</h2>
          <ul class="ks-contact-list">
            <li>
              <a href={link('/services')}>See our free services &amp; coaching locations</a>
            </li>
            <li>
              <a href={link('/about')}>About {org?.name || 'us'}</a>
            </li>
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
      </div>
    </article>
  );
}

export function AccessibilityStatementPage({ org }: { org: OrgProfileFields | null }) {
  return (
    <article class="ks-prose">
      <h1>Accessibility Statement</h1>
      <p>
        {org?.name || 'This charity'} is committed to making its website accessible in accordance
        with the Web Content Accessibility Guidelines (WCAG) 2.1 Level AA.
      </p>
      <h2>What we do</h2>
      <ul>
        <li>Full keyboard navigation with visible focus indicators and a skip-to-content link.</li>
        <li>Verified WCAG 2.1 AA/AAA colour contrast ratios across all text and controls.</li>
        <li>Descriptive alternative text enforced on all informative images.</li>
        <li>Responsive layout that reflows cleanly without horizontal scrolling at 320px width.</li>
      </ul>
      <h2>Feedback &amp; contact</h2>
      <p>
        If you experience any accessibility barrier on this website, please contact us
        {org?.email ? (
          <>
            {' '}at <a href={`mailto:${org.email}`}>{org.email}</a>
          </>
        ) : null}
        .
      </p>
    </article>
  );
}

export function PrivacyPolicyPage({ org }: { org: OrgProfileFields | null }) {
  return (
    <article class="ks-prose">
      <h1>Privacy Policy</h1>
      <p>
        This website for {org?.name || 'our charity'} is hosted in London, United Kingdom
        (<code>europe-west2</code>) in compliance with UK GDPR and the Data Protection Act 2018.
      </p>
      <ul>
        <li>We do not set advertising, analytics, or third-party tracking cookies.</li>
        <li>We do not load external font CDNs that transmit visitor IP addresses overseas.</li>
        <li>
          If you contact us by email or telephone, we use your details solely to respond to your
          enquiry.
        </li>
      </ul>
    </article>
  );
}
