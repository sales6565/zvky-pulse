import type { ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import type { LoginFailure } from '@pulse/shared';
import icon from '../../assets/pulse-icon-96.png';
import logo from '../../assets/zvky-logo.png';
import { loginUrl } from '../../lib/api';

/** The prototype's sign-in card (gateHtml): centred .sec with the Pulse lock-up. */
function GateCard({ title, children, testid }: { title: string; children: ReactNode; testid: string }) {
  return (
    <main className="gate" id="main" data-testid={testid}>
      <div className="sec" style={{ maxWidth: 460, margin: '60px auto', padding: 30 }}>
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <span className="plock">
            <img src={icon} alt="" />
            <b>Pulse</b>
          </span>
          <h1 style={{ font: '600 26px var(--f-disp)', margin: '14px 0 4px' }}>{title}</h1>
        </div>
        {children}
        <div style={{ textAlign: 'center', marginTop: 22 }}>
          <img src={logo} alt="ZVKY Design Studio" style={{ height: 18, opacity: 0.7 }} />
        </div>
      </div>
    </main>
  );
}

function GoogleButton({ returnTo, label = 'Sign in with Google' }: { returnTo?: string; label?: string }) {
  return (
    <a
      className="btn pri"
      style={{ width: '100%', justifyContent: 'center', height: 40 }}
      href={loginUrl(returnTo)}
      data-testid="google-signin"
    >
      <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
        <path
          fill="#FFC107"
          d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
        />
        <path
          fill="#FF3D00"
          d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
        />
        <path
          fill="#4CAF50"
          d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
        />
        <path
          fill="#1976D2"
          d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
        />
      </svg>
      {label}
    </a>
  );
}

/** returnTo from ?returnTo= (same-site paths only; the server checks again). */
function useReturnTo(): string | undefined {
  const [q] = useSearchParams();
  const r = q.get('returnTo');
  return r && /^\/(?![/\\])/.test(r) && !r.startsWith('/api') ? r : undefined;
}

export function LoginPage() {
  const returnTo = useReturnTo();
  return (
    <GateCard title="Sign in to Pulse" testid="login">
      <div className="muted small" style={{ textAlign: 'center', marginBottom: 16 }}>
        Use your ZVKY Google Workspace account. Access is by invitation from a Pulse administrator.
      </div>
      <GoogleButton returnTo={returnTo} />
      <div className="tiny muted" style={{ marginTop: 14, textAlign: 'center' }}>
        Pulse only asks Google for your name and work email address.
      </div>
    </GateCard>
  );
}

const DENIED: Record<LoginFailure, { title: string; text: string; retry: boolean }> = {
  not_approved: {
    title: 'You don’t have access yet',
    text: 'Your Google account is valid, but it hasn’t been added to Pulse. Ask a Pulse administrator to invite you, then sign in again.',
    retry: true,
  },
  inactive: {
    title: 'Your access is switched off',
    text: 'Your Pulse account has been deactivated. If you think this is a mistake, contact a Pulse administrator.',
    retry: false,
  },
  domain: {
    title: 'Use your work account',
    text: 'Pulse only accepts approved ZVKY Google Workspace accounts. Sign in again and pick your work account.',
    retry: true,
  },
  unverified: {
    title: 'Email not verified',
    text: 'Google reports that this email address isn’t verified. Use your ZVKY work account.',
    retry: true,
  },
  invalid_response: {
    title: 'Sign-in couldn’t be checked',
    text: 'The response from Google didn’t pass our security checks. Please try again.',
    retry: true,
  },
  flow_expired: {
    title: 'Sign-in timed out',
    text: 'The sign-in took too long or was opened in another tab. Please start again.',
    retry: true,
  },
  identity_mismatch: {
    title: 'Account doesn’t match',
    text: 'This email is already linked to a different Google account. Contact a Pulse administrator.',
    retry: false,
  },
  rate_limited: {
    title: 'Too many attempts',
    text: 'There have been too many sign-in attempts from your network. Wait a few minutes and try again.',
    retry: true,
  },
  provider_error: {
    title: 'Sign-in was cancelled',
    text: 'Google didn’t complete the sign-in. Please try again.',
    retry: true,
  },
};

export function AccessDeniedPage() {
  const [q] = useSearchParams();
  const reason = (q.get('reason') ?? '') as LoginFailure;
  const info = DENIED[reason] ?? {
    title: 'Can’t open Pulse',
    text: 'Sign-in didn’t succeed. Please try again.',
    retry: true,
  };
  return (
    <GateCard title={info.title} testid="access-denied">
      <p className="muted" style={{ textAlign: 'center' }} data-testid="denied-text">
        {info.text}
      </p>
      <p className="small muted" style={{ textAlign: 'center' }}>
        If you’re signed in to several Google accounts, choose your work account when Google asks.
      </p>
      {info.retry ? <GoogleButton label="Try again" /> : null}
    </GateCard>
  );
}

export function SessionExpiredPage() {
  const { pathname, search } = useLocation();
  const here = pathname.startsWith('/session-expired') ? undefined : pathname + search;
  return (
    <GateCard title="Your session has ended" testid="session-expired">
      <p className="muted" style={{ textAlign: 'center' }}>
        You were signed out because of inactivity, because your access changed, or because you signed out on
        another device. Sign in again to continue.
      </p>
      <GoogleButton returnTo={here} label="Sign in again" />
    </GateCard>
  );
}

export function SignedOutPage() {
  return (
    <GateCard title="You’re signed out" testid="signed-out">
      <p className="muted" style={{ textAlign: 'center' }}>
        You have signed out of Pulse.
      </p>
      <GoogleButton />
    </GateCard>
  );
}

export function LoadingScreen() {
  return (
    <main className="gate" id="main" aria-busy="true" data-testid="loading">
      <div className="empty" style={{ marginTop: 120 }}>
        <span className="plock">
          <img src={icon} alt="" />
          <b>Pulse</b>
        </span>
        <div className="muted small" style={{ marginTop: 12 }} role="status">
          Loading…
        </div>
      </div>
    </main>
  );
}

export function ErrorScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <GateCard title="Pulse can’t load" testid="load-error">
      <p className="muted" style={{ textAlign: 'center' }} role="alert">
        {message}
      </p>
      <button className="btn pri" style={{ width: '100%', justifyContent: 'center' }} onClick={onRetry}>
        Try again
      </button>
    </GateCard>
  );
}

/** In-app 403: the user is signed in but lacks the permission for this page. */
export function ForbiddenPage() {
  return (
    <div className="fade-in" data-testid="forbidden">
      <div className="sec" style={{ maxWidth: 520, margin: '40px auto', textAlign: 'center' }}>
        <h1 style={{ font: '600 22px var(--f-disp)', margin: '4px 0 8px' }}>
          You don’t have access to this page
        </h1>
        <p className="muted">
          Your Pulse role doesn’t include this area. If you need it, ask a Pulse administrator.
        </p>
        <Link className="btn" to="/dashboard">
          Back to the dashboard
        </Link>
      </div>
    </div>
  );
}
