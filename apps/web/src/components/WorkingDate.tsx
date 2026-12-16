import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { addDays } from '@pulse/core';
import { useAuth } from '../auth/AuthContext';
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

const typing = (el: Element | null) =>
  !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || (el as HTMLElement).isContentEditable);

/**
 * Keeps the working date with the user's preferences on the server (prototype kept it in localStorage, which
 * Pulse never uses as a store) and adds the prototype's keyboard shortcuts: [ previous day, ] next day,
 * t today. `today` is the studio's today (Asia/Kolkata by default) once the studio data has loaded.
 */
export function WorkingDateSync({ today }: { today: string | null }) {
  const { me, setPreferences } = useAuth();
  const { date, setDate } = useWorkingDate();
  const restored = useRef(false);
  const saved = useRef<string | null>(null);

  useEffect(() => {
    if (restored.current || !me) return;
    restored.current = true;
    const w = me.preferences.workingDate;
    saved.current = w;
    if (isIsoDate(w)) setDate(w);
    else if (today) setDate(today);
  }, [me, today, setDate]);

  useEffect(() => {
    if (!restored.current || date === saved.current) return;
    const t = setTimeout(() => {
      saved.current = date;
      setPreferences({ workingDate: date });
    }, 600);
    return () => clearTimeout(t);
  }, [date, setPreferences]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(document.activeElement)) return;
      if (document.querySelector('.modal,.drawer')) return;
      if (e.key === '[') setDate(addDays(date, -1));
      else if (e.key === ']') setDate(addDays(date, 1));
      else if (e.key === 't') setDate(today ?? todayIso());
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, [date, today, setDate]);
  return null;
}
