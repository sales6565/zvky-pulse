import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { NAV_PERMISSION, type Permission } from '@pulse/shared';
import { useAuth } from './auth/AuthContext';
import { Header } from './components/Header';
import { Nav } from './components/Nav';
import { WorkingDateProvider } from './components/WorkingDate';
import { NAV } from './nav';
import { AuditPage } from './pages/admin/AuditPage';
import { SettingsPage } from './pages/admin/SettingsPage';
import { TutorialsPage } from './pages/help/TutorialsPage';
import { UserDetailPage } from './pages/admin/UserDetailPage';
import { UsersPage } from './pages/admin/UsersPage';
import {
  AccessDeniedPage,
  ErrorScreen,
  ForbiddenPage,
  LoadingScreen,
  LoginPage,
  SessionExpiredPage,
  SignedOutPage,
} from './pages/auth/Gate';
import { NotFound } from './pages/NotFound';
import { PAGES, Placeholder } from './pages/Placeholder';
import { StudioProvider, useStudio } from './data/studio';
import { Icon } from './icons';
import { BookingsPage } from './pages/planning/BookingsPage';
import { DashboardPage } from './pages/planning/DashboardPage';
import { LeavePage } from './pages/planning/LeavePage';
import { LoadPage } from './pages/planning/LoadPage';
import { ReportsPage } from './pages/planning/ReportsPage';
import { ListsPage } from './pages/planning/ListsPage';
import { ClientPage, ProjectPage, ProjectsPage } from './pages/planning/ProjectsPage';
import { ResourcePage } from './pages/planning/ResourcePage';
import { ResourcesPage } from './pages/planning/ResourcesPage';
import { ChangesPage } from './pages/mis/ChangesPage';
import { ImportPage } from './pages/mis/ImportPage';

/** Signed-in layout: header, permission-aware nav and the page. Anyone else is sent to the right gate screen. */
function Protected() {
  const { state } = useAuth();
  const { pathname, search } = useLocation();
  // The mobile nav is open only on the page where it was opened, so it closes on route change (prototype behaviour).
  const [openOn, setOpenOn] = useState<string | null>(null);
  const navOpen = openOn === pathname;
  useEffect(() => {
    window.scrollTo?.(0, 0);
  }, [pathname]);
  useEffect(() => {
    document.body.classList.toggle('nav-open', navOpen);
  }, [navOpen]);

  if (state.kind === 'loading') return <LoadingScreen />;
  if (state.kind === 'error')
    return <ErrorScreen message={state.message} onRetry={() => location.reload()} />;
  if (state.kind === 'expired') return <SessionExpiredPage />;
  if (state.kind === 'anonymous')
    return state.signedOut ? (
      <Navigate to="/signed-out" replace />
    ) : (
      <Navigate to={`/login?returnTo=${encodeURIComponent(pathname + search)}`} replace />
    );
  return (
    <StudioProvider>
      <Header onToggleNav={() => setOpenOn(navOpen ? null : pathname)} />
      <div className="shell">
        <Nav />
        <main id="main" tabIndex={-1}>
          <BackButton />
          <Outlet />
        </main>
      </div>
    </StudioProvider>
  );
}

const PAGE_NAME: Record<string, string> = {
  dashboard: 'Dashboard',
  bookings: 'Bookings',
  resources: 'Resources',
  load: 'Load',
  projects: 'Projects',
  leave: 'Leave',
  reports: 'Reports',
  tutorials: 'Tutorials',
  lists: 'Skills & levels',
  import: 'MIS import',
  changes: 'What changed',
  admin: 'Administration',
  settings: 'Settings',
};

/** "Back to …" (prototype backHtml): shown after moving between pages, names the page you came from. */
function BackButton() {
  const { pathname } = useLocation();
  const nav = useNavigate();
  const { R, PR, CL } = useStudio();
  // Path history kept in state and adjusted during render when the path changes (no refs read in render).
  const [s, setS] = useState<string[]>([pathname]);
  if (s[s.length - 1] !== pathname) {
    const next = s[s.length - 2] === pathname ? s.slice(0, -1) : [...s, pathname].slice(-50);
    setS(next);
  }
  const prev = s.length > 1 ? s[s.length - 2]! : null;
  if (!prev && pathname === '/dashboard') return null;
  const [name, arg] = (prev ?? '/dashboard').split('/').filter(Boolean);
  const label =
    (name === 'resources' && arg && R(arg)?.name) ||
    (name === 'projects' && arg && PR(arg)?.name) ||
    (name === 'clients' && arg && CL(arg)?.name) ||
    PAGE_NAME[name ?? 'dashboard'] ||
    'previous page';
  return (
    <button
      className="backbtn no-print"
      onClick={() => (prev ? nav(-1) : nav('/dashboard'))}
      title="Go back"
      data-testid="back"
    >
      <Icon name="left" />
      <span>Back to {label}</span>
    </button>
  );
}

/** Built screens (Phases 3–4). Tutorials stays a placeholder: the prototype's tutorial text names real people. */
const BUILT: Record<string, () => ReactNode> = {
  dashboard: () => <DashboardPage />,
  bookings: () => <BookingsPage />,
  resources: () => <ResourcesPage />,
  load: () => <LoadPage />,
  projects: () => <ProjectsPage />,
  leave: () => <LeavePage />,
  reports: () => <ReportsPage />,
  tutorials: () => <TutorialsPage />,
};

/** Page-level permission gate (UX only; the API enforces the same permission). */
function Need({ perm, children }: { perm: Permission | null | undefined; children: ReactNode }) {
  const { can } = useAuth();
  return !perm || can(perm) ? <>{children}</> : <ForbiddenPage />;
}

/** Like Need, for pages several permissions open (UX only; each API checks its own permission). */
function NeedAny({ perms, children }: { perms: Permission[]; children: ReactNode }) {
  const { can } = useAuth();
  return perms.some((p) => can(p)) ? <>{children}</> : <ForbiddenPage />;
}

/** Gate pages for people who are already signed in send them on to the app. */
function PublicOnly({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  if (state.kind === 'loading') return <LoadingScreen />;
  if (state.kind === 'authenticated') return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <WorkingDateProvider>
      <Routes>
        <Route
          path="login"
          element={
            <PublicOnly>
              <LoginPage />
            </PublicOnly>
          }
        />
        <Route path="access-denied" element={<AccessDeniedPage />} />
        <Route path="session-expired" element={<SessionExpiredPage />} />
        <Route
          path="signed-out"
          element={
            <PublicOnly>
              <SignedOutPage />
            </PublicOnly>
          }
        />
        <Route element={<Protected />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          {NAV.map((n) => (
            <Route
              key={n.key}
              path={n.key}
              element={
                <Need perm={NAV_PERMISSION[n.key]}>
                  {BUILT[n.key]?.() ?? <Placeholder {...PAGES[n.key]!} />}
                </Need>
              }
            />
          ))}
          {(
            [
              ['resources/:id', <ResourcePage key="r" />],
              ['lists', <ListsPage key="l" />],
              ['projects/:id', <ProjectPage key="p" />],
              ['clients/:id', <ClientPage key="c" />],
            ] as const
          ).map(([path, el]) => (
            <Route key={path} path={path} element={<Need perm="studio.view">{el}</Need>} />
          ))}
          <Route
            path="import"
            element={
              <NeedAny perms={['mis.import', 'mis.reconcile']}>
                <ImportPage />
              </NeedAny>
            }
          />
          <Route
            path="changes"
            element={
              <NeedAny perms={['reports.view', 'mis.reconcile', 'mis.import']}>
                <ChangesPage />
              </NeedAny>
            }
          />
          <Route
            path="admin/users"
            element={
              <Need perm="users.manage">
                <UsersPage />
              </Need>
            }
          />
          <Route
            path="admin/users/:id"
            element={
              <Need perm="users.manage">
                <UserDetailPage />
              </Need>
            }
          />
          <Route path="settings" element={<SettingsPage />} />
          <Route
            path="admin/audit"
            element={
              <Need perm="audit.view">
                <AuditPage />
              </Need>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </WorkingDateProvider>
  );
}
