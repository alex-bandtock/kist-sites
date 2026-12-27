import { useEffect, useState } from 'react';
import {
  bootstrapCmsBlueprints,
  convertHomepageToPage,
  createCmsEntry,
  listCmsEntries,
  publishCmsEntry,
  updateCmsEntry,
} from '../api';
import type { CmsAssetDto, CmsEntryDto, RichTextDocument } from '../types';
import { MediaPickerModal } from './MediaPickerModal';
import { RichTextEditor } from './RichTextEditor';

export interface OrgProfilePanelProps {
  siteId: string;
  locale: string;
  defaultLocale: string;
  hasHomePage: boolean;
  onConvertedHomepage: (homeEntry: CmsEntryDto) => void;
  onContentMutated: () => void;
}

function getLocalizedString(fields: Record<string, unknown>, key: string, locale: string): string {
  const val = fields[key];
  if (typeof val === 'string') return val;
  if (val && typeof val === 'object') {
    const map = val as Record<string, unknown>;
    const v = map[locale];
    return typeof v === 'string' ? v : '';
  }
  return '';
}

function getLocalizedDoc(fields: Record<string, unknown>, key: string, locale: string): RichTextDocument | null {
  const val = fields[key];
  if (!val || typeof val !== 'object') return null;
  if ((val as RichTextDocument).type === 'doc') return val as RichTextDocument;
  const map = val as Record<string, unknown>;
  const v = map[locale];
  return v && typeof v === 'object' && (v as RichTextDocument).type === 'doc'
    ? (v as RichTextDocument)
    : null;
}

function getAssetLinkId(val: unknown): string | null {
  if (val && typeof val === 'object' && (val as { _type?: string; id?: string })._type === 'asset') {
    return (val as { id: string }).id;
  }
  return null;
}

export function OrgProfilePanel({
  siteId,
  locale,
  defaultLocale,
  hasHomePage,
  onConvertedHomepage,
  onContentMutated,
}: OrgProfilePanelProps) {
  const [entry, setEntry] = useState<CmsEntryDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [converting, setConverting] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [logoPickerOpen, setLogoPickerOpen] = useState(false);

  const [name, setName] = useState('');
  const [tagline, setTagline] = useState('');
  const [about, setAbout] = useState<RichTextDocument | null>(null);
  const [logoId, setLogoId] = useState<string | null>(null);
  const [logoLabel, setLogoLabel] = useState<string | null>(null);
  const [charityNumber, setCharityNumber] = useState('');
  const [regulator, setRegulator] = useState('oscr');
  const [giftAidEnabled, setGiftAidEnabled] = useState(true);
  const [giftAidDeclaration, setGiftAidDeclaration] = useState('');
  const [safeguardingLeadName, setSafeguardingLeadName] = useState('');
  const [safeguardingContactEmail, setSafeguardingContactEmail] = useState('');
  const [safeguardingSummary, setSafeguardingSummary] = useState<RichTextDocument | null>(null);
  const [address, setAddress] = useState('');
  const [postcode, setPostcode] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [donateUrl, setDonateUrl] = useState('');

  function hydrate(e: CmsEntryDto | null, loc: string) {
    const f = e?.fields ?? {};
    setName(getLocalizedString(f, 'name', loc));
    setTagline(getLocalizedString(f, 'tagline', loc));
    setAbout(getLocalizedDoc(f, 'about', loc));
    setLogoId(getAssetLinkId(f.logo));
    setCharityNumber(typeof f.charityNumber === 'string' ? f.charityNumber : '');
    setRegulator(typeof f.regulator === 'string' ? f.regulator : 'oscr');
    setGiftAidEnabled(f.giftAidEnabled !== false);
    setGiftAidDeclaration(getLocalizedString(f, 'giftAidDeclaration', loc));
    setSafeguardingLeadName(typeof f.safeguardingLeadName === 'string' ? f.safeguardingLeadName : '');
    setSafeguardingContactEmail(typeof f.safeguardingContactEmail === 'string' ? f.safeguardingContactEmail : '');
    setSafeguardingSummary(getLocalizedDoc(f, 'safeguardingPolicySummary', loc));
    setAddress(typeof f.address === 'string' ? f.address : '');
    setPostcode(typeof f.postcode === 'string' ? f.postcode : '');
    setPhone(typeof f.phone === 'string' ? f.phone : '');
    setEmail(typeof f.email === 'string' ? f.email : '');
    setDonateUrl(typeof f.donateUrl === 'string' ? f.donateUrl : '');
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listCmsEntries(siteId, { contentType: 'org_profile', limit: 1 })
      .then((res) => {
        if (cancelled) return;
        const found = res.items?.[0] ?? null;
        setEntry(found);
        hydrate(found, locale);
      })
      .catch(async () => {
        if (cancelled) return;
        // Bootstrap blueprints once if org_profile hasn't been installed yet
        try {
          await bootstrapCmsBlueprints(siteId);
          const retry = await listCmsEntries(siteId, { contentType: 'org_profile', limit: 1 });
          if (cancelled) return;
          const found = retry.items?.[0] ?? null;
          setEntry(found);
          hydrate(found, locale);
        } catch (err) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Unable to load charity profile from Kist CMS.');
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [siteId]);

  useEffect(() => {
    if (entry) hydrate(entry, locale);
  }, [locale]);

  function buildFieldsPayload(): Record<string, unknown> {
    const fields: Record<string, unknown> = {
      name: { [locale]: name.trim() },
      tagline: { [locale]: tagline.trim() || null },
      giftAidEnabled,
      regulator,
      charityNumber: charityNumber.trim(),
      giftAidDeclaration: { [locale]: giftAidDeclaration.trim() || null },
      safeguardingLeadName: safeguardingLeadName.trim() || null,
      safeguardingContactEmail: safeguardingContactEmail.trim() || null,
      address: address.trim() || null,
      postcode: postcode.trim() || null,
      phone: phone.trim() || null,
      email: email.trim() || null,
      donateUrl: donateUrl.trim() || null,
      ...(logoId ? { logo: { _type: 'asset', id: logoId } } : { logo: null }),
    };
    if (about) fields.about = { [locale]: about };
    if (safeguardingSummary) fields.safeguardingPolicySummary = { [locale]: safeguardingSummary };
    return fields;
  }

  async function save(publishAfter: boolean) {
    if (!name.trim() && locale === defaultLocale) {
      setError('Charity Name is required.');
      return;
    }
    if (!charityNumber.trim()) {
      setError('Charity Registration Number is required (e.g. SC049812).');
      return;
    }
    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      const fields = buildFieldsPayload();
      let saved: CmsEntryDto;
      if (entry) {
        const res = await updateCmsEntry(siteId, entry.id, {
          contentType: 'org_profile',
          fields,
          changeSummary: `Updated charity profile (${locale}) via Kist Sites Editor`,
        });
        saved = res.entry;
      } else {
        const res = await createCmsEntry(siteId, {
          contentType: 'org_profile',
          fields,
          changeSummary: 'Created charity profile via Kist Sites Editor',
        });
        saved = res.entry;
      }
      if (publishAfter) {
        const pub = await publishCmsEntry(siteId, saved.id, 'Published from Kist Sites Editor');
        saved = pub.entry;
        setStatus('Charity profile saved and published live.');
      } else {
        setStatus('Draft saved to Kist CMS (preview updated).');
      }
      setEntry(saved);
      onContentMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save charity profile');
    } finally {
      setSaving(false);
    }
  }

  async function handleConvertHomepage() {
    setConverting(true);
    setError(null);
    setStatus(null);
    try {
      const res = await convertHomepageToPage(siteId);
      setStatus('Homepage converted to an editable page at "/".');
      onConvertedHomepage(res.entry);
      onContentMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert homepage');
    } finally {
      setConverting(false);
    }
  }

  if (loading) {
    return <section className="ks-card"><p className="ks-muted">Loading charity profile from Kist CMS…</p></section>;
  }

  return (
    <div className="ks-panel-stack">
      {!hasHomePage && (
        <section className="ks-card ks-callout-card">
          <div>
            <h2>Homepage Layout</h2>
            <p className="ks-help">
              Your site currently uses the automatic charity homepage. Convert it to a standard block-built page to reorder, add, or customise sections visually at <code>/</code>.
            </p>
          </div>
          <button
            type="button"
            className="ks-btn-secondary"
            disabled={converting}
            onClick={() => void handleConvertHomepage()}
          >
            {converting ? 'Converting…' : 'Convert to page'}
          </button>
        </section>
      )}

      <section className="ks-card">
        <div className="ks-section-head">
          <h2>Charity Profile ({locale})</h2>
          {entry && <span className={`ks-status-pill ks-status-${entry.status}`}>{entry.status}</span>}
        </div>
        <p className="ks-help">
          Changes save directly to your Kist CMS <code>org_profile</code> singleton and appear immediately in Kist Studio.
        </p>

        {error && <div className="ks-alert ks-alert-error" role="alert">{error}</div>}
        {status && <div className="ks-alert ks-alert-ok" role="status">{status}</div>}

        <div className="ks-form-stack">
          <div className="ks-field">
            <label className="ks-label" htmlFor="org-name">Charity Name</label>
            <input id="org-name" type="text" value={name} onChange={(e) => setName(e.target.value)} />
          </div>

          <div className="ks-field">
            <label className="ks-label" htmlFor="org-tagline">Tagline</label>
            <input id="org-tagline" type="text" value={tagline} onChange={(e) => setTagline(e.target.value)} />
          </div>

          <div className="ks-field">
            <span className="ks-label">Charity Logo</span>
            <div className="ks-inline-actions">
              <button type="button" className="ks-btn-secondary" onClick={() => setLogoPickerOpen(true)}>
                {logoId ? 'Change logo' : 'Choose logo'}
              </button>
              {logoId && (
                <>
                  <span className="ks-muted ks-xs">{logoLabel || logoId}</span>
                  <button type="button" className="ks-btn-secondary" onClick={() => { setLogoId(null); setLogoLabel(null); }}>
                    Remove
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="ks-row-grid">
            <div className="ks-field">
              <label className="ks-label" htmlFor="org-reg">Regulator</label>
              <select id="org-reg" value={regulator} onChange={(e) => setRegulator(e.target.value)}>
                <option value="oscr">OSCR (Scotland)</option>
                <option value="ccew">Charity Commission (E&amp;W)</option>
                <option value="ccni">CCNI (Northern Ireland)</option>
                <option value="exempt">Exempt / Excepted</option>
              </select>
            </div>
            <div className="ks-field">
              <label className="ks-label" htmlFor="org-num">Charity Number</label>
              <input id="org-num" type="text" value={charityNumber} onChange={(e) => setCharityNumber(e.target.value)} placeholder="SC049812" />
            </div>
          </div>

          <RichTextEditor id="org-about" label={`About Us (${locale})`} value={about} onChange={setAbout} />

          <div className="ks-row-grid">
            <div className="ks-field">
              <label className="ks-label" htmlFor="org-email">General Email</label>
              <input id="org-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="ks-field">
              <label className="ks-label" htmlFor="org-phone">Telephone</label>
              <input id="org-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>

          <div className="ks-row-grid">
            <div className="ks-field">
              <label className="ks-label" htmlFor="org-address">Registered Address</label>
              <textarea id="org-address" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <div className="ks-field">
              <label className="ks-label" htmlFor="org-postcode">Postcode</label>
              <input id="org-postcode" type="text" value={postcode} onChange={(e) => setPostcode(e.target.value)} />
            </div>
          </div>

          <div className="ks-field">
            <label className="ks-label" htmlFor="org-donate">Donate URL</label>
            <input id="org-donate" type="url" value={donateUrl} onChange={(e) => setDonateUrl(e.target.value)} placeholder="https://..." />
          </div>

          <label className="ks-checkbox">
            <input type="checkbox" checked={giftAidEnabled} onChange={(e) => setGiftAidEnabled(e.target.checked)} />
            <span>Eligible for UK Gift Aid</span>
          </label>
          {giftAidEnabled && (
            <div className="ks-field">
              <label className="ks-label" htmlFor="org-giftaid">Gift Aid Declaration ({locale})</label>
              <textarea id="org-giftaid" rows={2} value={giftAidDeclaration} onChange={(e) => setGiftAidDeclaration(e.target.value)} />
            </div>
          )}

          <div className="ks-row-grid">
            <div className="ks-field">
              <label className="ks-label" htmlFor="org-sg-lead">Safeguarding Lead</label>
              <input id="org-sg-lead" type="text" value={safeguardingLeadName} onChange={(e) => setSafeguardingLeadName(e.target.value)} />
            </div>
            <div className="ks-field">
              <label className="ks-label" htmlFor="org-sg-email">Safeguarding Email</label>
              <input id="org-sg-email" type="email" value={safeguardingContactEmail} onChange={(e) => setSafeguardingContactEmail(e.target.value)} />
            </div>
          </div>

          <RichTextEditor
            id="org-sg-summary"
            label={`Safeguarding Summary (${locale})`}
            value={safeguardingSummary}
            onChange={setSafeguardingSummary}
          />

          <div className="ks-inline-actions">
            <button type="button" className="ks-btn-secondary" disabled={saving} onClick={() => void save(false)}>
              {saving ? 'Saving…' : 'Save Draft'}
            </button>
            <button type="button" className="ks-btn-primary" disabled={saving} onClick={() => void save(true)}>
              {saving ? 'Publishing…' : 'Save & Publish'}
            </button>
          </div>
        </div>
      </section>

      <MediaPickerModal
        siteId={siteId}
        locale={locale}
        open={logoPickerOpen}
        acceptMimePrefix="image/"
        onClose={() => setLogoPickerOpen(false)}
        onSelect={(asset: CmsAssetDto) => {
          setLogoId(asset.id);
          setLogoLabel(asset.title || asset.filename);
        }}
      />
    </div>
  );
}
