/**
 * Text colour on a client colour (P-54). The engine's `textOn` picks dark or white text by a brightness threshold,
 * which can leave mid-tone fills (e.g. the default booked green) below WCAG AA. For display only: use the design's
 * dark ink or white, whichever reads better; if neither reaches 4.5:1 (some mid-tones), use pure black or white —
 * for every colour one of those two reaches at least 4.58:1. The engine and every calculation are unchanged.
 */
const DARK = '#1C2230';
const LIGHT = '#FFFFFF';
const BLACK = '#000000';
const AA = 4.5;

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h.slice(0, 6);
  const v = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const [r, g, b] = v.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

export function readableInk(fill?: string | null): string {
  if (!fill || !/^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test(fill.trim())) return DARK;
  const dark = contrastRatio(fill, DARK);
  const light = contrastRatio(fill, LIGHT);
  if (Math.max(dark, light) >= AA) return dark >= light ? DARK : LIGHT;
  return contrastRatio(fill, BLACK) >= light ? BLACK : LIGHT;
}
