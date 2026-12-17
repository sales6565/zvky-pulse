/**
 * Tutorials (nav item 8; doc 02 "short how-to topics"). Written for this production build (sign-in, permissions,
 * import preview, executive access) rather than copied from the prototype. Topics are grouped by role; the
 * reader's own role is shown first and every group stays readable by everyone (help text reveals no data).
 * No external tutorial service; examples use made-up names only.
 */
import { useState, type ReactNode } from 'react';
import type { Role } from '@pulse/shared';
import { useAuth } from '../../auth/AuthContext';
import { Legend } from '../../components/Legend';

type Group = 'everyone' | 'management' | 'producer' | 'lead' | 'mis' | 'admin';
const GROUPS: { key: Group; label: string }[] = [
  { key: 'everyone', label: 'Everyone' },
  { key: 'management', label: 'Management' },
  { key: 'producer', label: 'Producers' },
  { key: 'lead', label: 'Leads' },
  { key: 'mis', label: 'MIS' },
  { key: 'admin', label: 'Administrators' },
];
const ROLE_GROUP: Record<Role, Group> = {
  admin: 'admin',
  manager: 'management',
  producer: 'producer',
  lead: 'lead',
  mis: 'mis',
  viewer: 'everyone',
};

const T: { g: Group; t: string; b: ReactNode }[] = [
  {
    g: 'everyone',
    t: 'What the colours mean',
    b: (
      <>
        <div style={{ marginBottom: 10 }}>
          <Legend />
        </div>
        <p>
          In booking views each <b>client has its own colour</b>, shared by all its projects. Across Pulse,
          <b> green = booked</b>, <b>red = idle</b>, <b>orange = training</b> and <b>grey = leave</b>. Red and
          orange are reserved, so no client can use them. Holidays and weekends are never idle.
        </p>
      </>
    ),
  },
  {
    g: 'everyone',
    t: 'Words used in Pulse',
    b: (
      <dl className="gl">
        <dt>Booked</dt>
        <dd>Allocated to client work or internal work on a working day.</dd>
        <dt>Idle</dt>
        <dd>
          A working day marked Idle with no project allocation. Weekends, holidays, leave and training are
          never idle.
        </dd>
        <dt>Not booked</dt>
        <dd>Nothing planned yet. Available, but not counted as idle.</dd>
        <dt>Load %</dt>
        <dd>
          Booked plus internal days ÷ scheduled working days in the period. Averages are the mean of each
          person’s %.
        </dd>
        <dt>Assign to project</dt>
        <dd>An older client-level booking that still needs a project. Pulse never guesses the project.</dd>
      </dl>
    ),
  },
  {
    g: 'everyone',
    t: 'Keyboard shortcuts',
    b: (
      <ul>
        <li>
          <kbd>/</kbd> search for a person, employee ID, skill, client or project.
        </li>
        <li>
          <kbd>[</kbd> and <kbd>]</kbd> move the working date one day back or forward; <kbd>t</kbd> jumps to
          today.
        </li>
        <li>
          <kbd>Esc</kbd> closes a drawer, dialog, menu or the search list. In search, <kbd>↑</kbd>{' '}
          <kbd>↓</kbd> pick a result and <kbd>Enter</kbd> opens it.
        </li>
        <li>
          The speaker setting (Settings → Your preferences) turns soft sounds on or off; they are off by
          default.
        </li>
      </ul>
    ),
  },
  {
    g: 'everyone',
    t: 'Idle analysis (read-only for everyone)',
    b: (
      <ol>
        <li>
          Open <b>Reports</b> → <b>Idle analysis</b> and choose a period.
        </li>
        <li>
          You see who is idle now, idle person-days, idle by department and date, and who becomes free soon.
        </li>
        <li>The Allocate shortcut only appears where your own booking permissions allow it.</li>
      </ol>
    ),
  },
  {
    g: 'management',
    t: 'Reading the dashboard',
    b: (
      <ol>
        <li>
          The cards count <b>people</b> on the working date: booked (client + internal), idle, training,
          leave. Click a card to see exactly those people.
        </li>
        <li>
          <b>Studio over time</b> shows the same counts per day or week. Pick a chart style under the chart;
          your choice is saved for you only.
        </li>
        <li>Department and date filters change every figure on the page together.</li>
      </ol>
    ),
  },
  {
    g: 'management',
    t: 'Utilisation and capacity',
    b: (
      <ol>
        <li>
          <b>Load</b> → <b>Artists</b> / <b>Animators</b> shows each person’s load % for the chosen period;
          the header shows the average of those percentages.
        </li>
        <li>
          Headcount (people) and working days (person-days) are different measures: a person on leave for two
          days still counts as one person.
        </li>
        <li>Producers and Leads tabs show how many active projects and clients each is running.</li>
      </ol>
    ),
  },
  {
    g: 'management',
    t: 'Executive report and comparing periods',
    b: (
      <ol>
        <li>
          <b>Reports</b> → <b>Executive report</b>. Only people on its access list can open it, whatever their
          role.
        </li>
        <li>
          Choose 4, 6 or 8 weeks (6 by default). <b>Capacity changes</b> compares the period with the one
          before it; figures before the loaded history are marked partial.
        </li>
        <li>
          <b>Export PDF</b> opens your browser’s print dialog (choose “Save as PDF”); <b>Excel</b> downloads
          the same figures. Both are recorded in the activity log.
        </li>
      </ol>
    ),
  },
  {
    g: 'producer',
    t: 'Create a client and a project',
    b: (
      <ol>
        <li>
          <b>Projects</b> → <b>New client</b>: type the name and pick a colour that is not close to another
          client or to idle red / training orange.
        </li>
        <li>
          <b>New project</b>: name, client, producer, leads, dates and priority. You can edit projects
          assigned to you.
        </li>
        <li>
          Projects are never deleted: close them when done (and archive later). Reopening needs permission.
        </li>
      </ol>
    ),
  },
  {
    g: 'producer',
    t: 'Find available people and allocate them',
    b: (
      <ol>
        <li>
          Use <b>Bookings</b> (6 Weeks view or Date range) or <b>Reports → Idle analysis</b> to see who is
          free.
        </li>
        <li>
          Click <b>Allocate</b>, choose one of your open projects, tick the people, set dates and allocation
          %, and click <b>Check &amp; allocate</b>.
        </li>
        <li>New client work always needs a project. Closed or archived projects cannot take new work.</li>
      </ol>
    ),
  },
  {
    g: 'producer',
    t: 'Edit, cancel or reassign an allocation',
    b: (
      <ol>
        <li>Click a block in any booking view (or the person’s page) and choose Edit.</li>
        <li>
          Change the dates, project or person, or cancel it. You can change bookings on your own projects.
        </li>
        <li>
          Past days are protected: changing them needs the “edit past bookings” permission and a reason.
        </li>
      </ol>
    ),
  },
  {
    g: 'producer',
    t: 'Resolving booking conflicts',
    b: (
      <ol>
        <li>If someone is already booked, Pulse shows the conflict and saves nothing until you decide.</li>
        <li>
          You may <b>replace</b> only bookings you are allowed to change. <b>Keep both</b> (override) needs
          the separate override permission, a confirmation and a reason of at least 10 characters.
        </li>
        <li>If someone else saved first, Pulse asks you to reload; nothing is overwritten silently.</li>
      </ol>
    ),
  },
  {
    g: 'producer',
    t: 'Training and internal work',
    b: (
      <ol>
        <li>
          You can set training, internal work or idle for people in the teams assigned to you (ask an
          administrator if none are).
        </li>
        <li>
          Pulse lists any client work that would change and asks you to confirm; it never removes it silently.
        </li>
      </ol>
    ),
  },
  {
    g: 'lead',
    t: 'Reviewing team availability and workload',
    b: (
      <ol>
        <li>
          <b>Bookings</b> with the department filter shows your team day by day. <b>Load</b> shows each
          person’s load % for the period.
        </li>
        <li>Each person’s page has their timeline: past, current and future bookings, leave and training.</li>
      </ol>
    ),
  },
  {
    g: 'lead',
    t: 'Managing allocations on your projects',
    b: (
      <ol>
        <li>You can allocate and change bookings on projects assigned to you, for people in your teams.</li>
        <li>Conflicts and past days follow the same rules as for producers.</li>
      </ol>
    ),
  },
  {
    g: 'lead',
    t: 'Leave and training',
    b: (
      <ol>
        <li>
          <b>Leave</b> → click an empty day on someone’s row, or <b>Add leave</b>. Choose dates, type and
          half-day if needed.
        </li>
        <li>
          Leave sits on top of bookings and never deletes them; the booking returns when the leave is removed.
        </li>
        <li>Training for your team is set from the booking grid’s day menu (Set day status).</li>
      </ol>
    ),
  },
  {
    g: 'mis',
    t: 'Import the weekly MIS files',
    b: (
      <ol>
        <li>
          Open <b>MIS import</b> (Bookings → Import, or the import link) and choose the Studio Planner and the
          Running Project List.
        </li>
        <li>
          Pulse checks the files and shows a <b>preview</b>. Nothing is saved yet.
        </li>
        <li>
          Review new and leaving people, changed bookings, projects missing from the list and possible
          holidays.
        </li>
        <li>
          Decide each conflict (keep the Pulse value or take the MIS value), then <b>Apply</b>. If someone
          changed the data after your preview, Pulse asks for a fresh preview.
        </li>
      </ol>
    ),
  },
  {
    g: 'mis',
    t: 'Projects missing from the list, and possible holidays',
    b: (
      <ol>
        <li>
          Projects missing from the Running Project List are listed but stay open unless you tick them and
          confirm.
        </li>
        <li>
          A weekday with no work or everyone idle may be a holiday or simply unplanned. Pulse only adds it as
          a holiday if you confirm it.
        </li>
      </ol>
    ),
  },
  {
    g: 'mis',
    t: 'Mapping older bookings to projects',
    b: (
      <ol>
        <li>
          Client-level bookings show <b>Assign to project</b>; carried-forward mappings show{' '}
          <b>Confirm project</b>.
        </li>
        <li>
          Open the booking, choose the project (suggestions are only suggestions) and save. Each mapping is
          audited.
        </li>
      </ol>
    ),
  },
  {
    g: 'mis',
    t: 'Leave tracker, export, history and What changed',
    b: (
      <ol>
        <li>
          <b>Import leave tracker</b> previews leave by person; it never removes bookings.
        </li>
        <li>
          <b>Export for MIS</b> writes the Studio Planner and Running Project List in the MIS layout.
        </li>
        <li>
          <b>History</b> lists every import; click a row for its details (files are not kept, only their size
          and checksum). <b>What changed</b> compares two snapshots.
        </li>
      </ol>
    ),
  },
  {
    g: 'admin',
    t: 'Invite users and assign roles',
    b: (
      <ol>
        <li>
          Profile menu → <b>Users &amp; access</b> → <b>Add user</b>: their work e-mail, name and role. Pulse
          sends no e-mail; tell them to sign in with Google.
        </li>
        <li>Roles give default permissions; add or remove individual permissions on the user’s page.</li>
        <li>Deactivating a user or revoking sessions takes effect on their next request.</li>
      </ol>
    ),
  },
  {
    g: 'admin',
    t: 'Permissions, project scopes and teams',
    b: (
      <ol>
        <li>
          Producers and leads change bookings only on the projects and teams assigned on their user page.
        </li>
        <li>Conflict override is off by default; grant it to individuals only when needed.</li>
        <li>
          Executive report access is separate: manage it from the report’s <b>Manage access</b>.
        </li>
      </ol>
    ),
  },
  {
    g: 'admin',
    t: 'Master data, settings and the activity log',
    b: (
      <ol>
        <li>
          <b>Skills &amp; levels</b> holds departments, skills, levels, software and leave types. Items in use
          can’t be removed.
        </li>
        <li>
          <b>Settings</b> (profile menu) holds the studio time zone, the past-day protection and history
          windows. Every change is audited.
        </li>
        <li>
          <b>Activity log</b> shows every change with before and after values. It is read-only for everyone.
        </li>
      </ol>
    ),
  },
];

export function TutorialsPage() {
  const { me } = useAuth();
  const mine = me ? ROLE_GROUP[me.user.role] : 'everyone';
  const [g, setG] = useState<Group | 'all'>(mine === 'everyone' ? 'all' : mine);
  const shown = T.filter((x) => g === 'all' || x.g === g || x.g === 'everyone');
  return (
    <div data-testid="tutorials-page">
      <div className="page-h">
        <div>
          <div className="eyebrow">Help</div>
          <h1>Tutorials</h1>
          <div className="sub">How to use Pulse day to day. Click a topic to open it.</div>
        </div>
      </div>
      <div className="seg" role="tablist" aria-label="Topics for" style={{ marginBottom: 14 }}>
        {[{ key: 'all' as const, label: 'All topics' }, ...GROUPS.filter((x) => x.key !== 'everyone')].map(
          (x) => (
            <button
              key={x.key}
              role="tab"
              aria-selected={g === x.key}
              className={g === x.key ? 'on' : ''}
              onClick={() => setG(x.key)}
              data-testid={`tut-group-${x.key}`}
            >
              {x.label}
              {x.key === mine ? ' (you)' : ''}
            </button>
          ),
        )}
      </div>
      <div className="tut">
        {shown.map((x, i) => (
          <details className="x" key={x.t} open={i < 2} data-testid="tut-topic">
            <summary>
              {x.t}
              {x.g !== 'everyone' && g === 'all' ? (
                <span className="tag tiny">{GROUPS.find((y) => y.key === x.g)!.label}</span>
              ) : null}
            </summary>
            <div className="xb tut-b">{x.b}</div>
          </details>
        ))}
      </div>
    </div>
  );
}
