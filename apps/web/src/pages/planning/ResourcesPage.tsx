/** Resources list (prototype VIEWS.resources): filters, today's status and "available from". */
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fmt, key, ST } from '@pulse/core';
import { useAuth } from '../../auth/AuthContext';
import { useWorkingDate } from '../../components/WorkingDate';
import {
  ErrorBlock,
  initials,
  LoadingBlock,
  opt,
  PersonTags,
  plural,
  roleOf,
  ROLES,
  statusFilter,
  StatusTag,
  useToast,
} from '../../components/planning';
import { Icon } from '../../icons';
import { personToday, useStudio, type ResourceView } from '../../data/studio';
import { ResourceDrawer } from './ResourceDrawer';

type Show = 'Active' | 'Inactive' | 'all';
const shown = (r: ResourceView, show: Show) =>
  show === 'all' ? true : show === 'Inactive' ? r.status === 'Inactive' : r.status !== 'Inactive';

export function ResourcesPage() {
  const { data, M, error, reload } = useStudio();
  const { date } = useWorkingDate();
  const { can } = useAuth();
  const nav = useNavigate();
  const { toast, node } = useToast();
  const [u, setU] = useState({
    q: '',
    role: '',
    dept: '',
    level: '',
    status: '',
    show: 'Active' as Show,
    sort: 'name',
  });
  const [adding, setAdding] = useState(false);
  const set = (k: keyof typeof u) => (e: { target: { value: string } }) =>
    setU({ ...u, [k]: e.target.value });

  const list = useMemo(() => {
    if (!data || !M) return [];
    const q = key(u.q);
    return data.resources
      .filter((r) => shown(r, u.show))
      .map((r) => ({ r, ...personToday(M, r.id, date) }))
      .filter(
        (x) =>
          (!q ||
            key(
              [x.r.name, x.r.primary, x.r.dept, x.r.designation, x.r.software.join(' '), x.r.empId].join(' '),
            ).includes(q)) &&
          (!u.dept || x.r.dept === u.dept) &&
          (!u.role || roleOf(x.r) === u.role) &&
          (!u.level || x.r.level === u.level) &&
          statusFilter(x.st, u.status),
      )
      .sort((a, b) => {
        const by = a.r.name.localeCompare(b.r.name);
        if (u.sort === 'free') return (a.a?.freeFrom ?? '9999').localeCompare(b.a?.freeFrom ?? '9999') || by;
        if (u.sort === 'joining') return (b.r.joining || '').localeCompare(a.r.joining || '') || by;
        if (u.sort === 'level') {
          const lv = data.settings.levels;
          const ix = (l: string) => (lv.indexOf(l) < 0 ? 999 : lv.indexOf(l));
          return ix(a.r.level) - ix(b.r.level) || by;
        }
        return by;
      });
  }, [data, M, u, date]);

  if (error && !data) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data || !M) return <LoadingBlock label="Loading resources…" />;
  const active = data.resources.filter((r) => r.status !== 'Inactive').length;
  const pool = data.resources.filter((r) => shown(r, u.show));
  const levels = data.settings.levels.filter((l) => data.resources.some((r) => r.level === l));

  return (
    <>
      <div className="page-h">
        <div>
          <div className="eyebrow">People</div>
          <h1>Resources</h1>
          <div className="sub">
            {plural(active, 'active person', 'active people')}. Click anyone to see their bookings and leave.
          </div>
        </div>
        <div className="acts">
          <Link className="btn" to="/lists">
            Skills &amp; levels
          </Link>
          {can('resources.edit') && (
            <button className="btn pri" onClick={() => setAdding(true)}>
              <Icon name="plus" /> Add resource
            </button>
          )}
        </div>
      </div>
      <div className="sec">
        <div className="filters">
          <input
            className="inp q"
            placeholder="Search name, skill, software"
            aria-label="Search resources"
            value={u.q}
            onChange={set('q')}
          />
          <select className="inp" aria-label="Role" value={u.role} onChange={set('role')}>
            {opt('', 'All roles')}
            {ROLES.map((g) => [g, pool.filter((r) => roleOf(r) === g).length] as const)
              .filter(([, n]) => n)
              .map(([g, n]) => opt(g, `${g} (${n})`))}
          </select>
          <select className="inp" aria-label="Department" value={u.dept} onChange={set('dept')}>
            {opt('', 'All departments')}
            {data.settings.departments.map((d) => opt(d))}
          </select>
          <select className="inp" aria-label="Level" value={u.level} onChange={set('level')}>
            {opt('', 'All levels')}
            {levels.map((l) => opt(l))}
          </select>
          <select className="inp" aria-label="Status today" value={u.status} onChange={set('status')}>
            {opt('', 'Any status today')}
            {opt('booked', 'Booked')}
            {opt('idle', 'Idle')}
            {opt('training', 'Training')}
            {opt('leave', 'Leave')}
            {opt('unplanned', 'Not booked')}
          </select>
          <select className="inp" aria-label="Show" value={u.show} onChange={set('show')}>
            {opt('Active', 'Current staff')}
            {opt('Inactive', 'Left')}
            {opt('all', 'Everyone')}
          </select>
          <select className="inp" aria-label="Sort by" value={u.sort} onChange={set('sort')}>
            {opt('name', 'Sort: name')}
            {opt('free', 'Sort: available from')}
            {opt('level', 'Sort: level')}
            {opt('joining', 'Sort: newest joiners')}
          </select>
          <span className="muted small" style={{ marginLeft: 'auto' }}>
            {plural(list.length, 'person', 'people')}
          </span>
        </div>
        {list.length ? (
          <div className="tw" tabIndex={0} style={{ maxHeight: 'calc(100vh - 280px)' }}>
            <table className="t" data-testid="resources-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Title</th>
                  <th>Role · skill</th>
                  <th>Level</th>
                  <th>Software</th>
                  <th>Today</th>
                  <th>Available from</th>
                </tr>
              </thead>
              <tbody>
                {list.map((x) => {
                  const r = x.r;
                  const free =
                    x.st === ST.NA ? (
                      r.joining && r.joining > date ? (
                        'Joins ' + fmt(r.joining)
                      ) : (
                        '—'
                      )
                    ) : x.st === ST.IDLE ? (
                      <b className="warnmark">Now</b>
                    ) : x.a?.freeFrom ? (
                      <b>{x.a.freeFrom <= date ? 'Now' : fmt(x.a.freeFrom, { wd: 1 })}</b>
                    ) : (
                      <span className="muted small">—</span>
                    );
                  return (
                    <tr
                      key={r.id}
                      className={`click ${x.st === ST.IDLE ? 'idle' : x.st === ST.TRAINING ? 'training' : ''}`}
                      onClick={() => nav(`/resources/${r.id}`)}
                    >
                      <td className="name">
                        <span className="mini-av">{initials(r.name)}</span>
                        <Link to={`/resources/${r.id}`} onClick={(e) => e.stopPropagation()}>
                          {r.name}
                        </Link>
                        <PersonTags r={r} today={date} />
                      </td>
                      <td className="small">{r.designation || <span className="muted">Not set</span>}</td>
                      <td className="small">
                        <b className="nowrap" style={{ fontWeight: 600 }}>
                          {roleOf(r)}
                        </b>
                        <div className="tiny muted">{r.primary}</div>
                      </td>
                      <td className="nowrap small">{r.level}</td>
                      <td className="small">
                        <div className="ell" style={{ maxWidth: 220 }} title={r.software.join(', ')}>
                          {r.software.join(', ') || <span className="muted">—</span>}
                        </div>
                      </td>
                      <td>
                        <StatusTag st={x.st} refRange={x.ref} />
                      </td>
                      <td className="small nowrap">{free}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <b>No people match these filters.</b>
            {data.resources.length ? 'Clear a filter to see more.' : 'Add the first resource to get started.'}
          </div>
        )}
      </div>
      {adding && (
        <ResourceDrawer
          onClose={() => setAdding(false)}
          onSaved={async (r) => {
            setAdding(false);
            await reload();
            toast(`${r.name} added`);
            nav(`/resources/${r.id}`);
          }}
        />
      )}
      {node}
    </>
  );
}
