/**
 * Export for MIS (prototype openMisExport / misDownload; handoff doc 06): the two files the MIS team sends every
 * week, built on the server from Pulse data. Start week from two weeks back to eight ahead; 4, 6 or 8 weeks.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays, dow, fmt, iso2n } from '@pulse/core';
import { useAuth } from '../../auth/AuthContext';
import { FormError, Modal, opt, useToast } from '../../components/planning';
import { useStudio } from '../../data/studio';
import { Icon } from '../../icons';
import { downloadMis } from './misApi';

const monday = (iso: string) => addDays(iso, -((dow(iso2n(iso)) + 6) % 7));

export function MisExportModal({ onClose }: { onClose: () => void }) {
  const { data } = useStudio();
  const base = monday(data?.today ?? new Date().toISOString().slice(0, 10));
  const weeks = useMemo(() => {
    const out: { v: string; l: string }[] = [];
    for (let k = -2; k <= 8; k++) {
      const m = addDays(base, k * 7);
      out.push({ v: m, l: `${k === 0 ? 'This week · ' : ''}Mon ${fmt(m, { y: 1 })}` });
    }
    return out;
  }, [base]);
  const [start, setStart] = useState(base);
  const [n, setN] = useState('6');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const { toast, node } = useToast();
  const go = async (which: 'planner' | 'running') => {
    setBusy(which);
    setErr(null);
    try {
      const name = await downloadMis(which, start, +n);
      toast(`${name} exported`);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal
      title="Export for MIS"
      sub="Downloads the same two files the MIS team sends every week, filled from Pulse. Weekends and holidays are marked Idle, as in their sheet."
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn"
            disabled={!!busy}
            onClick={() => go('running')}
            data-testid="mis-dl-running"
          >
            <Icon name="dl" /> {busy === 'running' ? 'Preparing…' : 'Running Project List'}
          </button>
          <button
            className="btn pri"
            disabled={!!busy}
            onClick={() => go('planner')}
            data-testid="mis-dl-planner"
          >
            <Icon name="dl" /> {busy === 'planner' ? 'Preparing…' : 'Studio Planner'}
          </button>
        </>
      }
    >
      {node}
      <div className="grid-f" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <label className="f">
          Start week
          <select
            className="inp"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            data-testid="mis-start"
          >
            {weeks.map((w) => opt(w.v, w.l))}
          </select>
        </label>
        <label className="f">
          Number of weeks
          <select className="inp" value={n} onChange={(e) => setN(e.target.value)} data-testid="mis-weeks">
            {['4', '6', '8'].map((w) => opt(w, `${w} weeks`))}
          </select>
        </label>
      </div>
      <div className="note">
        <b>Studio Planner</b>: Summary, Studio Planner, List and Info sheets, one column per day, client
        colours kept. No contact details are written.
        <br />
        <b>Running Project List</b>: Producers and Lead sheets for all active projects.
      </div>
      <FormError error={err} />
    </Modal>
  );
}

/** The header button; shown only to people allowed to export (the server checks again). */
export function MisExportButton() {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  if (!can('mis.export')) return null;
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)} data-testid="mis-export">
        <Icon name="dl" /> Export for MIS
      </button>
      {open && <MisExportModal onClose={() => setOpen(false)} />}
    </>
  );
}

/** MIS actions for page headers: import centre, What changed and the export, each only when allowed. */
export function MisActions() {
  const { can } = useAuth();
  return (
    <>
      {(can('mis.import') || can('mis.reconcile')) && (
        <Link className="btn" to="/import" data-testid="go-import">
          Import MIS files
        </Link>
      )}
      {(can('reports.view') || can('mis.reconcile') || can('mis.import')) && (
        <Link className="btn" to="/changes" data-testid="go-changes">
          What changed
        </Link>
      )}
      <MisExportButton />
    </>
  );
}
