/**
 * Synthetic MIS workbook generator (no real data). Produces a Studio Planner and a Running Project List with the
 * same structure the real MIS files have (handoff doc 05): planner sheet with header row 3, one column per calendar
 * day (first a date, then `=prev+1` formulas), red header fills on weekends and holidays, "Idle" in weekend cells,
 * an Info sheet (with obviously fake contact values that must be ignored), Producers/Lead sheets with blocks.
 *
 * It also returns an independently computed expectation (from the generator's own model, not from the engine),
 * which CI tests compare the engine against.
 */
import ExcelJS from 'exceljs';

export interface SyntheticOptions {
  seed?: number;
  people?: number;
  start?: string;
  days?: number;
}

type Cell = string | number | null;
interface Person {
  name: string;
  dept: string;
  skill: string;
  type: string;
  designation: string;
  seniority: string;
  empId: string;
  joinIdx: number;
  cells: Cell[];
}

const DAY = 86400000;
const isoToDate = (iso: string) => new Date(iso + 'T00:00:00Z');
const addIso = (iso: string, k: number) =>
  new Date(isoToDate(iso).getTime() + k * DAY).toISOString().slice(0, 10);
const dowOf = (iso: string) => isoToDate(iso).getUTCDay();

function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SYN_CLIENTS = [
  'Northwind Games',
  'Blue Harbor Studios',
  'Orchid Interactive',
  'Kestrel',
  'Lumen Forge',
];
/** A spelling variant that the client-key rule must merge with "Northwind Games". */
export const SYN_CLIENT_VARIANT = 'Northwind';
const SKILLS = [
  'Animation- Spine',
  'Animation- AE',
  'UI ART',
  'Concept',
  'Color',
  'Painting- Object',
  'Technical Art - Unity',
  '3D Modeling',
];
const TYPES = ['Junior', 'Mid', 'Senior'];
export const FAKE_CONTACT = {
  email: 'nobody@example.invalid',
  phone: '+00 0000 000000',
  skype: 'fake.skype.id',
  desk: 'D-000',
};

export interface SyntheticExpectation {
  start: string;
  days: number;
  holidays: string[];
  people: number;
  perPerson: Record<
    string,
    { booked: number; idle: number; leave: number; training: number; notBooked: number; workingDays: number }
  >;
  period: [string, string];
  asOf: string;
  today: {
    booked: number;
    idle: number;
    leave: number;
    training: number;
    notBooked: number;
    notActive: number;
  };
  clients: number;
  producerProjects: Record<string, number>;
  leadProjects: Record<string, number>;
}

export async function generateSyntheticMis(opts: SyntheticOptions = {}) {
  const rnd = prng(opts.seed ?? 20270301);
  const start = opts.start ?? '2027-03-01'; // a Monday
  const days = opts.days ?? 42;
  const holidays = [addIso(start, 17)]; // a Thursday, marked red in the header like MIS does
  const nPeople = opts.people ?? 36;
  const isWorking = (iso: string) => {
    const d = dowOf(iso);
    return d !== 0 && d !== 6 && !holidays.includes(iso);
  };

  // ---- model ----
  const people: Person[] = [];
  for (let i = 0; i < nPeople; i++) {
    const skill = SKILLS[i % SKILLS.length];
    const p: Person = {
      name: `Synthetic Artist ${String(i + 1).padStart(2, '0')}`,
      dept: i % 4 === 3 ? '3D' : '2D',
      skill,
      type: TYPES[i % 3],
      designation: i === 5 ? 'Intern Artist' : i % 7 === 0 ? 'Lead Artist' : 'Artist',
      seniority: i % 7 === 0 ? 'Lead' : '',
      empId: i === 5 ? 'INT' : `SYN${1000 + i}`,
      joinIdx: i === nPeople - 1 ? 15 : 0,
      cells: new Array(days).fill(null),
    };
    let label: Cell = null;
    for (let d = 0; d < days; d++) {
      const iso = addIso(start, d);
      if (d < p.joinIdx) continue;
      if (!isWorking(iso)) {
        p.cells[d] = rnd() < 0.8 ? 'Idle' : null;
        continue;
      } // MIS writes Idle on weekends/holidays
      if (d >= days - 6 && i % 5 === 0) {
        p.cells[d] = null;
        continue;
      } // unplanned tail for some people
      if (label == null || rnd() < 0.18) {
        const x = rnd();
        label =
          x < 0.62
            ? i % 6 === 2 && rnd() < 0.5
              ? SYN_CLIENT_VARIANT
              : SYN_CLIENTS[Math.floor(rnd() * SYN_CLIENTS.length)]
            : x < 0.77
              ? 'Idle'
              : x < 0.85
                ? 'Leave'
                : x < 0.92
                  ? 'Unity Training'
                  : 'Zvky - Portfolio';
      }
      p.cells[d] = label;
    }
    people.push(p);
  }
  // one stray numeric cell (junk) on a working day
  people[3].cells[2] = 42;

  // ---- expectation (independent of the engine) ----
  const asOf = addIso(start, 7);
  const period: [string, string] = [asOf, addIso(asOf, 27)];
  const perPerson: SyntheticExpectation['perPerson'] = {};
  const cat = (v: Cell): 'booked' | 'idle' | 'leave' | 'training' | 'notBooked' => {
    if (v == null || typeof v === 'number') return 'notBooked';
    const k = v.toLowerCase();
    if (k === 'idle') return 'idle';
    if (/\bleave\b/.test(k)) return 'leave';
    if (/training/.test(k)) return 'training';
    return 'booked'; // client or internal
  };
  for (const p of people) {
    const t = { booked: 0, idle: 0, leave: 0, training: 0, notBooked: 0, workingDays: 0 };
    for (let d = 0; d < days; d++) {
      const iso = addIso(start, d);
      if (iso < period[0] || iso > period[1] || !isWorking(iso)) continue;
      t.workingDays++;
      if (d < p.joinIdx) continue;
      t[cat(p.cells[d])]++;
    }
    perPerson[p.name] = t;
  }
  const today = { booked: 0, idle: 0, leave: 0, training: 0, notBooked: 0, notActive: 0 };
  const dAsOf = 7;
  for (const p of people) {
    if (dAsOf < p.joinIdx) {
      today.notActive++;
      continue;
    }
    today[cat(p.cells[dAsOf])]++;
  }

  // ---- running project list model ----
  const projects = [
    {
      client: 'Northwind Games',
      name: 'Harbor Run',
      producer: 'Producer One',
      leads: [
        ['Lead One', 'Static Art'],
        ['Lead One', 'Animation'],
      ],
    },
    {
      client: 'Northwind Games',
      name: 'Night Market',
      producer: 'Producer One',
      leads: [['Lead Two', 'Animation']],
    },
    {
      client: 'Blue Harbor Studios',
      name: 'Tidepool',
      producer: 'Producer Two',
      leads: [['Lead Two', 'Static Art']],
    },
    { client: 'Orchid Interactive', name: 'Petal Rush', producer: 'Producer Two', leads: [] },
    { client: 'Kestrel', name: 'Skyline', producer: 'Producer Three', leads: [['Lead Three', 'Animation']] },
    {
      client: 'Lumen Forge',
      name: 'Lumen Forge - Ember Theme',
      producer: 'Producer Three',
      leads: [['Lead One', 'Static Art']],
    },
  ];
  const coProducers = [{ producer: 'Producer Four', project: 1 }]; // second block on the Producers sheet
  const producerNames = ['Producer One', 'Producer Two', 'Producer Three', 'Producer Four', 'Producer Five'];
  const leadNames = ['Lead One', 'Lead Two', 'Lead Three', 'Lead Four'];
  const producerProjects: Record<string, number> = Object.fromEntries(producerNames.map((n) => [n, 0]));
  projects.forEach((p) => producerProjects[p.producer]++);
  coProducers.forEach((c) => producerProjects[c.producer]++);
  const leadProjects: Record<string, number> = Object.fromEntries(leadNames.map((n) => [n, 0]));
  projects.forEach((p) => [...new Set(p.leads.map((l) => l[0]))].forEach((n) => leadProjects[n]++));

  // ---- planner workbook ----
  const wb = new ExcelJS.Workbook();
  wb.creator = 'synthetic';
  wb.created = new Date(Date.UTC(2027, 0, 1));
  wb.addWorksheet('Summary').getCell('A1').value = 'Summary (synthetic)';
  const ws = wb.addWorksheet('Studio Planner');
  ws.getCell('B2').value = 'Artists';
  const head = ['SLN', 'Resource', 'Department', 'Primary Skill', 'Resource Type'];
  head.forEach((h, i) => (ws.getCell(3, i + 1).value = h));
  for (let d = 0; d < days; d++) {
    const iso = addIso(start, d);
    const cell = ws.getCell(3, 6 + d);
    if (d === 0) cell.value = isoToDate(iso);
    else
      cell.value = {
        formula: `${ws.getCell(3, 5 + d).address}+1`,
        result: isoToDate(iso),
      } as ExcelJS.CellFormulaValue;
    cell.numFmt = 'd-mmm-yy';
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isWorking(iso) ? 'FF385623' : 'FFFF0000' },
    };
  }
  people.forEach((p, i) => {
    const r = 4 + i;
    ws.getCell(r, 1).value = i + 1;
    ws.getCell(r, 2).value = p.name;
    ws.getCell(r, 3).value = p.dept;
    ws.getCell(r, 4).value = p.skill;
    ws.getCell(r, 5).value = p.type;
    p.cells.forEach((v, d) => {
      if (v != null) ws.getCell(r, 6 + d).value = v;
    });
  });
  const list = wb.addWorksheet('List');
  ['Idle', 'Leave', 'Training', ...SYN_CLIENTS].forEach((c, i) => {
    list.getCell(3 + i, 2).value = i + 1;
    list.getCell(3 + i, 3).value = c;
  });
  const info = wb.addWorksheet('Info');
  const infoHead = [
    'Name',
    'Off Email ID',
    'E-Mail',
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
  infoHead.forEach((h, i) => (info.getCell(2, i + 2).value = h));
  people.forEach((p, i) => {
    const r = 3 + i;
    const v: Record<string, Cell> = {
      Name: p.name,
      'Off Email ID': FAKE_CONTACT.email,
      'E-Mail': FAKE_CONTACT.email,
      'Desk No': FAKE_CONTACT.desk,
      Shift: 'General',
      AVLBL: 'Yes',
      'EMP ID': p.empId,
      'Contact No': FAKE_CONTACT.phone,
      'SkyPe ID': FAKE_CONTACT.skype,
      'Optional Contact No': FAKE_CONTACT.phone,
      Designation: p.designation,
      Junior: p.seniority,
      'Resource Type1': p.type,
      'Primary (NEW)': p.skill,
      'Secondary (NEW)': i % 2 ? 'Color' : 'Concept',
    };
    infoHead.forEach((h, c) => {
      if (v[h] != null) info.getCell(r, c + 2).value = v[h];
    });
  });
  const planner = Buffer.from(await wb.xlsx.writeBuffer());

  // ---- running list workbook ----
  const rw = new ExcelJS.Workbook();
  const writeBlock = (
    sheet: ExcelJS.Worksheet,
    top: number,
    names: string[],
    entries: Record<string, string[]>,
  ) => {
    sheet.getCell(top, 2).value = 'Number Of Projects';
    sheet.getCell(top + 1, 2).value = 'Sl No';
    names.forEach((n, j) => {
      sheet.getCell(top, 3 + j).value = {
        formula: `COUNTA(${sheet.getCell(top + 2, 3 + j).address}:${sheet.getCell(top + 20, 3 + j).address})`,
        result: (entries[n] || []).length,
      } as ExcelJS.CellFormulaValue;
      sheet.getCell(top + 1, 3 + j).value = n;
      (entries[n] || []).forEach((e, k) => {
        sheet.getCell(top + 2 + k, 2).value = k + 1;
        sheet.getCell(top + 2 + k, 3 + j).value = e;
      });
    });
    return top + 2 + Math.max(1, ...names.map((n) => (entries[n] || []).length)) + 2;
  };
  const full = (p: (typeof projects)[number]) =>
    p.name.startsWith(p.client) ? p.name : `${p.client} - ${p.name}`;
  const prodSheet = rw.addWorksheet('Producers');
  const block1: Record<string, string[]> = {};
  projects.forEach((p) => (block1[p.producer] = [...(block1[p.producer] || []), full(p)]));
  const next = writeBlock(prodSheet, 2, producerNames, block1);
  const block2: Record<string, string[]> = {};
  coProducers.forEach(
    (c) => (block2[c.producer] = [...(block2[c.producer] || []), full(projects[c.project])]),
  );
  writeBlock(prodSheet, next, ['Producer Four'], block2);
  const leadSheet = rw.addWorksheet('Lead');
  const lb: Record<string, string[]> = {};
  projects.forEach((p) =>
    p.leads.forEach(([n, disc]) => (lb[n] = [...(lb[n] || []), `${full(p)} - ${disc}`])),
  );
  writeBlock(leadSheet, 2, leadNames, lb);
  const running = Buffer.from(await rw.xlsx.writeBuffer());

  const expected: SyntheticExpectation = {
    start,
    days,
    holidays,
    people: nPeople,
    perPerson,
    period,
    asOf,
    today,
    clients: SYN_CLIENTS.length,
    producerProjects,
    leadProjects,
  };
  return { planner, running, expected };
}
