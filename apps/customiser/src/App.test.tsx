import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { SiteDetailResponse } from './types';

const MOCK_REGISTRARS = [
  {
    id: '123-reg',
    name: '123-reg',
    controlPanelUrl: 'https://www.123-reg.co.uk/secure/',
    apexStrategy: 'web_forwarding',
    summary: 'Popular UK registrar.',
  },
  {
    id: 'godaddy-uk',
    name: 'GoDaddy UK',
    controlPanelUrl: 'https://dcc.godaddy.com/',
    apexStrategy: 'web_forwarding',
    summary: 'GoDaddy UK guide.',
  },
  {
    id: 'ionos',
    name: 'IONOS UK',
    controlPanelUrl: 'https://my.ionos.co.uk/',
    apexStrategy: 'alias_or_redirect',
    summary: 'IONOS UK guide.',
  },
  {
    id: 'fasthosts',
    name: 'Fasthosts',
    controlPanelUrl: 'https://admin.fasthosts.co.uk/',
    apexStrategy: 'web_forwarding',
    summary: 'Fasthosts guide.',
  },
  {
    id: 'mythic-beasts',
    name: 'Mythic Beasts',
    controlPanelUrl: 'https://www.mythic-beasts.com/customer/',
    apexStrategy: 'alias_or_redirect',
    summary: 'Mythic Beasts guide.',
  },
  {
    id: 'namecheap',
    name: 'Namecheap',
    controlPanelUrl: 'https://ap.www.namecheap.com/',
    apexStrategy: 'alias_or_redirect',
    summary: 'Namecheap guide.',
  },
] as const;

const MOCK_SITE_DETAIL: SiteDetailResponse = {
  site: {
    id: 'site-1',
    subdomain: 'forth-pantry',
    kistBaseUrl: 'https://cms.kistcms.org.uk',
    kistSpaceSlug: 'forth-pantry',
    hasDeliveryKey: true,
    hasPreviewKey: true,
    hasWebhookSecret: true,
    defaultLocale: 'en-GB',
    enabledLocales: ['en-GB', 'gd'],
    themeConfig: {
      themeId: 'cairn',
      primaryColor: '#1B4D3E',
      showDonateCta: true,
      donateCtaLabel: 'Donate',
      showGiftAidBadge: true,
      headerWordmark: 'Forth Community Pantry',
      footerNote: 'SC049999',
      enabledSections: {
        services: true,
        events: true,
        news: true,
        appeals: true,
        team: true,
        policies: true,
      },
    },
    isActive: true,
    canonicalHost: 'forth-pantry.kistsites.org.uk',
    customDomains: [
      {
        id: 'dom-1',
        siteId: 'site-1',
        hostname: 'www.forthpantry.org.uk',
        isCanonical: false,
        status: 'pending',
        cloudflareHostnameId: 'cf-1',
        sslStatus: 'pending_validation',
        verificationTxtName: '_cf-custom-hostname.www.forthpantry.org.uk',
        verificationTxtValue: 'txt-token-123',
        lastCheckedAt: null,
        lastError: null,
        dnsVerifiedAt: null,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  themeConfig: {
    themeId: 'cairn',
    primaryColor: '#1B4D3E',
    showDonateCta: true,
    donateCtaLabel: 'Donate',
    showGiftAidBadge: true,
    headerWordmark: 'Forth Community Pantry',
    footerNote: 'SC049999',
    enabledSections: {
      services: true,
      events: true,
      news: true,
      appeals: true,
      team: true,
      policies: true,
    },
  },
  contrastReport: {
    primary: {
      valid: true,
      level: 'AAA',
      ratioOnSurface: 9.21,
      inkColor: '#FFFFFF',
      ratioWithInk: 9.75,
    },
    accent: null,
  },
  themes: [
    {
      id: 'cairn',
      name: 'Cairn',
      description: 'Warm Editorial charity theme',
      wcagTarget: 'AA',
    },
    {
      id: 'civic',
      name: 'Civic',
      description: 'GOV.UK-Inspired AAA theme',
      wcagTarget: 'AAA',
    },
    {
      id: 'beacon',
      name: 'Beacon',
      description: 'Campaign & Appeals theme',
      wcagTarget: 'AA',
    },
  ],
  customDomains: [
    {
      id: 'dom-1',
      siteId: 'site-1',
      hostname: 'www.forthpantry.org.uk',
      isCanonical: false,
      status: 'pending',
      cloudflareHostnameId: 'cf-1',
      sslStatus: 'pending_validation',
      verificationTxtName: '_cf-custom-hostname.www.forthpantry.org.uk',
      verificationTxtValue: 'txt-token-123',
      lastCheckedAt: null,
      lastError: null,
      dnsVerifiedAt: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ],
  canonicalHost: 'forth-pantry.kistsites.org.uk',
  fallbackOrigin: 'fallback.kistsites.org.uk',
  registrars: [...MOCK_REGISTRARS],
};

function setupMockFetch(options: { role?: 'admin' | 'editor'; pages?: Array<Record<string, unknown>> } = {}) {
  const role = options.role ?? 'admin';
  const pagesStore: Array<Record<string, unknown>> = options.pages ? [...options.pages] : [];
  const entriesStore: Array<Record<string, unknown>> = [
    {
      id: 'org-1',
      contentType: 'org_profile',
      slug: null,
      status: 'published',
      version: 1,
      fields: {
        name: { 'en-GB': 'Forth Community Pantry' },
        mission: { 'en-GB': 'Tackling local food insecurity.' },
        charityNumber: 'SC049999',
        email: 'hello@forthpantry.org.uk',
      },
    },
    {
      id: 'svc-1',
      contentType: 'support_service',
      slug: 'community-food-hub',
      status: 'published',
      version: 1,
      fields: {
        title: { 'en-GB': 'Community Food Hub' },
        summary: { 'en-GB': 'Fresh groceries every Tuesday and Friday.' },
      },
    },
  ];
  const assetsStore: Array<Record<string, unknown>> = [
    {
      id: 'asset-1',
      filename: 'pantry-hero.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 24000,
      width: 1200,
      height: 800,
      url: 'https://kistcms.uk/api/media/forth-pantry/asset-1',
      altText: { 'en-GB': 'Volunteers packing fresh produce boxes' },
      isDecorative: false,
      title: 'Pantry Volunteers',
      description: null,
    },
  ];

  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();

    if (url === '/auth/me') {
      return new Response(
        JSON.stringify({
          authenticated: true,
          userId: 'user-1',
          email: 'alex@forthpantry.org.uk',
          role,
          canManageDesign: role !== 'editor',
          siteId: 'site-1',
          spaceSlug: 'forth-pantry',
        }),
        { status: 200 },
      );
    }
    if (url === '/_admin/api/sites') {
      return new Response(JSON.stringify({ sites: [MOCK_SITE_DETAIL.site] }), { status: 200 });
    }
    if (url === '/_admin/api/sites/site-1') {
      return new Response(JSON.stringify(MOCK_SITE_DETAIL), { status: 200 });
    }
    if (url === '/_admin/api/sites/site-1/theme' && method === 'PUT') {
      const body = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({ site: MOCK_SITE_DETAIL.site, themeConfig: body }),
        { status: 200 },
      );
    }
    if (url.startsWith('/_admin/api/sites/site-1/cms/convert-homepage') && method === 'POST') {
      const existing = pagesStore.find((p) => p.slug === 'home');
      const homeEntry = existing ?? {
        id: 'page-home',
        contentType: 'page',
        slug: 'home',
        status: 'published',
        version: 1,
        fields: {
          title: { 'en-GB': 'Home' },
          slug: 'home',
          summary: { 'en-GB': 'Welcome to Forth Community Pantry' },
          sections: {
            'en-GB': [
              {
                type: 'hero',
                heading: 'Forth Community Pantry',
                intro: 'Tackling local food insecurity.',
              },
            ],
          },
          showInNav: false,
        },
      };
      if (!existing) pagesStore.push(homeEntry);
      return new Response(JSON.stringify({ entry: homeEntry, created: !existing }), { status: 200 });
    }
    if (url.startsWith('/_admin/api/sites/site-1/cms/entries') && method === 'GET') {
      const parsed = new URL(url, 'https://sites.kistcms.uk');
      if (parsed.pathname.endsWith('/revisions')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      const ct = parsed.searchParams.get('contentType');
      const items = ct === 'page' ? pagesStore : entriesStore.filter((e) => !ct || e.contentType === ct);
      return new Response(JSON.stringify({ items, total: items.length }), { status: 200 });
    }
    if (url === '/_admin/api/sites/site-1/cms/entries' && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as {
        contentType: string;
        slug?: string | null;
        fields: Record<string, unknown>;
      };
      const created = {
        id: `new-${Date.now()}`,
        contentType: body.contentType,
        slug: body.slug ?? null,
        status: 'draft',
        version: 1,
        fields: body.fields,
      };
      if (body.contentType === 'page') pagesStore.push(created);
      else entriesStore.push(created);
      return new Response(JSON.stringify({ entry: created }), { status: 201 });
    }
    const patchMatch = url.match(/^\/_admin\/api\/sites\/site-1\/cms\/entries\/([^/]+)$/);
    if (patchMatch && method === 'PATCH') {
      const id = decodeURIComponent(patchMatch[1]!);
      const body = JSON.parse(String(init?.body)) as { slug?: string | null; fields: Record<string, unknown> };
      const target = [...pagesStore, ...entriesStore].find((e) => e.id === id);
      if (target) {
        target.fields = { ...(target.fields as Record<string, unknown>), ...body.fields };
        if (body.slug !== undefined) target.slug = body.slug;
        target.version = Number(target.version ?? 1) + 1;
        return new Response(JSON.stringify({ entry: target }), { status: 200 });
      }
      return new Response(JSON.stringify({ entry: { id, status: 'draft', version: 2, fields: body.fields } }), { status: 200 });
    }
    const pubMatch = url.match(/^\/_admin\/api\/sites\/site-1\/cms\/entries\/([^/]+)\/publish$/);
    if (pubMatch && method === 'POST') {
      const id = decodeURIComponent(pubMatch[1]!);
      const target = [...pagesStore, ...entriesStore].find((e) => e.id === id);
      if (target) {
        target.status = 'published';
        return new Response(JSON.stringify({ entry: target }), { status: 200 });
      }
      return new Response(JSON.stringify({ entry: { id, status: 'published', version: 1, fields: {} } }), { status: 200 });
    }
    if (url.startsWith('/_admin/api/sites/site-1/cms/assets') && method === 'GET') {
      return new Response(JSON.stringify({ items: assetsStore, total: assetsStore.length }), { status: 200 });
    }
    if (url === '/_admin/api/sites/site-1/cms/assets' && method === 'POST') {
      const created = {
        id: `asset-${Date.now()}`,
        filename: 'new.png',
        mimeType: 'image/png',
        sizeBytes: 1200,
        width: 400,
        height: 400,
        url: 'https://kistcms.uk/api/media/forth-pantry/new',
        altText: { 'en-GB': 'Community garden beds' },
        isDecorative: false,
        title: 'Garden',
        description: null,
      };
      assetsStore.push(created);
      return new Response(JSON.stringify({ asset: created }), { status: 201 });
    }
    if (url.startsWith('/_admin/api/registrars?')) {
      return new Response(
        JSON.stringify({
          registrars: MOCK_REGISTRARS,
          fallbackOrigin: 'fallback.kistsites.org.uk',
          guide: {
            registrar: MOCK_REGISTRARS[0],
            apexDomain: 'forthpantry.org.uk',
            wwwHostname: 'www.forthpantry.org.uk',
            fallbackOrigin: 'fallback.kistsites.org.uk',
            records: [
              {
                type: 'CNAME',
                host: 'www',
                fullName: 'www.forthpantry.org.uk',
                value: 'fallback.kistsites.org.uk',
                ttl: 'Auto',
                purpose: 'Routes website traffic',
              },
              {
                type: 'TXT',
                host: '_cf-custom-hostname.www',
                fullName: '_cf-custom-hostname.www.forthpantry.org.uk',
                value: 'txt-token-123',
                ttl: 'Auto',
                purpose: 'Verifies SSL certificate',
              },
            ],
            wwwSteps: ['Log in to 123-reg and add the CNAME record.'],
            apexSteps: ['Enable Web Forwarding from forthpantry.org.uk to https://www.forthpantry.org.uk.'],
            propagationNote: 'DNS changes usually take 5 to 30 minutes.',
          },
          volunteerEmail: {
            subject: 'DNS update request for Forth Community Pantry website (www.forthpantry.org.uk)',
            body: 'Hello, please point www.forthpantry.org.uk to fallback.kistsites.org.uk.',
          },
        }),
        { status: 200 },
      );
    }
    if (url === '/_admin/api/sites/site-1/domains/dom-1/verify' && method === 'POST') {
      return new Response(
        JSON.stringify({
          domain: {
            ...MOCK_SITE_DETAIL.customDomains[0],
            status: 'active',
            sslStatus: 'active',
          },
          verification: {
            status: 'active',
            label: 'Live over HTTPS',
            message: 'Domain is live over HTTPS.',
          },
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ error: `Unhandled ${url}` }), { status: 404 });
  });

  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, writeText, pagesStore, entriesStore };
}

describe('Site Customiser SPA', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('switches themes and updates live preview iframe src', async () => {
    setupMockFetch();
    render(<App />);

    const iframe = (await screen.findByTitle('Live site preview')) as HTMLIFrameElement;
    expect(iframe.src).toContain('/_admin/preview/site-1');
    expect(iframe.src).toContain('themeId=cairn');

    const civicRadio = screen.getByRole('radio', { name: /Civic/i });
    fireEvent.click(civicRadio);
    expect(iframe.src).toContain('themeId=civic');

    const beaconRadio = screen.getByRole('radio', { name: /Beacon/i });
    fireEvent.click(beaconRadio);
    expect(iframe.src).toContain('themeId=beacon');
  });

  it('enforces hard client-side WCAG 2.1 contrast block on low-contrast colours and enables save on accessible colours', async () => {
    setupMockFetch();
    render(<App />);

    const hexInput = await screen.findByLabelText('Primary brand colour');
    const saveBtn = screen.getByRole('button', { name: /Save appearance/i }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);
    expect(screen.getByText('AAA Pass')).toBeTruthy();

    // Enter failing low-contrast colour (#FFFF00)
    fireEvent.change(hexInput, { target: { value: '#FFFF00' } });
    expect(screen.getByText('FAIL < 4.5:1')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Accessibility check failed');
    expect(saveBtn.disabled).toBe(true);

    // Restore accessible colour (#0B3D91)
    fireEvent.change(hexInput, { target: { value: '#0B3D91' } });
    expect(screen.getByText('AAA Pass')).toBeTruthy();
    expect(saveBtn.disabled).toBe(false);
  });

  it('updates live preview iframe src when Donate CTA label or header wordmark changes', async () => {
    setupMockFetch();
    render(<App />);

    const iframe = (await screen.findByTitle('Live site preview')) as HTMLIFrameElement;
    const wordmarkInput = screen.getByLabelText('Header wordmark');
    const donateInput = screen.getByLabelText('Donate button label');

    fireEvent.change(wordmarkInput, { target: { value: 'Edinburgh Community Pantry' } });
    fireEvent.change(donateInput, { target: { value: 'Support Us' } });

    expect(iframe.src).toContain('headerWordmark=Edinburgh+Community+Pantry');
    expect(iframe.src).toContain('donateCtaLabel=Support+Us');
  });

  it('renders UK Registrar Domain Wizard with all 6 UK registrars, CNAME/TXT copy buttons, live DNS check, and IT volunteer email copy', async () => {
    const { writeText } = setupMockFetch();
    render(<App />);

    const domainsTab = await screen.findByRole('tab', { name: /Custom Domains/i });
    fireEvent.click(domainsTab);

    const select = (await screen.findByLabelText(
      'Select your UK domain registrar',
    )) as HTMLSelectElement;
    const optionTexts = Array.from(select.options).map((o) => o.textContent);
    expect(optionTexts).toEqual([
      '123-reg',
      'GoDaddy UK',
      'IONOS UK',
      'Fasthosts',
      'Mythic Beasts',
      'Namecheap',
    ]);

    // CNAME & TXT copy buttons appear once guide loads
    const copyCnameBtn = await screen.findByRole('button', { name: 'Copy CNAME' });
    const copyTxtBtn = screen.getByRole('button', { name: 'Copy TXT' });
    fireEvent.click(copyCnameBtn);
    expect(writeText).toHaveBeenCalledWith('fallback.kistsites.org.uk');
    fireEvent.click(copyTxtBtn);
    expect(writeText).toHaveBeenCalledWith('txt-token-123');

    // IT volunteer email copy button
    const volunteerBtn = screen.getByRole('button', {
      name: /Copy email for your IT volunteer/i,
    });
    fireEvent.click(volunteerBtn);
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining('DNS update request for Forth Community Pantry'),
    );

    // Live DNS Check updates status pill to Live over HTTPS
    const checkDnsBtn = screen.getByRole('button', { name: 'Check DNS' });
    fireEvent.click(checkDnsBtn);
    await waitFor(() => {
      expect(screen.getByText('Live over HTTPS')).toBeTruthy();
    });
  });

  it('adds a custom nav link with only non-empty labels and saves cleanly', async () => {
    const { fetchMock } = setupMockFetch();
    render(<App />);

    const addLinkBtn = await screen.findByRole('button', { name: '+ Add link' });
    fireEvent.click(addLinkBtn);

    const saveBtn = screen.getByRole('button', { name: /Save appearance/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(screen.getByText('Appearance saved and published.')).toBeTruthy();
    });

    const putCall = fetchMock.mock.calls.find(
      ([url, init]) => url === '/_admin/api/sites/site-1/theme' && init?.method === 'PUT',
    );
    expect(putCall).toBeTruthy();
    const sentBody = JSON.parse(String(putCall![1]?.body)) as {
      navItems?: Array<{ href: string; labels: Record<string, string> }>;
    };
    expect(sentBody.navItems).toHaveLength(1);
    expect(sentBody.navItems![0]!.labels).toEqual({ 'en-GB': 'New link' });
    for (const val of Object.values(sentBody.navItems![0]!.labels)) {
      expect(val.trim().length).toBeGreaterThan(0);
    }
  });

  it('renders Edit Content in Kist CMS button linking to the paired Kist CMS space editor', async () => {
    setupMockFetch();
    render(<App />);

    const cmsBtn = await screen.findByRole('link', { name: /Edit Content in Kist CMS/i });
    expect(cmsBtn.getAttribute('href')).toBe(
      `${MOCK_SITE_DETAIL.site.kistBaseUrl.replace(/\/+$/, '')}/entries?space=${encodeURIComponent(MOCK_SITE_DETAIL.site.kistSpaceSlug)}`,
    );
    expect(cmsBtn.getAttribute('target')).toBeNull();
  });

  it('shows Convert to page only on the default Homepage row in Pages and converts it to a standard page', async () => {
    const { fetchMock } = setupMockFetch();
    render(<App />);

    // Charity Profile no longer shows Convert to page
    const profileTab = await screen.findByRole('tab', { name: 'Charity Profile' });
    fireEvent.click(profileTab);
    expect(screen.queryByRole('button', { name: 'Convert to page' })).toBeNull();

    // Pages tab shows it strictly on the default Homepage (/) row
    const pagesTab = screen.getByRole('tab', { name: 'Pages' });
    fireEvent.click(pagesTab);
    expect(await screen.findByText(/Auto-populated default/i)).toBeTruthy();

    const convertBtn = await screen.findByRole('button', { name: 'Convert to page' });
    fireEvent.click(convertBtn);

    await waitFor(() => {
      const convertCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          url === '/_admin/api/sites/site-1/cms/convert-homepage' &&
          (init?.method ?? 'GET').toUpperCase() === 'POST',
      );
      expect(convertCall).toBeTruthy();
    });

    // Switches into editing the converted homepage
    expect(await screen.findByText(/Editing: Homepage \(\/\)/i)).toBeTruthy();
  });

  it('allows adding a block in the Page Builder and updates preview path', async () => {
    setupMockFetch({
      pages: [
        {
          id: 'page-about',
          contentType: 'page',
          slug: 'about-us',
          status: 'published',
          version: 1,
          fields: {
            title: { 'en-GB': 'About Us' },
            slug: 'about-us',
            sections: { 'en-GB': [{ type: 'hero', heading: 'About Forth Pantry', intro: '' }] },
          },
        },
      ],
    });
    render(<App />);

    fireEvent.click(await screen.findByRole('tab', { name: 'Pages' }));
    const pageItem = await screen.findByRole('button', { name: /About Us/i });
    fireEvent.click(pageItem);

    expect(screen.getByLabelText('Preview path').textContent).toBe('/about-us');

    fireEvent.click(screen.getByRole('button', { name: '+ Add block' }));
    const iframe = screen.getByTitle('Live site preview') as HTMLIFrameElement;
    expect(iframe.src).toContain('path=%2Fabout-us');
  });

  it('creates and publishes an entry in Content Collections', async () => {
    const { fetchMock } = setupMockFetch();
    render(<App />);

    fireEvent.click(await screen.findByRole('tab', { name: 'Content' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Services' }));
    expect(await screen.findByText('Community Food Hub')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /\+ New/i }));
    const titleInput = await screen.findByLabelText(/Service Name/i);
    fireEvent.change(titleInput, { target: { value: 'Winter Warm Space' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save & Publish' }));

    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          url === '/_admin/api/sites/site-1/cms/entries' &&
          (init?.method ?? 'GET').toUpperCase() === 'POST',
      );
      expect(postCall).toBeTruthy();
      const pubCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          typeof url === 'string' &&
          url.endsWith('/publish') &&
          (init?.method ?? 'GET').toUpperCase() === 'POST',
      );
      expect(pubCall).toBeTruthy();
    });
  });

  it('enforces WCAG alt text on image uploads in the Media Library unless marked decorative', async () => {
    const { fetchMock } = setupMockFetch();
    render(<App />);

    fireEvent.click(await screen.findByRole('tab', { name: 'Media' }));
    expect(await screen.findByText('Pantry Volunteers')).toBeTruthy();

    const fileInput = screen.getByLabelText(/Image or PDF/i) as HTMLInputElement;
    const file = new File(['abc'], 'garden.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    // Attempt upload without alt text
    fireEvent.click(screen.getByRole('button', { name: 'Upload File' }));
    expect((await screen.findByRole('alert')).textContent).toContain('alt text');

    // Mark decorative and retry
    fireEvent.click(screen.getByLabelText(/Decorative image/i));
    fireEvent.click(screen.getByRole('button', { name: 'Upload File' }));

    await waitFor(() => {
      const uploadCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          url === '/_admin/api/sites/site-1/cms/assets' &&
          (init?.method ?? 'GET').toUpperCase() === 'POST',
      );
      expect(uploadCall).toBeTruthy();
    });
  });

  it('hides Appearance & Brand and Custom Domains tabs for charity editor role', async () => {
    setupMockFetch({ role: 'editor' });
    render(<App />);

    expect(await screen.findByRole('tab', { name: 'Charity Profile' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Pages' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Content' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Media' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Appearance & Brand/i })).toBeNull();
    expect(screen.queryByRole('tab', { name: /Custom Domains/i })).toBeNull();
  });

  it('toggles preview Edit mode, handles browse navigation, opens LinkEditorModal, and deep-links to content', async () => {
    const { fetchMock } = setupMockFetch();
    render(<App />);

    const iframe = (await screen.findByTitle('Live site preview')) as HTMLIFrameElement;
    const editBtn = screen.getByRole('button', { name: 'Edit' });
    expect(editBtn.getAttribute('aria-pressed')).toBe('false');

    // Toggle Edit mode ON
    fireEvent.click(editBtn);
    expect(screen.getByRole('button', { name: 'Done editing' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/Edit mode active/i)).toBeTruthy();

    // Browse navigation message from preview iframe updates previewPath and iframe src
    fireEvent(
      window,
      new MessageEvent('message', {
        origin: window.location.origin,
        data: { type: 'kist-preview:navigate', path: '/services' },
      }),
    );
    await waitFor(() => {
      expect(screen.getByLabelText('Preview path').textContent).toBe('/services');
      expect(iframe.src).toContain('path=%2Fservices');
    });

    // Clicking Donate CTA in edit mode opens LinkEditorModal and saves to theme API
    fireEvent(
      window,
      new MessageEvent('message', {
        origin: window.location.origin,
        data: {
          type: 'kist-preview:edit-link',
          target: { kind: 'donate_cta', label: 'Donate', href: 'https://donate.example.org' },
        },
      }),
    );
    const dialog = await screen.findByRole('dialog');
    const labelInput = within(dialog).getByLabelText(/Label/i);
    fireEvent.change(labelInput, { target: { value: 'Give Today' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save & Publish' }));

    await waitFor(() => {
      const themeCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          url === '/_admin/api/sites/site-1/theme' &&
          (init?.method ?? 'GET').toUpperCase() === 'PUT',
      );
      expect(themeCall).toBeTruthy();
      expect(String(themeCall![1]?.body)).toContain('Give Today');
    });

    // Clicking a Service card/image in edit mode jumps straight to Content -> Services -> entry
    // WITHOUT navigating the preview iframe away from /services
    fireEvent(
      window,
      new MessageEvent('message', {
        origin: window.location.origin,
        data: {
          type: 'kist-preview:edit-target',
          target: {
            tab: 'content',
            collectionId: 'support_service',
            entrySlug: 'community-food-hub',
          },
        },
      }),
    );
    expect(await screen.findByDisplayValue('Community Food Hub')).toBeTruthy();
    expect(screen.getByLabelText('Preview path').textContent).toBe('/services');
  });

  it('supports screen dimension presets, custom sizes, rotation, fill pane, and zoom mode', async () => {
    setupMockFetch();
    render(<App />);

    // Default renders at real Desktop 1280 x 800
    const iframe = (await screen.findByTitle('Live site preview')) as HTMLIFrameElement;
    expect(iframe.getAttribute('data-preview-width')).toBe('1280');
    expect(iframe.getAttribute('data-preview-height')).toBe('800');
    expect(iframe.style.width).toBe('1280px');
    expect(iframe.style.height).toBe('800px');

    const toolbar = screen.getByRole('toolbar', { name: 'Preview screen dimensions' });
    const presetSelect = screen.getByLabelText('Screen size preset') as HTMLSelectElement;
    const widthInput = screen.getByLabelText('Preview width in pixels') as HTMLInputElement;
    const heightInput = screen.getByLabelText('Preview height in pixels') as HTMLInputElement;
    const rotateBtn = screen.getByRole('button', { name: 'Rotate screen orientation' });

    // Quick preset buttons: Wide, Tablet, Mobile
    fireEvent.click(screen.getByRole('button', { name: 'Wide' }));
    expect(iframe.getAttribute('data-preview-width')).toBe('1440');
    expect(iframe.getAttribute('data-preview-height')).toBe('900');
    expect(presetSelect.value).toBe('wide');

    fireEvent.click(screen.getByRole('button', { name: 'Tablet' }));
    expect(iframe.getAttribute('data-preview-width')).toBe('768');
    expect(iframe.getAttribute('data-preview-height')).toBe('1024');
    expect(presetSelect.value).toBe('tablet');

    // Rotate swaps width and height
    fireEvent.click(rotateBtn);
    expect(iframe.getAttribute('data-preview-width')).toBe('1024');
    expect(iframe.getAttribute('data-preview-height')).toBe('768');
    expect(presetSelect.value).toBe('custom');

    fireEvent.click(screen.getByRole('button', { name: 'Mobile' }));
    expect(iframe.getAttribute('data-preview-width')).toBe('390');
    expect(iframe.getAttribute('data-preview-height')).toBe('844');

    // Select dropdown: Small Mobile (320 x 568)
    fireEvent.change(presetSelect, { target: { value: 'mobile-sm' } });
    expect(iframe.getAttribute('data-preview-width')).toBe('320');
    expect(iframe.getAttribute('data-preview-height')).toBe('568');

    // Custom dimensions switch preset to custom
    fireEvent.change(widthInput, { target: { value: '1024' } });
    fireEvent.change(heightInput, { target: { value: '640' } });
    expect(iframe.getAttribute('data-preview-width')).toBe('1024');
    expect(iframe.getAttribute('data-preview-height')).toBe('640');
    expect(presetSelect.value).toBe('custom');

    // Zoom toggle: 100% vs Fit
    const actualBtn = screen.getByRole('button', { name: '100%' });
    const fitBtn = toolbar.querySelector('[aria-label="Preview zoom"] button') as HTMLButtonElement;
    expect(fitBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(actualBtn);
    expect(actualBtn.getAttribute('aria-pressed')).toBe('true');
    expect(fitBtn.getAttribute('aria-pressed')).toBe('false');
    expect(iframe.getAttribute('data-preview-scale')).toBe('1.000');

    // Fill preview pane disables width/height/rotate/zoom controls and removes fixed width
    fireEvent.change(presetSelect, { target: { value: 'fit' } });
    const fillIframe = screen.getByTitle('Live site preview') as HTMLIFrameElement;
    expect(fillIframe.getAttribute('data-preview-mode')).toBe('fit');
    expect(widthInput.disabled).toBe(true);
    expect(heightInput.disabled).toBe(true);
    expect((rotateBtn as HTMLButtonElement).disabled).toBe(true);
  });
});



