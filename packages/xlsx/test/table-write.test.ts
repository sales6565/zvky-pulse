/**
 * Phase 6 executive report Excel writer: Unicode survives, data never becomes a formula, sheet names are made
 * valid and unique. Built and read back in memory.
 */
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { tableWorkbookBytes } from '../src/index.js';

describe('table workbook writer', () => {
  it('keeps Unicode text, writes no formulas and fixes sheet names', async () => {
    const bytes = await tableWorkbookBytes(
      [
        {
          name: 'Snapshot: next [6] weeks / all',
          headerRow: 0,
          rows: [
            ['Name', 'Note', 'Count'],
            ['Ærøskøbing Studio – नमस्ते – 東京 – 🎬', '=HYPERLINK("http://x","y")', 3],
            [{ v: '+SUM(A1:A2)', fill: '#3E5BD8', bold: true }, '@cmd', null],
          ],
        },
        { name: 'Snapshot: next [6] weeks / all', rows: [['second']] },
      ],
      { title: 'Executive report (synthetic)' },
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
    const names = wb.worksheets.map((w) => w.name);
    expect(names[0]).not.toMatch(/[[\]:*?/\\]/);
    expect(names[0]!.length).toBeLessThanOrEqual(31);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(2);
    const ws = wb.worksheets[0]!;
    expect(ws.getCell('A2').value).toBe('Ærøskøbing Studio – नमस्ते – 東京 – 🎬');
    let formulas = 0;
    wb.eachSheet((s) => s.eachRow((r) => r.eachCell((c) => void (c.formula ? formulas++ : 0))));
    expect(formulas).toBe(0);
    for (const ref of ['B2', 'A3', 'B3']) {
      const v = String(ws.getCell(ref).value);
      expect(v.startsWith("'")).toBe(true);
    }
    expect(ws.getCell('C2').value).toBe(3);
  });
});
