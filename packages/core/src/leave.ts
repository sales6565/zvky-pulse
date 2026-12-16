// Ported verbatim from prototype PulseCore (app.js): parseLeaveTracker (old Google Sheets leave tracker export).
// Engine only; no UI or endpoint until decision B-10.
import { n2iso, serial2n } from './dates.js';
import { isSerialDate, rowsOf } from './parse.js';
import { clean, key } from './strings.js';
import type { WorkBookLike, XlsxLike } from './types.js';

export function parseLeaveTracker(XLSX: XlsxLike, wb: WorkBookLike) {
  const L = wb.SheetNames.find((n) => /^leave$/i.test(n.trim())); if (!L) throw new Error('No LEAVE sheet found in this workbook.');
  const rows = rowsOf(XLSX, wb.Sheets[L]); const hr = rows.findIndex((r) => r && r.some((c) => key(c) === 'employee name'));
  if (hr < 0) throw new Error('The LEAVE sheet needs an “EMPLOYEE NAME” column.');
  const h = rows[hr]; const ci = (l: string) => h.findIndex((c) => key(c) === l);
  const cN = ci('employee name'), cS = ci('start date'), cE = ci('end date'), cT = ci('leave type'), cNote = h.findIndex((c) => /note|remark|reason/.test(key(c)));
  const leaves: { name: string; s: string; e: string; type: string; note: string }[] = []; const skipped: string[] = [];
  for (let r = hr + 1; r < rows.length; r++) {
    const row = rows[r]; if (!row) continue; const name = clean(row[cN]); if (!name) continue;
    const sv = row[cS], ev = row[cE] != null ? row[cE] : row[cS];
    if (!isSerialDate(sv)) { skipped.push(name); continue; }
    const s = n2iso(serial2n(sv)); let e = isSerialDate(ev) ? n2iso(serial2n(ev)) : s; if (e < s) e = s;
    leaves.push({ name, s, e, type: clean(row[cT]) || 'Planned Leave', note: cNote >= 0 ? clean(row[cNote]) : '' });
  }
  const holidays: string[] = []; const S0 = wb.SheetNames.find((n) => /^settings$/i.test(n.trim()));
  if (S0) { const sr = rowsOf(XLSX, wb.Sheets[S0]); let col = -1, start = -1; sr.forEach((r, i) => { if (!r) return; const j = r.findIndex((c) => key(c) === 'holiday'); if (j >= 0 && col < 0) { col = j; start = i + 1; } }); if (col >= 0) for (let i = start; i < sr.length; i++) { const v = sr[i] && sr[i][col]; if (isSerialDate(v)) holidays.push(n2iso(serial2n(v))); } }
  return { leaves, holidays, skipped };
}
