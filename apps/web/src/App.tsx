import { useEffect, useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Header } from './components/Header';
import { Nav } from './components/Nav';
import { WorkingDateProvider } from './components/WorkingDate';
import { NAV } from './nav';
import { NotFound } from './pages/NotFound';
import { PAGES, Placeholder } from './pages/Placeholder';

function Layout() {
  const { pathname } = useLocation();
  // The mobile nav is open only on the page where it was opened, so it closes on route change (prototype behaviour).
  const [openOn, setOpenOn] = useState<string | null>(null);
  const navOpen = openOn === pathname;
  useEffect(() => {
    window.scrollTo?.(0, 0);
  }, [pathname]);
  useEffect(() => {
    document.body.classList.toggle('nav-open', navOpen);
  }, [navOpen]);
  return (
    <>
      <Header onToggleNav={() => setOpenOn(navOpen ? null : pathname)} />
      <div className="shell">
        <Nav />
        <main id="main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </>
  );
}

export function App() {
  return (
    <WorkingDateProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          {NAV.map((n) => (
            <Route key={n.key} path={n.key} element={<Placeholder {...PAGES[n.key]!} />} />
          ))}
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </WorkingDateProvider>
  );
}
