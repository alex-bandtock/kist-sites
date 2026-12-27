import { describe, expect, it } from 'vitest';
import { validateBrandColor } from './contrast';

describe('customiser WCAG 2.1 contrast validation parity', () => {
  it('fails #707376 on Cairn #FAF8F5 and floors displayed ratio to 4.49', () => {
    const report = validateBrandColor('#707376', '#FAF8F5');
    expect(report.valid).toBe(false);
    expect(report.level).toBe('FAIL');
    expect(report.ratioOnSurface).toBe(4.49);
  });

  it('fails #006cf0 on Cairn #FAF8F5 and floors displayed ratio to 4.49', () => {
    const report = validateBrandColor('#006cf0', '#FAF8F5');
    expect(report.valid).toBe(false);
    expect(report.level).toBe('FAIL');
    expect(report.ratioOnSurface).toBe(4.49);
  });

  it('classifies #545a5e on #FFFFFF as AA (not AAA) and floors displayed ratio to 6.99', () => {
    const report = validateBrandColor('#545a5e', '#FFFFFF');
    expect(report.valid).toBe(true);
    expect(report.level).toBe('AA');
    expect(report.ratioOnSurface).toBe(6.99);
  });
});
