/**
 * MIS import / export API client (server: apps/server/src/routes/mis.ts). Workbooks are read in the browser only to
 * base64 them for the request (DECISIONS P-41); nothing is kept in browser storage, and the server never stores the
 * workbook itself (B-09).
 */
import { api, ApiError, getJson } from '../../lib/api';

export interface UploadFile {
  name: string;
  data: string;
}
export interface FileMeta {
  kind: 'planner' | 'running';
  name: string;
  bytes: number;
  sha256: string;
  externalLinks?: boolean;
}
export interface Named {
  id: string;
  name: string;
}
export interface ImportDecisions {
  closeMissingProjects?: boolean;
  deactivateMissing?: boolean;
  conflicts?: Record<string, 'keep' | 'mis'>;
  keepOpen?: string[];
  keepActive?: string[];
  /** P-35: closing projects missing from the Running List needs this explicit confirmation. */
  confirmCloseProjects?: boolean;
  /** P-44: weekdays the planner only suggests as holidays; added as holidays only when listed here. */
  confirmHolidays?: string[];
}
export interface AmbiguousHoliday {
  d: string;
  reason: 'blank' | 'allIdle';
  label: string;
  confirmed: boolean;
}
export interface MappingSuggestion {
  resource: string;
  name: string;
  client: string;
  clientName: string;
  project: string;
  projectName: string;
  s: string;
  e: string;
}
export interface ImportPreview {
  id: number;
  asOf: string;
  files: FileMeta[];
  decisions: ImportDecisions;
  expiresAt: string;
  window: { start: string; end: string };
  counts: Record<string, number>;
  newResources: Named[];
  missingResources: (Named & { deactivate: boolean })[];
  updatedResources: (Named & { fields: { field: string; from: unknown; to: unknown }[] })[];
  protectedFields: (Named & { field: string; pulse: unknown; mis: unknown })[];
  newClients: string[];
  newProjects: Named[];
  closedProjects: (Named & {
    kept: boolean;
    status: string;
    producer: string;
    coProducers: string[];
    bookings: number;
    people: number;
    currentOrFutureBookings: number;
  })[];
  ambiguousHolidays: AmbiguousHoliday[];
  mapping: { carried: number; unmapped: number; inferredRemoved: number; suggestions: MappingSuggestion[] };
  reopenedProjects: Named[];
  ownerChanges: (Named & { field: string; from: string; to: string })[];
  changedAlloc: Named[];
  conflicts: {
    id: string;
    resource: string;
    name: string;
    pulse: { s: string; e: string; label: string; project: string };
    mis: { s: string; e: string; label: string };
  }[];
  holidays: (string | { d: string; label?: string })[];
  notes: string[];
  warnings: { code: string; message: string }[];
  pastChanges: { people: Named[]; holidays: string[] };
  earliestChange: string | null;
}
export interface ImportRow {
  id: number;
  kind: 'mis' | 'leave';
  asOf: string | null;
  plannerName: string | null;
  plannerBytes: number | null;
  runningName: string | null;
  runningBytes: number | null;
  status: string;
  counts: Record<string, unknown> | null;
  reason: string | null;
  error: string | null;
  createdAt: string;
  createdByName: string;
  appliedAt: string | null;
  appliedByName: string;
}
export interface LeavePreview {
  id: number;
  file: { name: string; bytes: number; sha256: string };
  counts: Record<string, number>;
  add: { rid: string; name: string; s: string; e: string; type: string }[];
  duplicates: { name: string; s: string; e: string }[];
  unmatched: string[];
  outOfScope: { name: string; s: string; e: string }[];
  outsideEmployment: { name: string; s: string; e: string }[];
  invalidRows: string[];
  holidays: string[];
  holidaysSkipped: { d: string; why: string }[];
  unknownTypes: string[];
  past: { leaves: number; holidays: number };
}
export interface MisFormatInfo {
  learned: boolean;
  rules: number;
  fills: number;
  clients: number;
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
}
export interface Snapshot {
  id: string;
  asOf: string;
  start: string;
  days: number;
  importedAt: string;
  importedBy: string;
  files: string[];
  counts: { resources: number; projects: number; clients: number } | null;
}
export interface Changes {
  base: { id: string; asOf: string; importedAt: string; importedBy: string };
  target: { id: string; asOf: string; importedAt: string; importedBy: string };
  window: { from: string; to: string; workingDays: number };
  moved: (Named & { from: string; to: string; s: string; e: string; days: number })[];
  becameIdle: (Named & { from?: string; s: string; e: string; days: number })[];
  noLongerIdle: (Named & { to?: string; s: string; e: string; days: number })[];
  extended: (Named & { client?: string; from: string; to: string; days: number })[];
  reduced: (Named & { client?: string; from: string; to: string; days: number })[];
  changedDays: number;
  newResources: Named[];
  removedResources: Named[];
  joining: (Named & { joining: string; dept: string })[];
  leaving: (Named & { exit: string; status: string })[];
  leave: (Named & { added: number; removed: number; s: string; e: string })[];
  totals: Record<'base' | 'target', { work: number; idle: number; leave: number; training: number }>;
  newProjects: Named[];
  closedProjects: Named[];
  newClients: Named[];
  ownerChanges: (Named & { from: string; to: string; leadsFrom: string[]; leadsTo: string[] })[];
}

/** File → base64 (no data: prefix). */
export function fileToUpload(f: File): Promise<UploadFile> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({ name: f.name, data: String(r.result).split(',')[1] ?? '' });
    r.onerror = () => reject(r.error ?? new Error('The file could not be read.'));
    r.readAsDataURL(f);
  });
}

export const misApi = {
  preview: (files: UploadFile[], asOf?: string) =>
    api<ImportPreview>('POST', '/api/mis/imports/preview', { files, ...(asOf ? { asOf } : {}) }),
  repreview: (id: number, decisions: ImportDecisions) =>
    api<ImportPreview>('POST', `/api/mis/imports/${id}/preview`, { decisions }),
  apply: (id: number, body: { decisions: ImportDecisions; reason?: string; replaceSnapshot?: boolean }) =>
    api<{ id: number; asOf: string; written: Record<string, number> }>(
      'POST',
      `/api/mis/imports/${id}/apply`,
      body,
    ),
  discard: (id: number) => api<{ id: number }>('POST', `/api/mis/imports/${id}/discard`, {}),
  history: () => getJson<{ imports: ImportRow[] }>('/api/mis/imports'),
  leavePreview: (file: UploadFile) => api<LeavePreview>('POST', '/api/mis/leave/preview', { file }),
  leaveApply: (id: number, reason?: string) =>
    api<{ id: number; counts: Record<string, number> }>(
      'POST',
      `/api/mis/leave/${id}/apply`,
      reason ? { reason } : {},
    ),
  snapshots: () => getJson<{ snapshots: Snapshot[] }>('/api/mis/snapshots'),
  changes: (q: { base?: string; target?: string; from?: string }) => {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => !!v) as [string, string][]);
    return getJson<Changes>(`/api/mis/changes${p.size ? `?${p}` : ''}`);
  },
  format: () => getJson<MisFormatInfo>('/api/mis/format'),
  learnFormat: (file: UploadFile, version: number) =>
    api<MisFormatInfo>('POST', '/api/mis/format', { file, version }),
  resetFormat: (version: number) => api<MisFormatInfo>('POST', '/api/mis/format/reset', { version }),
};

/** Download an MIS export. The server sets the file name; the browser saves the bytes (no storage). */
export async function downloadMis(
  which: 'planner' | 'running',
  start: string,
  weeks: number,
): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`/api/mis/export?which=${which}&start=${start}&weeks=${weeks}`, {
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'The server could not be reached. Check your connection and try again.');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
    throw new ApiError(
      res.status,
      body?.error?.code ?? `HTTP_${res.status}`,
      body?.error?.message ?? `Export failed (${res.status}).`,
    );
  }
  const cd = res.headers.get('content-disposition') ?? '';
  const m = cd.match(/filename\*=UTF-8''([^;]+)/i) ?? cd.match(/filename="?([^";]+)"?/i);
  const name = m ? decodeURIComponent(m[1]!) : `MIS ${which}.xlsx`;
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
  return name;
}

export const kb = (n: number | null | undefined) =>
  n == null ? '' : `${Math.max(1, Math.round(n / 1024))} KB`;
