import { Hono, type Context } from 'hono';
import type { SecretCipher } from '../crypto/secrets.js';
import type { ContentClientFactory } from '../kist/blueprinted.js';
import { localizedPath, SUPPORTED_SECONDARY_LOCALES } from '../kist/urls.js';
import type { HostVariables } from '../middleware/host.js';
import type { PreviewVariables } from '../middleware/preview.js';
import type { SecurityVariables } from '../middleware/security.js';
import { CairnLayout } from '../themes/cairn/Layout.js';
import {
  AboutPage,
  AccessibilityStatementPage,
  AppealDetailPage,
  AppealsListPage,
  ContactPage,
  EventDetailPage,
  EventsListPage,
  HomePage,
  NewsDetailPage,
  NewsListPage,
  PoliciesPage,
  PrivacyPolicyPage,
  ServiceDetailPage,
  ServicesListPage,
  TeamPage,
} from '../themes/cairn/pages.js';

type AppVariables = HostVariables & PreviewVariables & SecurityVariables;

const PUBLIC_CACHE_CONTROL = 'public, max-age=60, s-maxage=3600, stale-while-revalidate=86400';

export function createPublicSiteRoutes(deps: {
  cipher: SecretCipher;
  createContentClient: ContentClientFactory;
}) {
  const router = new Hono<{ Variables: AppVariables }>();

  function getClient(c: Context<{ Variables: AppVariables }>) {
    const tenant = c.get('tenant')!;
    const isPreview = c.get('isPreview');
    const apiKey = isPreview
      ? deps.cipher.decrypt(tenant.site.kistPreviewKeyEnc)
      : deps.cipher.decrypt(tenant.site.kistDeliveryKeyEnc);
    return deps.createContentClient({
      baseUrl: tenant.site.kistBaseUrl,
      space: tenant.site.kistSpaceSlug,
      apiKey,
      preview: isPreview,
      defaultLocale: tenant.site.defaultLocale,
    });
  }

  function applyPublicCacheHeaders(c: Context<{ Variables: AppVariables }>) {
    if (!c.get('isPreview')) {
      c.header('Cache-Control', PUBLIC_CACHE_CONTROL);
      c.header('Vary', 'Accept-Encoding');
    }
  }

  function buildCanonical(c: Context<{ Variables: AppVariables }>, locale: string, routePath: string) {
    const tenant = c.get('tenant')!;
    const proto = c.req.header('x-forwarded-proto') === 'http' ? 'http' : 'https';
    return `${proto}://${tenant.canonicalHost}${localizedPath(routePath, locale, tenant.site.defaultLocale)}`;
  }

  function registerLocalizedRoutes(prefix: string, forcedLocale?: string) {
    const p = (sub: string) => (prefix ? `${prefix}${sub === '/' ? '' : sub}` : sub);

    const resolveLocale = (c: Context<{ Variables: AppVariables }>) => {
      const tenant = c.get('tenant')!;
      if (!forcedLocale) return tenant.site.defaultLocale;
      if (!tenant.site.enabledLocales.includes(forcedLocale)) return null;
      return forcedLocale;
    };

    // Home
    router.get(p('/'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Locale not enabled for this site', 404);

      const client = getClient(c);
      const [orgEntry, services, events, news, appeals] = await Promise.all([
        client.getOrgProfile(locale),
        client.getServices(locale, 3),
        client.getEvents(locale, 3),
        client.getNews(locale, 3),
        client.getAppeals(locale, 3),
      ]);
      const org = orgEntry?.fields ?? null;
      applyPublicCacheHeaders(c);

      const canonicalUrl = buildCanonical(c, locale, '/');
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={org}
          locale={locale}
          currentPath="/"
          canonicalUrl={canonicalUrl}
          title={org?.name || tenant.site.subdomain}
          description={org?.tagline}
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
          jsonLd={{
            '@context': 'https://schema.org',
            '@type': 'NGO',
            name: org?.name || tenant.site.subdomain,
            url: canonicalUrl,
            ...(org?.charityNumber ? { identifier: org.charityNumber } : {}),
          }}
        >
          <HomePage
            org={org}
            services={services}
            events={events}
            news={news}
            appeals={appeals}
            locale={locale}
            defaultLocale={tenant.site.defaultLocale}
          />
        </CairnLayout>,
      );
    });

    // Trailing slash for secondary locale root (/gd/)
    if (prefix) {
      router.get(`${prefix}/`, (c) => c.redirect(prefix, 301));
    }

    // Services
    router.get(p('/services'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const client = getClient(c);
      const [orgEntry, services] = await Promise.all([
        client.getOrgProfile(locale),
        client.getServices(locale),
      ]);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath="/services"
          canonicalUrl={buildCanonical(c, locale, '/services')}
          title="Support & Services"
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
        >
          <ServicesListPage
            services={services}
            locale={locale}
            defaultLocale={tenant.site.defaultLocale}
          />
        </CairnLayout>,
      );
    });

    router.get(p('/services/:slug'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const slug = c.req.param('slug');
      if (!slug) return c.text('Not found', 404);
      const client = getClient(c);
      const [orgEntry, service] = await Promise.all([
        client.getOrgProfile(locale),
        client.getServiceBySlug(locale, slug),
      ]);
      if (!service) return c.text('Service not found', 404);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath={`/services/${slug}`}
          canonicalUrl={buildCanonical(c, locale, `/services/${slug}`)}
          title={service.fields.title}
          description={service.fields.summary}
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
        >
          <ServiceDetailPage service={service} />
        </CairnLayout>,
      );
    });

    // Events
    router.get(p('/events'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const client = getClient(c);
      const [orgEntry, events] = await Promise.all([
        client.getOrgProfile(locale),
        client.getEvents(locale),
      ]);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath="/events"
          canonicalUrl={buildCanonical(c, locale, '/events')}
          title="Events"
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
        >
          <EventsListPage
            events={events}
            locale={locale}
            defaultLocale={tenant.site.defaultLocale}
          />
        </CairnLayout>,
      );
    });

    router.get(p('/events/:slug'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const slug = c.req.param('slug');
      if (!slug) return c.text('Not found', 404);
      const client = getClient(c);
      const [orgEntry, event] = await Promise.all([
        client.getOrgProfile(locale),
        client.getEventBySlug(locale, slug),
      ]);
      if (!event) return c.text('Event not found', 404);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath={`/events/${slug}`}
          canonicalUrl={buildCanonical(c, locale, `/events/${slug}`)}
          title={event.fields.title}
          description={event.fields.summary}
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
          jsonLd={{
            '@context': 'https://schema.org',
            '@type': 'Event',
            name: event.fields.title,
            ...(event.fields.startDate ? { startDate: event.fields.startDate } : {}),
            ...(event.fields.venueName
              ? { location: { '@type': 'Place', name: event.fields.venueName } }
              : {}),
          }}
        >
          <EventDetailPage event={event} />
        </CairnLayout>,
      );
    });

    // News
    router.get(p('/news'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const client = getClient(c);
      const [orgEntry, stories] = await Promise.all([
        client.getOrgProfile(locale),
        client.getNews(locale),
      ]);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath="/news"
          canonicalUrl={buildCanonical(c, locale, '/news')}
          title="News & Stories"
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
        >
          <NewsListPage
            stories={stories}
            locale={locale}
            defaultLocale={tenant.site.defaultLocale}
          />
        </CairnLayout>,
      );
    });

    router.get(p('/news/:slug'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const slug = c.req.param('slug');
      if (!slug) return c.text('Not found', 404);
      const client = getClient(c);
      const [orgEntry, story] = await Promise.all([
        client.getOrgProfile(locale),
        client.getNewsBySlug(locale, slug),
      ]);
      if (!story) return c.text('Story not found', 404);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath={`/news/${slug}`}
          canonicalUrl={buildCanonical(c, locale, `/news/${slug}`)}
          title={story.fields.title}
          description={story.fields.excerpt}
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
          jsonLd={{
            '@context': 'https://schema.org',
            '@type': 'NewsArticle',
            headline: story.fields.title,
            ...(story.fields.publishDate ? { datePublished: story.fields.publishDate } : {}),
          }}
        >
          <NewsDetailPage story={story} />
        </CairnLayout>,
      );
    });

    // Appeals
    router.get(p('/appeals'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const client = getClient(c);
      const [orgEntry, appeals] = await Promise.all([
        client.getOrgProfile(locale),
        client.getAppeals(locale),
      ]);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath="/appeals"
          canonicalUrl={buildCanonical(c, locale, '/appeals')}
          title="Fundraising Appeals"
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
        >
          <AppealsListPage
            appeals={appeals}
            locale={locale}
            defaultLocale={tenant.site.defaultLocale}
          />
        </CairnLayout>,
      );
    });

    router.get(p('/appeals/:slug'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const slug = c.req.param('slug');
      if (!slug) return c.text('Not found', 404);
      const client = getClient(c);
      const [orgEntry, appeal] = await Promise.all([
        client.getOrgProfile(locale),
        client.getAppealBySlug(locale, slug),
      ]);
      if (!appeal) return c.text('Appeal not found', 404);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath={`/appeals/${slug}`}
          canonicalUrl={buildCanonical(c, locale, `/appeals/${slug}`)}
          title={appeal.fields.title}
          description={appeal.fields.summary}
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
        >
          <AppealDetailPage appeal={appeal} org={orgEntry?.fields ?? null} />
        </CairnLayout>,
      );
    });

    // Team
    router.get(p('/team'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const client = getClient(c);
      const [orgEntry, members] = await Promise.all([
        client.getOrgProfile(locale),
        client.getTeam(locale),
      ]);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath="/team"
          canonicalUrl={buildCanonical(c, locale, '/team')}
          title="Trustees & Team"
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
        >
          <TeamPage members={members} />
        </CairnLayout>,
      );
    });

    // Policies
    router.get(p('/policies'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const client = getClient(c);
      const [orgEntry, policies] = await Promise.all([
        client.getOrgProfile(locale),
        client.getPolicies(locale),
      ]);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath="/policies"
          canonicalUrl={buildCanonical(c, locale, '/policies')}
          title="Policies & Annual Reports"
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
        >
          <PoliciesPage policies={policies} />
        </CairnLayout>,
      );
    });

    // About, Contact, Accessibility, Privacy
    router.get(p('/about'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const orgEntry = await getClient(c).getOrgProfile(locale);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath="/about"
          canonicalUrl={buildCanonical(c, locale, '/about')}
          title="About Us"
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
        >
          <AboutPage org={orgEntry?.fields ?? null} />
        </CairnLayout>,
      );
    });

    router.get(p('/contact'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const orgEntry = await getClient(c).getOrgProfile(locale);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath="/contact"
          canonicalUrl={buildCanonical(c, locale, '/contact')}
          title="Contact Us"
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
        >
          <ContactPage org={orgEntry?.fields ?? null} />
        </CairnLayout>,
      );
    });

    router.get(p('/accessibility'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const orgEntry = await getClient(c).getOrgProfile(locale);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath="/accessibility"
          canonicalUrl={buildCanonical(c, locale, '/accessibility')}
          title="Accessibility Statement"
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
        >
          <AccessibilityStatementPage org={orgEntry?.fields ?? null} />
        </CairnLayout>,
      );
    });

    router.get(p('/privacy'), async (c) => {
      const tenant = c.get('tenant');
      if (!tenant) return c.text('Not found', 404);
      const locale = resolveLocale(c);
      if (!locale) return c.text('Not found', 404);
      const orgEntry = await getClient(c).getOrgProfile(locale);
      applyPublicCacheHeaders(c);
      return c.html(
        <CairnLayout
          site={tenant.site}
          org={orgEntry?.fields ?? null}
          locale={locale}
          currentPath="/privacy"
          canonicalUrl={buildCanonical(c, locale, '/privacy')}
          title="Privacy Policy"
          cspNonce={c.get('cspNonce')}
          isPreview={c.get('isPreview')}
        >
          <PrivacyPolicyPage org={orgEntry?.fields ?? null} />
        </CairnLayout>,
      );
    });
  }

  // Register default locale at root + secondary UK locales (/gd, /cy)
  registerLocalizedRoutes('');
  for (const loc of SUPPORTED_SECONDARY_LOCALES) {
    registerLocalizedRoutes(`/${loc}`, loc);
  }

  return router;
}
