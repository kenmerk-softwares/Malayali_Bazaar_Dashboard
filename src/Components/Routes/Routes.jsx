import React, { Suspense, useEffect } from 'react';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  Outlet,
  useLocation,
} from 'react-router-dom';

import { useUser } from '../Shared/hooks/UserContext';
import AppBar from '../Shared/AppBar';
import Login from '../Pages/Auth/Login';
import AccessDenied from '../Shared/Pages/AccessDenied';
import useFcmSubscription from '../Shared/hooks/UseFcmSubscription';
import { PROTECTED_ROUTES, ROUTE_ALIASES } from './RoutesConfig';

const playAlertSound = () => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    [880, 1174.66].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);

      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.22);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.24);
    });

    setTimeout(() => ctx.close().catch(() => {}), 600);
  } catch {
    // Ignore autoplay restrictions before user gesture
  }
};

const Layout = () => {
  const { user } = useUser();
  const {
    foregroundMessage,
    setForegroundMessage,
  } = useFcmSubscription(user?.uid, "adminUsers");

  useEffect(() => {
    if (foregroundMessage) {
      playAlertSound();
    }
  }, [foregroundMessage]);

  return (
    <div className="App min-h-screen bg-white">
      <AppBar>
        <div className="pt-16 min-h-screen bg-slate-50/40">
          <Suspense
            fallback={
              <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-secondary/70">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary/20 border-t-primary" />
                <p className="text-sm font-medium">Loading view...</p>
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </div>
      </AppBar>



      {/* ── FCM: Foreground Message Toast ── */}
      {foregroundMessage && (
        <div className="fixed right-6 top-20 z-[100] w-80 animate-[slideIn_0.3s_ease-out] rounded-xl border border-gray-200 bg-white p-4 shadow-xl">
          <div className="mb-1 flex items-start justify-between">
            <h4 className="text-sm font-bold text-gray-900">
              {foregroundMessage.title}
            </h4>
            <button
              onClick={() => setForegroundMessage(null)}
              className="ml-2 flex h-5 w-5 shrink-0 items-center justify-center rounded text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
            >
              ×
            </button>
          </div>
          <p className="text-sm text-gray-600">
            {foregroundMessage.body}
          </p>
        </div>
      )}
    </div>
  );
};

const ProtectedRoute = ({ user }) => {
  const location = useLocation();

  if (!user) {
    return (
      <Navigate
        to="/"
        replace
        state={{ from: location }}
      />
    );
  }

  return <Outlet />;
};

const PermissionRoute = ({ route }) => {
  const { hasPermission } = useUser();
  const PageComponent = route.element;
  const permissionKey = route.permissionPath || route.path;

  if (!hasPermission(permissionKey)) {
    return <AccessDenied routeName={route.name} routePath={permissionKey} />;
  }

  return <PageComponent />;
};

export default function AppRoutes() {
  const { user, loading, hasPermission } = useUser();

  const getDefaultRoute = () => {
    if (hasPermission('/dashboard')) return '/dashboard';
    const firstAllowed = PROTECTED_ROUTES.find((r) => hasPermission(r.path));
    return firstAllowed ? firstAllowed.path : '/dashboard';
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f8fafc]">
        <div className="flex flex-col items-center gap-4">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-emerald-600" />

          <span className="text-sm font-semibold uppercase tracking-wider text-slate-600">
            Checking authentication...
          </span>
        </div>
      </div>
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/"
          element={
            user ? (
              <Navigate to={getDefaultRoute()} replace />
            ) : (
              <Login />
            )
          }
        />

        {/* All authenticated pages with permission checks */}
        <Route element={<ProtectedRoute user={user} />}>
          <Route element={<Layout />}>
            {PROTECTED_ROUTES.map((route) => (
              <Route
                key={route.path}
                path={route.path}
                element={<PermissionRoute route={route} />}
              />
            ))}
            {ROUTE_ALIASES.map((route) => (
              <Route
                key={route.path}
                path={route.path}
                element={<PermissionRoute route={route} />}
              />
            ))}
          </Route>
        </Route>

        {/* Redirect unknown URLs */}
        <Route
          path="*"
          element={
            <Navigate
              to={user ? getDefaultRoute() : '/'}
              replace
            />
          }
        />
      </Routes>
    </BrowserRouter>
  );
}