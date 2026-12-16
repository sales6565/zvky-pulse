import { Legend } from '../components/Legend';
import { useWorkingDate } from '../components/WorkingDate';
import { fmt } from '@pulse/core';

export interface PlaceholderInfo {
  title: string;
  phase: string;
  summary: string;
  legend?: boolean;
}

/** Foundation placeholder: the page frame of the prototype, with the phase in which the real view arrives. */
export function Placeholder({ title, phase, summary, legend }: PlaceholderInfo) {
  const { date } = useWorkingDate();
  return (
    <div className="fade-in">
      <div className="page-h">
        <div>
          <div className="eyebrow">{fmt(date, { wd: 1, y: 1 })}</div>
          <h1>{title}</h1>
          <div className="sub">{summary}</div>
        </div>
      </div>
      <div className="sec">
        <div className="empty">
          <b>{title} is not built yet</b>
          <div className="muted small">Arrives in {phase}. This is the Phase 1 application shell.</div>
        </div>
        {legend ? <Legend /> : null}
      </div>
    </div>
  );
}

export const PAGES: Record<string, PlaceholderInfo> = {
  dashboard: {
    title: 'Dashboard',
    phase: 'Phase 4',
    summary: 'Studio status, load and warnings for the working date.',
    legend: true,
  },
  bookings: {
    title: 'Bookings',
    phase: 'Phase 4',
    summary: 'Day, week and month booking grids.',
    legend: true,
  },
  resources: { title: 'Resources', phase: 'Phase 3', summary: 'People, skills, levels and availability.' },
  load: { title: 'Load', phase: 'Phase 4', summary: 'Studio load and capacity over time.' },
  projects: { title: 'Projects', phase: 'Phase 3', summary: 'Clients, projects, producers and leads.' },
  leave: { title: 'Leave', phase: 'Phase 4', summary: 'Leave calendar and holidays.' },
  reports: { title: 'Reports', phase: 'Phase 6', summary: 'Management reports and MIS export.' },
  tutorials: { title: 'Tutorials', phase: 'Phase 6', summary: 'How to use Pulse.' },
};
