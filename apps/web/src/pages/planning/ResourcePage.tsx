/**
 * Resource profile (prototype VIEWS.resource): today, producer/lead, current booking end, availability,
 * timeline (same cells and colours as the booking grid), bookings (edit, assign to project), leave
 * (add / edit / cancel through the leave dialog), details and change history.
 */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { addDays, fmt, ST, WORK, type Range } from '@pulse/core';
import type { AuditEntry } from '@pulse/shared';
import { useAuth } from '../../auth/AuthContext';
import { useWorkingDate } from '../../components/WorkingDate';
import {
  ClientChip,
  ErrorBlock,
  initials,
  LoadingBlock,
  PersonTags,
  roleOf,
  StatusTag,
  useRefLabel,
  useToast,
} from '../../components/planning';
import { Icon } from '../../icons';
import { personToday, useStudio, type ProjectView, type ResourceView } from '../../data/studio';
import { AuditTable, useFetch } from '../admin/common';
import { AllocateDrawer, MapModal, MappingTag, type AllocateInit } from './AllocateDrawer';
import { needsMapping } from '../../lib/calc';
import { usePlanning } from './actions';
import { useLeaveScope } from './LeaveModals';
import { Timeline } from '../../components/schedule';
import { weekStart } from '../../lib/calc';
import { ResourceDrawer } from './ResourceDrawer';

/** Producer / lead for a booking; client-level bookings fall back to the client's projects (prototype ownersFor). */
export function ownersFor(ref: Range | null, r: ResourceView, projects: ProjectView[]) {
  if (!ref || !WORK.has(ref.t)) return { producer: '', leads: [] as string[] };
  const want = /anim/i.test(r.primary) ? 'Animation' : 'Static Art';
  const pickLead = (p: ProjectView) => {
    const m = p.leads.filter((l) => l.discipline === want);
    return (m.length ? m : p.leads).map((l) => l.name);
  };
  const p = ref.p ? projects.find((x) => x.id === ref.p) : undefined;
  if (p) return { producer: p.producer, leads: pickLead(p) };
  const ps = projects.filter((x) => x.clientId === ref.c);
  return {
    producer: [...new Set(ps.map((x) => x.producer).filter(Boolean))].join(', '),
    leads: [...new Set(ps.flatMap(pickLead))],
  };
}

export function ResourcePage() {
  const { id } = useParams();
  const { data, M, R, PR, error, reload, calc, horizon } = useStudio();
  const { date } = useWorkingDate();
  const { can } = useAuth();
  const label = useRefLabel();
  const { toast, node } = useToast();
  const [editing, setEditing] = useState(false);
  const [alloc, setAlloc] = useState<AllocateInit | null>(null);
  const [mapping, setMapping] = useState<Range | null>(null);
  const [allHistory, setAllHistory] = useState(false);
  const canHistory = can('resources.edit') || can('bookings.edit') || can('audit.view');
  const hist = useFetch<{ entries: AuditEntry[] }>(canHistory && id ? `/api/resources/${id}/history` : null);
  const plan = usePlanning(hist.reload);
  const leaveScope = useLeaveScope();

  if (error && !data) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data || !M) return <LoadingBlock label="Loading profile…" />;
  const r = R(id);
  if (!r)
    return (
      <div className="empty">
        <b>Resource not found.</b>
        <Link to="/resources">Back to Resources</Link>
      </div>
    );
  const t = personToday(M, r.id, date);
  const own = ownersFor(t.ref, r, data.projects);
  const list = data.alloc[r.id] ?? [];
  const since = addDays(date, -30);
  const allocs = list
    .filter((x) => x.t !== 'leave' && (allHistory || x.e >= since))
    .sort((x, y) => (x.s < y.s ? -1 : 1));
  const older = list.filter((x) => x.t !== 'leave' && x.e < since).length;
  const leaves = list
    .filter((x) => x.t === 'leave' && x.e >= addDays(date, -60))
    .sort((x, y) => (x.s < y.s ? -1 : 1));
  const free = t.st === ST.IDLE ? 'Now' : t.a?.freeFrom ? fmt(t.a.freeFrom, { wd: 1, y: 1 }) : '—';
  const done = async (msg: string) => {
    setAlloc(null);
    setMapping(null);
    setEditing(false);
    await reload();
    hist.reload();
    toast(msg);
  };
  const canBook = can('bookings.edit');
  const bookable = r.status !== 'Inactive' || (r.exit && r.exit >= date);

  return (
    <>
      <div className="page-h">
        <div className="prof-h">
          <div className="big-av">{initials(r.name)}</div>
          <div>
            <div className="eyebrow">
              {r.dept} · {r.level}
            </div>
            <h1>{r.name}</h1>
            <div className="sub">
              {r.primary}
              {r.joining ? ` · ${r.joining > date ? 'joins' : 'joined'} ${fmt(r.joining, { y: 1 })}` : ''}
              <PersonTags r={r} today={date} />
            </div>
          </div>
        </div>
        <div className="acts">
          {can('resources.edit') && (
            <button className="btn" onClick={() => setEditing(true)}>
              <Icon name="edit" /> Edit
            </button>
          )}
          {canBook && bookable && (
            <button className="btn pri" onClick={() => setAlloc({ rids: [r.id] })}>
              <Icon name="plus" /> Allocate
            </button>
          )}
        </div>
      </div>
      <div className="scards" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))' }}>
        <div className="scard plain">
          <span className="scard-l">Today</span>
          <span style={{ marginTop: 8 }}>
            <StatusTag st={t.st} refRange={t.ref} />
          </span>
          <span className="small" style={{ marginTop: 4 }}>
            {label(t.ref)}
          </span>
        </div>
        <div className="scard plain">
          <span className="scard-l">Producer / Lead</span>
          <span className="small" style={{ marginTop: 8 }}>
            <b>{own.producer || '—'}</b>
            <br />
            <span title={own.leads.join(', ')}>
              {own.leads.slice(0, 3).join(', ') || '—'}
              {own.leads.length > 3 && <span className="muted"> +{own.leads.length - 3} more</span>}
            </span>
          </span>
        </div>
        <div className="scard plain">
          <span className="scard-l">Current booking ends</span>
          <span className="scard-n" style={{ fontSize: 22 }}>
            {t.a?.allocEnd ? fmt(t.a.allocEnd, { wd: 1 }) : '—'}
          </span>
        </div>
        <div className="scard plain">
          <span className="scard-l">Available from</span>
          <span
            className="scard-n"
            style={{ fontSize: 22, ...(t.st === ST.IDLE ? { color: 'var(--idle-ink)' } : {}) }}
          >
            {free}
          </span>
        </div>
      </div>
      {calc && horizon && (
        <div className="sec">
          <div className="sec-h">
            <h2>Timeline</h2>
            <span className="muted small">Click a day to see or change it</span>
          </div>
          <Timeline
            c={calc}
            rows={[{ r }]}
            from={[weekStart(addDays(date, -28)), horizon.start].sort()[1]!}
            to={horizon.end}
            cw={14}
            compact
            onCell={plan.openCell}
            testId="resource-timeline"
          />
        </div>
      )}
      <div className="cols c2">
        <div className="sec">
          <div className="sec-h">
            <h2>Bookings</h2>
            {older > 0 && (
              <div className="acts">
                <button className="btn sm" onClick={() => setAllHistory(!allHistory)}>
                  {allHistory ? 'Hide older' : `Show ${older} older`}
                </button>
              </div>
            )}
          </div>
          {allocs.length ? (
            <div className="tw" tabIndex={0}>
              <table className="t" data-testid="resource-bookings">
                <thead>
                  <tr>
                    <th>What</th>
                    <th>From</th>
                    <th>To</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {allocs.map((x) => (
                    <tr key={x.id}>
                      <td>
                        {x.t === 'client' ? (
                          <>
                            <ClientChip id={x.c} />
                            {x.p && PR(x.p) ? <span className="muted small"> · {PR(x.p)!.name}</span> : null}
                            <MappingTag r={x} />
                          </>
                        ) : (
                          <span className={`st ${x.t}`}>
                            <span className={`sw ${x.t}`} />
                            {label(x)}
                          </span>
                        )}
                        {x.pct && x.pct < 100 ? <span className="tag"> {x.pct}%</span> : null}
                        {x.ovReason ? (
                          <span
                            className="tag"
                            title={String(x.ovReason)}
                            style={{ color: 'var(--training-ink)' }}
                          >
                            {' '}
                            override
                          </span>
                        ) : null}
                        {x.note ? <div className="tiny muted">{x.note}</div> : null}
                      </td>
                      <td className="nowrap small">{fmt(x.s)}</td>
                      <td className="nowrap small">{fmt(x.e, { y: 1 })}</td>
                      <td className="right nowrap">
                        {canBook && needsMapping(x) && (
                          <button className="btn sm" onClick={() => setMapping(x)}>
                            {x.p ? 'Confirm project' : 'Assign to project'}
                          </button>
                        )}{' '}
                        {canBook && (
                          <button
                            className="btn sm ghost"
                            aria-label={`Edit ${label(x)} ${fmt(x.s)}`}
                            onClick={() => setAlloc({ edit: { rid: r.id, range: x } })}
                          >
                            <Icon name="edit" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty small">
              No bookings{older ? ' in the last 30 days or later' : ''}.
              {canBook && bookable ? ' Use Allocate to book this person.' : ''}
            </div>
          )}
        </div>
        <div className="sec">
          <div className="sec-h">
            <h2>Leave</h2>
            {leaveScope(r) && (
              <div className="acts">
                <button className="btn sm" onClick={() => plan.leave(r.id, date)} data-testid="add-leave">
                  <Icon name="plus" /> Add leave
                </button>
              </div>
            )}
          </div>
          {leaves.length ? (
            <table className="t">
              <tbody>
                {leaves.map((x) => (
                  <tr key={x.id}>
                    <td className="small">{x.lt || 'Leave'}</td>
                    <td className="nowrap small">
                      {fmt(x.s)}
                      {x.e !== x.s ? ' – ' + fmt(x.e, { y: 1 }) : ''}
                    </td>
                    <td className="small muted">{x.note ?? ''}</td>
                    <td className="right">
                      {leaveScope(r) && (
                        <button
                          className="btn sm ghost"
                          aria-label={`Edit leave ${fmt(x.s)}`}
                          onClick={() => plan.leave(r.id, x.s, x.id)}
                        >
                          <Icon name="edit" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="empty small">No leave in this period.</div>
          )}
        </div>
      </div>
      <div className="sec">
        <div className="sec-h">
          <h2>Details</h2>
        </div>
        <div className="facts">
          <Fact k="Title" v={r.designation || 'Not set'} />
          <Fact k="Role" v={roleOf(r)} />
          <Fact
            k="Employee ID"
            v={
              r.empId ? (
                <>
                  {r.empId}
                  {r.empIdTemp && <span className="tag"> temporary</span>}
                </>
              ) : (
                '—'
              )
            }
          />
          <Fact k="Department" v={r.dept || '—'} />
          <Fact k="Team" v={r.teams.join(', ') || '—'} />
          <Fact k="Primary skill" v={r.primary || '—'} />
          <Fact k="Secondary skills" v={r.secondary.join(', ') || '—'} />
          <Fact k="Level" v={r.level || '—'} />
          <Fact k="Status" v={r.status === 'Inactive' ? 'Left' : r.status} />
          <Fact k="Joining date" v={r.joining ? fmt(r.joining, { y: 1 }) : '—'} />
          <Fact k="Exit date" v={r.exit ? fmt(r.exit, { y: 1 }) : '—'} />
          {r.aliases.length > 0 && <Fact k="Also known as" v={r.aliases.join(', ')} />}
        </div>
        <div className="fk small muted" style={{ marginTop: 12, fontWeight: 600 }}>
          Software
        </div>
        <div className="chipset" style={{ marginTop: 4 }}>
          {r.software.length ? (
            r.software.map((x) => (
              <span key={x} className="tag">
                {x}
                {r.proficiency[x] ? ` · ${r.proficiency[x]}` : ''}
              </span>
            ))
          ) : (
            <span className="muted small">None yet — add them with Edit.</span>
          )}
        </div>
        {Object.keys(r.proficiency).some((k) => !r.software.includes(k)) && (
          <>
            <div className="fk small muted" style={{ marginTop: 12, fontWeight: 600 }}>
              Skill proficiency
            </div>
            <div className="chipset" style={{ marginTop: 4 }}>
              {Object.entries(r.proficiency)
                .filter(([k]) => !r.software.includes(k))
                .map(([k, v]) => (
                  <span key={k} className="tag">
                    {k} · {v}
                  </span>
                ))}
            </div>
          </>
        )}
        {Object.keys(r.edited).length > 0 && (
          <div className="tiny muted" style={{ marginTop: 10 }}>
            Edited in Pulse (kept on MIS import): {Object.keys(r.edited).join(', ')}
          </div>
        )}
      </div>
      {canHistory && (
        <div className="sec">
          <div className="sec-h">
            <h2>Change history</h2>
            <span className="muted small">Read-only audit trail of this person’s details and bookings</span>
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
        <ResourceDrawer resource={r} onClose={() => setEditing(false)} onSaved={(_, msg) => void done(msg)} />
      )}
      {alloc && <AllocateDrawer init={alloc} onClose={() => setAlloc(null)} onSaved={(m) => void done(m)} />}
      {mapping && (
        <MapModal rid={r.id} range={mapping} onClose={() => setMapping(null)} onSaved={(m) => void done(m)} />
      )}
      {node}
      {plan.node}
    </>
  );
}

function Fact({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <div className="fk">{k}</div>
      <div className="fv">{v}</div>
    </div>
  );
}
