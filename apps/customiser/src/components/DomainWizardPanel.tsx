import { useEffect, useState } from 'react';
import {
  addCustomDomain,
  deleteCustomDomain,
  getRegistrarGuide,
  setCanonicalDomain,
  verifyCustomDomain,
} from '../api';
import type {
  CustomDomainDto,
  DomainOnboardingStatus,
  DomainOnboardingSummary,
  RegistrarDnsGuide,
  UkRegistrarId,
  UkRegistrarInfo,
  VolunteerDnsEmail,
} from '../types';

const FALLBACK_REGISTRARS: UkRegistrarInfo[] = [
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
];

function getStatusPillInfo(
  domain: CustomDomainDto,
  verification?: DomainOnboardingSummary,
): { label: string; tone: DomainOnboardingStatus } {
  if (verification) {
    switch (verification.status) {
      case 'active':
        return { label: 'Live over HTTPS', tone: 'active' };
      case 'issuing_ssl':
        return { label: 'Issuing SSL', tone: 'issuing_ssl' };
      case 'failed':
        return { label: 'Failed', tone: 'failed' };
      default:
        return { label: 'Waiting for DNS', tone: 'waiting_dns' };
    }
  }
  if (domain.status === 'active') {
    return { label: 'Live over HTTPS', tone: 'active' };
  }
  if (domain.status === 'failed') {
    return { label: 'Failed', tone: 'failed' };
  }
  if (domain.dnsVerifiedAt) {
    return { label: 'Issuing SSL', tone: 'issuing_ssl' };
  }
  return { label: 'Waiting for DNS', tone: 'waiting_dns' };
}

export interface DomainWizardPanelProps {
  siteId: string;
  charityName: string;
  fallbackOrigin: string;
  domains: CustomDomainDto[];
  registrars: UkRegistrarInfo[];
  onDomainsChanged: (nextDomains: CustomDomainDto[]) => void;
}

export function DomainWizardPanel({
  siteId,
  charityName,
  fallbackOrigin,
  domains,
  registrars,
  onDomainsChanged,
}: DomainWizardPanelProps) {
  const registrarList = registrars.length > 0 ? registrars : FALLBACK_REGISTRARS;
  const [hostnameInput, setHostnameInput] = useState('');
  const [selectedRegistrar, setSelectedRegistrar] = useState<UkRegistrarId>('123-reg');
  const [selectedDomainId, setSelectedDomainId] = useState<string | null>(
    domains[0]?.id ?? null,
  );
  const [guide, setGuide] = useState<RegistrarDnsGuide | null>(null);
  const [volunteerEmail, setVolunteerEmail] = useState<VolunteerDnsEmail | null>(null);
  const [verifications, setVerifications] = useState<
    Record<string, DomainOnboardingSummary>
  >({});
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);

  const activeDomain =
    domains.find((d) => d.id === selectedDomainId) ?? domains[0] ?? null;

  useEffect(() => {
    if (!activeDomain) {
      setGuide(null);
      setVolunteerEmail(null);
      return;
    }

    let cancelled = false;
    getRegistrarGuide({
      hostname: activeDomain.hostname,
      registrarId: selectedRegistrar,
      txtName: activeDomain.verificationTxtName,
      txtValue: activeDomain.verificationTxtValue,
      charityName,
    })
      .then((res) => {
        if (!cancelled) {
          setGuide(res.guide);
          setVolunteerEmail(res.volunteerEmail);
        }
      })
      .catch(() => {
        // Keep existing guide if offline
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeDomain?.id,
    activeDomain?.hostname,
    activeDomain?.verificationTxtName,
    activeDomain?.verificationTxtValue,
    selectedRegistrar,
    charityName,
  ]);

  async function copyText(text: string, label: string) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      }
      setCopiedNotice(`Copied ${label}`);
      setTimeout(() => setCopiedNotice(null), 2500);
    } catch {
      setCopiedNotice(`Ready to copy: ${label}`);
    }
  }

  async function handleAddDomain() {
    const trimmed = hostnameInput.trim();
    if (!trimmed) return;
    setBusyAction('add');
    setErrorMsg(null);
    try {
      const res = await addCustomDomain(siteId, trimmed, selectedRegistrar);
      const next = [...domains, res.domain];
      onDomainsChanged(next);
      setSelectedDomainId(res.domain.id);
      setGuide(res.instructions);
      setVolunteerEmail(res.volunteerEmail);
      setHostnameInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add domain');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerify(domain: CustomDomainDto) {
    setBusyAction(`verify-${domain.id}`);
    setErrorMsg(null);
    try {
      const res = await verifyCustomDomain(siteId, domain.id);
      setVerifications((prev) => ({ ...prev, [domain.id]: res.verification }));
      onDomainsChanged(domains.map((d) => (d.id === domain.id ? res.domain : d)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to verify DNS');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSetCanonical(domain: CustomDomainDto) {
    setBusyAction(`canonical-${domain.id}`);
    setErrorMsg(null);
    try {
      const res = await setCanonicalDomain(siteId, domain.id);
      onDomainsChanged(
        domains.map((d) => ({
          ...d,
          isCanonical: d.id === res.domain.id,
        })),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to set primary domain');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDelete(domain: CustomDomainDto) {
    setBusyAction(`delete-${domain.id}`);
    setErrorMsg(null);
    try {
      await deleteCustomDomain(siteId, domain.id);
      const remaining = domains.filter((d) => d.id !== domain.id);
      onDomainsChanged(remaining);
      if (selectedDomainId === domain.id) {
        setSelectedDomainId(remaining[0]?.id ?? null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete domain');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="ks-panel-stack">
      <section className="ks-card" aria-labelledby="add-domain-heading">
        <h2 id="add-domain-heading" className="ks-card-title">
          Connect a custom charity domain
        </h2>
        <p className="ks-help">
          Point your charity&apos;s own domain (for example <code>www.yourcharity.org.uk</code>) to{' '}
          <code>{fallbackOrigin}</code> with automatic HTTPS certificates.
        </p>

        <div className="ks-domain-add-row">
          <label htmlFor="custom-domain-input" className="ks-sr-only">
            Custom domain name
          </label>
          <input
            id="custom-domain-input"
            type="text"
            value={hostnameInput}
            onChange={(e) => setHostnameInput(e.target.value)}
            placeholder="www.yourcharity.org.uk"
          />
          <button
            type="button"
            className="ks-btn ks-btn-primary"
            disabled={busyAction !== null || !hostnameInput.trim()}
            onClick={handleAddDomain}
          >
            {busyAction === 'add' ? 'Adding…' : 'Add domain'}
          </button>
        </div>

        {errorMsg && (
          <div className="ks-alert ks-alert-error" role="alert">
            {errorMsg}
          </div>
        )}
        {copiedNotice && (
          <div className="ks-status-ok" role="status">
            {copiedNotice}
          </div>
        )}
      </section>

      {/* Connected Domains List */}
      <section className="ks-card" aria-labelledby="domains-list-heading">
        <h2 id="domains-list-heading" className="ks-card-title">
          Your domains
        </h2>
        {domains.length === 0 ? (
          <p className="ks-help">No custom domains connected yet.</p>
        ) : (
          <ul className="ks-domain-list">
            {domains.map((domain) => {
              const verification = verifications[domain.id];
              const pill = getStatusPillInfo(domain, verification);
              return (
                <li
                  key={domain.id}
                  className={`ks-domain-row ${activeDomain?.id === domain.id ? 'ks-domain-row-selected' : ''}`}
                >
                  <div className="ks-domain-row-main">
                    <button
                      type="button"
                      className="ks-link-btn"
                      onClick={() => setSelectedDomainId(domain.id)}
                    >
                      <strong>{domain.hostname}</strong>
                    </button>
                    <span className={`ks-status-pill ks-pill-${pill.tone}`}>
                      {pill.label}
                    </span>
                    {domain.isCanonical && (
                      <span className="ks-pill ks-pill-primary">Primary</span>
                    )}
                    {verification?.message && (
                      <p className="ks-help">{verification.message}</p>
                    )}
                  </div>
                  <div className="ks-domain-row-actions">
                    <button
                      type="button"
                      className="ks-btn ks-btn-secondary ks-btn-small"
                      disabled={busyAction !== null}
                      onClick={() => handleVerify(domain)}
                    >
                      {busyAction === `verify-${domain.id}` ? 'Checking…' : 'Check DNS'}
                    </button>
                    {!domain.isCanonical && (
                      <button
                        type="button"
                        className="ks-btn ks-btn-small"
                        disabled={busyAction !== null || domain.status !== 'active'}
                        onClick={() => handleSetCanonical(domain)}
                      >
                        Set as primary
                      </button>
                    )}
                    <button
                      type="button"
                      className="ks-btn ks-btn-small ks-btn-danger"
                      disabled={busyAction !== null}
                      onClick={() => handleDelete(domain)}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* UK Registrar DNS Onboarding Wizard */}
      <section className="ks-card" aria-labelledby="registrar-wizard-heading">
        <h2 id="registrar-wizard-heading" className="ks-card-title">
          UK Registrar DNS Setup Guide
        </h2>
        <div className="ks-field">
          <label htmlFor="uk-registrar-select">Select your UK domain registrar</label>
          <select
            id="uk-registrar-select"
            value={selectedRegistrar}
            onChange={(e) => setSelectedRegistrar(e.target.value as UkRegistrarId)}
          >
            {registrarList.map((reg) => (
              <option key={reg.id} value={reg.id}>
                {reg.name}
              </option>
            ))}
          </select>
        </div>

        {activeDomain && guide ? (
          <div className="ks-dns-guide">
            <p className="ks-help">{guide.registrar.summary}</p>

            <h3>DNS records to add for {activeDomain.hostname}</h3>
            <table className="ks-dns-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Host / Name</th>
                  <th>Value / Target</th>
                  <th>Copy</th>
                </tr>
              </thead>
              <tbody>
                {guide.records.map((rec) => (
                  <tr key={`${rec.type}-${rec.fullName}`}>
                    <td>
                      <code>{rec.type}</code>
                    </td>
                    <td>
                      <code>{rec.host}</code>
                    </td>
                    <td>
                      <code>{rec.value}</code>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="ks-btn ks-btn-small"
                        onClick={() => copyText(rec.value, `${rec.type} value`)}
                      >
                        Copy {rec.type}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h3>Step-by-step for {guide.registrar.name}</h3>
            <ol className="ks-steps">
              {guide.wwwSteps.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>

            <h3>Root domain ({guide.apexDomain}) redirect</h3>
            <ol className="ks-steps">
              {guide.apexSteps.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>

            {volunteerEmail && (
              <div className="ks-volunteer-box">
                <button
                  type="button"
                  className="ks-btn ks-btn-secondary"
                  onClick={() =>
                    copyText(
                      `Subject: ${volunteerEmail.subject}\n\n${volunteerEmail.body}`,
                      'IT volunteer email',
                    )
                  }
                >
                  Copy email for your IT volunteer
                </button>
              </div>
            )}
          </div>
        ) : (
          <p className="ks-help">
            Add a custom domain above to view registrar-specific CNAME, TXT, and root-domain
            instructions.
          </p>
        )}
      </section>
    </div>
  );
}
