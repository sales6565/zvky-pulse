/**
 * Add / edit a resource (prototype drawResource), plus "Mark as left" and "Reactivate" (P-18, X3).
 * Employee IDs: official, or a temporary system ID for upcoming staff (B-24). Never stores contact details.
 */
import { useState } from 'react';
import { fmt } from '@pulse/core';
import { OPEN_PROJECT_STATUSES } from '@pulse/shared';
import { api } from '../../lib/api';
import { useWorkingDate } from '../../components/WorkingDate';
import { Drawer, FormError, opt } from '../../components/planning';
import { Icon } from '../../icons';
import { OPEN, useStudio, type ResourceView } from '../../data/studio';

interface Form {
  name: string;
  empId: string;
  tempEmpId: boolean;
  dept: string;
  designation: string;
  primary: string;
  secondary: string;
  software: string[];
  proficiency: Record<string, string>;
  level: string;
  joining: string;
  exit: string;
  status: 'Active' | 'Upcoming' | 'Inactive';
}

export function ResourceDrawer({
  resource,
  onClose,
  onSaved,
}: {
  resource?: ResourceView;
  onClose: () => void;
  onSaved: (r: ResourceView, msg: string) => void;
}) {
  const { data, reload, CL } = useStudio();
  const { date } = useWorkingDate();
  const s = data!.settings;
  const r = resource;
  const [f, setF] = useState<Form>(() => ({
    name: r?.name ?? '',
    empId: r?.empIdTemp ? '' : (r?.empId ?? ''),
    tempEmpId: false,
    dept: r?.dept ?? s.departments[0] ?? '',
    designation: r?.designation ?? '',
    primary: r?.primary ?? '',
    secondary: (r?.secondary ?? []).join(', '),
    software: r?.software ?? [],
    proficiency: r?.proficiency ?? {},
    level: r?.level ?? (s.levels.includes('Mid-Level') ? 'Mid-Level' : (s.levels[0] ?? '')),
    joining: r?.joining ?? date,
    exit: r?.exit ?? '',
    status: (r?.status as Form['status']) ?? 'Active',
  }));
  const [first, setFirst] = useState({ pid: '', s: r?.joining || date, e: '' });
  const [newSw, setNewSw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const up = (k: keyof Form) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const software = [...new Set([...s.software, ...f.software])];
  const secondary = f.secondary
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const skills = [...new Set([f.primary, ...secondary, ...f.software].filter(Boolean))];
  const levels = s.proficiencyLevels ?? ['Beginner', 'Intermediate', 'Advanced', 'Expert'];
  const disciplines = [
    ...new Set([...(s.disciplines ?? []), ...data!.resources.map((x) => x.primary)].filter(Boolean)),
  ].sort();

  const save = async () => {
    setBusy(true);
    setErr(null);
    const body = {
      name: f.name,
      empId: f.tempEmpId ? '' : f.empId,
      ...(f.tempEmpId && !f.empId ? { tempEmpId: true } : {}),
      dept: f.dept,
      designation: f.designation,
      primary: f.primary,
      secondary,
      software: f.software,
      proficiency: Object.fromEntries(
        Object.entries(f.proficiency).filter(([k, v]) => v && skills.includes(k)),
      ),
      level: f.level,
      joining: f.joining,
      exit: f.exit,
      status: f.status,
    };
    try {
      if (r) {
        // Keep the temporary ID unless an official one is entered.
        const keep = r.empIdTemp && !f.empId ? { empId: r.empId } : {};
        const out = await api<{ resource: ResourceView }>('PATCH', `/api/resources/${r.id}`, {
          version: r.version,
          ...body,
          ...keep,
          tempEmpId: f.tempEmpId && !f.empId && !r.empIdTemp ? true : undefined,
        });
        onSaved(out.resource, 'Profile saved');
      } else {
        const out = await api<{ resource: ResourceView }>('POST', '/api/resources', body);
        let msg = `${out.resource.name} added`;
        if (first.pid && first.s && first.e && first.e >= first.s) {
          try {
            await api('POST', '/api/bookings', {
              kind: 'project',
              projectId: first.pid,
              s: first.s,
              e: first.e,
              resources: [{ id: out.resource.id, allocVersion: out.resource.allocVersion }],
            });
          } catch {
            msg += ' · the first booking was not saved; add it from the profile';
          }
        }
        onSaved(out.resource, msg);
      }
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  const lifecycle = async (op: 'mark-left' | 'reactivate') => {
    if (!r) return;
    setBusy(true);
    setErr(null);
    try {
      const out = await api<{ resource: ResourceView }>(
        'POST',
        `/api/resources/${r.id}/${op}`,
        op === 'mark-left' ? { version: r.version, exit: leaving } : { version: r.version },
      );
      onSaved(
        out.resource ?? r,
        op === 'mark-left' ? `${r.name} leaves on ${fmt(leaving!, { y: 1 })}` : `${r.name} reactivated`,
      );
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  const openProjects = data!.projects
    .filter((p) => OPEN(p) && (OPEN_PROJECT_STATUSES as readonly string[]).includes(p.status))
    .filter((p) => !CL(p.clientId)?.archived);

  return (
    <Drawer
      wide
      title={r ? `Edit ${r.name}` : 'Add resource'}
      onClose={onClose}
      footer={
        <>
          {r &&
            (r.status === 'Inactive' ? (
              <button
                className="btn"
                style={{ marginRight: 'auto' }}
                disabled={busy}
                onClick={() => lifecycle('reactivate')}
              >
                Reactivate
              </button>
            ) : (
              <button
                className="btn"
                style={{ marginRight: 'auto' }}
                disabled={busy}
                onClick={() => setLeaving(leaving === null ? (r.exit ?? date) : null)}
              >
                Mark as left
              </button>
            ))}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" disabled={busy || !f.name.trim()} onClick={save}>
            {r ? 'Save' : 'Add resource'}
          </button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 18 }}>
        {leaving !== null && r && (
          <div className="note">
            <b>Mark {r.name} as left.</b> They stay bookable up to and including the exit date, and are shown
            as “Leaving on …” until then. Bookings after the exit date are refused. History is kept.
            <div style={{ display: 'flex', gap: 8, alignItems: 'end', marginTop: 8, flexWrap: 'wrap' }}>
              <label className="f">
                Exit date
                <input
                  type="date"
                  className="inp"
                  value={leaving}
                  onChange={(e) => setLeaving(e.target.value)}
                />
              </label>
              <button className="btn warn" disabled={busy || !leaving} onClick={() => lifecycle('mark-left')}>
                Confirm exit date
              </button>
            </div>
          </div>
        )}
        <FormError error={err} onReload={() => void reload().then(onClose)} />
        <div className="grid-f">
          <label className="f">
            Name *
            <input className="inp" value={f.name} onChange={up('name')} required />
          </label>
          <label className="f">
            Joining date
            <input type="date" className="inp" value={f.joining} onChange={up('joining')} />
          </label>
          <label className="f">
            Department
            <select className="inp" value={f.dept} onChange={up('dept')}>
              {s.departments.map((d) => opt(d))}
              {f.dept && !s.departments.includes(f.dept) && opt(f.dept)}
            </select>
          </label>
          <label className="f">
            Primary skill
            <input
              className="inp"
              list="dl-disc"
              value={f.primary}
              onChange={up('primary')}
              placeholder="e.g. Animation- Spine"
            />
          </label>
          <label className="f">
            Level
            <select className="inp" value={f.level} onChange={up('level')}>
              {s.levels.map((l) => opt(l))}
            </select>
          </label>
          <label className="f">
            Status
            {f.status === 'Inactive' ? (
              <input className="inp" value="Left (inactive)" disabled />
            ) : (
              <select className="inp" value={f.status} onChange={up('status')}>
                {opt('Active')}
                {opt('Upcoming', 'Upcoming (new joinee)')}
              </select>
            )}
          </label>
          <label className="f">
            Employee ID{' '}
            <span className="hint">
              {r?.empIdTemp
                ? `temporary ${r.empId} — enter the official ID to replace it`
                : 'unique; optional'}
            </span>
            <input
              className="inp"
              value={f.empId}
              onChange={up('empId')}
              disabled={f.tempEmpId}
              placeholder={r?.empIdTemp ? r.empId : ''}
            />
          </label>
          <label className="f">
            Title <span className="hint">job title from HR</span>
            <input
              className="inp"
              value={f.designation}
              onChange={up('designation')}
              placeholder="e.g. Senior Game Artist"
            />
          </label>
          <label className="f">
            Secondary skills <span className="hint">comma-separated</span>
            <input className="inp" list="dl-disc" value={f.secondary} onChange={up('secondary')} />
          </label>
          {r && (
            <label className="f">
              Exit date <span className="hint">optional; use Mark as left</span>
              <input type="date" className="inp" value={f.exit} onChange={up('exit')} />
            </label>
          )}
        </div>
        {!f.empId && !r?.empIdTemp && !r?.empId && (
          <label className="chip" style={{ justifySelf: 'start' }}>
            <input
              type="checkbox"
              checked={f.tempEmpId}
              onChange={(e) => setF({ ...f, tempEmpId: e.target.checked })}
            />{' '}
            No official ID yet — give a temporary ID (TMP-…)
          </label>
        )}
        <datalist id="dl-disc">
          {disciplines.map((d) => (
            <option key={d} value={d} />
          ))}
        </datalist>
        <div>
          <div className="small" style={{ fontWeight: 600, color: 'var(--ink-2)', marginBottom: 6 }}>
            Software skills{' '}
            <span className="muted" style={{ fontWeight: 400 }}>
              — click to select, as many as needed
            </span>
          </div>
          <div className="chipset">
            {software.map((sw) => {
              const on = f.software.includes(sw);
              return (
                <button
                  key={sw}
                  type="button"
                  className={`chip ${on ? 'on' : ''}`}
                  aria-pressed={on}
                  onClick={() =>
                    setF({ ...f, software: on ? f.software.filter((x) => x !== sw) : [...f.software, sw] })
                  }
                >
                  {on ? '✓ ' : ''}
                  {sw}
                </button>
              );
            })}
          </div>
          <div style={{ display: 'flex', gap: 6, marginTop: 8, maxWidth: 380 }}>
            <input
              className="inp"
              placeholder="Missing one? Type it here"
              value={newSw}
              onChange={(e) => setNewSw(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              onClick={() => {
                const v = newSw.trim();
                if (v && !f.software.includes(v)) setF({ ...f, software: [...f.software, v] });
                setNewSw('');
              }}
            >
              <Icon name="plus" /> Add
            </button>
          </div>
        </div>
        {skills.length > 0 && (
          <div>
            <div className="small" style={{ fontWeight: 600, color: 'var(--ink-2)', marginBottom: 6 }}>
              Proficiency{' '}
              <span className="muted" style={{ fontWeight: 400 }}>
                — optional
              </span>
            </div>
            <div className="grid-f">
              {skills.map((k) => (
                <label className="f" key={k}>
                  {k}
                  <select
                    className="inp"
                    value={f.proficiency[k] ?? ''}
                    onChange={(e) => setF({ ...f, proficiency: { ...f.proficiency, [k]: e.target.value } })}
                  >
                    {opt('', 'Not set')}
                    {levels.map((l) => opt(l))}
                  </select>
                </label>
              ))}
            </div>
          </div>
        )}
        {!r && (
          <div>
            <h3>
              First project{' '}
              <span className="small muted" style={{ fontWeight: 400 }}>
                optional
              </span>
            </h3>
            <div className="grid-f">
              <label className="f">
                Project
                <select
                  className="inp"
                  value={first.pid}
                  onChange={(e) => setFirst({ ...first, pid: e.target.value })}
                >
                  {opt('', 'None yet')}
                  {openProjects.map((p) => opt(p.id, `${CL(p.clientId)?.name ?? '?'} · ${p.name}`))}
                </select>
              </label>
              <label className="f">
                From
                <input
                  type="date"
                  className="inp"
                  value={first.s}
                  onChange={(e) => setFirst({ ...first, s: e.target.value })}
                />
              </label>
              <label className="f">
                To
                <input
                  type="date"
                  className="inp"
                  value={first.e}
                  onChange={(e) => setFirst({ ...first, e: e.target.value })}
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </Drawer>
  );
}
