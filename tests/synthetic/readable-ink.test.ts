import { describe, expect, it } from 'vitest';
import { textOn } from '@pulse/core';
import { contrastRatio, readableInk } from '../../apps/web/src/lib/ink';

// P-54: text on client colours is chosen for contrast (display only); the engine's textOn is unchanged.
describe('readableInk (P-54)', () => {
  it('reads the default booked green with dark text at WCAG AA', () => {
    expect(readableInk('#2E9E5B')).toBe('#1C2230');
    expect(contrastRatio('#2E9E5B', readableInk('#2E9E5B'))).toBeGreaterThanOrEqual(4.5);
  });

  it('uses white on dark fills and dark text on light fills; bad input falls back to dark', () => {
    expect(readableInk('#000000')).toBe('#FFFFFF');
    expect(readableInk('#1F3864')).toBe('#FFFFFF');
    expect(readableInk('#FFFFFF')).toBe('#1C2230');
    expect(readableInk('#FD0')).toBe('#1C2230');
    expect(readableInk(undefined)).toBe('#1C2230');
    expect(readableInk('red')).toBe('#1C2230');
  });

  it('mid-tone fills where the design ink falls short get pure black (still AA)', () => {
    for (const f of ['#16968A', '#3C9A4A', '#2E8BD6']) {
      expect(readableInk(f)).toBe('#000000');
      expect(contrastRatio(f, readableInk(f))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('reaches WCAG AA (4.5:1) on every fill and is never less readable than the engine choice', () => {
    const hex = (n: number) => n.toString(16).padStart(2, '0');
    const fills: string[] = [];
    for (let v = 0; v < 256; v += 5) fills.push(`#${hex(v)}${hex(v)}${hex(v)}`);
    for (let r = 0; r < 256; r += 51)
      for (let g = 0; g < 256; g += 51)
        for (let b = 0; b < 256; b += 51) fills.push(`#${hex(r)}${hex(g)}${hex(b)}`);
    for (const f of fills) {
      expect(contrastRatio(f, readableInk(f))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(f, readableInk(f))).toBeGreaterThanOrEqual(contrastRatio(f, textOn(f)) - 1e-9);
    }
  });
});
