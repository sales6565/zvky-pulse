/**
 * Client form (prototype drawClient: colour picker, palette, reserved-colour and look-alike warnings) and the
 * project form (prototype drawProject plus Phase 3 fields: co-producers, links to Pulse users, priority,
 * headcount). The server validates everything again and enforces the edit rights (P-13).
 */
import { useState } from 'react';
import { PALETTE } from '@pulse/core';
import { colorDist, reservedClash } from '@pulse/shared';
import { api } from '../../lib/api';
import { useWorkingDate } from '../../components/WorkingDate';
import { Drawer, FormError, Modal, opt } from '../../components/planning';
import { Icon } from '../../icons';
import { useStudio, type ClientView, type ProjectView } from '../../data/studio';

export function ClientModal({
  client,
  onClose,
  onSaved,
}: {
  client?: ClientView;
  onClose: () => void;
  onSaved: (c: ClientView, msg: string) => void;
}) {
  const { data, reload } = useStudio();
  const others = (data?.clients ?? []).filter((x) => x.id !== client?.id);
  const used = new Set(others.map((x) => x.color.toLowerCase()));
  const [c, setC] = useState(() => ({
    name: client?.name ?? '',
    code: client?.code ?? '',
    notes: client?.notes ?? '',
    color: client?.color ?? PALETTE.find((p) => !used.has(p.toLowerCase())) ?? PALETTE[0]!,
  }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const valid = /^#[0-9a-f]{6}$/i.test(c.color);
  const reserved = valid ? reservedClash(c.color) : [];
  const close = valid
    ? others
        .map((x) => [x, colorDist(x.color, c.color)] as const)
        .filter(([, d]) => d < 70)
        .sort((a, b) => a[1] - b[1])
    : [];
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const out = client
        ? await api<{ client: ClientView }>('PATCH', `/api/clients/${client.id}`, {
            version: client.version,
            ...c,
          })
        : await api<{ client: ClientView }>('POST', '/api/clients', c);
      onSaved(out.client, client ? 'Client saved' : `${out.client.name} created`);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={client ? 'Edit client' : 'New client'}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn pri"
            disabled={busy || !c.name.trim() || !valid || reserved.length > 0}
            onClick={save}
          >
            {client ? 'Save' : 'Create client'}
          </button>
        </>
      }
    >
      <label className="f">
        Client name *
        <input className="inp" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} />
      </label>
      <label className="f">
        Code <span className="hint">optional</span>
        <input className="inp" value={c.code} onChange={(e) => setC({ ...c, code: e.target.value })} />
      </label>
      <div>
        <div className="small" style={{ fontWeight: 600, color: 'var(--ink-2)', marginBottom: 6 }}>
          Client colour
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 10 }}>
          <span style={{ width: 48, height: 48, borderRadius: 10, background: c.color, flex: 'none' }} />
          <input
            type="color"
            className="inp"
            style={{ padding: 3, height: 44, width: 80 }}
            value={valid ? c.color : '#000000'}
            aria-label="Colour picker"
            onChange={(e) => setC({ ...c, color: e.target.value })}
          />
          <span className="small muted">Pick one below or use the picker for any colour.</span>
        </div>
        <div className="swatches">
          {PALETTE.map((p) => (
            <button
              key={p}
              type="button"
              style={{ background: p, ...(used.has(p.toLowerCase()) ? { opacity: 0.22 } : {}) }}
              className={p.toLowerCase() === c.color.toLowerCase() ? 'on' : ''}
              title={used.has(p.toLowerCase()) ? 'Already used by another client' : p}
              aria-label={`Colour ${p}`}
              onClick={() => setC({ ...c, color: p })}
            />
          ))}
        </div>
        {reserved.length > 0 && (
          <div className="conflict small" style={{ marginTop: 10 }}>
            Too close to <b>{reserved.join(' / ')}</b>. Red always means Idle and orange always means Training
            — please pick another colour.
          </div>
        )}
        {close.length > 0 && (
          <div className="note warn small" style={{ marginTop: 10 }}>
            Looks similar to{' '}
            {close.slice(0, 3).map(([x]) => (
              <span
                key={x.id}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginRight: 6 }}
              >
                <span className="sw" style={{ background: x.color }} />
                {x.name}
              </span>
            ))}
          </div>
        )}
      </div>
      <label className="f">
        Notes <span className="hint">optional</span>
        <textarea className="inp" value={c.notes} onChange={(e) => setC({ ...c, notes: e.target.value })} />
      </label>
      <FormError error={err} onReload={() => void reload().then(onClose)} />
    </Modal>
  );
}

interface Owner {
  name: string;
  userId: number | null;
}
interface Lead extends Owner {
  discipline: '' | 'Static Art' | 'Animation';
}

export function ProjectDrawer({
  project,
  clientId,
  onClose,
  onSaved,
}: {
  project?: ProjectView;
  clientId?: string;
  onClose: () => void;
  onSaved: (p: ProjectView, msg: string, assign?: boolean) => void;
}) {
  const { data, CL, reload } = useStudio();
  const { date } = useWorkingDate();
  const s = data!.settings;
  const users = data!.users;
  const p = project;
  const [f, setF] = useState(() => ({
    name: p?.name ?? '',
    clientId: p?.clientId ?? clientId ?? '',
    producer: p?.producer ?? '',
    producerUserId: p?.producerUserId ?? null,
    coProducers: (p?.owners ?? [])
      .filter((o) => o.role === 'co_producer')
      .map((o) => ({ name: o.name, userId: o.userId })) as Owner[],
    leads: (
      (p?.owners ?? [])
        .filter((o) => o.role === 'lead')
        .map((o) => ({ name: o.name, userId: o.userId, discipline: o.discipline })) as Lead[]
    ).concat(
      p?.owners.some((o) => o.role === 'lead') ? [] : [{ name: '', userId: null, discipline: 'Static Art' }],
    ),
    start: p?.start ?? date,
    end: p?.end ?? '',
    status: p?.status ?? 'Active',
    priority: p?.priority ?? 'Normal',
    headcount: p?.headcount ?? null,
    notes: p?.notes ?? '',
  }));
  const [newClient, setNewClient] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const clients = data!.clients
    .filter((c) => !c.archived || c.id === f.clientId)
    .sort((a, b) => a.name.localeCompare(b.name));
  const userSel = (v: number | null, on: (id: number | null, name?: string) => void, lbl: string) =>
    users.length ? (
      <select
        className="inp"
        style={{ maxWidth: 200 }}
        aria-label={lbl}
        value={v ?? ''}
        onChange={(e) => {
          const id = e.target.value ? Number(e.target.value) : null;
          on(id, users.find((u) => u.id === id)?.name);
        }}
      >
        {opt('', 'No Pulse login')}
        {users.map((u) => opt(String(u.id), u.name))}
      </select>
    ) : null;

  const save = async (assign = false) => {
    setBusy(true);
    setErr(null);
    const body = {
      name: f.name,
      clientId: f.clientId,
      producer: f.producer,
      producerUserId: f.producerUserId,
      coProducers: f.coProducers.filter((o) => o.name.trim()),
      leads: f.leads.filter((o) => o.name.trim()),
      start: f.start,
      end: f.end,
      status: f.status,
      priority: f.priority,
      headcount: f.headcount,
      notes: f.notes,
    };
    try {
      const out = p
        ? await api<{ project: ProjectView }>('PATCH', `/api/projects/${p.id}`, {
            version: p.version,
            ...body,
          })
        : await api<{ project: ProjectView }>('POST', '/api/projects', body);
      onSaved(out.project, p ? 'Project saved' : `${out.project.name} created`, assign);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  const setLead = (i: number, v: Partial<Lead>) =>
    setF({ ...f, leads: f.leads.map((l, j) => (j === i ? { ...l, ...v } : l)) });
  const setCo = (i: number, v: Partial<Owner>) =>
    setF({ ...f, coProducers: f.coProducers.map((l, j) => (j === i ? { ...l, ...v } : l)) });
  const c = CL(f.clientId);

  return (
    <>
      <Drawer
        wide
        title={p ? 'Edit project' : 'New project'}
        onClose={onClose}
        footer={
          <>
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
            {!p && (
              <button
                className="btn"
                disabled={busy || !f.name.trim() || !f.clientId}
                onClick={() => save(true)}
              >
                Save &amp; assign resources
              </button>
            )}
            <button
              className="btn pri"
              disabled={busy || !f.name.trim() || !f.clientId}
              onClick={() => save()}
            >
              {p ? 'Save' : 'Create project'}
            </button>
          </>
        }
      >
        <div style={{ display: 'grid', gap: 16 }}>
          <div className="grid-f">
            <label className="f">
              Project name *
              <input className="inp" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </label>
            <label className="f">
              Client *
              <select
                className="inp"
                value={f.clientId}
                onChange={(e) => setF({ ...f, clientId: e.target.value })}
              >
                {opt('', 'Choose a client…')}
                {clients.map((x) => opt(x.id, x.name + (x.archived ? ' (archived)' : '')))}
              </select>
              <span className="hint">
                <button type="button" className="btn sm ghost" onClick={() => setNewClient(true)}>
                  + New client
                </button>
              </span>
            </label>
          </div>
          <div>
            <div className="small" style={{ fontWeight: 600, color: 'var(--ink-2)', marginBottom: 6 }}>
              Producer
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="inp"
                aria-label="Producer"
                value={f.producer}
                onChange={(e) => setF({ ...f, producer: e.target.value })}
              />
              {userSel(
                f.producerUserId,
                (id, n) => setF({ ...f, producerUserId: id, producer: f.producer || n || '' }),
                'Producer login',
              )}
            </div>
          </div>
          <div>
            <div className="small" style={{ fontWeight: 600, color: 'var(--ink-2)', marginBottom: 6 }}>
              Co-producers{' '}
              <span className="muted" style={{ fontWeight: 400 }}>
                optional
              </span>
            </div>
            {f.coProducers.map((o, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
                <input
                  className="inp"
                  aria-label={`Co-producer ${i + 1}`}
                  value={o.name}
                  onChange={(e) => setCo(i, { name: e.target.value })}
                />
                {userSel(
                  o.userId,
                  (id, n) => setCo(i, { userId: id, name: o.name || n || '' }),
                  `Co-producer ${i + 1} login`,
                )}
                <button
                  className="ibtn"
                  aria-label="Remove co-producer"
                  onClick={() => setF({ ...f, coProducers: f.coProducers.filter((_, j) => j !== i) })}
                >
                  <Icon name="x" />
                </button>
              </div>
            ))}
            <button
              className="btn sm"
              onClick={() => setF({ ...f, coProducers: [...f.coProducers, { name: '', userId: null }] })}
            >
              <Icon name="plus" /> Add co-producer
            </button>
          </div>
          <div>
            <div className="small" style={{ fontWeight: 600, color: 'var(--ink-2)', marginBottom: 6 }}>
              Lead(s)
            </div>
            {f.leads.map((l, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
                <input
                  className="inp"
                  aria-label={`Lead ${i + 1}`}
                  placeholder="Lead name"
                  value={l.name}
                  onChange={(e) => setLead(i, { name: e.target.value })}
                />
                <select
                  className="inp"
                  style={{ maxWidth: 150 }}
                  aria-label={`Lead ${i + 1} discipline`}
                  value={l.discipline}
                  onChange={(e) => setLead(i, { discipline: e.target.value as Lead['discipline'] })}
                >
                  {opt('Static Art')}
                  {opt('Animation')}
                  {opt('', 'Other')}
                </select>
                {userSel(
                  l.userId,
                  (id, n) => setLead(i, { userId: id, name: l.name || n || '' }),
                  `Lead ${i + 1} login`,
                )}
                {f.leads.length > 1 && (
                  <button
                    className="ibtn"
                    aria-label="Remove lead"
                    onClick={() => setF({ ...f, leads: f.leads.filter((_, j) => j !== i) })}
                  >
                    <Icon name="x" />
                  </button>
                )}
              </div>
            ))}
            <button
              className="btn sm"
              onClick={() =>
                setF({ ...f, leads: [...f.leads, { name: '', userId: null, discipline: 'Static Art' }] })
              }
            >
              <Icon name="plus" /> Add lead
            </button>
            {users.length > 0 && (
              <div className="tiny muted" style={{ marginTop: 6 }}>
                Linking a Pulse login gives that person this project in their booking scope.
              </div>
            )}
          </div>
          <div className="grid-f">
            <label className="f">
              Start date
              <input
                type="date"
                className="inp"
                value={f.start}
                onChange={(e) => setF({ ...f, start: e.target.value })}
              />
            </label>
            <label className="f">
              End date
              <input
                type="date"
                className="inp"
                value={f.end}
                onChange={(e) => setF({ ...f, end: e.target.value })}
              />
            </label>
            <label className="f">
              Status
              <select
                className="inp"
                value={f.status}
                onChange={(e) => setF({ ...f, status: e.target.value })}
              >
                {s.statuses.map((x) => opt(x))}
              </select>
            </label>
            <label className="f">
              Priority
              <select
                className="inp"
                value={f.priority}
                onChange={(e) => setF({ ...f, priority: e.target.value as ProjectView['priority'] })}
              >
                {s.priorities.map((x) => opt(x))}
              </select>
            </label>
            <label className="f">
              Headcount <span className="hint">optional</span>
              <input
                type="number"
                min={0}
                className="inp"
                value={f.headcount ?? ''}
                onChange={(e) =>
                  setF({ ...f, headcount: e.target.value === '' ? null : Number(e.target.value) })
                }
              />
            </label>
          </div>
          <label className="f">
            Notes <span className="hint">optional</span>
            <textarea
              className="inp"
              value={f.notes}
              onChange={(e) => setF({ ...f, notes: e.target.value })}
            />
          </label>
          {c && (
            <div className="small muted" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="sw" style={{ background: c.color }} />
              Uses the {c.name} colour.
            </div>
          )}
          <FormError error={err} onReload={() => void reload().then(onClose)} />
        </div>
      </Drawer>
      {newClient && (
        <ClientModal
          onClose={() => setNewClient(false)}
          onSaved={async (nc) => {
            await reload();
            setF((x) => ({ ...x, clientId: nc.id }));
            setNewClient(false);
          }}
        />
      )}
    </>
  );
}
