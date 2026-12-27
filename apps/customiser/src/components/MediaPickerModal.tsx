import { useEffect, useState } from 'react';
import { listCmsAssets, uploadCmsAsset } from '../api';
import type { CmsAssetDto } from '../types';

export interface MediaPickerModalProps {
  siteId: string;
  locale: string;
  open: boolean;
  acceptMimePrefix?: 'image/' | 'application/pdf';
  onClose: () => void;
  onSelect: (asset: CmsAssetDto) => void;
}

export function getAssetAltText(asset: CmsAssetDto, locale: string): string {
  if (typeof asset.altText === 'string') return asset.altText;
  if (!asset.altText || typeof asset.altText !== 'object') return '';
  return asset.altText[locale] || asset.altText['en-GB'] || Object.values(asset.altText)[0] || '';
}

export function MediaPickerModal({
  siteId,
  locale,
  open,
  acceptMimePrefix,
  onClose,
  onSelect,
}: MediaPickerModalProps) {
  const [assets, setAssets] = useState<CmsAssetDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [altText, setAltText] = useState('');
  const [isDecorative, setIsDecorative] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    listCmsAssets(siteId, { limit: 48 })
      .then((res) => {
        const filtered = acceptMimePrefix
          ? (res.items ?? []).filter((a) => a.mimeType?.startsWith(acceptMimePrefix))
          : (res.items ?? []);
        setAssets(filtered);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load media'))
      .finally(() => setLoading(false));
  }, [open, siteId, acceptMimePrefix]);

  if (!open) return null;

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setError('Please choose a file to upload.');
      return;
    }
    if (file.type.startsWith('image/') && !isDecorative && !altText.trim()) {
      setError('Alternative text is required for informative images (WCAG 2.1 AA), or tick decorative.');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const res = await uploadCmsAsset(siteId, { file, altText, isDecorative });
      setAssets((prev) => [res.asset, ...prev]);
      setFile(null);
      setAltText('');
      setIsDecorative(false);
      onSelect(res.asset);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="ks-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="ks-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Choose or upload media"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ks-modal-header">
          <h2>Media Library</h2>
          <button type="button" className="ks-btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>

        {error && (
          <div className="ks-alert ks-alert-error" role="alert">
            {error}
          </div>
        )}

        <form className="ks-upload-box" onSubmit={handleUpload}>
          <h3>Upload new file</h3>
          <div className="ks-row-grid">
            <div className="ks-field">
              <label className="ks-label" htmlFor="picker-file">
                File
              </label>
              <input
                id="picker-file"
                type="file"
                accept={acceptMimePrefix === 'application/pdf' ? 'application/pdf' : acceptMimePrefix === 'image/' ? 'image/*' : 'image/*,application/pdf'}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
            <div className="ks-field">
              <label className="ks-label" htmlFor="picker-alt">
                Alt text (required for images)
              </label>
              <input
                id="picker-alt"
                type="text"
                value={altText}
                disabled={isDecorative}
                onChange={(e) => setAltText(e.target.value)}
                placeholder="Describe what is shown in the image"
              />
            </div>
          </div>
          <label className="ks-checkbox">
            <input
              type="checkbox"
              checked={isDecorative}
              onChange={(e) => setIsDecorative(e.target.checked)}
            />
            <span>Decorative image (no alt text needed)</span>
          </label>
          <button type="submit" className="ks-btn-primary" disabled={uploading}>
            {uploading ? 'Uploading…' : 'Upload & Select'}
          </button>
        </form>

        {loading ? (
          <p className="ks-muted">Loading media assets…</p>
        ) : assets.length === 0 ? (
          <p className="ks-muted">No matching media assets yet. Upload one above.</p>
        ) : (
          <div className="ks-media-grid">
            {assets.map((asset) => {
              const alt = getAssetAltText(asset, locale);
              return (
                <button
                  key={asset.id}
                  type="button"
                  className="ks-media-card"
                  onClick={() => {
                    onSelect(asset);
                    onClose();
                  }}
                >
                  <div className="ks-media-thumb">
                    {asset.mimeType?.startsWith('image/') && asset.url ? (
                      <img src={asset.url} alt={alt || asset.filename} />
                    ) : (
                      <span className="ks-file-pill">
                        {asset.mimeType?.includes('pdf') ? 'PDF' : 'FILE'}
                      </span>
                    )}
                  </div>
                  <span className="ks-media-name">{asset.title || asset.filename}</span>
                  <span className="ks-media-alt">
                    {asset.isDecorative ? 'Decorative' : alt || 'Missing alt text'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
