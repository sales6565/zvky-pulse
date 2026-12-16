// Data shapes used by the engine. Field names match the prototype (handoff doc 03) on purpose,
// so that prototype data, snapshots and imports work unchanged.

export type RangeType = 'client' | 'internal' | 'training' | 'leave' | 'idle';

export interface Holiday {
  d: string;
  label: string;
  detected?: boolean;
}

export interface Settings {
  levels: string[];
  software: string[];
  departments: string[];
  disciplines: string[];
  workDays: number[];
  holidays: Holiday[];
  managers?: string[];
  longIdleDays: number;
  endingSoonDays: number;
  statuses: string[];
  priorities: string[];
  leaveTypes: string[];
  misOrder?: { producers: string[]; leads: string[] };
  removedHolidays?: string[];
  [k: string]: unknown;
}

/** A booking range (prototype "Allocation"). Inclusive calendar dates. */
export interface Range {
  id?: string;
  s: string;
  e: string;
  t: RangeType;
  c?: string;
  p?: string | null;
  auto?: boolean;
  l?: string;
  lt?: string;
  note?: string;
  pct?: number;
  src?: string;
  created?: string;
  by?: string;
  [k: string]: unknown;
}

export interface Resource {
  id: string;
  name: string;
  aliases?: string[];
  empId?: string;
  dept?: string;
  primary?: string;
  secondary: string[];
  software: string[];
  proficiency?: Record<string, string>;
  level?: string;
  sourceLevel?: string;
  designation?: string;
  joining?: string;
  exit?: string;
  status: 'Active' | 'Upcoming' | 'Inactive' | string;
  inactiveBy?: string;
  src?: string;
  edited?: Record<string, boolean>;
  created?: string;
  createdBy?: string;
  [k: string]: unknown;
}

export interface Client {
  id: string;
  name: string;
  code?: string;
  color: string;
  notes?: string;
  src?: string;
  created?: string;
  createdBy?: string;
  [k: string]: unknown;
}

export interface Lead {
  name: string;
  discipline: string;
}

export interface Project {
  id: string;
  key?: string;
  name: string;
  clientId: string;
  clientName?: string;
  producer?: string;
  coProducers?: string[];
  leads?: Lead[];
  start?: string;
  end?: string;
  status: string;
  priority?: string;
  headcount?: number | null;
  color?: string;
  notes?: string;
  src?: string;
  inProducerList?: boolean;
  inLeadList?: boolean;
  closedBy?: string;
  closedAt?: string;
  edited?: Record<string, boolean>;
  created?: string;
  createdBy?: string;
  [k: string]: unknown;
}

export interface State {
  settings: Settings;
  resources: Resource[];
  clients: Client[];
  projects: Project[];
  alloc: Record<string, Range[]>;
  snapshots?: unknown[];
  [k: string]: unknown;
}

/** Minimal subset of the SheetJS API that the engine uses. Implemented by @pulse/xlsx (ExcelJS-backed). */
export interface CellLike {
  v?: unknown;
  s?: { fgColor?: { rgb?: string } };
}
export interface SheetLike {
  '!ref'?: string;
  [address: string]: CellLike | string | undefined;
}
export interface WorkBookLike {
  SheetNames: string[];
  Sheets: Record<string, SheetLike>;
}
export interface CellAddress {
  r: number;
  c: number;
}
export interface XlsxLike {
  utils: {
    sheet_to_json(ws: SheetLike, opts: { header: 1; raw: true; defval: null; blankrows: true }): unknown[][];
    decode_range(ref: string): { s: CellAddress; e: CellAddress };
    encode_cell(addr: CellAddress): string;
  };
}
