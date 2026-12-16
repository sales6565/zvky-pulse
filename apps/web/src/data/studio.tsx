/**
 * Studio data for the planning screens (Phase 3). Loads GET /api/state once per sign-in and after every write,
 * and computes the day matrix in the browser with the same engine as the prototype (display only — the server
 * re-checks and recomputes everything that is stored).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  addDays,
  availability,
  buildMatrix,
  statusAt,
  type Matrix,
  type Range,
  type State,
} from '@pulse/core';
import { getJson } from '../lib/api';
import { useWorkingDate } from '../components/WorkingDate';

export interface ResourceView {
  id: string;
  name: string;
  aliases: string[];
  empId: string;
  empIdTemp: boolean;
  dept: string;
  primary: string;
  secondary: string[];
  software: string[];
  proficiency: Record<string, string>;
  level: string;
  designation: string;
  joining: string;
  exit?: string;
  status: 'Active' | 'Upcoming' | 'Inactive';
  src: string;
  edited: Record<string, boolean>;
  version: number;
  allocVersion: number;
  teams: string[];
}
export interface ClientView {
  id: string;
  name: string;
  code: string;
  color: string;
  notes: string;
  archived: boolean;
  version: number;
}
export interface OwnerView {
  role: 'co_producer' | 'lead';
  name: string;
  discipline: string;
  userId: number | null;
}
export interface ProjectView {
  id: string;
  name: string;
  clientId: string;
  producer: string;
  producerUserId: number | null;
  coProducers: string[];
  leads: { name: string; discipline: string }[];
  owners: OwnerView[];
  start?: string;
  end?: string;
  status: string;
  priority: 'High' | 'Normal' | 'Low';
  headcount: number | null;
  notes: string;
  archived: boolean;
  version: number;
}
export interface StudioState {
  today: string;
  dataVersion: string;
  settings: State['settings'] & { proficiencyLevels?: string[]; disciplines: string[] };
  settingsVersions: Record<string, number>;
  resources: ResourceView[];
  clients: ClientView[];
  projects: ProjectView[];
  alloc: Record<string, Range[]>;
  teams: { id: number; name: string; kind: string }[];
  users: { id: number; name: string; role: string }[];
}

interface StudioValue {
  data: StudioState | null;
  error: string | null;
  reload: () => Promise<void>;
  M: Matrix | null;
  R: (id: string | null | undefined) => ResourceView | undefined;
  CL: (id: string | null | undefined) => ClientView | undefined;
  PR: (id: string | null | undefined) => ProjectView | undefined;
}

const Ctx = createContext<StudioValue | null>(null);

/** Matrix horizon (prototype horizon()): earliest booking → 180 days past the latest of data end, today, date. */
function horizon(s: StudioState, date: string) {
  let start: string | null = null,
    dataEnd: string | null = null;
  for (const id in s.alloc)
    for (const x of s.alloc[id]!) {
      if (!start || x.s < start) start = x.s;
      if (x.t !== 'leave' && (!dataEnd || x.e > dataEnd)) dataEnd = x.e;
    }
  if (!start) start = addDays(s.today, -60);
  if (!dataEnd) dataEnd = s.today;
  const end = addDays([dataEnd, s.today, date].sort().pop()!, 180);
  return { start: start < addDays(date, -60) ? start : addDays(date, -60), end, planEnd: end };
}

export function StudioProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<StudioState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { date } = useWorkingDate();
  const reload = useCallback(async () => {
    try {
      setData(await getJson<StudioState>('/api/state'));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    let live = true;
    getJson<StudioState>('/api/state')
      .then((d) => live && setData(d))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, []);
  const maps = useMemo(() => {
    if (!data) return null;
    return {
      res: new Map(data.resources.map((r) => [r.id, r])),
      cli: new Map(data.clients.map((c) => [c.id, c])),
      pro: new Map(data.projects.map((p) => [p.id, p])),
    };
  }, [data]);
  const M = useMemo(
    () => (data ? buildMatrix(data as unknown as State, horizon(data, date)) : null),
    [data, date],
  );
  const value = useMemo<StudioValue>(
    () => ({
      data,
      error,
      reload,
      M,
      R: (id) => (id ? maps?.res.get(id) : undefined),
      CL: (id) => (id ? maps?.cli.get(id) : undefined),
      PR: (id) => (id ? maps?.pro.get(id) : undefined),
    }),
    [data, error, reload, M, maps],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStudio(): StudioValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStudio must be used inside StudioProvider');
  return v;
}

/** Status and availability of a person on the working date (prototype list rows). */
export function personToday(M: Matrix, id: string, iso: string) {
  const s = statusAt(M, id, iso);
  return { st: s.st, ref: s.ref, multi: s.multi, a: availability(M, id, iso) };
}

export const OPEN = (p: Pick<ProjectView, 'status' | 'archived'>) =>
  !['Closed', 'Completed'].includes(p.status) && !p.archived;
