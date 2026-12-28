export type PreviewPresetId =
  | 'desktop'
  | 'wide'
  | 'tablet'
  | 'mobile'
  | 'mobile-sm'
  | 'fit'
  | 'custom';

export type PreviewZoomMode = 'fit' | 'actual';

export interface PreviewViewportPreset {
  id: Exclude<PreviewPresetId, 'custom'>;
  label: string;
  shortLabel: string;
  width: number | null;
  height: number | null;
}

export const PREVIEW_DIMENSION_BOUNDS = {
  minWidth: 240,
  maxWidth: 2560,
  minHeight: 320,
  maxHeight: 2160,
} as const;

export const PREVIEW_VIEWPORT_PRESETS: readonly PreviewViewportPreset[] = [
  { id: 'desktop', label: 'Desktop (1280 × 800)', shortLabel: 'Desktop', width: 1280, height: 800 },
  { id: 'wide', label: 'Wide Desktop (1440 × 900)', shortLabel: 'Wide', width: 1440, height: 900 },
  { id: 'tablet', label: 'Tablet (768 × 1024)', shortLabel: 'Tablet', width: 768, height: 1024 },
  { id: 'mobile', label: 'Mobile (390 × 844)', shortLabel: 'Mobile', width: 390, height: 844 },
  {
    id: 'mobile-sm',
    label: 'Small Mobile — WCAG 320px (320 × 568)',
    shortLabel: '320px',
    width: 320,
    height: 568,
  },
  { id: 'fit', label: 'Fill preview pane', shortLabel: 'Fill pane', width: null, height: null },
] as const;

export const QUICK_VIEWPORT_PRESET_IDS: readonly Exclude<PreviewPresetId, 'custom' | 'fit'>[] = [
  'desktop',
  'wide',
  'tablet',
  'mobile',
];

export function clampDimension(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function getViewportPreset(id: PreviewPresetId): PreviewViewportPreset | undefined {
  if (id === 'custom') return undefined;
  return PREVIEW_VIEWPORT_PRESETS.find((preset) => preset.id === id);
}

export function findMatchingPresetId(width: number, height: number): PreviewPresetId {
  const match = PREVIEW_VIEWPORT_PRESETS.find(
    (preset) => preset.width === width && preset.height === height,
  );
  return match ? match.id : 'custom';
}

export function computePreviewScale(params: {
  targetWidth: number | null;
  containerWidth: number;
  zoomMode: PreviewZoomMode;
}): number {
  const { targetWidth, containerWidth, zoomMode } = params;
  if (targetWidth === null || zoomMode === 'actual' || containerWidth <= 0) {
    return 1;
  }
  return Math.max(0.15, Math.min(1, containerWidth / targetWidth));
}
