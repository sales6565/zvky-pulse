import { Link } from 'react-router-dom';
import icon from '../assets/pulse-icon-96.png';
import { Icon } from '../icons';
import { useEffect } from 'react';
import { dayLabel, shiftDay, todayIso, weekdayLabel } from '../lib/date';
import { setSoundEnabled } from '../lib/sound';
import { useAuth } from '../auth/AuthContext';
import { useStudio } from '../data/studio';
import { ProfileMenu } from './ProfileMenu';
import { GlobalSearch } from './Search';
import { useWorkingDate, WorkingDateSync } from './WorkingDate';

export function Header({ onToggleNav }: { onToggleNav: () => void }) {
  const { date, setDate } = useWorkingDate();
  const { toggleTheme, me, setPreferences } = useAuth();
  const { data } = useStudio();
  // "Today" is the studio's today (studio time zone setting) once the studio data has loaded.
  const today = data?.today ?? null;
  const sound = !!me?.preferences.sound;
  useEffect(() => setSoundEnabled(sound), [sound]);
  return (
    <header className="hdr">
      <WorkingDateSync today={today} />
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
        <button
          className="ibtn"
          onClick={() => setDate(shiftDay(date, -1))}
          aria-label="Previous day"
          title="Previous day ([)"
        >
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
        <button
          className="ibtn"
          onClick={() => setDate(shiftDay(date, 1))}
          aria-label="Next day"
          title="Next day (])"
        >
          <Icon name="right" />
        </button>
        <button className="tbtn" onClick={() => setDate(today ?? todayIso())} title="Today (t)">
          Today
        </button>
      </div>
      <div className="grow" />
      <GlobalSearch />
      <button
        className="ibtn"
        onClick={() => setPreferences({ sound: !sound })}
        aria-label="Sound"
        aria-pressed={sound}
        title={sound ? 'Sound on' : 'Sound off'}
      >
        <Icon name={sound ? 'snd' : 'mute'} />
      </button>
      <button
        className="ibtn"
        onClick={() => void toggleTheme()}
        aria-label="Toggle dark mode"
        title="Light / dark"
      >
        <Icon name="moon" />
      </button>
      <ProfileMenu />
    </header>
  );
}
