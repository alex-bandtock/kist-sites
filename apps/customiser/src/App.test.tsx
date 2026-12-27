import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

function setupMockFetch() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/_admin/api/sites') {
      return new Response(JSON.stringify({ sites: [MOCK_SITE_DETAIL.site] }), { status: 200 });
    }
    if (url === '/_admin/api/sites/site-1') {
      return new Response(JSON.stringify(MOCK_SITE_DETAIL), { status: 200 });
    }
    if (url === '/_admin/api/sites/site-1/theme' && init?.method === 'PUT') {
      const body = JSON.parse(String(init.body));
      return new Response(
        JSON.stringify({ site: MOCK_SITE_DETAIL.site, themeConfig: body }),
        { status: 200 },
      );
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
    if (url === '/_admin/api/sites/site-1/domains/dom-1/verify' && init?.method === 'POST') {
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
  return { fetchMock, writeText };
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
    expect(cmsBtn.getAttribute('target')).toBe('_blank');
    expect(cmsBtn.getAttribute('rel')).toContain('noopener');
  });
});

