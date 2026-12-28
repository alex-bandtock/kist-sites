import { describe, expect, it } from 'vitest';
import {
  clampDimension,
  computePreviewScale,
  findMatchingPresetId,
  getViewportPreset,
} from './previewViewport';

describe('previewViewport helpers', () => {
  it('clamps non-finite, decimal, and out-of-range dimensions safely', () => {
    expect(clampDimension(Number.NaN, 240, 2560)).toBe(240);
    expect(clampDimension(100, 240, 2560)).toBe(240);
    expect(clampDimension(3000, 240, 2560)).toBe(2560);
    expect(clampDimension(1280.6, 240, 2560)).toBe(1281);
  });

  it('matches known presets by dimensions and returns custom otherwise', () => {
    expect(findMatchingPresetId(1280, 800)).toBe('desktop');
    expect(findMatchingPresetId(1440, 900)).toBe('wide');
    expect(findMatchingPresetId(768, 1024)).toBe('tablet');
    expect(findMatchingPresetId(390, 844)).toBe('mobile');
    expect(findMatchingPresetId(320, 568)).toBe('mobile-sm');
    expect(findMatchingPresetId(1024, 640)).toBe('custom');
    expect(getViewportPreset('custom')).toBeUndefined();
    expect(getViewportPreset('fit')?.width).toBeNull();
  });

  it('computes auto-fit scale clamped to [0.15, 1] and 1 for fit/actual/unmeasured', () => {
    expect(
      computePreviewScale({ targetWidth: 1280, containerWidth: 640, zoomMode: 'fit' }),
    ).toBeCloseTo(0.5);
    expect(
      computePreviewScale({ targetWidth: 390, containerWidth: 700, zoomMode: 'fit' }),
    ).toBe(1);
    expect(
      computePreviewScale({ targetWidth: 2560, containerWidth: 100, zoomMode: 'fit' }),
    ).toBe(0.15);
    expect(
      computePreviewScale({ targetWidth: 1280, containerWidth: 640, zoomMode: 'actual' }),
    ).toBe(1);
    expect(
      computePreviewScale({ targetWidth: null, containerWidth: 640, zoomMode: 'fit' }),
    ).toBe(1);
    expect(
      computePreviewScale({ targetWidth: 1280, containerWidth: 0, zoomMode: 'fit' }),
    ).toBe(1);
  });
});
