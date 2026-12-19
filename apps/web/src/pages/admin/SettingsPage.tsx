/**
 * Settings (Phase 6). Two clearly separate parts:
 *  - "Your preferences": personal only (theme, chart style, sound), saved on the server per user, never changing
 *    anything for anyone else or any calculation.
 *  - "Organisation": the few operational settings Super Administrators may change here (settings.manage; the API
 *    validates, version-checks and audits), the calculation rules shown read-only, and links to the screens that
 *    already manage each kind of master data (no duplicate settings screens).
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { GSTYLES } from '../../components/StudioGraph';
import { useToast } from '../../components/planning';
import { api, ApiError } from '../../lib/api';
import { currentTheme } from '../../lib/theme';
import { errorText, useFetch, when } from './common';

interface Editable {
  key: string;
  label: string;
  value: unknown;
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
}
interface OrgSettings {
  editable: Editable[];
  fixed: { key: string; value: unknown }[];
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HELP: Record<string, string> = {
  studioTimeZone:
    'Decides what “today” and “past” mean for bookings, leave and imports. Use an IANA name such as Asia/Kolkata.',
  bookingHistoryPolicy:
    'When on, changing a past day needs the “edit past bookings” permission and a reason of at least 10 characters.',
  stateHistoryDays:
    'How far back the planning screens load finished bookings (90–3650 days). Older bookings stay in the database and in exports.',
  misPreviewHours:
    'An MIS import preview that is not applied within this time expires and its data is removed (1–168).',
};
const FIXED_LABEL: Record<string, string> = {
  workDays: 'Working week',
  longIdleDays: 'Long idle warning after (working days)',
  endingSoonDays: '“Ending soon” warning within (days)',
};

export function SettingsPage() {
  const { me, can, toggleTheme, setPreferences } = useAuth();
  const { data, error, reload } = useFetch<OrgSettings>('/api/admin/settings');
  const { toast, node } = useToast();
  const manage = can('settings.manage');
  if (!me) return null;
  const p = me.preferences;
  // The theme on screen: the saved choice, or the device setting when none is saved.
  const shown = p.theme ?? currentTheme();
  return (
    <div data-testid="settings-page">
      <div className="page-h">
        <div>
          <div className="eyebrow">Settings</div>
          <h1>Settings</h1>
          <div className="sub">
            Your own preferences, and the studio-wide settings. Personal choices never change anyone else’s
            view or any figure.
          </div>
        </div>
      </div>

      <div className="sec" data-testid="settings-personal">
        <h2>Your preferences (only you)</h2>
        <div className="set-grid">
          <span>Theme</span>
          <span className="seg">
            {(['light', 'dark'] as const).map((t) => (
              <button
                key={t}
                className={shown === t ? 'on' : ''}
                aria-pressed={shown === t}
                onClick={() => void toggleTheme(t)}
                data-testid={`set-theme-${t}`}
              >
                {t === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </span>
          <span>Dashboard chart style</span>
          <select
            className="inp"
            style={{ width: 'auto' }}
            aria-label="Dashboard chart style"
            value={p.chartStyle ?? 'weekly'}
            onChange={(e) => setPreferences({ chartStyle: e.target.value as (typeof GSTYLES)[number][0] })}
            data-testid="set-chart"
          >
            {GSTYLES.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <span>Soft sounds</span>
          <label className="chk">
            <input
              type="checkbox"
              checked={p.sound}
              onChange={(e) => setPreferences({ sound: e.target.checked })}
              data-testid="set-sound"
            />{' '}
            Play a soft sound on save (off by default)
          </label>
          <span>Working date</span>
          <span className="muted">
            Set it with the date control in the header; press <b>t</b> for today. It is remembered for you
            only.
          </span>
        </div>
      </div>

      <div className="sec" data-testid="settings-org">
        <h2>Organisation</h2>
        <p className="muted small">
          {manage
            ? 'You can change these. Every change is checked, saved for everyone at once and written to the activity log.'
            : 'Only Super Administrators can change these. You can see the current values.'}
        </p>
        {error ? <div className="note bad">{error}</div> : null}
        {!data && !error ? <div className="muted">Loading…</div> : null}
        {data ? (
          <div className="set-org">
            {data.editable.map((s) => (
              <OrgRow
                key={`${s.key}:${s.version}`}
                s={s}
                manage={manage}
                onSaved={(m) => {
                  toast(m);
                  reload();
                }}
              />
            ))}
            <h3>Calculation rules (fixed)</h3>
            <p className="muted small">
              These follow the approved business rules and the validated engine. Changing them needs an owner
              decision, so they can’t be edited here.
            </p>
            <div className="set-grid">
              {data.fixed.map((f) => (
                <FixedRow key={f.key} k={f.key} v={f.value} />
              ))}
              <span>Status colours</span>
              <span className="muted">
                Booked green, idle red, training orange, leave grey. Red and orange are reserved; no client
                may use them.
              </span>
            </div>
          </div>
        ) : null}
      </div>

      <div className="sec" data-testid="settings-links">
        <h2>Managed on their own screens</h2>
        <div className="set-links">
          <SetLink
            to="/lists"
            t="Skills, levels, departments and lists"
            d="Departments (teams), skills, proficiency and resource levels, software, leave types."
            who="Edit master data"
          />
          <SetLink
            to="/leave?tab=holidays"
            t="Holidays and working calendar"
            d="Company holidays by year; weekends follow the working week above."
            who="Edit holidays"
          />
          <SetLink
            to="/projects?tab=clients"
            t="Clients and client colours"
            d="Client colours, archiving, projects per client."
            who="Manage clients"
          />
          {can('users.manage') ? (
            <SetLink
              to="/admin/users"
              t="Users, roles, permissions and teams"
              d="Invite users, roles, extra permissions, project and team scopes, conflict override, sessions."
              who="Super Administrators"
            />
          ) : null}
          <SetLink
            to="/reports?tab=exec"
            t="Executive report access"
            d="Who may open the executive report (Manage access on the report)."
            who="Super Administrators with report access"
          />
          {can('mis.import') || can('mis.export') ? (
            <SetLink
              to="/import"
              t="MIS import and export"
              d="Imports, history, What changed, the MIS export layout and colours."
              who="MIS and administrators"
            />
          ) : null}
          {can('audit.view') ? (
            <SetLink
              to="/admin/audit"
              t="Activity log"
              d="Every change, read-only."
              who="People with activity-log access"
            />
          ) : null}
        </div>
      </div>
      {node}
    </div>
  );
}

function SetLink({ to, t, d, who }: { to: string; t: string; d: string; who: string }) {
  return (
    <Link className="set-link" to={to}>
      <b>{t}</b>
      <span className="small muted">{d}</span>
      <span className="tiny muted">Who can change it: {who}</span>
    </Link>
  );
}

function FixedRow({ k, v }: { k: string; v: unknown }) {
  const text =
    k === 'workDays' && Array.isArray(v) ? v.map((d) => DAY[Number(d)] ?? d).join(', ') : String(v);
  return (
    <>
      <span>{FIXED_LABEL[k] ?? k}</span>
      <span data-testid={`set-fixed-${k}`}>{text}</span>
    </>
  );
}

const show = (s: Editable) =>
  s.key === 'bookingHistoryPolicy'
    ? (s.value as { lockPast?: boolean })?.lockPast === false
      ? 'Off: past days can be changed like future ones'
      : 'On: past days are protected'
    : String(s.value);

function OrgRow({ s, manage, onSaved }: { s: Editable; manage: boolean; onSaved: (m: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const isPolicy = s.key === 'bookingHistoryPolicy';
  const save = async (value: unknown) => {
    setBusy(true);
    setErr(null);
    try {
      await api('PUT', `/api/admin/settings/${s.key}`, { version: s.version, value });
      // Keep showing the saved value; the row is replaced when the new version arrives.
      onSaved(`${s.label} saved.`);
    } catch (e) {
      setErr(e instanceof ApiError && e.code === 'STALE' ? `${e.message}` : errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const numeric = s.key === 'stateHistoryDays' || s.key === 'misPreviewHours';
  return (
    <div className="set-row" data-testid={`set-org-${s.key}`} data-version={s.version}>
      <div>
        <b>{s.label}</b>
        <div className="small muted">{HELP[s.key]}</div>
        {s.updatedAt ? (
          <div className="tiny muted">
            Last changed {when(s.updatedAt)}
            {s.updatedBy ? ` by ${s.updatedBy}` : ''}
          </div>
        ) : null}
      </div>
      <div className="set-ctl">
        {!manage ? (
          <span data-testid={`set-val-${s.key}`}>{show(s)}</span>
        ) : isPolicy ? (
          <label className="chk">
            <input
              type="checkbox"
              disabled={busy}
              checked={(s.value as { lockPast?: boolean })?.lockPast !== false}
              onChange={(e) => void save({ lockPast: e.target.checked })}
              data-testid={`set-in-${s.key}`}
            />{' '}
            Protect past days
          </label>
        ) : (
          <>
            <input
              type={numeric ? 'number' : 'text'}
              value={draft ?? String(s.value)}
              onChange={(e) => setDraft(e.target.value)}
              data-testid={`set-in-${s.key}`}
              aria-label={s.label}
            />
            <button
              className="btn pri sm"
              disabled={busy || draft === null || draft === String(s.value)}
              onClick={() => void save(numeric ? Number(draft) : (draft ?? '').trim())}
              data-testid={`set-save-${s.key}`}
            >
              Save
            </button>
          </>
        )}
        {err ? (
          <div className="note bad small" data-testid={`set-err-${s.key}`}>
            {err}
          </div>
        ) : null}
      </div>
    </div>
  );
}
