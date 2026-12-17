/**
 * Projects & Clients (prototype VIEWS.projects, VIEWS.project, VIEWS.client), with Phase 3 lifecycle:
 * close / archive / reopen projects (X2, P-14), archive clients, the client-level pool with "Assign to project"
 * (B-01), read-only change history, the project team timeline and the client six-week table (Phase 4).
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { fmt, key, projectStaff, ST, statusAt, type Range, type State } from '@pulse/core';
import type { AuditEntry } from '@pulse/shared';
import { api } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { useWorkingDate } from '../../components/WorkingDate';
import {
  ClientChip,
  ErrorBlock,
  FormError,
  LoadingBlock,
  opt,
  plural,
  StatusTag,
  useToast,
} from '../../components/planning';
import { Icon } from '../../icons';
import { OPEN, useStudio, type ClientView, type ProjectView } from '../../data/studio';
import { AuditTable, useFetch } from '../admin/common';
import { AllocateDrawer, MapModal, useBookingRules, type AllocateInit } from './AllocateDrawer';
import { ClientModal, ProjectDrawer } from './MasterForms';
import { usePlanning } from './actions';
import { SixWeekTable, Timeline } from '../../components/schedule';
import { weekStart } from '../../lib/calc';
import { addDays } from '@pulse/core';

const leadNames = (p: ProjectView) => p.leads.map((l) => l.name).join(', ');

function useCanEditProject() {
  const { me, can } = useAuth();
  return (p: ProjectView) =>
    can('clients_projects.edit') && (can('projects.edit_any') || (me?.projectIds ?? []).includes(p.id));
}

export function ProjectsPage() {
  const { data, M, CL, error, reload } = useStudio();
  const { date } = useWorkingDate();
  const { can } = useAuth();
  const nav = useNavigate();
  const { toast, node } = useToast();
  const [qs] = useSearchParams();
  const [u, setU] = useState(() => ({
    tab: qs.get('tab') === 'clients' ? 'clients' : 'projects',
    q: '',
    client: '',
    st: 'open',
  }));
  const [form, setForm] = useState<null | { kind: 'client'; c?: ClientView } | { kind: 'project' }>(null);
  const [assign, setAssign] = useState<AllocateInit | null>(null);

  const staffNow = useMemo(() => {
    const m = new Map<string, number>();
    if (!data || !M) return m;
    for (const p of data.projects)
      m.set(p.id, projectStaff(data as unknown as State, M, p as never, date, 0).direct.size);
    return m;
  }, [data, M, date]);

  if (error && !data) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data || !M) return <LoadingBlock label="Loading projects…" />;
  const edit = can('clients_projects.edit');
  const cname = (id: string) => CL(id)?.name ?? '';
  const head = (
    <div className="page-h">
      <div>
        <div className="eyebrow">Work</div>
        <h1>Projects</h1>
        <div className="sub">
          {plural(data.projects.filter(OPEN).length, 'active project')} for{' '}
          {plural(data.clients.filter((c) => !c.archived).length, 'client')}.
        </div>
      </div>
      {edit && (
        <div className="acts">
          <button className="btn" onClick={() => setForm({ kind: 'client' })}>
            <Icon name="plus" /> New client
          </button>
          <button className="btn pri" onClick={() => setForm({ kind: 'project' })}>
            <Icon name="plus" /> New project
          </button>
        </div>
      )}
    </div>
  );
  const tabs = (
    <div className="tabs" role="tablist">
      {[
        ['projects', 'Projects'],
        ['clients', 'Clients'],
      ].map(([k, l]) => (
        <button
          key={k}
          role="tab"
          aria-selected={u.tab === k}
          className={u.tab === k ? 'on' : ''}
          onClick={() => setU({ ...u, tab: k! })}
        >
          {l}
        </button>
      ))}
    </div>
  );
  const forms = (
    <>
      {form?.kind === 'client' && (
        <ClientModal
          client={form.c}
          onClose={() => setForm(null)}
          onSaved={async (c, msg) => {
            setForm(null);
            await reload();
            toast(msg);
            if (!form.c) nav(`/clients/${c.id}`);
          }}
        />
      )}
      {form?.kind === 'project' && (
        <ProjectDrawer
          onClose={() => setForm(null)}
          onSaved={async (p, msg, a) => {
            setForm(null);
            await reload();
            toast(msg);
            if (a) setAssign({ pid: p.id, s: p.start || date, e: p.end || undefined });
            else nav(`/projects/${p.id}`);
          }}
        />
      )}
      {assign && (
        <AllocateDrawer
          init={assign}
          onClose={() => setAssign(null)}
          onSaved={async (m) => {
            setAssign(null);
            await reload();
            toast(m);
          }}
        />
      )}
      {node}
    </>
  );

  if (u.tab === 'clients') {
    const now = new Map<string, number>();
    for (const r of data.resources) {
      const s = statusAt(M, r.id, date);
      if (s.st === ST.WORK && s.ref?.c) now.set(s.ref.c, (now.get(s.ref.c) ?? 0) + 1);
    }
    const list = data.clients
      .slice()
      .sort(
        (a, b) =>
          Number(a.archived) - Number(b.archived) ||
          (now.get(b.id) ?? 0) - (now.get(a.id) ?? 0) ||
          a.name.localeCompare(b.name),
      );
    return (
      <>
        {head}
        {tabs}
        {list.length ? (
          <div className="client-grid">
            {list.map((c) => (
              <Link
                key={c.id}
                className="client-card"
                to={`/clients/${c.id}`}
                style={{ ['--cc' as string]: c.color, ...(c.archived ? { opacity: 0.6 } : {}) }}
              >
                <span className="cc-bar" />
                <span className="cc-name">
                  {c.name}
                  {c.archived && <span className="tag"> Archived</span>}
                </span>
                <span className="cc-meta">
                  <b>{now.get(c.id) ?? 0}</b> booked today ·{' '}
                  {plural(data.projects.filter((p) => p.clientId === c.id && OPEN(p)).length, 'project')}
                </span>
                {edit && (
                  <button
                    className="btn sm ghost cc-edit"
                    aria-label={`Edit ${c.name}`}
                    onClick={(e) => {
                      e.preventDefault();
                      setForm({ kind: 'client', c });
                    }}
                  >
                    <Icon name="edit" />
                  </button>
                )}
              </Link>
            ))}
          </div>
        ) : (
          <div className="empty">
            <b>No clients yet.</b>
          </div>
        )}
        {forms}
      </>
    );
  }

  const q = key(u.q);
  const list = data.projects
    .filter(
      (p) =>
        (u.st === 'all' ||
          (u.st === 'open' ? OPEN(p) : u.st === 'archived' ? p.archived : !OPEN(p) && !p.archived)) &&
        (!u.client || p.clientId === u.client) &&
        (!q || key(`${p.name} ${cname(p.clientId)} ${p.producer} ${leadNames(p)}`).includes(q)),
    )
    .sort((a, b) => (cname(a.clientId) + a.name).localeCompare(cname(b.clientId) + b.name));
  return (
    <>
      {head}
      {tabs}
      <div className="sec">
        <div className="filters">
          <input
            className="inp q"
            placeholder="Search project, client, producer"
            aria-label="Search projects"
            value={u.q}
            onChange={(e) => setU({ ...u, q: e.target.value })}
          />
          <select
            className="inp"
            aria-label="Client"
            value={u.client}
            onChange={(e) => setU({ ...u, client: e.target.value })}
          >
            {opt('', 'All clients')}
            {data.clients
              .slice()
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((c) => opt(c.id, c.name))}
          </select>
          <select
            className="inp"
            aria-label="Project status"
            value={u.st}
            onChange={(e) => setU({ ...u, st: e.target.value })}
          >
            {opt('open', 'Active')}
            {opt('closed', 'Closed')}
            {opt('archived', 'Archived')}
            {opt('all', 'All')}
          </select>
        </div>
        {list.length ? (
          <div className="tw" tabIndex={0} style={{ maxHeight: 'calc(100vh - 320px)' }}>
            <table className="t" data-testid="projects-table">
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Project</th>
                  <th>Producer</th>
                  <th>Lead</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th className="right">People booked</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.id} className="click" onClick={() => nav(`/projects/${p.id}`)}>
                    <td>
                      <ClientChip id={p.clientId} />
                    </td>
                    <td className="name">
                      <Link to={`/projects/${p.id}`} onClick={(e) => e.stopPropagation()}>
                        {p.name}
                      </Link>
                    </td>
                    <td className="small nowrap">
                      {p.producer || <span className="warnmark">Missing</span>}
                    </td>
                    <td className="small">
                      <div className="ell" style={{ maxWidth: 260 }} title={leadNames(p)}>
                        {leadNames(p) || <span className="warnmark">Missing</span>}
                      </div>
                    </td>
                    <td>
                      <span className="tag">{p.archived ? 'Archived' : p.status}</span>
                    </td>
                    <td className="small">{p.priority}</td>
                    <td className="right">
                      <b>{staffNow.get(p.id) ?? 0}</b>
                      {p.headcount ? <span className="muted small"> / {p.headcount}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <b>No projects match.</b>
            {edit ? 'Create one with New project.' : 'Try another filter.'}
          </div>
        )}
      </div>
      {forms}
    </>
  );
}

export function ProjectPage() {
  const { id } = useParams();
  const { data, M, R, CL, PR, error, reload, calc, horizon } = useStudio();
  const { date } = useWorkingDate();
  const { can } = useAuth();
  const canEdit = useCanEditProject();
  const rules = useBookingRules();
  const plan = usePlanning();
  const { toast, node } = useToast();
  const [editing, setEditing] = useState(false);
  const [assign, setAssign] = useState<AllocateInit | null>(null);
  const [mapping, setMapping] = useState<{ rid: string; range: Range } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const canHistory = can('clients_projects.edit') || can('audit.view');
  const hist = useFetch<{ entries: AuditEntry[] }>(canHistory && id ? `/api/projects/${id}/history` : null);

  if (error && !data) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data || !M) return <LoadingBlock label="Loading project…" />;
  const p = PR(id);
  if (!p)
    return (
      <div className="empty">
        <b>Project not found.</b>
        <Link to="/projects">Back to Projects</Link>
      </div>
    );
  const c = CL(p.clientId);
  const st = data as unknown as State;
  const now = projectStaff(st, M, p as never, date, 0);
  const booked = data.resources
    .filter((r) => (data.alloc[r.id] ?? []).some((a) => a.p === p.id))
    .map((r) => ({
      r,
      ranges: (data.alloc[r.id] ?? []).filter((a) => a.p === p.id).sort((a, b) => (a.s < b.s ? -1 : 1)),
      s: statusAt(M, r.id, date),
    }))
    .sort((a, b) => a.r.name.localeCompare(b.r.name));
  const current = booked.filter((x) => x.ranges.some((a) => a.e >= date));
  const past = booked.filter((x) => !x.ranges.some((a) => a.e >= date));
  const pool = [...now.pool]
    .map((rid) => R(rid)!)
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
  const done = async (msg: string) => {
    setEditing(false);
    setAssign(null);
    setMapping(null);
    await reload();
    hist.reload();
    toast(msg);
  };
  const lifecycle = async (op: 'close' | 'archive' | 'reopen') => {
    setBusy(true);
    setErr(null);
    try {
      await api('POST', `/api/projects/${p.id}/${op}`, { version: p.version });
      await done(
        op === 'close' ? 'Project closed' : op === 'archive' ? 'Project archived' : 'Project reopened',
      );
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  const editable = canEdit(p);
  const open = OPEN(p) && !c?.archived;
  const canAssign = open && rules.canProject(p.id);
  const rangeText = (rs: Range[]) =>
    rs
      .map((a) => `${fmt(a.s)} – ${fmt(a.e, { y: 1 })}${a.pct && a.pct < 100 ? ` @${a.pct}%` : ''}`)
      .join(', ');

  return (
    <>
      <div className="page-h">
        <div>
          <div className="eyebrow">
            <ClientChip id={p.clientId} />
          </div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              className="sw"
              style={{ width: 16, height: 16, borderRadius: 4, background: c?.color ?? '#999' }}
            />
            {p.name}
            {p.archived ? (
              <span className="tag">Archived</span>
            ) : !OPEN(p) ? (
              <span className="tag">{p.status}</span>
            ) : null}
          </h1>
          <div className="sub">
            Producer: <b>{p.producer || '—'}</b>
            {p.coProducers.length ? (
              <>
                {' '}
                · Co-producers: <b>{p.coProducers.join(', ')}</b>
              </>
            ) : null}{' '}
            · Lead: <b>{leadNames(p) || '—'}</b> · {p.status} · {p.priority} priority
            {p.start || p.end ? ` · ${fmt(p.start)} – ${fmt(p.end, { y: 1 })}` : ''}
            {p.headcount ? ` · headcount ${p.headcount}` : ''}
          </div>
        </div>
        <div className="acts">
          {editable && !p.archived && (
            <button className="btn" onClick={() => setEditing(true)}>
              <Icon name="edit" /> Edit
            </button>
          )}
          {editable && OPEN(p) && (
            <button className="btn" disabled={busy} onClick={() => lifecycle('close')}>
              Close project
            </button>
          )}
          {editable && !OPEN(p) && !p.archived && (
            <button className="btn" disabled={busy} onClick={() => lifecycle('archive')}>
              Archive
            </button>
          )}
          {editable && !OPEN(p) && (
            <button className="btn" disabled={busy} onClick={() => lifecycle('reopen')}>
              Reopen
            </button>
          )}
          {canAssign && (
            <button className="btn pri" onClick={() => setAssign({ pid: p.id })}>
              <Icon name="plus" /> Assign resources
            </button>
          )}
        </div>
      </div>
      <FormError error={err} onReload={() => void reload().then(() => setErr(null))} />
      {!open && (
        <div className="note" style={{ marginBottom: 14 }}>
          This project is {p.archived ? 'archived' : p.status.toLowerCase()}: it can’t receive new bookings.
          Its history is kept{editable ? '; reopen it to book people again' : ''}.
        </div>
      )}
      {calc && horizon && current.length > 0 && (
        <div className="sec">
          <div className="sec-h">
            <h2>Team timeline</h2>
            <span className="count-pill">{current.length}</span>
          </div>
          <Timeline
            c={calc}
            rows={current.map((x) => ({ r: x.r }))}
            from={[addDays(weekStart(date), -14), horizon.start].sort()[1]!}
            to={horizon.end}
            cw={14}
            onCell={plan.openCell}
            testId="project-timeline"
          />
        </div>
      )}
      <div className="sec">
        <div className="sec-h">
          <h2>People on this project</h2>
          <span className="count-pill">{current.length}</span>
        </div>
        {current.length ? (
          <table className="t" data-testid="project-people">
            <thead>
              <tr>
                <th>Name</th>
                <th>Level · skill</th>
                <th>Today</th>
                <th>Booked</th>
              </tr>
            </thead>
            <tbody>
              {current.map((x) => (
                <tr key={x.r.id}>
                  <td className="name">
                    <Link to={`/resources/${x.r.id}`}>{x.r.name}</Link>
                  </td>
                  <td className="small">
                    {x.r.level} · {x.r.primary}
                  </td>
                  <td>
                    <StatusTag st={x.s.st} refRange={x.s.ref} />
                  </td>
                  <td className="small">{rangeText(x.ranges.filter((a) => a.e >= date))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty">
            <b>No one is assigned to this project yet.</b>
            {canAssign ? 'Use Assign resources' : ''}
            {canAssign && pool.length ? `, or pick from the ${c?.name ?? ''} people below` : ''}.
          </div>
        )}
      </div>
      {pool.length > 0 && (
        <div className="sec">
          <div className="sec-h">
            <h2>Booked on {c?.name} without a project</h2>
            <span className="count-pill">{pool.length}</span>
          </div>
          <div className="small muted" style={{ margin: '-4px 0 10px' }}>
            These people are booked for the client but not a specific project (historical MIS bookings). If
            they work on {p.name}, assign them here. Nothing is mapped automatically.
          </div>
          <table className="t">
            <tbody>
              {pool.map((r) => {
                const s = statusAt(M, r.id, date);
                const ref =
                  s.ref && s.ref.t === 'client' && !s.ref.p && s.ref.c === p.clientId ? s.ref : null;
                return (
                  <tr key={r.id}>
                    <td className="name">
                      <Link to={`/resources/${r.id}`}>{r.name}</Link>
                    </td>
                    <td className="small">
                      {r.level} · {r.primary}
                    </td>
                    <td className="small nowrap">{ref ? `${fmt(ref.s)} – ${fmt(ref.e, { y: 1 })}` : ''}</td>
                    <td className="right">
                      {ref && open && rules.editAny && (
                        <button className="btn sm" onClick={() => setMapping({ rid: r.id, range: ref })}>
                          Assign to project
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {past.length > 0 && (
        <div className="sec">
          <div className="sec-h">
            <h2>Earlier on this project</h2>
            <span className="count-pill">{past.length}</span>
          </div>
          <table className="t">
            <tbody>
              {past.map((x) => (
                <tr key={x.r.id}>
                  <td className="name">
                    <Link to={`/resources/${x.r.id}`}>{x.r.name}</Link>
                  </td>
                  <td className="small">{rangeText(x.ranges)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {p.notes ? <div className="note">{p.notes}</div> : null}
      {canHistory && (
        <div className="sec">
          <div className="sec-h">
            <h2>Change history</h2>
          </div>
          {hist.error ? (
            <ErrorBlock message={hist.error} onRetry={hist.reload} />
          ) : hist.data ? (
            <AuditTable entries={hist.data.entries} showTarget={false} />
          ) : (
            <LoadingBlock />
          )}
        </div>
      )}
      {editing && (
        <ProjectDrawer project={p} onClose={() => setEditing(false)} onSaved={(_, m) => void done(m)} />
      )}
      {assign && (
        <AllocateDrawer init={assign} onClose={() => setAssign(null)} onSaved={(m) => void done(m)} />
      )}
      {mapping && (
        <MapModal
          rid={mapping.rid}
          range={mapping.range}
          onClose={() => setMapping(null)}
          onSaved={(m) => void done(m)}
        />
      )}
      {node}
      {plan.node}
    </>
  );
}

export function ClientPage() {
  const { id } = useParams();
  const { data, M, CL, error, reload, calc } = useStudio();
  const { date } = useWorkingDate();
  const { can } = useAuth();
  const nav = useNavigate();
  const plan = usePlanning();
  const { toast, node } = useToast();
  const [form, setForm] = useState<null | 'client' | 'project'>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const canHistory = can('clients_projects.edit') || can('audit.view');
  const hist = useFetch<{ entries: AuditEntry[] }>(canHistory && id ? `/api/clients/${id}/history` : null);
  if (error && !data) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data || !M) return <LoadingBlock label="Loading client…" />;
  const c = CL(id);
  if (!c)
    return (
      <div className="empty">
        <b>Client not found.</b>
        <Link to="/projects">Back to Projects</Link>
      </div>
    );
  const edit = can('clients_projects.edit');
  const ps = data.projects.filter((p) => p.clientId === c.id);
  const ppl = data.resources
    .map((r) => ({ r, ...statusAt(M, r.id, date) }))
    .filter((x) => x.st === ST.WORK && x.ref?.c === c.id)
    .sort((a, b) => a.r.name.localeCompare(b.r.name));
  const unmapped = data.resources
    .map((r) => ({
      r,
      n: (data.alloc[r.id] ?? []).filter((a) => a.t === 'client' && a.c === c.id && !a.p && a.e >= date)
        .length,
    }))
    .filter((x) => x.n);
  const done = async (msg: string) => {
    setForm(null);
    await reload();
    hist.reload();
    toast(msg);
  };
  const archive = async (on: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      await api('POST', `/api/clients/${c.id}/${on ? 'archive' : 'unarchive'}`, { version: c.version });
      await done(on ? 'Client archived' : 'Client restored');
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="page-h">
        <div>
          <div className="eyebrow">
            <Link to="/projects">Projects</Link> · Client
          </div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="sw" style={{ width: 22, height: 22, borderRadius: 6, background: c.color }} />
            {c.name}
            {c.archived && <span className="tag">Archived</span>}
          </h1>
          <div className="sub">
            {plural(ppl.length, 'person', 'people')} booked today ·{' '}
            {plural(ps.filter(OPEN).length, 'active project')}
          </div>
        </div>
        {edit && (
          <div className="acts">
            <button className="btn" onClick={() => setForm('client')}>
              <Icon name="edit" /> Edit
            </button>
            <button className="btn" disabled={busy} onClick={() => archive(!c.archived)}>
              {c.archived ? 'Restore' : 'Archive'}
            </button>
            {!c.archived && (
              <button className="btn pri" onClick={() => setForm('project')}>
                <Icon name="plus" /> New project
              </button>
            )}
          </div>
        )}
      </div>
      <FormError error={err} onReload={() => void reload().then(() => setErr(null))} />
      {c.archived && (
        <div className="note" style={{ marginBottom: 14 }}>
          This client is archived: no new projects or bookings. History is kept.
        </div>
      )}
      <div className="sec">
        <div className="sec-h">
          <h2>Projects</h2>
        </div>
        <table className="t">
          <tbody>
            {ps.length ? (
              ps.map((p) => (
                <tr key={p.id} className="click" onClick={() => nav(`/projects/${p.id}`)}>
                  <td className="name">
                    <Link to={`/projects/${p.id}`} onClick={(e) => e.stopPropagation()}>
                      {p.name}
                    </Link>
                  </td>
                  <td className="small">{p.producer || '—'}</td>
                  <td className="small">{leadNames(p) || '—'}</td>
                  <td>
                    <span className="tag">{p.archived ? 'Archived' : p.status}</span>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td className="muted">No projects yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="sec">
        <div className="sec-h">
          <h2>People · next 6 weeks</h2>
        </div>
        {ppl.length && calc ? (
          <div data-testid="client-6w">
            <SixWeekTable
              c={calc}
              rows={ppl.map((x) => ({ r: x.r, st: x.st }))}
              legend={false}
              onCell={plan.openCell}
            />
          </div>
        ) : (
          <div className="empty small">Nobody is booked on this client today.</div>
        )}
      </div>
      <div className="sec">
        <div className="sec-h">
          <h2>Today by project</h2>
        </div>
        {ppl.length ? (
          <table className="t">
            <tbody>
              {ppl.map((x) => (
                <tr key={x.r.id}>
                  <td className="name">
                    <Link to={`/resources/${x.r.id}`}>{x.r.name}</Link>
                  </td>
                  <td className="small">
                    {x.ref?.p ? (
                      data.projects.find((p) => p.id === x.ref!.p)?.name
                    ) : (
                      <i className="muted">No project — Assign to project</i>
                    )}
                  </td>
                  <td className="small nowrap">{x.ref ? `until ${fmt(x.ref.e, { y: 1 })}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty small">Nobody is booked on this client today.</div>
        )}
      </div>
      {unmapped.length > 0 && (
        <div className="note">
          {plural(unmapped.length, 'person has', 'people have')} current or future client-level bookings
          without a project. Open a project of this client and use <b>Assign to project</b>, or edit them from
          each profile.
        </div>
      )}
      {c.notes ? <div className="note">{c.notes}</div> : null}
      {canHistory && (
        <div className="sec">
          <div className="sec-h">
            <h2>Change history</h2>
          </div>
          {hist.error ? (
            <ErrorBlock message={hist.error} onRetry={hist.reload} />
          ) : hist.data ? (
            <AuditTable entries={hist.data.entries} showTarget={false} />
          ) : (
            <LoadingBlock />
          )}
        </div>
      )}
      {form === 'client' && (
        <ClientModal client={c} onClose={() => setForm(null)} onSaved={(_, m) => void done(m)} />
      )}
      {form === 'project' && (
        <ProjectDrawer
          clientId={c.id}
          onClose={() => setForm(null)}
          onSaved={async (p, m) => {
            await done(m);
            nav(`/projects/${p.id}`);
          }}
        />
      )}
      {node}
      {plan.node}
    </>
  );
}
