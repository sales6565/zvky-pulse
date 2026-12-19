/**
 * Shared building blocks for the planning screens, ported from the prototype helpers (roleOf, statusHtml,
 * clientChip, refLabel, initials, drawers, modals and the conflict panel). Display only: the server decides.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { fmt, ST, type Range } from '@pulse/core';
import { isMeaningfulReason, MIN_REASON_LENGTH, type BookingPlan, type ConflictMode } from '@pulse/shared';
import { ApiError } from '../lib/api';
import { playSound } from '../lib/sound';
import { Icon } from '../icons';
import { useStudio, type ResourceView } from '../data/studio';

export const plural = (n: number, a: string, b?: string) => `${n} ${n === 1 ? a : (b ?? a + 's')}`;
export const initials = (n: string) =>
  String(n || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
    .toUpperCase();

/** Role group from the primary skill, falling back to the title (prototype roleOf). */
export const ROLES = [
  'Animators',
  'Concept artists',
  'Colour artists',
  'UI / UX',
  '3D artists',
  'Technical artists',
  'Other artists',
];
export function roleOf(r: Pick<ResourceView, 'primary' | 'designation'>): string {
  const p = r.primary || '';
  const t = p + ' | ' + (r.designation || '');
  if (/anim|motion/i.test(p)) return 'Animators';
  if (/concept/i.test(p)) return 'Concept artists';
  if (/colou?r|paint/i.test(p)) return 'Colour artists';
  if (/\bui\b|ux/i.test(p)) return 'UI / UX';
  if (/3d/i.test(p)) return '3D artists';
  if (/technical/i.test(p)) return 'Technical artists';
  if (/anim|motion/i.test(t)) return 'Animators';
  if (/\bui\b|ux/i.test(t)) return 'UI / UX';
  if (/concept/i.test(t)) return 'Concept artists';
  return 'Other artists';
}

export const statusKey = (st: number) =>
  ['off', 'work', 'internal', 'idle', 'leave', 'training', 'unplanned', 'na'][st] ?? 'na';
export const statusFilter = (st: number, f: string) =>
  !f || (f === 'booked' ? st === ST.WORK || st === ST.INTERNAL : statusKey(st) === f);

export function useColorOf() {
  const { PR, CL } = useStudio();
  return (ref: Range | null | undefined) => {
    if (!ref) return '#999';
    const p = ref.p ? PR(ref.p) : undefined;
    if (p && (p as { color?: string }).color) return (p as { color?: string }).color!;
    const c = ref.c ? CL(ref.c) : undefined;
    return c ? c.color : '#8A93A3';
  };
}

/** Status tag with the fixed status colours (prototype statusHtml). */
export function StatusTag({ st, refRange }: { st: number; refRange?: Range | null }) {
  const colorOf = useColorOf();
  const k = statusKey(st);
  if (st === ST.WORK)
    return (
      <span className="st booked">
        <span className="sw" style={{ background: colorOf(refRange) }} />
        Booked
      </span>
    );
  const lbl: Record<string, string> = {
    idle: 'Idle',
    training: 'Training',
    leave: 'Leave',
    internal: 'Internal',
    unplanned: 'Not booked',
    na: 'Not joined',
    off: 'Holiday / weekend',
  };
  return (
    <span className={`st ${k}`}>
      <span className={`sw ${k}`} />
      {lbl[k]}
    </span>
  );
}

export function ClientChip({ id, extra }: { id: string | null | undefined; extra?: ReactNode }) {
  const { CL } = useStudio();
  const c = CL(id);
  if (!c) return <span className="muted">—</span>;
  return (
    <Link className="cchip" to={`/clients/${c.id}`} onClick={(e) => e.stopPropagation()}>
      <span className="sw" style={{ background: c.color }} />
      <span className="t">{c.name}</span>
      {extra}
    </Link>
  );
}

export function useRefLabel() {
  const { CL, PR } = useStudio();
  return (ref: Pick<Range, 't' | 'c' | 'p' | 'l'> | null | undefined) => {
    if (!ref) return '';
    if (ref.t === 'client') {
      const c = CL(ref.c);
      const p = ref.p ? PR(ref.p) : undefined;
      return (c ? c.name : 'Client') + (p ? ' · ' + p.name : '');
    }
    if (ref.t === 'internal') return ref.l || 'Internal';
    if (ref.t === 'training') return ref.l || 'Training';
    if (ref.t === 'leave') return 'Leave';
    if (ref.t === 'idle') return 'Idle';
    return '';
  };
}

/** "New joinee", "Leaving on …" and "Left" markers (X3, X4). */
export function PersonTags({ r, today }: { r: ResourceView; today: string }) {
  return (
    <>
      {r.status === 'Upcoming' || (r.joining && r.joining > today) ? (
        <>
          {' '}
          <span className="tag">New joinee{r.joining ? ` · joins ${fmt(r.joining)}` : ''}</span>
        </>
      ) : null}
      {r.exit && r.exit >= today ? (
        <>
          {' '}
          <span className="tag" style={{ color: 'var(--training-ink)' }}>
            Leaving on {fmt(r.exit, { y: 1 })}
          </span>
        </>
      ) : null}
      {r.status === 'Inactive' && !(r.exit && r.exit >= today) ? (
        <>
          {' '}
          <span className="tag">Left</span>
        </>
      ) : null}
    </>
  );
}

export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="empty" role="status" aria-live="polite">
      <b>{label}</b>
    </div>
  );
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="empty" role="alert">
      <b>Could not load this page.</b>
      {message}
      {onRetry && (
        <div style={{ marginTop: 10 }}>
          <button className="btn sm" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}
    </div>
  );
}

/** Closes on Escape; locks page scroll while open. */
function useOverlay(onClose: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', k);
      document.body.style.overflow = '';
    };
  }, [onClose]);
}

export function Drawer({
  title,
  onClose,
  wide,
  children,
  footer,
}: {
  title: ReactNode;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useOverlay(onClose);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div
        className={`drawer${wide ? ' wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={String(title)}
      >
        <div>
          <div className="dh">
            <h2>{title}</h2>
            <button className="ibtn" style={{ marginLeft: 'auto' }} onClick={onClose} aria-label="Close">
              <Icon name="x" />
            </button>
          </div>
          <div className="db">{children}</div>
          {footer && <div className="df">{footer}</div>}
        </div>
      </div>
    </>
  );
}

export function Modal({
  title,
  sub,
  onClose,
  children,
  footer,
}: {
  title: ReactNode;
  sub?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useOverlay(onClose);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="modal" role="dialog" aria-modal="true" aria-label={String(title)}>
        <div className="mh">
          <h2>{title}</h2>
          {sub && <div className="small muted">{sub}</div>}
        </div>
        <div className="mb" style={{ display: 'grid', gap: 12 }}>
          {children}
        </div>
        {footer && <div className="mf">{footer}</div>}
      </div>
    </>
  );
}

/** The error panel of a form. A STALE error offers to reload the latest data (X12: no last-save-wins). */
export function FormError({ error, onReload }: { error: unknown; onReload?: () => void }) {
  if (!error) return null;
  const e = error instanceof ApiError ? error : null;
  if (e?.code === 'STALE')
    return (
      <div className="conflict" role="alert">
        <h3>Someone else changed this</h3>
        <div className="small">
          {e.message} Nothing was saved. Reload to see the latest version, then make your change again.
        </div>
        {onReload && (
          <div style={{ marginTop: 10 }}>
            <button className="btn" onClick={onReload}>
              Reload latest
            </button>
          </div>
        )}
      </div>
    );
  const msg = error instanceof Error ? error.message : String(error);
  const fields =
    e?.code === 'VALIDATION_FAILED' && Array.isArray(e.details)
      ? (e.details as { path: string; message: string }[])
      : [];
  return (
    <div className="note warn" role="alert">
      {e?.status === 403 ? <b>Not allowed. </b> : null}
      {msg}
      {fields.length > 0 && (
        <ul className="small" style={{ margin: '6px 0 0' }}>
          {fields.map((f) => (
            <li key={f.path + f.message}>
              {f.path ? `${f.path}: ` : ''}
              {f.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const planOf = (e: unknown): BookingPlan | null =>
  e instanceof ApiError && e.code === 'NEEDS_CONFIRMATION' && e.details ? (e.details as BookingPlan) : null;

export interface ConfirmChoice {
  mode?: ConflictMode;
  reason?: string;
  skipConflicted?: boolean;
}

/**
 * The confirmation / conflict panel for a booking write (X1, X6, X7, B-27). Shows what the server says would
 * change — clashing bookings, work that is removed or shortened, past dates — and asks for the choices the
 * server requires: Replace or Keep both (only the options this user is allowed), a reason, and confirmation.
 */
export function ConfirmPanel({
  plan,
  busy,
  selectedCount,
  onConfirm,
  onBack,
}: {
  plan: BookingPlan;
  busy?: boolean;
  selectedCount?: number;
  onConfirm: (c: ConfirmChoice) => void;
  onBack: () => void;
}) {
  const label = useRefLabel();
  const [reason, setReason] = useState('');
  const conflicted = plan.people.filter((p) => p.conflicts.length);
  const reasonOk = isMeaningfulReason(reason);
  const go = (mode?: ConflictMode, skipConflicted?: boolean) => {
    const needReason = plan.needs.reason || mode === 'double' || plan.people.some((p) => p.past);
    if (needReason && !skipConflicted && !reasonOk) return;
    onConfirm({ mode, reason: reason.trim() || undefined, skipConflicted });
  };
  const needReason = plan.needs.reason || plan.people.some((p) => p.past);
  const rng = (a: { s: string; e: string }) =>
    a.s === a.e ? fmt(a.s) : `${fmt(a.s)} – ${fmt(a.e, { y: 1 })}`;
  return (
    <div className="conflict" role="alert" aria-label="Confirm booking changes">
      <h3>
        <Icon name="warn" /> {conflicted.length ? 'Booking conflict' : 'Please confirm'}
      </h3>
      <div className="small">Nothing has been changed yet.</div>
      {plan.messages.length > 0 && (
        <ul className="small" style={{ margin: '6px 0' }}>
          {plan.messages.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
      {plan.people.map((p) => (
        <div key={p.resourceId} style={{ margin: '8px 0' }}>
          <b>{p.name}</b>
          {p.skipped && <span className="tag"> skipped</span>}
          {p.past && (
            <span className="tag" style={{ color: 'var(--idle-ink)' }}>
              {' '}
              changes past dates
            </span>
          )}
          {p.conflicts.map((a) => (
            <div key={'c' + a.id} className="small">
              • Clashes with {label(a) || a.t} · {rng(a)}
              {a.pct && a.pct < 100 ? ` · ${a.pct}%` : ''}
            </div>
          ))}
          {(p.kept ?? []).map((a) => (
            <div key={'k' + a.id} className="small">
              • Stays booked under the leave: {label(a) || a.t} · {rng(a)}
            </div>
          ))}
          {p.changed
            .filter((a) => !p.conflicts.some((c) => c.id === a.id))
            .map((a) => (
              <div key={'x' + a.id} className="small">
                • Changes {label(a) || a.t} · {rng(a)}
              </div>
            ))}
        </div>
      ))}
      {needReason || plan.needs.modes.includes('double') ? (
        <label className="f" style={{ marginTop: 8 }}>
          Reason{' '}
          <span className="hint">
            {needReason ? 'required' : 'required to keep both'} · at least {MIN_REASON_LENGTH} characters
          </span>
          <input
            className="inp"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-label="Reason"
            placeholder="Why is this change needed?"
          />
        </label>
      ) : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
        <button className="btn" onClick={onBack} disabled={busy}>
          Adjust
        </button>
        {plan.needs.conflictChoice ? (
          <>
            {plan.needs.modes.includes('replace') && (
              <button
                className="btn warn"
                disabled={busy || (needReason && !reasonOk)}
                onClick={() => go('replace')}
              >
                Replace existing booking
              </button>
            )}
            {plan.needs.modes.includes('double') && (
              <button className="btn" disabled={busy || !reasonOk} onClick={() => go('double')}>
                Keep both (override)
              </button>
            )}
            {selectedCount !== undefined && conflicted.length < selectedCount && (
              <button className="btn" disabled={busy} onClick={() => go(undefined, true)}>
                Book only people without conflicts
              </button>
            )}
          </>
        ) : (
          <button className="btn pri" disabled={busy || (needReason && !reasonOk)} onClick={() => go()}>
            Confirm
          </button>
        )}
      </div>
      {needReason && reason && !reasonOk && (
        <div className="tiny muted" style={{ marginTop: 6 }}>
          Write a meaningful reason of at least {MIN_REASON_LENGTH} characters.
        </div>
      )}
    </div>
  );
}

/** Small toast for success messages (prototype toast). */
export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!msg) return;
    playSound('save');
    const t = setTimeout(() => setMsg(null), 3200);
    return () => clearTimeout(t);
  }, [msg]);
  const node = msg ? (
    <div className="toasts" role="status" aria-live="polite">
      <div className="toast">{msg}</div>
    </div>
  ) : null;
  return { toast: setMsg, node };
}

export const opt = (v: string, l?: string) => (
  <option key={v} value={v}>
    {l ?? v}
  </option>
);
