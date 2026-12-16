/** Skills & levels (prototype VIEWS.lists): the lists that feed the resource form. Lists.edit only. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { LIST_LABEL, type ListKey } from '@pulse/shared';
import { api } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { ErrorBlock, FormError, LoadingBlock, useToast } from '../../components/planning';
import { Icon } from '../../icons';
import { useStudio, type ResourceView } from '../../data/studio';

const HINT: Record<ListKey, string> = {
  software: 'Tools people can use, e.g. Photoshop, Spine, Blender.',
  levels: 'Seniority or employment type. Use ‹ › to change the order.',
  departments: 'e.g. 2D, 3D, Animation, Development, QA. Every department is also a team.',
  disciplines: 'Primary and secondary skills offered in the resource form.',
  proficiencyLevels: 'How well someone knows a skill or tool, lowest first.',
};
const ORDERED: ListKey[] = ['levels', 'proficiencyLevels'];

function usedBy(k: ListKey, v: string, rs: ResourceView[]) {
  return rs.filter((r) =>
    k === 'software'
      ? r.software.includes(v)
      : k === 'levels'
        ? r.level === v
        : k === 'departments'
          ? r.dept === v
          : k === 'disciplines'
            ? r.primary === v || r.secondary.includes(v)
            : Object.values(r.proficiency).includes(v),
  ).length;
}

export function ListsPage() {
  const { data, error, reload } = useStudio();
  const { can } = useAuth();
  const { toast, node } = useToast();
  const [add, setAdd] = useState<Record<string, string>>({});
  const [renaming, setRenaming] = useState<{ k: ListKey; v: string; to: string } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  if (error && !data) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data) return <LoadingBlock />;
  const edit = can('lists.edit');
  const values = (k: ListKey) =>
    ((data.settings as Record<string, unknown>)[k] as string[] | undefined) ?? [];

  const change = async (k: ListKey, body: object, msg: string) => {
    setBusy(true);
    setErr(null);
    try {
      await api('PUT', `/api/lists/${k}`, { version: data.settingsVersions[k] ?? 0, ...body });
      await reload();
      toast(msg);
      return true;
    } catch (e) {
      setErr(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const keys: ListKey[] = ['software', 'levels', 'departments', 'disciplines', 'proficiencyLevels'];
  return (
    <>
      <div className="page-h">
        <div>
          <div className="sub" style={{ margin: '0 0 4px' }}>
            <Link to="/resources">← Resources</Link>
          </div>
          <h1>Skills &amp; levels</h1>
          <div className="sub">
            These lists feed the Add resource form. Changes apply everywhere straight away. The number shows
            how many people use each entry.
            {!edit && ' You can view these lists; changing them needs the “Edit lists” permission.'}
          </div>
        </div>
      </div>
      <FormError error={err} onReload={() => void reload().then(() => setErr(null))} />
      {keys.map((k) => {
        const list = values(k);
        return (
          <div className="sec" key={k} data-testid={`list-${k}`}>
            <div className="sec-h">
              <h2>{LIST_LABEL[k]}</h2>
              <span className="count-pill">{list.length}</span>
            </div>
            <div className="small muted" style={{ marginBottom: 10 }}>
              {HINT[k]}
            </div>
            <div className="chipset" style={{ marginBottom: 10 }}>
              {list.map((v, i) => {
                const n = usedBy(k, v, data.resources);
                if (renaming && renaming.k === k && renaming.v === v)
                  return (
                    <span key={v} className="chip" style={{ cursor: 'default' }}>
                      <input
                        className="inp"
                        style={{ height: 26, width: 160 }}
                        value={renaming.to}
                        aria-label={`New name for ${v}`}
                        autoFocus
                        onChange={(e) => setRenaming({ ...renaming, to: e.target.value })}
                      />
                      <button
                        className="btn sm"
                        disabled={busy || !renaming.to.trim() || renaming.to.trim() === v}
                        onClick={async () => {
                          if (await change(k, { op: 'rename', value: v, to: renaming.to }, `Renamed ${v}`))
                            setRenaming(null);
                        }}
                      >
                        Save
                      </button>
                      <button className="btn sm ghost" onClick={() => setRenaming(null)}>
                        Cancel
                      </button>
                    </span>
                  );
                return (
                  <span key={v} className="chip" style={{ cursor: 'default' }}>
                    {edit && ORDERED.includes(k) && (
                      <button
                        className="ibtn"
                        style={{ minWidth: 18, height: 18 }}
                        aria-label={`Move ${v} earlier`}
                        disabled={!i || busy}
                        onClick={() => void change(k, { op: 'move', value: v, dir: 'up' }, `Moved ${v}`)}
                      >
                        ‹
                      </button>
                    )}
                    {v} <span className="muted tiny">{n}</span>
                    {edit && ORDERED.includes(k) && (
                      <button
                        className="ibtn"
                        style={{ minWidth: 18, height: 18 }}
                        aria-label={`Move ${v} later`}
                        disabled={i === list.length - 1 || busy}
                        onClick={() => void change(k, { op: 'move', value: v, dir: 'down' }, `Moved ${v}`)}
                      >
                        ›
                      </button>
                    )}
                    {edit && (
                      <button
                        className="ibtn"
                        style={{ minWidth: 18, height: 18 }}
                        aria-label={`Rename ${v}`}
                        onClick={() => setRenaming({ k, v, to: v })}
                      >
                        <Icon name="edit" size={12} />
                      </button>
                    )}
                    {edit && !n && (
                      <button
                        className="ibtn x"
                        style={{ minWidth: 18, height: 18 }}
                        aria-label={`Remove ${v}`}
                        disabled={busy}
                        onClick={() => void change(k, { op: 'remove', value: v }, `Removed ${v}`)}
                      >
                        <Icon name="x" size={12} />
                      </button>
                    )}
                  </span>
                );
              })}
              {!list.length && <span className="muted small">Empty.</span>}
            </div>
            {edit && (
              <div style={{ display: 'flex', gap: 8, maxWidth: 420 }}>
                <input
                  className="inp"
                  aria-label={`Add to ${LIST_LABEL[k]}`}
                  placeholder={`Add ${LIST_LABEL[k].toLowerCase().replace(/s$/, '')}`}
                  value={add[k] ?? ''}
                  onChange={(e) => setAdd({ ...add, [k]: e.target.value })}
                />
                <button
                  className="btn"
                  disabled={busy || !(add[k] ?? '').trim()}
                  onClick={async () => {
                    if (await change(k, { op: 'add', value: add[k] }, `Added ${add[k]!.trim()}`))
                      setAdd({ ...add, [k]: '' });
                  }}
                >
                  <Icon name="plus" /> Add
                </button>
              </div>
            )}
          </div>
        );
      })}
      {node}
    </>
  );
}
