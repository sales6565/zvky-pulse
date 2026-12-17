/**
 * MIS export writers (handoff doc 06): the Studio Planner and the Running Project List in the MIS team's own
 * layout, written with ExcelJS. Ported from the prototype's `buildMisPlanner` / `buildMisRunning` (app.js, "report
 * exports"), with the prototype's global state replaced by explicit inputs. Layout, sheet order, column order,
 * header rows, formulas, number formats, fonts, fills, borders, widths, frozen panes, autofilters, conditional
 * formats and data validation are unchanged.
 *
 * Production differences (each documented in DECISIONS):
 *  - P-31: the MIS style rules (conditional formats, static client fills, master client list) come from the
 *    `format` input (the `misFormat` setting, learned from an MIS workbook), never from code: the prototype's
 *    constant names real clients.
 *  - P-37: text from Pulse data is written as text cells; text starting with = + - @ tab or CR gets a leading
 *    apostrophe, and strings inside formulas are escaped the Excel way ("" for ").
 *
 * Inputs never contain contact details: the Info sheet's contact columns are written empty on purpose (doc 06).
 */
import ExcelJS from 'exceljs';
import { textOn } from '@pulse/core';

export interface MisCfRule {
  /** 'eq' = cell equals the text; 'has' = cell contains the text. */
  k: 'eq' | 'has';
  t: string;
  bg: string | null;
  fc: string | null;
  b: boolean;
}
export interface MisFormat {
  cf: MisCfRule[];
  staticFill: Record<string, string>;
  clients: string[];
}
export const EMPTY_MIS_FORMAT: MisFormat = { cf: [], staticFill: {}, clients: [] };

export interface MisPerson {
  name: string;
  dept: string;
  primary: string;
  /** MIS "Resource Type" (`misLevel`: source level, else the level with Mid-Level written as Mid). */
  level: string;
  empId: string;
  designation: string;
  /**
   * Info seniority column (the unnamed column after Designation; header "Junior" in the MIS file). Pulse addition
   * (DECISIONS P-43): the prototype left it empty, so a re-import lost the Lead level. Optional.
   */
  seniority?: string;
  /** First secondary skill (Info "Secondary (NEW)"). */
  secondary: string;
  /** One label per day (`misLabel`). */
  labels: string[];
}
export interface MisPlannerInput {
  days: string[];
  /** Weekend or holiday per day (red header, written as Idle). */
  off: boolean[];
  /** Holiday name per day ('' when none); used for column widths as in the prototype. */
  holidayNames: string[];
  people: MisPerson[];
  /** Pulse clients with their colours ('#RRGGBB'). */
  clients: { name: string; color: string }[];
  format: MisFormat;
  now?: Date;
}
export interface MisProject {
  client: string;
  name: string;
  producer: string;
  coProducers: string[];
  leads: { name: string; discipline: string }[];
}
export interface MisRunningInput {
  projects: MisProject[];
  misOrder: { producers?: string[]; leads?: string[] };
  now?: Date;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const lc = (s: unknown) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

export const xlCol = (n: number): string => {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};
export const xlDate = (iso: string) =>
  new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));
export const argb = (hex: string | null | undefined) =>
  'FF' +
  String(hex || '#888888')
    .replace('#', '')
    .toUpperCase();

/** P-37: neutralise text that a spreadsheet could treat as a formula when re-entered or exported to CSV. */
export function safeText(v: unknown): string {
  const s = v == null ? '' : String(v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}
/** A string literal inside an Excel formula: quotes are doubled (Excel escaping, not JSON). */
export const xlStr = (s: string) => '"' + String(s).replace(/"/g, '""') + '"';

/** Dark or white text on a background: the engine's `textOn`, as the prototype used. */
const textOnArgb = (bg: string): string => argb(textOn('#' + bg.slice(2)));

/** FY runs April–March (doc 06). */
export function misFY(iso: string): string {
  const y = +iso.slice(0, 4),
    m = +iso.slice(5, 7);
  const a = m >= 4 ? y : y - 1;
  return `FY${a} - ${a + 1}`;
}
export const misFileDate = (todayIso: string) => todayIso.slice(5, 7) + '_' + todayIso.slice(8, 10);
export const misPlannerFileName = (startIso: string, todayIso: string) =>
  `Zvky_Studio Planner_${misFY(startIso)} - ${misFileDate(todayIso)}.xlsx`;
export const misRunningFileName = (todayIso: string) =>
  `Zvky_ Running project List_${misFileDate(todayIso)}.xlsx`;

type Fill = ExcelJS.FillPattern;
const fill = (c: string): Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: c },
  bgColor: { argb: c },
});

export function buildMisPlanner(d: MisPlannerInput): ExcelJS.Workbook {
  const fmt = d.format ?? EMPTY_MIS_FORMAT;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ZVKY Pulse';
  wb.created = d.now ?? new Date();
  const GREEN = 'FF385623',
    RED = 'FFFF0000';
  const thin: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF000000' } };
  const box: Partial<ExcelJS.Borders> = { top: thin, left: thin, bottom: thin, right: thin };
  const nD = d.days.length,
    last = 5 + nD,
    lastCol = xlCol(last),
    nP = d.people.length,
    lastRow = 3 + nP;
  const off = d.off;
  // client list (MIS master + anything new from Pulse)
  const clients = fmt.clients.slice();
  const have = new Set(clients.map((c) => lc(c)));
  const addC = (v: string) => {
    if (v && !have.has(lc(v))) {
      have.add(lc(v));
      clients.push(v);
    }
  };
  ['Idle', 'Leave', 'Training'].forEach(addC);
  d.clients.forEach((c) => addC(c.name));
  d.people.forEach((p) => p.labels.forEach(addC));

  // Summary
  const sm = wb.addWorksheet('Summary', { views: [{ showGridLines: false }] });
  sm.getRow(3).values = [
    'Resource',
    'Department',
    'Primary Skill',
    'Resource Type',
    ...d.days.map((iso) => `${iso.slice(8, 10)}-${MON[+iso.slice(5, 7) - 1]}-${iso.slice(2, 4)}`),
  ];
  d.people
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .forEach((p, i) => {
      sm.getRow(4 + i).values = [
        safeText(p.name),
        safeText(p.dept),
        safeText(p.primary),
        safeText(p.level),
        ...p.labels.map(safeText),
      ];
    });
  sm.columns = [
    35.3,
    14,
    22.4,
    16.3,
    ...d.days.map((_iso, i) => (off[i] && !d.holidayNames[i] ? 12.3 : 25.3)),
  ].map((width) => ({ width }));
  if (nP)
    sm.addConditionalFormatting({
      ref: `E4:${xlCol(4 + nD)}${lastRow}`,
      rules: [
        {
          type: 'expression',
          formulae: ['NOT(ISERROR(SEARCH("Leave",E4)))'],
          priority: 1,
          style: { fill: fill('FFFF00FF') },
        },
        {
          type: 'expression',
          formulae: ['NOT(ISERROR(SEARCH("Idle",E4)))'],
          priority: 2,
          style: { fill: fill('FFFF0000') },
        },
      ],
    });

  // Studio Planner
  const ws = wb.addWorksheet('Studio Planner', {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 3, showGridLines: false }],
  });
  ws.columns = [8.7, 30.3, 12.7, 18, 11.6, ...d.days.map(() => 18.1)].map((width) => ({ width }));
  ws.getRow(1).height = 15.75;
  ws.getRow(2).height = 24;
  for (let c = 1; c <= last; c++) {
    const x = ws.getCell(2, c);
    x.fill = fill(GREEN);
    x.border = box;
  }
  Object.assign(ws.getCell('A2'), {
    value: 'Artists',
    font: { name: 'Arial Narrow', size: 14, bold: true, color: { argb: 'FFFFFFFF' } },
    alignment: { horizontal: 'left', vertical: 'middle' },
  });
  ['SLN', 'Resource', 'Department', 'Primary Skill', 'Resource Type'].forEach((v, i) =>
    Object.assign(ws.getCell(3, i + 1), {
      value: v,
      fill: fill(GREEN),
      border: box,
      font: { name: 'Arial Narrow', size: 10, color: { argb: 'FFFFFFFF' } },
      alignment: { horizontal: 'left', vertical: 'middle' },
    }),
  );
  d.days.forEach((iso, i) => {
    const x = ws.getCell(3, 6 + i);
    x.value = i === 0 ? xlDate(iso) : { formula: `${xlCol(5 + i)}3+1`, result: xlDate(iso) };
    Object.assign(x, {
      numFmt: 'd-mmm-yy',
      fill: fill(off[i] ? RED : GREEN),
      border: box,
      font: { name: 'Arial Narrow', size: 11, color: { argb: 'FFFFFFFF' } },
      alignment: { horizontal: 'left' },
    });
  });
  const metaFont = { name: 'Arial Narrow', size: 10, color: { argb: GREEN } },
    metaAl = { horizontal: 'left', vertical: 'middle' };
  const colorOf = new Map(d.clients.map((c) => [lc(c.name), c.color]));
  d.people.forEach((p, k) => {
    const r = 4 + k;
    const row = ws.getRow(r);
    const meta: ExcelJS.CellValue[] = [
      k === 0 ? 1 : { formula: `A${r - 1}+1`, result: k + 1 },
      safeText(p.name),
      safeText(p.dept),
      { formula: `INDEX(Info!O:O,MATCH(B${r},Info!B:B,0))`, result: safeText(p.primary) },
      { formula: `INDEX(Info!N:N,MATCH(B${r},Info!B:B,0))`, result: safeText(p.level) },
    ];
    meta.forEach((v, i) =>
      Object.assign(row.getCell(i + 1), {
        value: v,
        font: metaFont,
        alignment: metaAl,
        border: box,
        numFmt: '000',
      }),
    );
    row.getCell(1).fill = fill('FFFFFFFF');
    p.labels.forEach((v, i) => {
      const x = row.getCell(6 + i);
      x.value = safeText(v);
      x.border = box;
      x.numFmt = '000';
      x.alignment = { horizontal: 'left' };
      if (v === 'Idle') {
        x.font = { name: 'Calibri', size: 11 };
        return;
      }
      if (v === 'Leave') {
        x.fill = fill('FFFF0000');
        x.font = { name: 'Arial Narrow', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
        return;
      }
      const bg = fmt.staticFill[v] || argb(colorOf.get(lc(v)) || '#3D85C6');
      x.fill = fill(bg);
      x.font = { name: 'Arial Narrow', size: 11, bold: true, color: { argb: textOnArgb(bg) } };
    });
    row.height = 15;
  });
  ws.autoFilter = `A3:${lastCol}${lastRow}`;
  const grid = `F4:${lastCol}${lastRow}`;
  if (nP && fmt.cf.length)
    ws.addConditionalFormatting({
      ref: grid,
      rules: fmt.cf.map((c, i) => {
        const style: Partial<ExcelJS.Style> = {};
        if (c.bg) style.fill = fill(c.bg);
        if (c.fc || c.b)
          style.font = { ...(c.fc ? { color: { argb: c.fc } } : {}), ...(c.b ? { bold: true } : {}) };
        return c.k === 'eq'
          ? ({
              type: 'cellIs',
              operator: 'equal',
              formulae: [xlStr(c.t)],
              priority: i + 1,
              style,
            } as ExcelJS.CellIsRuleType)
          : ({
              type: 'expression',
              formulae: [`NOT(ISERROR(SEARCH(${xlStr(c.t)},F4)))`],
              priority: i + 1,
              style,
            } as ExcelJS.ExpressionRuleType);
      }),
    });
  if (nP)
    (
      ws as unknown as { dataValidations: { add: (r: string, v: ExcelJS.DataValidation) => void } }
    ).dataValidations.add(grid, {
      type: 'list',
      allowBlank: true,
      showErrorMessage: false,
      formulae: [`List!$C$3:$C$${2 + clients.length + 50}`],
    });

  // List (client master)
  const ls = wb.addWorksheet('List');
  ls.columns = [8.7, 9, 32.4, 8.7].map((width) => ({ width }));
  ['SLN', 'Client'].forEach((v, i) =>
    Object.assign(ls.getCell(2, 2 + i), {
      value: v,
      fill: fill(GREEN),
      border: box,
      font: { name: 'Arial Narrow', size: 10, color: { argb: 'FFFFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'middle' },
    }),
  );
  clients.forEach((v, k) => {
    const r = 3 + k;
    Object.assign(ls.getCell(r, 2), {
      value: k === 0 ? 1 : { formula: `B${r - 1}+1`, result: k + 1 },
      numFmt: '000',
      font: metaFont,
      alignment: metaAl,
      border: box,
    });
    Object.assign(ls.getCell(r, 3), { value: safeText(v), font: metaFont, alignment: metaAl, border: box });
  });

  // Info (only the columns the planner looks up; contact details are left empty on purpose)
  const inf = wb.addWorksheet('Info');
  inf.columns = [14.4, 30.7, 27.4, 14.4].map((width) => ({ width }));
  const H = [
    'Name',
    'Off Email ID',
    'E-Mail ',
    'Desk No',
    'Shift',
    'AVLBL',
    'EMP ID',
    'Contact No',
    'SkyPe ID',
    'Optional Contact No',
    'Designation',
    'Junior',
    'Resource Type1',
    'Primary (NEW)',
    'Secondary (NEW)',
    'Primary (OLD)',
    'Secondary (OLD)',
    'Tertiary',
    'Quatenary',
  ];
  H.forEach((v, i) =>
    Object.assign(inf.getCell(2, 2 + i), {
      value: v,
      fill: fill('FF0000FF'),
      font: { name: 'Calibri', size: 11, color: { argb: 'FFFFFFFF' } },
    }),
  );
  d.people.forEach((p, k) => {
    const r = 3 + k;
    const v: Record<number, string> = {
      2: p.name,
      8: p.empId || '',
      12: p.designation || '',
      13: p.seniority || '',
      14: p.level,
      15: p.primary || '',
      16: p.secondary || '',
    };
    for (let c = 2; c <= 20; c++)
      Object.assign(inf.getCell(r, c), {
        value: v[c] != null ? safeText(v[c]) : null,
        font: { name: 'Calibri', size: 11, color: { argb: 'FF274E13' } },
        border: box,
      });
  });
  inf.autoFilter = `B2:T${2 + nP}`;
  return wb;
}

export function buildMisRunning(d: MisRunningInput): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ZVKY Pulse';
  wb.created = d.now ?? new Date();
  const thin: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF000000' } };
  const box: Partial<ExcelJS.Borders> = { top: thin, left: thin, bottom: thin, right: thin };
  const head = {
    font: { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFE7E6E6' } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF385623' } } as Fill,
    alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
    border: box,
  };
  const body = { font: { name: 'Calibri', size: 11, color: { argb: 'FF274E13' } }, border: box };
  const projs = d.projects;
  const text = (p: MisProject) =>
    !p.client || lc(p.client) === lc(p.name) ? p.name : `${p.client} - ${p.name}`;
  // one block: header rows + numbered rows; columns are people
  const block = (
    ws: ExcelJS.Worksheet,
    top: number,
    names: string[],
    listOf: (n: string) => string[],
    minRows: number,
    openEnded: boolean,
  ) => {
    const cols = names.map((n) => listOf(n));
    const rows = Math.max(minRows, ...cols.map((c) => c.length + 2));
    const first = top + 2,
      lastR = first + rows - 1;
    ws.getRow(top).height = 30;
    Object.assign(ws.getCell(top, 2), { value: 'Number Of Projects', ...head });
    Object.assign(ws.getCell(top + 1, 2), { value: 'Sl No', ...head });
    names.forEach((n, i) => {
      const c = 3 + i,
        L = xlCol(c);
      Object.assign(ws.getCell(top, c), {
        value: {
          formula: `+COUNTA(${L}${first}:${L}${openEnded ? 1048576 : lastR})`,
          result: cols[i]!.length,
        },
        ...head,
      });
      Object.assign(ws.getCell(top + 1, c), { value: safeText(n), ...head });
    });
    for (let r = first; r <= lastR; r++) {
      Object.assign(ws.getCell(r, 2), {
        value: r === first ? 1 : { formula: `+B${r - 1}+1`, result: r - first + 1 },
        numFmt: '000',
        font: { name: 'Calibri', size: 11 },
        alignment: { horizontal: 'center', vertical: 'middle' },
        border: box,
      });
      names.forEach((_n, i) => {
        const v = cols[i]![r - first];
        Object.assign(ws.getCell(r, 3 + i), { value: v ? safeText(v) : null, ...body });
      });
    }
    return lastR;
  };
  // Producers: first table = lead producer of each project; second table = co-producers
  const prodNames: string[] = [];
  const addN = (n: string) => {
    if (n && !prodNames.includes(n)) prodNames.push(n);
  };
  const ord = d.misOrder || {};
  (ord.producers || []).forEach(addN);
  projs.forEach((p) => addN(p.producer));
  projs.forEach((p) => (p.coProducers || []).forEach(addN));
  const pw = wb.addWorksheet('Producers', { views: [{ showGridLines: false }] });
  pw.columns = [8.7, 13.6, ...prodNames.map(() => 62)].map((width) => ({ width }));
  const end1 = block(pw, 2, prodNames, (n) => projs.filter((p) => p.producer === n).map(text), 23, false);
  if (projs.some((p) => (p.coProducers || []).length))
    block(
      pw,
      end1 + 2,
      prodNames,
      (n) => projs.filter((p) => (p.coProducers || []).includes(n)).map(text),
      9,
      true,
    );
  // Lead: "Client - Project - Static Art / Animation"
  const leadNames = (ord.leads || []).slice();
  projs.forEach((p) =>
    (p.leads || []).forEach((l) => {
      if (l.name && !leadNames.includes(l.name)) leadNames.push(l.name);
    }),
  );
  const lw = wb.addWorksheet('Lead', { views: [{ showGridLines: false }] });
  lw.columns = [8.7, 11, ...leadNames.map(() => 55)].map((width) => ({ width }));
  block(
    lw,
    2,
    leadNames,
    (n) => {
      const out: string[] = [];
      projs.forEach((p) =>
        (p.leads || [])
          .filter((l) => l.name === n)
          .forEach((l) => out.push(text(p) + (l.discipline ? ' - ' + l.discipline : ''))),
      );
      return out;
    },
    30,
    false,
  );
  return wb;
}

export async function workbookBytes(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
