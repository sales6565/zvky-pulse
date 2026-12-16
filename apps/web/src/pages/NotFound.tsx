import { Link } from 'react-router-dom';

export function NotFound() {
  return (
    <div className="sec" style={{ maxWidth: 520, margin: '60px auto', padding: 30, textAlign: 'center' }}>
      <h1 style={{ font: '600 24px var(--f-disp)', margin: '0 0 8px' }}>Page not found</h1>
      <p className="muted">This address doesn’t match a Pulse page.</p>
      <Link className="btn" to="/dashboard">
        Go to the dashboard
      </Link>
    </div>
  );
}
