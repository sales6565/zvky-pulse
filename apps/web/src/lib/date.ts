import { addDays, dow, fmt, iso2n, WD } from '@pulse/core';

/** Local calendar date as YYYY-MM-DD (same as the prototype's todayIso). */
export function todayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export const isIsoDate = (s: string | null | undefined): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

export const shiftDay = (iso: string, k: number): string => addDays(iso, k);
export const weekdayLabel = (iso: string): string => WD[dow(iso2n(iso))] ?? '';
export const dayLabel = (iso: string): string => fmt(iso, { y: 1 });
