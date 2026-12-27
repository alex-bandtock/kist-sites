import { normalizeHost } from '../middleware/host.js';

export type UkRegistrarId =
  | '123-reg'
  | 'godaddy-uk'
  | 'ionos'
  | 'fasthosts'
  | 'mythic-beasts'
  | 'namecheap';

export interface UkRegistrarInfo {
  id: UkRegistrarId;
  name: string;
  controlPanelUrl: string;
  apexStrategy: 'web_forwarding' | 'alias_or_redirect';
  summary: string;
}

export const UK_REGISTRARS: readonly UkRegistrarInfo[] = [
  {
    id: '123-reg',
    name: '123-reg',
    controlPanelUrl: 'https://www.123-reg.co.uk/secure/',
    apexStrategy: 'web_forwarding',
    summary: 'Popular UK registrar; uses CNAME for www and Web Forwarding for the root domain.',
  },
  {
    id: 'godaddy-uk',
    name: 'GoDaddy UK',
    controlPanelUrl: 'https://dcc.godaddy.com/',
    apexStrategy: 'web_forwarding',
    summary: 'Uses CNAME for www and Domain Forwarding (301 permanent) for the root domain.',
  },
  {
    id: 'ionos',
    name: 'IONOS UK',
    controlPanelUrl: 'https://my.ionos.co.uk/',
    apexStrategy: 'alias_or_redirect',
    summary: 'Supports CNAME for www and either Domain Redirect or ALIAS for the root domain.',
  },
  {
    id: 'fasthosts',
    name: 'Fasthosts',
    controlPanelUrl: 'https://admin.fasthosts.co.uk/',
    apexStrategy: 'web_forwarding',
    summary: 'UK-hosted registrar; uses CNAME for www and Web Forwarding for the root domain.',
  },
  {
    id: 'mythic-beasts',
    name: 'Mythic Beasts',
    controlPanelUrl: 'https://www.mythic-beasts.com/customer/',
    apexStrategy: 'alias_or_redirect',
    summary: 'UK ISP favourite; supports CNAME for www and ANAME/ALIAS records at the root domain.',
  },
  {
    id: 'namecheap',
    name: 'Namecheap',
    controlPanelUrl: 'https://ap.www.namecheap.com/',
    apexStrategy: 'alias_or_redirect',
    summary: 'Supports CNAME for www and URL Redirect Record (301) or ALIAS at the root domain.',
  },
] as const;

export interface DnsRecordInstruction {
  type: 'CNAME' | 'TXT';
  host: string;
  fullName: string;
  value: string;
  ttl: string;
  purpose: string;
}

export interface RegistrarDnsGuide {
  registrar: UkRegistrarInfo;
  apexDomain: string;
  wwwHostname: string;
  fallbackOrigin: string;
  records: DnsRecordInstruction[];
  wwwSteps: string[];
  apexSteps: string[];
  propagationNote: string;
}

export interface RegistrarGuideParams {
  hostname: string;
  fallbackOrigin?: string;
  txtName?: string | null;
  txtValue?: string | null;
}

const DEFAULT_FALLBACK_ORIGIN = 'fallback.kistsites.org.uk';

function splitWwwAndApex(rawHostname: string): { apexDomain: string; wwwHostname: string } {
  const normalized = normalizeHost(rawHostname) ?? rawHostname.trim().toLowerCase();
  if (normalized.startsWith('www.')) {
    return {
      apexDomain: normalized.slice(4),
      wwwHostname: normalized,
    };
  }
  return {
    apexDomain: normalized,
    wwwHostname: `www.${normalized}`,
  };
}

function relativeTxtHost(txtName: string, apexDomain: string): string {
  const clean = txtName.trim().replace(/\.$/, '').toLowerCase();
  const suffix = `.${apexDomain}`;
  if (clean.endsWith(suffix)) {
    return clean.slice(0, -suffix.length);
  }
  return clean;
}

function buildRegistrarSteps(
  registrarId: UkRegistrarId,
  apexDomain: string,
  wwwHostname: string,
  fallbackOrigin: string,
  txtRecord?: DnsRecordInstruction,
): { wwwSteps: string[]; apexSteps: string[] } {
  const txtStep = txtRecord
    ? `Add a TXT record with Host/Name "${txtRecord.host}" and Value "${txtRecord.value}" to verify domain ownership for automatic HTTPS.`
    : null;

  switch (registrarId) {
    case '123-reg':
      return {
        wwwSteps: [
          `Sign in to your 123-reg Control Panel and select "${apexDomain}" under Manage Domain Names.`,
          'Open "Manage DNS" and switch to the "Advanced DNS" tab.',
          `Find any existing A or CNAME record for "www" and delete it, then add a new CNAME record: Hostname = "www", Destination = "${fallbackOrigin}" (add a trailing dot if prompted).`,
          ...(txtStep ? [txtStep] : []),
          'Click "Update DNS" to save your changes.',
        ],
        apexSteps: [
          `In the 123-reg Control Panel for "${apexDomain}", open "Web Forwarding".`,
          `Choose "Permanent redirect (301)" from "http://${apexDomain}" to "https://${wwwHostname}".`,
          'Save the forwarding rule so visitors who omit "www." are redirected securely to your charity website.',
        ],
      };

    case 'godaddy-uk':
      return {
        wwwSteps: [
          `Sign in to your GoDaddy UK Domain Portfolio and select "${apexDomain}".`,
          'Select the "DNS" tab to view your DNS Records.',
          `Edit (or add) the CNAME record with Name = "www", Value = "${fallbackOrigin}", and TTL = Default (1 Hour).`,
          ...(txtStep ? [txtStep] : []),
          'Click "Save" to apply your DNS record.',
        ],
        apexSteps: [
          'In the same DNS page, scroll down to the "Forwarding" section and click "Add Forwarding" next to Domain.',
          `Select "https://" and enter "${wwwHostname}" as the destination URL.`,
          'Choose "Permanent (301)" as the Forward type and click "Save".',
        ],
      };

    case 'ionos':
      return {
        wwwSteps: [
          `Log in to IONOS UK and go to "Domains & SSL", then click the gear icon next to "${apexDomain}" and choose "DNS".`,
          'Click "Add Record" and choose type "CNAME".',
          `Set Host Name = "www" and Points to = "${fallbackOrigin}", then save.`,
          ...(txtStep ? [txtStep] : []),
        ],
        apexSteps: [
          `In IONOS "Domains & SSL", open "${apexDomain}" and choose "Adjust Destination" -> "Forward Domain".`,
          `Enter "https://${wwwHostname}" as the redirect destination and select "HTTP Redirect (301)".`,
          `Alternatively, if your IONOS plan offers ALIAS records, you may add an ALIAS record at "@" pointing to "${fallbackOrigin}".`,
        ],
      };

    case 'fasthosts':
      return {
        wwwSteps: [
          `Sign in to your Fasthosts Control Panel and open "Domain Names" -> "${apexDomain}".`,
          'Click "Configure Advanced DNS" (or "DNS" -> "Manage DNS").',
          `Remove any conflicting "www" A record, then add a CNAME record: Host = "www", Points to = "${fallbackOrigin}".`,
          ...(txtStep ? [txtStep] : []),
          'Click "Save" to publish your changes.',
        ],
        apexSteps: [
          `In Fasthosts under "${apexDomain}", open "Web Forwarding".`,
          `Set up a 301 Permanent Redirect from "${apexDomain}" to "https://${wwwHostname}".`,
          'Save the forwarding settings so root-domain visitors land on your secure www address.',
        ],
      };

    case 'mythic-beasts':
      return {
        wwwSteps: [
          `Sign in to the Mythic Beasts Customer Control Panel and open "Domains" -> "${apexDomain}" -> "DNS".`,
          `Add (or update) a CNAME record with Host = "www", Type = "CNAME", and Data = "${fallbackOrigin}".`,
          ...(txtStep ? [txtStep] : []),
          'Click "Save" to apply the zone update.',
        ],
        apexSteps: [
          `Mythic Beasts supports ANAME (ALIAS) records at the zone apex. In the same DNS table, add an ANAME record with Host = "@" (or blank) pointing to "${fallbackOrigin}".`,
          `Kist Sites will automatically issue HTTPS for both "${apexDomain}" and "${wwwHostname}" and 301-redirect visitors to your chosen canonical address.`,
        ],
      };

    case 'namecheap':
      return {
        wwwSteps: [
          `Sign in to Namecheap, go to "Domain List", and click "Manage" next to "${apexDomain}".`,
          'Open the "Advanced DNS" tab.',
          `Update or add a CNAME Record with Host = "www", Value = "${fallbackOrigin}", and TTL = Automatic.`,
          ...(txtStep ? [txtStep] : []),
          'Click the green tick icon to save each record.',
        ],
        apexSteps: [
          `In "Advanced DNS", add a "URL Redirect Record" with Host = "@", Value = "https://${wwwHostname}", and Type = "Permanent (301)".`,
          `Alternatively, you can add an "ALIAS Record" with Host = "@" pointing to "${fallbackOrigin}" and register "${apexDomain}" in Kist Sites as well.`,
        ],
      };
  }
}

export function getRegistrarDnsGuide(
  registrarId: UkRegistrarId,
  params: RegistrarGuideParams,
): RegistrarDnsGuide {
  const registrar = UK_REGISTRARS.find((r) => r.id === registrarId);
  if (!registrar) {
    throw new Error(`Unsupported UK registrar: ${registrarId}`);
  }

  const fallbackOrigin = params.fallbackOrigin?.trim() || DEFAULT_FALLBACK_ORIGIN;
  const { apexDomain, wwwHostname } = splitWwwAndApex(params.hostname);

  const records: DnsRecordInstruction[] = [
    {
      type: 'CNAME',
      host: 'www',
      fullName: wwwHostname,
      value: fallbackOrigin,
      ttl: 'Automatic (or 300s)',
      purpose: 'Routes your charity website traffic to Kist Sites with automatic HTTPS.',
    },
  ];

  let txtRecord: DnsRecordInstruction | undefined;
  if (params.txtName?.trim() && params.txtValue?.trim()) {
    const fullTxtName = params.txtName.trim().replace(/\.$/, '');
    txtRecord = {
      type: 'TXT',
      host: relativeTxtHost(fullTxtName, apexDomain),
      fullName: fullTxtName,
      value: params.txtValue.trim(),
      ttl: 'Automatic (or 300s)',
      purpose: 'Verifies domain ownership so your free HTTPS certificate can be issued.',
    };
    records.push(txtRecord);
  }

  const { wwwSteps, apexSteps } = buildRegistrarSteps(
    registrarId,
    apexDomain,
    wwwHostname,
    fallbackOrigin,
    txtRecord,
  );

  return {
    registrar,
    apexDomain,
    wwwHostname,
    fallbackOrigin,
    records,
    wwwSteps,
    apexSteps,
    propagationNote:
      'DNS changes usually take 5 to 30 minutes to appear, though some UK registrars can take up to 24 hours. Use the "Check DNS now" button in Kist Sites to verify progress.',
  };
}

export interface VolunteerDnsEmailParams {
  charityName: string;
  hostname: string;
  fallbackOrigin?: string;
  txtName?: string | null;
  txtValue?: string | null;
  registrarId?: UkRegistrarId;
  senderName?: string;
}

export interface VolunteerDnsEmail {
  subject: string;
  body: string;
}

/**
 * Generates a plain-English email that a charity administrator can copy and send
 * to an IT volunteer or web agency to update DNS records without sharing passwords.
 */
export function generateVolunteerDnsEmail(params: VolunteerDnsEmailParams): VolunteerDnsEmail {
  const fallbackOrigin = params.fallbackOrigin?.trim() || DEFAULT_FALLBACK_ORIGIN;
  const { apexDomain, wwwHostname } = splitWwwAndApex(params.hostname);
  const registrar = params.registrarId
    ? UK_REGISTRARS.find((r) => r.id === params.registrarId)
    : undefined;

  const subject = `DNS update request for ${params.charityName} website (${wwwHostname})`;

  const lines: string[] = [
    'Hello,',
    '',
    `We are connecting the ${params.charityName} website to Kist Sites and need a quick DNS update for ${apexDomain}${registrar ? ` (registered with ${registrar.name})` : ''}.`,
    '',
    '1. Point www to Kist Sites (CNAME record):',
    `   Type:  CNAME`,
    `   Host:  www (${wwwHostname})`,
    `   Value: ${fallbackOrigin}`,
    '   TTL:   Automatic (or 300 seconds)',
  ];

  if (params.txtName?.trim() && params.txtValue?.trim()) {
    const fullTxt = params.txtName.trim().replace(/\.$/, '');
    lines.push(
      '',
      '2. Add domain verification TXT record (for automatic HTTPS):',
      `   Type:  TXT`,
      `   Host:  ${relativeTxtHost(fullTxt, apexDomain)} (${fullTxt})`,
      `   Value: ${params.txtValue.trim()}`,
      '   TTL:   Automatic (or 300 seconds)',
    );
  }

  const apexStepNum = params.txtName?.trim() && params.txtValue?.trim() ? '3' : '2';
  lines.push(
    '',
    `${apexStepNum}. Redirect the root domain (${apexDomain}) to https://${wwwHostname}:`,
    `   Please set up a 301 permanent redirect (Web Forwarding) from ${apexDomain} to https://${wwwHostname} (or add an ALIAS/ANAME record for "@" pointing to ${fallbackOrigin} if your registrar supports it).`,
    '',
    'Important: Please do not change any MX or email-related TXT records (SPF/DKIM/DMARC), as this update is only for the website.',
    '',
    'Once those records are saved, please let us know so we can click "Check DNS" in Kist Sites and confirm the HTTPS certificate is active.',
    '',
    'Thank you for your help,',
    params.senderName?.trim() || params.charityName,
  );

  return {
    subject,
    body: lines.join('\n'),
  };
}
