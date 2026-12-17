/**
 * Import the leave tracker (prototype importLeaveFile; handoff doc 08 issue 10; DECISIONS P-38, P-42).
 * Choose the file → the server shows what it would add → Apply. Leave sits on top of bookings and never removes
 * them. No leave balances or approval workflow (owner Phase 5 §11).
 */
import { useState } from 'react';
import { fmt } from '@pulse/core';
import { useAuth } from '../../auth/AuthContext';
import { FormError, Modal, plural, useToast } from '../../components/planning';
import { useStudio } from '../../data/studio';
import { ApiError } from '../../lib/api';
import { fileToUpload, misApi, type LeavePreview } from './misApi';

const r2 = (s: string, e: string) => (s === e ? fmt(s, { y: 1 }) : `${fmt(s)} – ${fmt(e, { y: 1 })}`);

export function LeaveImportModal({ onClose }: { onClose: () => void }) {
  const { reload } = useStudio();
  const [pv, setPv] = useState<LeavePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [reason, setReason] = useState('');
  const [done, setDone] = useState<number | null>(null);
  const { toast, node } = useToast();
  const pick = async (f: File) => {
    setBusy(true);
    setErr(null);
    setPv(null);
    try {
      setPv(await misApi.leavePreview(await fileToUpload(f)));
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  const past = pv ? pv.past.leaves + pv.past.holidays : 0;
  const apply = async () => {
    if (!pv) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await misApi.leaveApply(pv.id, reason.trim() || undefined);
      setDone(r.counts.add ?? pv.counts.add ?? 0);
      toast('Leave tracker imported');
      reload();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  const stale = err instanceof ApiError && err.code === 'PREVIEW_STALE';
  const nothing = pv && !pv.counts.add && !pv.counts.holidays;
  return (
    <Modal
      title="Import the leave tracker"
      sub="Reads the LEAVE sheet (employee name, start and end date, leave type) and the holiday list. Leave is added on top of bookings; nothing is removed."
      onClose={onClose}
      footer={
        done != null ? (
          <button className="btn pri" onClick={onClose}>
            Close
          </button>
        ) : (
          <>
            <button className="btn ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              className="btn pri"
              disabled={!pv || busy || !!nothing || (past > 0 && reason.trim().length < 10)}
              onClick={apply}
              data-testid="leave-imp-apply"
            >
              {busy && pv ? 'Applying…' : 'Apply'}
            </button>
          </>
        )
      }
    >
      {node}
      {done != null ? (
        <div className="note" data-testid="leave-imp-done">
          {plural(done, 'leave entry', 'leave entries')} imported.
        </div>
      ) : (
        <>
          <label className="f">
            Leave tracker (.xlsx)
            <input
              type="file"
              accept=".xlsx"
              className="inp"
              disabled={busy}
              data-testid="leave-imp-file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void pick(f);
              }}
            />
          </label>
          {busy && !pv && <div className="small muted">Reading the file…</div>}
          {pv && (
            <div data-testid="leave-imp-preview" style={{ display: 'grid', gap: 8 }}>
              <div className="pv-grid">
                {(
                  [
                    ['add', 'To add'],
                    ['duplicates', 'Already in Pulse'],
                    ['unmatched', 'Names not found'],
                    ['outOfScope', 'Outside your teams'],
                    ['outsideEmployment', 'Outside employment dates'],
                    ['holidays', 'Holidays to add'],
                  ] as const
                ).map(([k, l]) => (
                  <div key={k}>
                    <div className="n">{pv.counts[k] ?? 0}</div>
                    <div className="l">{l}</div>
                  </div>
                ))}
              </div>
              {nothing && (
                <div className="note">Nothing new: every entry is already in Pulse or was skipped.</div>
              )}
              {pv.unmatched.length > 0 && (
                <div className="note warn">
                  <b>Not in Pulse’s resource list</b> (skipped — add them or fix the spelling, then import
                  again): {pv.unmatched.join(', ')}
                </div>
              )}
              {pv.unknownTypes.length > 0 && (
                <div className="note">
                  Leave types not in the Pulse list (imported as written): {pv.unknownTypes.join(', ')}
                </div>
              )}
              {pv.outOfScope.length > 0 && (
                <div className="note warn">
                  Skipped, outside the teams you may edit:{' '}
                  {pv.outOfScope.map((x) => `${x.name} (${r2(x.s, x.e)})`).join(', ')}
                </div>
              )}
              {pv.holidaysSkipped.length > 0 && (
                <div className="note">
                  Holidays not added:{' '}
                  {pv.holidaysSkipped.map((h) => `${fmt(h.d, { y: 1 })} (${h.why})`).join(', ')}
                </div>
              )}
              {pv.invalidRows.length > 0 && (
                <div className="note warn">Rows without a valid start date: {pv.invalidRows.join(', ')}</div>
              )}
              {past > 0 && (
                <label className="f">
                  This adds leave or holidays before today. Reason (at least 10 characters)
                  <input
                    className="inp"
                    value={reason}
                    maxLength={500}
                    onChange={(e) => setReason(e.target.value)}
                    data-testid="leave-imp-reason"
                  />
                </label>
              )}
            </div>
          )}
          {stale ? (
            <div className="conflict" role="alert">
              <h3>Someone changed these people’s bookings</h3>
              <div className="small">
                Nothing was saved. Choose the file again to see the latest comparison.
              </div>
            </div>
          ) : (
            <FormError error={err} />
          )}
        </>
      )}
    </Modal>
  );
}

export function LeaveImportButton() {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  if (!can('mis.import') || !can('leave.edit')) return null;
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)} data-testid="leave-import">
        Import leave tracker
      </button>
      {open && <LeaveImportModal onClose={() => setOpen(false)} />}
    </>
  );
}
