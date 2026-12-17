import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { dateToSerial, decode_range, encode_cell, readWorkbook, XLSX } from '../src/index.js';

async function book(fill: (ws: ExcelJS.Worksheet) => void): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  fill(wb.addWorksheet('S'));
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

describe('@pulse/xlsx reader', () => {
  it('encodes and decodes A1 references', () => {
    expect(encode_cell({ r: 0, c: 0 })).toBe('A1');
    expect(encode_cell({ r: 9, c: 27 })).toBe('AB10');
    expect(decode_range('B3:AZ120')).toEqual({ s: { r: 2, c: 1 }, e: { r: 119, c: 51 } });
    expect(dateToSerial(new Date('2026-12-14T00:00:00Z'))).toBe(46370);
  });

  it('returns SheetJS-style rows: dates as serials, cached formula results, rich text, nulls for errors and gaps', async () => {
    const buf = await book((ws) => {
      ws.getCell('B2').value = 'Resource';
      ws.getCell('C2').value = new Date(Date.UTC(2026, 11, 14));
      ws.getCell('D2').value = {
        formula: 'C2+1',
        result: new Date(Date.UTC(2026, 11, 15)),
      } as ExcelJS.CellFormulaValue;
      ws.getCell('E2').value = { richText: [{ text: 'Blue ' }, { text: 'Harbor' }] };
      ws.getCell('F2').value = { error: '#N/A' } as ExcelJS.CellErrorValue;
      ws.getCell('C4').value = 7;
    });
    const wb = await readWorkbook(buf);
    expect(wb.SheetNames).toEqual(['S']);
    const rows = XLSX.utils.sheet_to_json(wb.Sheets.S, {
      header: 1,
      raw: true,
      defval: null,
      blankrows: true,
    });
    expect(wb.Sheets.S['!ref']).toBe('A1:E4');
    expect(rows).toEqual([
      [null, null, null, null, null],
      [null, 'Resource', 46370, 46371, 'Blue Harbor'],
      [null, null, null, null, null],
      [null, null, 7, null, null],
    ]);
  });

  it('exposes solid fill colours like SheetJS cellStyles (red header = holiday)', async () => {
    const buf = await book((ws) => {
      ws.getCell('A1').value = 1;
      ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF0000' } };
      ws.getCell('B1').value = 2;
    });
    const wb = await readWorkbook(buf);
    expect(
      /^(FF)?FF0000$/.test(
        String((wb.Sheets.S.A1 as { s?: { fgColor?: { rgb?: string } } }).s?.fgColor?.rgb),
      ),
    ).toBe(true);
    expect((wb.Sheets.S.B1 as { s?: unknown }).s).toBeUndefined();
  });

  it('rejects non-xlsx input and oversized files before parsing', async () => {
    await expect(readWorkbook(new TextEncoder().encode('not a zip'))).rejects.toThrow(/not an .xlsx/i);
    const buf = await book((ws) => {
      ws.getCell('A1').value = 1;
    });
    await expect(readWorkbook(buf, { maxBytes: 10 })).rejects.toThrow(/limit/);
  });
});
