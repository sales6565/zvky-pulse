/**
 * Plain table workbooks (Phase 6 executive report Excel export; prototype exportXlsx). Each sheet is a list of rows;
 * a cell may carry a fill colour (client colours in the booking grid). Text goes through `safeText` (P-37) so data
 * can never become a formula. No formulas, macros, links or images are written.
 */
import ExcelJS from 'exceljs';
import { argb, safeText } from './mis-write.js';

export type TableValue = string | number | null | undefined;
export interface TableCell {
  v: TableValue;
  /** Background colour, #RRGGBB. */
  fill?: string;
  /** Text colour, #RRGGBB. */
  ink?: string;
  bold?: boolean;
}
export interface TableSheet {
  /** Sheet name (Excel limits: 31 characters, no []:*?/\). */
  name: string;
  /** Column widths in characters. */
  widths?: number[];
  /** Index of the header row (bold, light fill), if any. */
  headerRow?: number;
  rows: (TableValue | TableCell)[][];
}

const sheetName = (s: string) => s.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || 'Sheet';
const isCell = (x: unknown): x is TableCell => typeof x === 'object' && x !== null && 'v' in x;

export function buildTableWorkbook(
  sheets: TableSheet[],
  meta: { title: string; creator?: string },
): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = meta.creator ?? 'ZVKY Pulse';
  wb.title = meta.title;
  const used = new Set<string>();
  for (const s of sheets) {
    let name = sheetName(s.name);
    for (let i = 2; used.has(name.toLowerCase()); i++) name = sheetName(s.name).slice(0, 28) + ' ' + i;
    used.add(name.toLowerCase());
    const ws = wb.addWorksheet(name);
    s.rows.forEach((row, ri) => {
      const r = ws.getRow(ri + 1);
      row.forEach((x, ci) => {
        const c = isCell(x) ? x : { v: x };
        const cell = r.getCell(ci + 1);
        cell.value = typeof c.v === 'number' ? c.v : c.v == null ? null : safeText(c.v);
        if (c.fill)
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: argb(c.fill) },
            bgColor: { argb: argb(c.fill) },
          };
        if (c.ink || c.bold)
          cell.font = {
            ...(c.ink ? { color: { argb: argb(c.ink) } } : {}),
            ...(c.bold ? { bold: true } : {}),
          };
        if (ri === s.headerRow) {
          cell.font = { ...(cell.font ?? {}), bold: true };
          if (!c.fill)
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: 'FFF3F4F6' },
              bgColor: { argb: 'FFF3F4F6' },
            };
        }
        cell.alignment = { vertical: 'top', wrapText: true };
      });
    });
    (s.widths ?? []).forEach((w, i) => (ws.getColumn(i + 1).width = w));
    if (s.headerRow !== undefined) ws.views = [{ state: 'frozen', ySplit: s.headerRow + 1 }];
  }
  return wb;
}

export async function tableWorkbookBytes(sheets: TableSheet[], meta: { title: string; creator?: string }) {
  return new Uint8Array(await buildTableWorkbook(sheets, meta).xlsx.writeBuffer());
}
