import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  pickAccessibleInk,
  validateBrandColor,
} from '../src/themes/contrast.js';

describe('WCAG 2.1 AA/AAA colour contrast guardrails', () => {
  it('computes accurate contrast ratios for black/white', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 2);
  });

  it('approves high-contrast charity brand colours (AAA / AA)', () => {
    const forest = validateBrandColor('#1E4D3B', '#FAF8F5');
    expect(forest.valid).toBe(true);
    expect(forest.level).toBe('AAA');
    expect(forest.ratioOnSurface).toBeGreaterThanOrEqual(7);
    expect(forest.inkColor).toBe('#FFFFFF');
  });

  it('blocks low-contrast pastel colours that fail WCAG 2.1 AA (< 4.5:1)', () => {
    const paleYellow = validateBrandColor('#F2D96B', '#FAF8F5');
    expect(paleYellow.valid).toBe(false);
    expect(paleYellow.level).toBe('FAIL');
    expect(paleYellow.ratioOnSurface).toBeLessThan(4.5);
    expect(paleYellow.message).toContain('4.5:1');
  });

  it('selects dark ink on bright accents and white ink on dark primaries', () => {
    expect(pickAccessibleInk('#FFDD00')).toBe('#111827');
    expect(pickAccessibleInk('#1E4D3B')).toBe('#FFFFFF');
  });
});
