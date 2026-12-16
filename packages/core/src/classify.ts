// Ported verbatim from prototype PulseCore (app.js, "classification of a planner cell"). Handoff doc 04 §3.
import { clean } from './strings.js';

export interface CellClass {
  t: 'junk' | 'idle' | 'leave' | 'training' | 'internal' | 'client';
  l?: string;
}

export function classify(raw: unknown): CellClass | null {
  if (raw == null) return null;
  if (typeof raw === 'number') return { t: 'junk', l: String(raw) };
  const v = clean(raw); if (!v) return null;
  const k = v.toLowerCase();
  if (k === 'idle') return { t: 'idle' };
  if (k === 'leave' || /\bleave\b/.test(k)) return { t: 'leave' };
  if (/training/.test(k)) return { t: 'training', l: v };
  if (/^(zvky|internal)\b|portfolio/.test(k)) return { t: 'internal', l: v };
  return { t: 'client', l: v };
}
