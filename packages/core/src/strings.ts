// Ported verbatim from prototype PulseCore (app.js, "strings").
export const clean = (s: unknown): string =>
  String(s == null ? '' : s)
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
export const key = (s: unknown): string => clean(s).toLowerCase();
export const compact = (s: unknown): string => key(s).replace(/[^a-z0-9]/g, '');
export const slug = (s: unknown): string =>
  key(s)
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'x';

/** Default id generator, identical to the prototype. Replaceable (setIdGenerator) for deterministic tests. */
const defaultUid = (p: string): string =>
  p + '-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
let idGen: (prefix: string) => string = defaultUid;
export const uid = (p: string): string => idGen(p);
export function setIdGenerator(fn: ((prefix: string) => string) | null): void {
  idGen = fn || defaultUid;
}
