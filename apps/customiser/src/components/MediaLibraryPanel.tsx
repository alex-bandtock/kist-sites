import { useEffect, useState } from 'react';
import { deleteCmsAsset, listCmsAssets, updateCmsAsset, uploadCmsAsset } from '../api';
import type { CmsAssetDto } from '../types';
import { getAssetAltText } from './MediaPickerModal';

export interface MediaLibraryPanelProps {
  siteId: string;
  locale: string;
  canDelete: boolean;
  onContentMutated: () => void;
}

export function MediaLibraryPanel({
  siteId,
  locale,
  canDelete,
  onContentMutated,
}: MediaLibraryPanelProps) {
  const [assets, setAssets] = useState<CmsAssetDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [missingAltOnly, setMissingAltOnly] = useState(false);
  const [query, setQuery] = useState('');

  const [file, setFile] = useState<File | null>(null);
  const [altText, setAltText] = useState('');
  const [isDecorative, setIsDecorative] = useState(false);
  const [title, setTitle] = useState('');
  const [uploading, setUploading] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAlt, setEditAlt] = useState('');
  const [editDeco, setEditDeco] = useState(false);

  async function reload() {
    setLoading(true);
    setError(null);
    try {
      const res = await listCmsAssets(siteId, {
        missingAlt: missingAltOnly || undefined,
        q: query.trim() || undefined,
        limit: 48,
      });
      setAssets(res.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load media library');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
  }, [siteId, missingAltOnly]);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setError('Select an image or PDF file to upload.');
      return;
    }
    if (file.type.startsWith('image/') && !isDecorative && !altText.trim()) {
      setError('Please enter alt text describing this image (WCAG 2.1 AA), or mark it decorative.');
      return;
    }
    setUploading(true);
    setError(null);
    setStatus(null);
    try {
      await uploadCmsAsset(siteId, { file, altText, isDecorative, title });
      setFile(null);
      setAltText('');
      setIsDecorative(false);
      setTitle('');
      setStatus('Uploaded to Kist CMS media library.');
      await reload();
      onContentMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function handleSaveAlt(asset: CmsAssetDto) {
    setError(null);
    setStatus(null);
    try {
      await updateCmsAsset(siteId, asset.id, {
        altText: editDeco ? '' : { [locale]: editAlt.trim() },
        isDecorative: editDeco,
      });
      setEditingId(null);
      setStatus('Accessibility metadata saved.');
      await reload();
      onContentMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update asset');
    }
  }

  async function handleDelete(asset: CmsAssetDto) {
    setError(null);
    setStatus(null);
    try {
      await deleteCmsAsset(siteId, asset.id);
      setStatus(`Deleted ${asset.filename}.`);
      await reload();
      onContentMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete asset');
    }
  }

  return (
    <div className="ks-panel-stack">
      <section className="ks-card">
        <h2>Upload Media</h2>
        <p className="ks-help">
          Files are stored in your Kist CMS media library (London, <code>europe-west2</code>). Informative images require alt text for WCAG 2.1 AA.
        </p>
        {error && <div className="ks-alert ks-alert-error" role="alert">{error}</div>}
        {status && <div className="ks-alert ks-alert-ok" role="status">{status}</div>}

        <form className="ks-form-stack" onSubmit={handleUpload}>
          <div className="ks-row-grid">
            <div className="ks-field">
              <label className="ks-label" htmlFor="media-file">Image or PDF</label>
              <input
                id="media-file"
                type="file"
                accept="image/*,application/pdf"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
            <div className="ks-field">
              <label className="ks-label" htmlFor="media-title">Title (optional)</label>
              <input
                id="media-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Annual Report 2026"
              />
            </div>
          </div>
          <div className="ks-field">
            <label className="ks-label" htmlFor="media-alt">Alt text ({locale})</label>
            <input
              id="media-alt"
              type="text"
              value={altText}
              disabled={isDecorative}
              onChange={(e) => setAltText(e.target.value)}
              placeholder="Describe the image for screen reader users"
            />
          </div>
          <label className="ks-checkbox">
            <input
              type="checkbox"
              checked={isDecorative}
              onChange={(e) => setIsDecorative(e.target.checked)}
            />
            <span>Decorative image (screen readers will skip it)</span>
          </label>
          <button type="submit" className="ks-btn-primary" disabled={uploading}>
            {uploading ? 'Uploading…' : 'Upload File'}
          </button>
        </form>
      </section>

      <section className="ks-card">
        <div className="ks-section-head">
          <h2>Library</h2>
          <div className="ks-inline-actions">
            <input
              type="search"
              aria-label="Search media files"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search filename or title"
            />
            <button type="button" className="ks-btn-secondary" onClick={() => void reload()}>
              Search
            </button>
            <label className="ks-checkbox">
              <input
                type="checkbox"
                checked={missingAltOnly}
                onChange={(e) => setMissingAltOnly(e.target.checked)}
              />
              <span>Missing alt text</span>
            </label>
          </div>
        </div>

        {loading ? (
          <p className="ks-muted">Loading media…</p>
        ) : assets.length === 0 ? (
          <p className="ks-muted">No media files found.</p>
        ) : (
          <div className="ks-media-grid">
            {assets.map((asset) => {
              const alt = getAssetAltText(asset, locale);
              const isEditing = editingId === asset.id;
              return (
                <article key={asset.id} className="ks-media-tile">
                  <div className="ks-media-thumb">
                    {asset.mimeType?.startsWith('image/') && asset.url ? (
                      <img src={asset.url} alt={alt || asset.filename} />
                    ) : (
                      <span className="ks-file-pill">
                        {asset.mimeType?.includes('pdf') ? 'PDF' : 'FILE'}
                      </span>
                    )}
                  </div>
                  <div className="ks-media-body">
                    <strong className="ks-media-name">{asset.title || asset.filename}</strong>
                    <span className="ks-muted ks-xs">
                      {Math.max(1, Math.round(asset.sizeBytes / 1024))} KB
                    </span>
                    {isEditing ? (
                      <div className="ks-form-stack">
                        <input
                          type="text"
                          aria-label={`Alt text for ${asset.filename}`}
                          value={editAlt}
                          disabled={editDeco}
                          onChange={(e) => setEditAlt(e.target.value)}
                        />
                        <label className="ks-checkbox">
                          <input
                            type="checkbox"
                            checked={editDeco}
                            onChange={(e) => setEditDeco(e.target.checked)}
                          />
                          <span>Decorative</span>
                        </label>
                        <div className="ks-inline-actions">
                          <button type="button" className="ks-btn-primary" onClick={() => void handleSaveAlt(asset)}>
                            Save
                          </button>
                          <button type="button" className="ks-btn-secondary" onClick={() => setEditingId(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="ks-media-alt">
                          {asset.isDecorative ? 'Decorative' : alt || 'Missing alt text'}
                        </p>
                        <div className="ks-inline-actions">
                          <button
                            type="button"
                            className="ks-btn-secondary"
                            onClick={() => {
                              setEditingId(asset.id);
                              setEditAlt(alt);
                              setEditDeco(asset.isDecorative);
                            }}
                          >
                            Edit alt text
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              className="ks-btn-danger"
                              onClick={() => void handleDelete(asset)}
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
