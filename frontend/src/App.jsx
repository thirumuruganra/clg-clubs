import React, { Suspense, lazy, startTransition, useEffect, useState } from 'react';
import { BrowserRouter as Router, Navigate, Route, Routes, matchPath, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth-context';

const PAGES = {
  '/': () => import('./pages/LandingPage'),
  '/login': () => import('./pages/Login'),
  '/student/dashboard': () => import('./pages/StudentDashboard'),
  '/student/profile': () => import('./pages/StudentProfile'),
  '/student/calendar': () => import('./pages/StudentCalendar'),
  '/student/clubs': () => import('./pages/StudentClubs'),
  '/student/clubs/:clubId': () => import('./pages/ClubPage'),
  '/student/attendance-checkin': () => import('./pages/StudentAttendanceCheckin'),
  '/club/dashboard/:clubId?': () => import('./pages/ClubsDashboard'),
  '/club/setup': () => import('./pages/ClubsSetup'),
  '/club/profile': () => import('./pages/ClubsProfile'),
  '/club/calendar': () => import('./pages/ClubsCalendar'),
  '/event': () => import('./pages/EventRedirect'),
};

const LandingPage = lazy(PAGES['/']);
const Login = lazy(PAGES['/login']);
const StudentDashboard = lazy(PAGES['/student/dashboard']);
const StudentProfile = lazy(PAGES['/student/profile']);
const StudentCalendar = lazy(PAGES['/student/calendar']);
const StudentClubs = lazy(PAGES['/student/clubs']);
const ClubPage = lazy(PAGES['/student/clubs/:clubId']);
const StudentAttendanceCheckin = lazy(PAGES['/student/attendance-checkin']);
const ClubsDashboard = lazy(PAGES['/club/dashboard/:clubId?']);
const ClubsSetup = lazy(PAGES['/club/setup']);
const ClubsProfile = lazy(PAGES['/club/profile']);
const ClubsCalendar = lazy(PAGES['/club/calendar']);
const EventRedirect = lazy(PAGES['/event']);

// A failed early load is ignored here: lazy() asks again and shows the error.
const loadPage = (path) => PAGES[path]().catch(() => {});

// Start the page's code now; ProtectedRoute only renders it after /me answers.
const firstPage = Object.keys(PAGES).find((path) => matchPath(path, window.location.pathname));
const firstPageLoad = firstPage ? loadPage(firstPage) : Promise.resolve();

const ROUTE_TITLES = {
  '/': 'WAVC - Stay in the loop',
  '/login': 'WAVC - Login',
  '/student/dashboard': 'WAVC - Student Dashboard',
  '/student/profile': 'WAVC - Student Profile',
  '/student/calendar': 'WAVC - Student Calendar',
  '/student/clubs': 'WAVC - Clubs',
  '/student/attendance-checkin': 'WAVC - Attendance Check-in',
  '/club/dashboard': 'WAVC - Club Dashboard',
  '/club/setup': 'WAVC - Club Setup',
  '/club/profile': 'WAVC - Club Profile',
  '/club/calendar': 'WAVC - Club Calendar',
  '/event': 'WAVC - Event',
};

function LoadingRouteFallback() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-surface-canvas px-6 py-10">
      <div className="w-full max-w-3xl rounded-[28px] border border-border-subtle bg-surface-panel p-6 shadow-soft-sm dark:border-border-strong dark:bg-surface-elevated">
        <div className="space-y-4 animate-pulse">
          <div className="h-5 w-28 rounded-full bg-surface-muted dark:bg-border-strong" />
          <div className="grid gap-4 md:grid-cols-[15rem_minmax(0,1fr)]">
            <div className="h-64 rounded-[24px] bg-surface-muted dark:bg-border-strong" />
            <div className="space-y-4">
              <div className="h-12 rounded-2xl bg-surface-muted dark:bg-border-strong" />
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="h-28 rounded-2xl bg-surface-muted dark:bg-border-strong" />
                <div className="h-28 rounded-2xl bg-surface-muted dark:bg-border-strong" />
              </div>
              <div className="h-56 rounded-[24px] bg-surface-muted dark:bg-border-strong" />
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

function ServerUnreachable() {
  return (
    <main role="alert" className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-surface-canvas px-6 text-center">
      <h1 className="type-page-title text-balance text-text-primary sm:text-4xl">Could not reach the server</h1>
      <p className="type-body max-w-md text-pretty text-text-secondary">
        It is busy or your connection dropped. If you scanned an attendance QR, you are NOT marked yet.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary/90"
      >
        Tap to retry
      </button>
    </main>
  );
}

function ProtectedRoute({ children, allowRoles }) {
  const { loading, unreachable, user } = useAuth();
  const location = useLocation();

  if (loading && !user) return <LoadingRouteFallback />;
  // Stay on this URL, so a scanned QR link is still here to retry.
  if (!user && unreachable) return <ServerUnreachable />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(`${location.pathname}${location.search}`)}`} replace />;
  if (allowRoles?.length && !allowRoles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }
  // `=== false`: a user cached before this field existed has no value until /me answers.
  if (user.profile_complete === false && location.pathname !== '/student/profile') {
    return <Navigate to="/student/profile" state={{ from: `${location.pathname}${location.search}` }} replace />;
  }

  return children;
}

// `next` comes from the URL, so anyone can set it. Only follow it to a page on this site.
function getSafeNext(locationSearch) {
  try {
    const next = new URLSearchParams(locationSearch).get('next') || '';
    const { origin, pathname, search, hash } = new URL(next, window.location.origin);
    // Same origin is not enough: `/.//evil.com` resolves to the path `//evil.com`.
    if (!next || origin !== window.location.origin || !/^\/(?!\/)/.test(pathname)) return null;
    return `${pathname}${search}${hash}`;
  } catch {
    return null;
  }
}

function PublicRoute({ children }) {
  const { loading, user } = useAuth();
  const location = useLocation();

  if (user) {
    const next = getSafeNext(location.search);
    if (next) return <Navigate to={next} replace />;
    const homePath = user.role === 'CLUB_ADMIN' ? '/club/dashboard' : '/student/dashboard';
    return <Navigate to={homePath} replace />;
  }

  if (loading) return children;

  return children;
}

function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-surface-canvas px-6 text-center">
      <p className="type-label text-text-secondary">404</p>
      <h1 className="type-page-title text-balance text-text-primary sm:text-4xl">Page not found</h1>
      <p className="type-body max-w-md text-pretty text-text-secondary">
        Route missing. Use dashboard navigation to continue.
      </p>
    </main>
  );
}

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error('Route rendering error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-surface-canvas px-6 text-center">
          <p className="type-label text-text-secondary">Application error</p>
          <h1 className="type-page-title text-balance text-text-primary sm:text-4xl">Something broke on this page</h1>
          <p className="type-body max-w-md text-pretty text-text-secondary">
            Retry by refreshing. If this continues, contact maintainers.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary/90"
          >
            Reload
          </button>
        </main>
      );
    }

    return this.props.children;
  }
}

function RouteMetadata() {
  const location = useLocation();

  useEffect(() => {
    const basePath = location.pathname.startsWith('/club/dashboard')
      ? '/club/dashboard'
      : location.pathname;
    document.title = ROUTE_TITLES[basePath] || 'WAVC - Campus Clubs';
  }, [location.pathname]);

  return null;
}

// Once the first page has settled, load the other pages this user can open, so clicks don't wait for code.
function PagePrefetch() {
  const { user } = useAuth();
  const isStudent = user?.role === 'STUDENT';
  const managesClub = user?.role === 'CLUB_ADMIN' || Boolean(user?.managed_club_id);

  useEffect(() => {
    if (navigator.connection?.saveData) return undefined;
    // A crowd scans attendance QRs at once; leave the server to the check-ins.
    if (firstPage === '/student/attendance-checkin') return undefined;

    const paths = [
      ...(isStudent ? ['/student/dashboard', '/student/calendar', '/student/clubs', '/student/clubs/:clubId', '/student/profile'] : []),
      ...(managesClub ? ['/club/dashboard/:clubId?', '/club/profile'] : []),
    ];
    const timer = setTimeout(() => paths.forEach(loadPage), 1000);
    return () => clearTimeout(timer);
  }, [isStudent, managesClub]);

  return null;
}

function AppRoutes() {
  const location = useLocation();

  return (
    <div key={location.pathname} className="route-transition">
      <Routes location={location}>
        <Route path="/" element={<LandingPage />} />
        <Route
          path="/login"
          element={(
            <PublicRoute>
              <Login />
            </PublicRoute>
          )}
        />
        <Route
          path="/student/dashboard"
          element={(
            <ProtectedRoute allowRoles={['STUDENT']}>
              <StudentDashboard />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/student/profile"
          element={(
            <ProtectedRoute allowRoles={['STUDENT']}>
              <StudentProfile />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/student/calendar"
          element={(
            <ProtectedRoute allowRoles={['STUDENT']}>
              <StudentCalendar />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/student/clubs"
          element={(
            <ProtectedRoute allowRoles={['STUDENT']}>
              <StudentClubs />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/student/clubs/:clubId"
          element={(
            <ProtectedRoute allowRoles={['STUDENT']}>
              <ClubPage />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/student/attendance-checkin"
          element={(
            <ProtectedRoute allowRoles={['STUDENT']}>
              <StudentAttendanceCheckin />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/club/dashboard/:clubId?"
          element={(
            <ProtectedRoute allowRoles={['CLUB_ADMIN', 'STUDENT']}>
              <ClubsDashboard />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/club/setup"
          element={(
            <ProtectedRoute allowRoles={['CLUB_ADMIN']}>
              <ClubsSetup />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/club/profile"
          element={(
            <ProtectedRoute allowRoles={['CLUB_ADMIN']}>
              <ClubsProfile />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/club/calendar"
          element={(
            <ProtectedRoute allowRoles={['CLUB_ADMIN', 'STUDENT']}>
              <ClubsCalendar />
            </ProtectedRoute>
          )}
        />
        <Route path="/event" element={<EventRedirect />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  );
}

function App() {
  // Wait for the first page's code here, not in Suspense: React keeps a Suspense
  // fallback up for 300 ms even when the code arrives a moment later.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void firstPageLoad.then(() => startTransition(() => setReady(true)));
  }, []);

  return (
    <AuthProvider>
      <Router>
        <RouteMetadata />
        <PagePrefetch />
        <AppErrorBoundary>
          <Suspense fallback={<LoadingRouteFallback />}>
            {ready ? <AppRoutes /> : <LoadingRouteFallback />}
          </Suspense>
        </AppErrorBoundary>
      </Router>
    </AuthProvider>
  );
}

export default App;
