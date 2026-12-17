/**
 * Phase 5 upload and export safety (DECISIONS P-37, P-40): zip guard, cell limits, formula-injection guard and the
 * MIS writers' file names. All workbooks here are built in memory; nothing is read from disk.
 */
import { deflateRawSync } from 'node:zlib';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  buildMisPlanner,
  buildMisRunning,
  DEFAULT_ZIP_LIMITS,
  EMPTY_MIS_FORMAT,
  inspectZip,
  misFY,
  misPlannerFileName,
  misRunningFileName,
  readWorkbook,
  readWorkbookFull,
  safeText,
  workbookBytes,
  WorkbookRejected,
  xlStr,
} from '../src/index.js';

interface Entry {
  name: string;
  data: Uint8Array;
  method?: 0 | 8;
  flags?: number;
  /** Lie about the uncompressed size in the directory. */
  declared?: number;
}

/** Minimal zip writer for hostile archives (CRC left at 0: the guard does not rely on it). */
function zip(entries: Entry[]): Uint8Array {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let off = 0;
  for (const e of entries) {
    const method = e.method ?? 8;
    const body = method === 8 ? deflateRawSync(e.data) : Buffer.from(e.data);
    const name = Buffer.from(e.name);
    const usize = e.declared ?? e.data.byteLength;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(e.flags ?? 0, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(usize, 22);
    lh.writeUInt16LE(name.length, 26);
    parts.push(lh, name, body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(e.flags ?? 0, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(usize, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(off, 42);
    central.push(ch, name);
    off += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, end]));
}
const txt = (s: string) => new TextEncoder().encode(s);
const refused = (b: Uint8Array, re: RegExp, limits = DEFAULT_ZIP_LIMITS) => {
  expect(() => inspectZip(b, limits)).toThrow(WorkbookRejected);
  expect(() => inspectZip(b, limits)).toThrow(re);
};

describe('zip guard (P-40)', () => {
  it('accepts a normal workbook and reports its parts', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('S').getCell('A1').value = 'ok';
    const r = inspectZip(await workbookBytes(wb));
    expect(r.entries).toBeGreaterThan(3);
    expect(r.names).toContain('xl/workbook.xml');
    expect(r.hasExternalLinks).toBe(false);
  });

  it('refuses files that are not zip workbooks, and damaged archives', () => {
    refused(txt('name,date\nA,1\n'), /not an \.xlsx/);
    refused(txt('PK\u0003\u0004 truncated without a directory................'), /damaged/);
    const good = zip([{ name: 'a.xml', data: txt('<a/>') }]);
    refused(good.subarray(0, good.length - 30), /damaged/);
  });

  it('refuses oversized files and too many parts', () => {
    const b = zip([{ name: 'a.xml', data: txt('<a/>') }]);
    refused(b, /larger than/, { ...DEFAULT_ZIP_LIMITS, maxBytes: 10 });
    const many = zip(Array.from({ length: 12 }, (_, i) => ({ name: `p${i}.xml`, data: txt('<a/>') })));
    refused(many, /too many parts/, { ...DEFAULT_ZIP_LIMITS, maxEntries: 10 });
  });

  it('refuses unsafe paths, macros, encryption and unknown compression', () => {
    refused(zip([{ name: '../../evil.xml', data: txt('x') }]), /unsafe file path/);
    refused(zip([{ name: '/abs.xml', data: txt('x') }]), /unsafe file path/);
    refused(zip([{ name: 'xl\\win.xml', data: txt('x') }]), /unsafe file path/);
    refused(zip([{ name: 'xl/vbaProject.bin', data: txt('x') }]), /macros/);
    refused(zip([{ name: 'a.xml', data: txt('x'), flags: 1 }]), /encrypted/);
    const odd = zip([{ name: 'a.xml', data: txt('x'), method: 0 }]);
    odd[8] = 12; // local header method
    const cd = odd.length - 22 - 46 - 5;
    odd[cd + 10] = 12; // central directory method (bzip2)
    refused(odd, /unsupported compression/);
  });

  it('refuses zip bombs: extreme ratios, total expansion and entries that lie about their size', () => {
    const zeros = new Uint8Array(40 * 1024 * 1024); // deflates to ~40 KB
    refused(zip([{ name: 'xl/sheet.xml', data: zeros }]), /compressed suspiciously well/);
    const big = new Uint8Array(2 * 1024 * 1024).map((_, i) => (i * 7919) & 255);
    refused(
      zip([
        { name: 'a.xml', data: big },
        { name: 'b.xml', data: big },
      ]),
      /expands to more than/,
      { ...DEFAULT_ZIP_LIMITS, maxUncompressedBytes: 3 * 1024 * 1024 },
    );
    // Declares 10 bytes but inflates to 100 KB: the inflate cap stops it.
    refused(
      zip([{ name: 'a.xml', data: new Uint8Array(100_000), declared: 10 }]),
      /declared size|size mismatch/,
    );
  });

  it('flags links to other workbooks without following them', () => {
    const r = inspectZip(
      zip([
        { name: 'xl/workbook.xml', data: txt('<w/>') },
        { name: 'xl/externalLinks/externalLink1.xml', data: txt('<l/>') },
      ]),
    );
    expect(r.hasExternalLinks).toBe(true);
  });

  it('enforces the cell limit and turns parser errors into a clear refusal', async () => {
    const wb = new ExcelJS.Workbook();
    const s = wb.addWorksheet('S');
    for (let r = 1; r <= 50; r++) for (let c = 1; c <= 10; c++) s.getCell(r, c).value = r * c;
    const bytes = await workbookBytes(wb);
    await expect(readWorkbookFull(bytes, { maxCells: 100 })).rejects.toThrow(/cells/);
    await expect(readWorkbookFull(bytes, { maxCells: 1000 })).resolves.toBeTruthy();
    await expect(readWorkbook(zip([{ name: 'a.xml', data: txt('<not-a-workbook/>') }]))).rejects.toThrow(
      WorkbookRejected,
    );
  });
});

describe('formula-injection guard and MIS writers (P-37, doc 06)', () => {
  it('prefixes text that a spreadsheet would run as a formula', () => {
    for (const bad of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx', '\rx', '=HYPERLINK("http://x")'])
      expect(safeText(bad).startsWith("'")).toBe(true);
    for (const ok of ['Client A', 'Idle', 'Leave', '3D', 'A-team', '']) expect(safeText(ok)).toBe(ok);
    expect(xlStr('Say "hi"')).toBe('"Say ""hi"""');
  });

  it('writes no formulas from user text and keeps the MIS file names and sheet order', async () => {
    const days = Array.from({ length: 7 }, (_, i) => `2027-03-0${i + 1}`);
    const wb = buildMisPlanner({
      days,
      off: days.map((_, i) => i >= 5),
      holidayNames: {},
      people: [
        {
          name: '=CMD("calc")',
          dept: '+2D',
          primary: '@anim',
          level: 'Senior',
          empId: '-1',
          designation: 'Artist',
          secondary: '',
          labels: days.map((_, i) => (i === 0 ? '=EVIL()' : 'Client A')),
        },
      ],
      clients: [
        { name: 'Client A', color: '#3E5BD8' },
        { name: '=Bad Client', color: '#00AA88' },
      ],
      format: EMPTY_MIS_FORMAT,
      now: new Date('2027-03-01T00:00:00Z'),
    });
    const rn = buildMisRunning({
      projects: [
        {
          client: '=Client',
          name: 'Project One',
          producer: 'Producer One',
          coProducers: [],
          leads: [{ name: '@Lead', discipline: 'Anim' }],
        },
      ],
      misOrder: {},
      now: new Date('2027-03-01T00:00:00Z'),
    });
    for (const book of [wb, rn]) {
      const back = new ExcelJS.Workbook();
      await back.xlsx.load((await workbookBytes(book)) as unknown as ArrayBuffer);
      back.eachSheet((s) =>
        s.eachRow((row) =>
          row.eachCell((c) => {
            const v = c.value as unknown;
            if (v && typeof v === 'object' && 'formula' in v) {
              const f = String((v as { formula: string }).formula);
              expect(f).not.toMatch(/CMD|EVIL|Bad Client/);
            } else if (typeof v === 'string') expect(v).not.toMatch(/^[=+\-@]/);
          }),
        ),
      );
    }
    expect(wb.worksheets.length).toBeGreaterThan(1);
    expect(misPlannerFileName('2027-03-01', '2027-03-04')).toMatch(/03_04/);
    expect(misRunningFileName('2027-03-04')).toMatch(/03_04/);
    expect(misFY('2027-03-31')).toBe('FY2026 - 2027');
    expect(misFY('2027-04-01')).toBe('FY2027 - 2028');
  });
});
