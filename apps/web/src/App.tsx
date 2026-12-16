import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { NAV_PERMISSION, type Permission } from '@pulse/shared';
import { useAuth } from './auth/AuthContext';
import { Header } from './components/Header';
import { Nav } from './components/Nav';
import { WorkingDateProvider } from './components/WorkingDate';
import { NAV } from './nav';
import { AuditPage } from './pages/admin/AuditPage';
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
import { StudioProvider } from './data/studio';
import { ListsPage } from './pages/planning/ListsPage';
import { ClientPage, ProjectPage, ProjectsPage } from './pages/planning/ProjectsPage';
import { ResourcePage } from './pages/planning/ResourcePage';
import { ResourcesPage } from './pages/planning/ResourcesPage';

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
    <>
      <Header onToggleNav={() => setOpenOn(navOpen ? null : pathname)} />
      <div className="shell">
        <Nav />
        <main id="main" tabIndex={-1}>
          <StudioProvider>
            <Outlet />
          </StudioProvider>
        </main>
      </div>
    </>
  );
}

/** Phase 3 screens; the other nav items stay placeholders until their phase. */
const BUILT: Record<string, () => ReactNode> = {
  resources: () => <ResourcesPage />,
  projects: () => <ProjectsPage />,
};

/** Page-level permission gate (UX only; the API enforces the same permission). */
function Need({ perm, children }: { perm: Permission | null | undefined; children: ReactNode }) {
  const { can } = useAuth();
  return !perm || can(perm) ? <>{children}</> : <ForbiddenPage />;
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
