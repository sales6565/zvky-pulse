/**
 * Leave and national-holiday forms (prototype openLeave / openHoliday), saved through the Phase 4 server
 * endpoints. Leave never removes bookings: when it covers existing work the server lists the kept bookings
 * and asks for confirmation (P-23); past dates need permission and a reason (B-27). Holiday changes need
 * `holidays.edit`; past holidays also need a reason (P-22). The server re-checks everything.
 */
import { useState } from 'react';
import { fmt, key } from '@pulse/core';
import { isMeaningfulReason, MIN_REASON_LENGTH, type BookingPlan } from '@pulse/shared';
import { api } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { useWorkingDate } from '../../components/WorkingDate';
import { ConfirmPanel, FormError, Modal, opt, planOf, type ConfirmChoice } from '../../components/planning';
import { useStudio, type ResourceView } from '../../data/studio';

const norm = (s: string) => s.trim().toLowerCase();

/** People this user may record leave for (UX mirror of canEditLeave; the server decides). */
export function useLeaveScope() {
  const { me, can } = useAuth();
  const mine = new Set((me?.teams ?? []).map(norm));
  return (r: ResourceView) =>
    can('leave.edit') &&
    (can('bookings.edit_any') ||
      me?.resourceScope === 'all' ||
      [r.dept, ...r.teams].filter(Boolean).some((t) => mine.has(norm(t))));
}

export function LeaveModal({
  rid,
  id,
  s,
  onClose,
  onSaved,
}: {
  rid?: string;
  id?: string;
  s?: string;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const { data, R } = useStudio();
  const { date } = useWorkingDate();
  const mayEdit = useLeaveScope();
  const a = id && rid ? (data?.alloc[rid] ?? []).find((x) => x.id === id) : undefined;
  const types = data?.settings.leaveTypes ?? ['Planned Leave'];
  const [f, setF] = useState(() => ({
    rid: rid ?? '',
    s: a?.s ?? s ?? date,
    e: a?.e ?? s ?? date,
    type: a?.lt ?? (types.includes('Planned Leave') ? 'Planned Leave' : types[0]!),
    note: a?.note ?? '',
  }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [plan, setPlan] = useState<{ p: BookingPlan; del: boolean } | null>(null);
  if (!data) return null;
  const people = data.resources
    .filter((r) => (r.status !== 'Inactive' || r.id === rid) && (mayEdit(r) || r.id === rid))
    .sort((x, y) => x.name.localeCompare(y.name));
  const up = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const send = async (del: boolean, extra: object = {}) => {
    const r = R(f.rid);
    if (!r) return setErr(new Error('Choose a person.'));
    if (!del) {
      if (!f.s) return setErr(new Error('Choose a start date.'));
      if ((f.e || f.s) < f.s) return setErr(new Error('The end date is before the start date.'));
    }
    setBusy(true);
    setErr(null);
    try {
      const base = { resourceId: r.id, allocVersion: r.allocVersion, ...extra };
      if (del) await api('POST', `/api/leave/${id}/cancel`, base);
      else {
        const body = {
          ...base,
          s: f.s,
          e: f.e || f.s,
          type: f.type,
          ...(f.note.trim() ? { note: f.note.trim() } : {}),
        };
        if (id) await api('PATCH', `/api/leave/${id}`, body);
        else await api('POST', '/api/leave', body);
      }
      onSaved(del ? 'Leave cancelled' : id ? 'Leave updated' : `Leave added for ${r.name}`);
    } catch (e) {
      const p = planOf(e);
      if (p) setPlan({ p, del });
      else setErr(e);
    } finally {
      setBusy(false);
    }
  };
  const confirm = (c: ConfirmChoice) =>
    plan && void send(plan.del, { confirm: true, ...(c.reason ? { reason: c.reason } : {}) });

  return (
    <Modal
      title={id ? 'Edit leave' : 'Add leave'}
      onClose={onClose}
      footer={
        plan ? null : (
          <>
            {id && (
              <button
                className="btn"
                style={{ marginRight: 'auto', color: 'var(--idle-ink)' }}
                disabled={busy}
                onClick={() => void send(true)}
              >
                Cancel leave
              </button>
            )}
            <button className="btn" onClick={onClose}>
              Close
            </button>
            <button className="btn pri" disabled={busy} onClick={() => void send(false)}>
              {id ? 'Save' : 'Add leave'}
            </button>
          </>
        )
      }
    >
      {plan ? (
        <ConfirmPanel plan={plan.p} busy={busy} onConfirm={confirm} onBack={() => setPlan(null)} />
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          <label className="f">
            Person *
            <select className="inp" value={f.rid} onChange={up('rid')} disabled={!!id} aria-label="Person">
              {opt('', 'Choose a person…')}
              {people.map((r) => opt(r.id, r.name))}
            </select>
          </label>
          <div className="grid-f" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <label className="f">
              Start date *
              <input type="date" className="inp" value={f.s} onChange={up('s')} aria-label="Start date" />
            </label>
            <label className="f">
              End date *
              <input
                type="date"
                className="inp"
                value={f.e}
                min={f.s}
                onChange={up('e')}
                aria-label="End date"
              />
            </label>
          </div>
          <label className="f">
            Type
            <select className="inp" value={f.type} onChange={up('type')} aria-label="Leave type">
              {types.map((t) => opt(t))}
            </select>
          </label>
          <label className="f">
            Note <span className="hint">optional</span>
            <input className="inp" value={f.note} onChange={up('note')} maxLength={500} aria-label="Note" />
          </label>
          <div className="small muted">
            Leave doesn’t remove bookings — the person simply shows as on leave for those days. Weekends and
            holidays aren’t counted.
            {f.type === 'Half Day' ? ' Half-day leave is shown but counts as a working day (B-11 open).' : ''}
          </div>
        </div>
      )}
      <FormError error={err} />
    </Modal>
  );
}

export function HolidayModal({
  d,
  onClose,
  onSaved,
}: {
  d?: string;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const { data } = useStudio();
  const h = d ? data?.settings.holidays.find((x) => x.d === d) : undefined;
  const version = (h as { version?: number } | undefined)?.version ?? 0;
  const [f, setF] = useState({ d: h?.d ?? '', label: h?.label ?? '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  if (!data) return null;
  const today = data.today;
  const past = (!!f.d && f.d < today) || (!!h && h.d < today);
  const reasonOk = !past || isMeaningfulReason(f.reason);
  const go = async (del: boolean) => {
    if (!del && (!f.d || !f.label.trim())) return setErr(new Error('Enter a date and a name.'));
    if (!del && data.settings.holidays.some((x) => x.d === f.d && x.d !== d))
      return setErr(new Error('There is already a holiday on that date.'));
    if (!reasonOk)
      return setErr(new Error(`Give a reason of at least ${MIN_REASON_LENGTH} characters for a past date.`));
    if (del && !window.confirm(`Delete ${h!.label} (${fmt(h!.d, { y: 1 })})?`)) return;
    setBusy(true);
    setErr(null);
    const reason = past ? { reason: f.reason.trim() } : {};
    try {
      if (del) await api('POST', `/api/holidays/${d}/delete`, { version, ...reason });
      else if (d)
        await api('PATCH', `/api/holidays/${d}`, { version, d: f.d, label: f.label.trim(), ...reason });
      else await api('POST', '/api/holidays', { d: f.d, label: f.label.trim(), ...reason });
      onSaved(del ? 'Holiday deleted' : 'Holiday saved');
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={h ? 'Edit holiday' : 'Add national holiday'}
      onClose={onClose}
      footer={
        <>
          {h && (
            <button
              className="btn"
              style={{ marginRight: 'auto', color: 'var(--idle-ink)' }}
              disabled={busy}
              onClick={() => void go(true)}
            >
              Delete
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" disabled={busy} onClick={() => void go(false)}>
            Save
          </button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 12 }}>
        <label className="f">
          Date *
          <input
            type="date"
            className="inp"
            value={f.d}
            onChange={(e) => setF({ ...f, d: e.target.value })}
            aria-label="Holiday date"
          />
        </label>
        <label className="f">
          Name *
          <input
            className="inp"
            value={f.label}
            maxLength={80}
            onChange={(e) => setF({ ...f, label: e.target.value })}
            placeholder="e.g. Founders’ Day"
            aria-label="Holiday name"
          />
        </label>
        {past && (
          <label className="f">
            Reason{' '}
            <span className="hint">required for past dates · at least {MIN_REASON_LENGTH} characters</span>
            <input
              className="inp"
              value={f.reason}
              onChange={(e) => setF({ ...f, reason: e.target.value })}
              aria-label="Reason"
            />
          </label>
        )}
        <div className="small muted">Nobody is counted as idle on a holiday.</div>
      </div>
      <FormError error={err} />
    </Modal>
  );
}

/** Case-insensitive name match used by the leave board search. */
export const nameHas = (name: string, q: string) => !q || key(name).includes(key(q));
