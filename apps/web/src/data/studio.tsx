/**
 * Studio data for the planning screens (Phase 3). Loads GET /api/state once per sign-in and after every write,
 * and computes the day matrix in the browser with the same engine as the prototype (display only — the server
 * re-checks and recomputes everything that is stored).
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { availability, buildMatrix, statusAt, type Matrix, type Range, type State } from '@pulse/core';
import { getJson } from '../lib/api';
import { horizonOf, makeCalc, type Calc } from '../lib/calc';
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
  /** Bookings that ended before this date are not loaded (P-26 history window). */
  historyFrom?: string;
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
  /** Shared calculation context for the working date (lib/calc.ts); null until loaded. */
  calc: Calc | null;
  horizon: ReturnType<typeof horizonOf> | null;
  R: (id: string | null | undefined) => ResourceView | undefined;
  CL: (id: string | null | undefined) => ClientView | undefined;
  PR: (id: string | null | undefined) => ProjectView | undefined;
}

const Ctx = createContext<StudioValue | null>(null);

export function StudioProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<StudioState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { date } = useWorkingDate();
  // Only the newest request may update the screen, so a slow older response never overwrites newer data.
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const d = await getJson<StudioState>('/api/state');
      if (mine === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (mine === seq.current) setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  const reload = load;
  useEffect(() => {
    const mine = ++seq.current;
    getJson<StudioState>('/api/state')
      .then((d) => {
        if (mine === seq.current) setData(d);
      })
      .catch((e: unknown) => {
        if (mine === seq.current) setError(e instanceof Error ? e.message : String(e));
      });
  }, []);
  const maps = useMemo(() => {
    if (!data) return null;
    return {
      res: new Map(data.resources.map((r) => [r.id, r])),
      cli: new Map(data.clients.map((c) => [c.id, c])),
      pro: new Map(data.projects.map((p) => [p.id, p])),
    };
  }, [data]);
  // The horizon depends on the working date only when the date falls outside the loaded data, so moving
  // through dates normally reuses the same matrix (it is rebuilt only when the data or horizon change).
  const hz = data ? horizonOf(data, date) : null;
  const hzKey = hz ? `${hz.start}|${hz.end}` : '';
  const horizon = useMemo(() => hz, [data, hzKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const M = useMemo(
    () => (data && horizon ? buildMatrix(data as unknown as State, horizon) : null),
    [data, horizon],
  );
  const calc = useMemo(() => (data && M ? makeCalc(data, M, date) : null), [data, M, date]);
  const value = useMemo<StudioValue>(
    () => ({
      data,
      error,
      reload,
      M,
      calc,
      horizon,
      R: (id) => (id ? maps?.res.get(id) : undefined),
      CL: (id) => (id ? maps?.cli.get(id) : undefined),
      PR: (id) => (id ? maps?.pro.get(id) : undefined),
    }),
    [data, error, reload, M, calc, horizon, maps],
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

export { OPEN } from '../lib/calc';

/** The shared calculation context (lib/calc.ts) for the working date, or null while loading. */
export function useCalc(): Calc | null {
  return useStudio().calc;
}
