import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { isIsoDate, todayIso } from '../lib/date';

interface WorkingDateValue {
  date: string;
  setDate: (iso: string) => void;
}

const Ctx = createContext<WorkingDateValue | null>(null);

/** The selected working date shown in the header. Every view computes against it (prototype S.date). */
export function WorkingDateProvider({ children, initial }: { children: ReactNode; initial?: string }) {
  const [date, setRaw] = useState(() => (isIsoDate(initial) ? initial : todayIso()));
  const value = useMemo(() => ({ date, setDate: (iso: string) => isIsoDate(iso) && setRaw(iso) }), [date]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkingDate(): WorkingDateValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useWorkingDate must be used inside WorkingDateProvider');
  return v;
}
