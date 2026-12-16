// Ported verbatim from prototype PulseCore (app.js, client colours). Handoff doc 04 §10.
import { PALETTE } from './defaults.js';
import { clean, compact } from './strings.js';
import type { Client } from './types.js';

export function familyOf(label: string): string { return compact(clean(label).split(/\s+-\s+|\s+onsite\b|\s+interactive\b/i)[0]); }

export function assignColors(clients: Client[], usage: Record<string, number>): void {
  const used = new Set(clients.filter((c) => c.color).map((c) => c.color.toLowerCase()));
  const fam: Record<string, string> = {}; clients.forEach((c) => { if (c.color) (fam[familyOf(c.name)] = fam[familyOf(c.name)] || c.color); });
  const todo = clients.filter((c) => !c.color).sort((a, b) => (usage[b.name] || 0) - (usage[a.name] || 0));
  let pi = 0;
  for (const c of todo) {
    const f = familyOf(c.name);
    if (fam[f]) { c.color = shade(fam[f], used); used.add(c.color.toLowerCase()); continue; }
    let col: string | null = null;
    for (let k = 0; k < PALETTE.length; k++) { const cand = PALETTE[(pi + k) % PALETTE.length]; if (!used.has(cand.toLowerCase())) { col = cand; pi = (pi + k + 1) % PALETTE.length; break; } }
    if (!col) { col = shade(PALETTE[pi % PALETTE.length], used); pi++; }
    c.color = col; used.add(col.toLowerCase()); fam[f] = col;
  }
}
export function hexToRgb(h: string): number[] { h = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); }
export function rgbToHex(r: number[]): string { return '#' + r.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
export function shade(hex: string, used?: Set<string>): string {
  const base = hexToRgb(hex);
  for (const f of [0.72, 1.22, 0.55, 1.4, 0.85, 1.1]) {
    const c = rgbToHex(f < 1 ? base.map((v) => v * f) : base.map((v) => v + (255 - v) * (f - 1)));
    if (!used || !used.has(c.toLowerCase())) return c;
  }
  return hex;
}
export function textOn(hex?: string): string { const [r, g, b] = hexToRgb(hex || '#888888'); return (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? '#1C2230' : '#FFFFFF'; }
