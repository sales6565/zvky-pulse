/**
 * @pulse/xlsx — reads .xlsx files with ExcelJS and exposes them through the subset of the SheetJS API that the
 * PulseCore engine was written against (`utils.sheet_to_json` with header:1/raw/defval:null/blankrows,
 * `utils.decode_range`, `utils.encode_cell`, `wb.SheetNames`, `wb.Sheets`, `cell.s.fgColor.rgb`).
 *
 * Why: the npm build of SheetJS (0.18.5) has unresolved high-severity advisories, and the engine needs only
 * cell values, cached formula results and solid fill colours (red date headers mark holidays). See DECISIONS T-08.
 *
 * Behaviour mirrors what SheetJS returns for the engine's options:
 *  - range always starts at A1 (as the files' <dimension> tags do) and ends at the last non-empty cell;
 *  - dates become Excel 1900 serial numbers (SheetJS without cellDates);
 *  - formulas give their cached result; rich text is flattened; hyperlinks give their text;
 *  - error cells (#N/A …) give null;
 *  - only the cell fill foreground colour is exposed as style.
 */
import ExcelJS from 'exceljs';
import type { CellAddress, CellLike, SheetLike, WorkBookLike, XlsxLike } from '@pulse/core';

const MS_PER_DAY = 86400000;
const EXCEL_EPOCH_OFFSET = 25569; // days between 1899-12-30 and 1970-01-01

export function colToName(c: number): string {
  let s = '';
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export function nameToCol(name: string): number {
  let c = 0;
  for (const ch of name.toUpperCase()) c = c * 26 + (ch.charCodeAt(0) - 64);
  return c - 1;
}
export function encode_cell(a: CellAddress): string {
  return colToName(a.c) + (a.r + 1);
}
export function decode_cell(ref: string): CellAddress {
  const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref.trim());
  if (!m) throw new Error(`Bad cell reference: ${ref}`);
  return { c: nameToCol(m[1]), r: parseInt(m[2], 10) - 1 };
}
export function decode_range(ref: string): { s: CellAddress; e: CellAddress } {
  const [a, b] = ref.split(':');
  const s = decode_cell(a);
  return { s, e: b ? decode_cell(b) : { ...s } };
}

export function dateToSerial(d: Date): number {
  return d.getTime() / MS_PER_DAY + EXCEL_EPOCH_OFFSET;
}

/** Convert an ExcelJS cell value to the raw value SheetJS would return (or undefined for "no value"). */
export function rawValue(v: ExcelJS.CellValue | undefined): unknown {
  if (v == null) return undefined;
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  if (v instanceof Date) return dateToSerial(v);
  if (typeof v === 'object') {
    if ('error' in v) return undefined;
    if ('richText' in v && Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('formula' in v || 'sharedFormula' in v) {
      const r = (v as { result?: ExcelJS.CellValue }).result;
      return rawValue(r as ExcelJS.CellValue);
    }
    if ('text' in v && 'hyperlink' in v)
      return rawValue((v as ExcelJS.CellHyperlinkValue).text as ExcelJS.CellValue);
  }
  return undefined;
}

function fillRgb(cell: ExcelJS.Cell): string | undefined {
  const fill = cell.fill as ExcelJS.FillPattern | undefined;
  if (!fill || fill.type !== 'pattern' || fill.pattern === 'none') return undefined;
  const argb = fill.fgColor && (fill.fgColor as { argb?: string }).argb;
  return argb ? String(argb).toUpperCase() : undefined;
}

function toSheet(ws: ExcelJS.Worksheet): SheetLike {
  const sheet: SheetLike = {};
  let maxR = -1,
    maxC = -1;
  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const v = rawValue(cell.value);
      if (v === undefined) return;
      const c: CellLike = { v };
      const rgb = fillRgb(cell);
      if (rgb) c.s = { fgColor: { rgb } };
      sheet[encode_cell({ r: rowNumber - 1, c: colNumber - 1 })] = c;
      if (rowNumber - 1 > maxR) maxR = rowNumber - 1;
      if (colNumber - 1 > maxC) maxC = colNumber - 1;
    });
  });
  if (maxR >= 0) sheet['!ref'] = `A1:${encode_cell({ r: maxR, c: maxC })}`;
  return sheet;
}

function sheet_to_json(ws: SheetLike): unknown[][] {
  const ref = ws['!ref'];
  if (!ref) return [];
  const { s, e } = decode_range(ref);
  const rows: unknown[][] = [];
  for (let r = s.r; r <= e.r; r++) {
    const row: unknown[] = new Array(e.c - s.c + 1);
    for (let c = s.c; c <= e.c; c++) {
      const cell = ws[encode_cell({ r, c })] as CellLike | undefined;
      row[c - s.c] = cell && cell.v !== undefined ? cell.v : null;
    }
    rows.push(row);
  }
  return rows;
}

/** The SheetJS-compatible utility object passed to PulseCore parsers in place of `XLSX`. */
export const XLSX: XlsxLike = {
  utils: {
    sheet_to_json: (ws) => sheet_to_json(ws),
    decode_range,
    encode_cell,
  },
};

export interface ReadOptions {
  /** Refuse files larger than this many bytes (checked before parsing). */
  maxBytes?: number;
}

/** Parse an .xlsx file held in memory. Nothing is written to disk. */
export async function readWorkbook(
  data: Uint8Array | ArrayBuffer,
  opts: ReadOptions = {},
): Promise<WorkBookLike> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (opts.maxBytes != null && bytes.byteLength > opts.maxBytes) {
    throw new Error(`File is larger than the ${Math.round(opts.maxBytes / 1048576)} MB limit.`);
  }
  // .xlsx files are zip archives: check the "PK\x03\x04" signature before handing the bytes to the parser.
  if (
    bytes.byteLength < 4 ||
    bytes[0] !== 0x50 ||
    bytes[1] !== 0x4b ||
    bytes[2] !== 0x03 ||
    bytes[3] !== 0x04
  ) {
    throw new Error('Not an .xlsx workbook.');
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  );
  const out: WorkBookLike = { SheetNames: [], Sheets: {} };
  wb.eachSheet((ws) => {
    out.SheetNames.push(ws.name);
    out.Sheets[ws.name] = toSheet(ws);
  });
  return out;
}
