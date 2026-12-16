import { Link } from 'react-router-dom';
import icon from '../assets/pulse-icon-96.png';
import { Icon } from '../icons';
import { dayLabel, shiftDay, todayIso, weekdayLabel } from '../lib/date';
import { toggleTheme } from '../lib/theme';
import { useWorkingDate } from './WorkingDate';

export function Header({ onToggleNav }: { onToggleNav: () => void }) {
  const { date, setDate } = useWorkingDate();
  return (
    <header className="hdr">
      <button className="ibtn menu-btn" onClick={onToggleNav} aria-label="Open navigation">
        <Icon name="menu" />
      </button>
      <Link className="brand" to="/dashboard" aria-label="ZVKY Pulse home">
        <img className="picon" src={icon} alt="" />
        <span>
          <span className="pname">Pulse</span>
          <span className="psub">ZVKY · Resource planning</span>
        </span>
      </Link>
      <div className="datebar" role="group" aria-label="Selected date">
        <button className="ibtn" onClick={() => setDate(shiftDay(date, -1))} aria-label="Previous day">
          <Icon name="left" />
        </button>
        <label className="d-main" title="Pick a date">
          <span className="d-wd" data-testid="d-wd">
            {weekdayLabel(date)}
          </span>
          <span className="d-day" data-testid="d-day">
            {dayLabel(date)}
          </span>
          <input
            type="date"
            aria-label="Choose date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <button className="ibtn" onClick={() => setDate(shiftDay(date, 1))} aria-label="Next day">
          <Icon name="right" />
        </button>
        <button className="tbtn" onClick={() => setDate(todayIso())}>
          Today
        </button>
      </div>
      <div className="grow" />
      <div className="search" title="Search arrives with the resource and project modules (Phase 3)">
        <span aria-hidden="true">
          <Icon name="search" />
        </span>
        <input placeholder="Search people, clients, projects…" aria-label="Global search" disabled />
      </div>
      <button
        className="ibtn"
        onClick={() => toggleTheme()}
        aria-label="Toggle dark mode"
        title="Light / dark"
      >
        <Icon name="moon" />
      </button>
      <span className="who" aria-label="Signed-in user" title="Sign-in arrives in Phase 2">
        <span className="avatar">?</span>
        <span className="wn small">Not signed in</span>
      </span>
    </header>
  );
}
