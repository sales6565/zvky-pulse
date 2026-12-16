// Ported verbatim from prototype PulseCore (app.js, "dates"). Day numbers are days since 1970-01-01 (UTC).
export const DAY = 86400000;

export const iso2n = (s: string): number =>
  Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY);
export const n2iso = (n: number): string => new Date(n * DAY).toISOString().slice(0, 10);
export const dow = (n: number): number => new Date(n * DAY).getUTCDay(); // 0 = Sun
export const serial2n = (v: number): number => Math.round(v) - 25569; // Excel 1900 serial -> days since epoch
export const addDays = (iso: string, k: number): string => n2iso(iso2n(iso) + k);
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const fmt = (iso: string | null | undefined, o: { wd?: unknown; y?: unknown } = {}): string => {
  if (!iso) return '—';
  const n = iso2n(iso),
    d = new Date(n * DAY);
  const s = `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
  return (o.wd ? WD[d.getUTCDay()] + ' ' : '') + s + (o.y ? ' ' + d.getUTCFullYear() : '');
};
