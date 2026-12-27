import { createContext, createElement, startTransition, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { fetchJsonWithRetry } from './lib/fetchJsonWithRetry';

export const AuthContext = createContext(null);

const AUTH_CACHE_KEY = 'wavc.auth.user';

function readCachedUser() {
  if (typeof window === 'undefined') return null;

  try {
    const cached = window.sessionStorage.getItem(AUTH_CACHE_KEY);
    return cached ? JSON.parse(cached) : null;
  } catch {
    return null;
  }
}

function writeCachedUser(user) {
  if (typeof window === 'undefined') return;

  try {
    if (user) {
      window.sessionStorage.setItem(AUTH_CACHE_KEY, JSON.stringify(user));
      return;
    }

    window.sessionStorage.removeItem(AUTH_CACHE_KEY);
  } catch {
    // Ignore storage write failures and continue with in-memory auth state.
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => readCachedUser());
  const [loading, setLoading] = useState(!user);
  const [unreachable, setUnreachable] = useState(false);

  const fetchUser = useCallback(() => fetchJsonWithRetry('/api/auth/me').then((result) => {
    const loggedOut = result?.status === 401 || result?.status === 403;
    const answered = Boolean(result?.ok || loggedOut);
    const payload = loggedOut ? null : result?.data;
    if (answered) writeCachedUser(payload);
    // A transition, so the page's lazy() does not flash the Suspense fallback (see App).
    startTransition(() => {
      // Without an answer, keep whoever is logged in instead of logging them out.
      // Keep the same object when nothing changed, or every page that depends on `user` loads its data twice.
      if (answered) setUser((previous) => (JSON.stringify(previous) === JSON.stringify(payload) ? previous : payload));
      setUnreachable(!answered);
      setLoading(false);
    });
  }), []);

  useEffect(() => {
    void fetchUser();
  }, [fetchUser]);

  const logout = useCallback(() => {
    void fetch('/api/auth/logout', { method: 'POST' })
      .catch(() => {})
      .finally(() => {
        writeCachedUser(null);
        window.location.href = '/';
      });
  }, []);

  const value = useMemo(
    () => ({ user, loading, unreachable, logout, refetchUser: fetchUser }),
    [user, loading, unreachable, logout, fetchUser],
  );

  return createElement(AuthContext.Provider, { value }, children);
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
