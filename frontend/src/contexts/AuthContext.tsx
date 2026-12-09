import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { firebaseClient } from '../integrations/firebaseClient';
import { authService } from '../services/authService';
import type { AuthUser } from '../types/auth';
import { AuthContext, type AuthContextValue } from './authContextObject';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [csrfToken, setCsrfToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshSession = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const result = await authService.getMe();
      if (!mountedRef.current) return null;
      setUser(result.user);
      setCsrfToken(result.csrfToken);
      return result.user;
    } catch {
      if (mountedRef.current) {
        setUser(null);
        setCsrfToken(null);
      }
      return null;
    } finally {
      if (mountedRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void firebaseClient.ensureInitialized?.();
    void refreshSession();
  }, [refreshSession]);

  const setAuthenticatedSession = useCallback((nextUser: AuthUser, nextCsrf: string) => {
    setUser(nextUser);
    setCsrfToken(nextCsrf);
    setIsLoading(false);
  }, []);

  const clearSession = useCallback(() => {
    setUser(null);
    setCsrfToken(null);
  }, []);

  const logout = useCallback(async () => {
    try {
      await authService.logout(csrfToken ?? undefined);
    } catch {
      // Clear local session state and Firebase SDK even if backend session/CSRF already expired
    } finally {
      await firebaseClient.signOut();
      if (mountedRef.current) {
        setUser(null);
        setCsrfToken(null);
      }
    }
  }, [csrfToken]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      csrfToken,
      isAuthenticated: Boolean(user),
      isLoading,
      refreshSession,
      setAuthenticatedSession,
      clearSession,
      logout,
    }),
    [user, csrfToken, isLoading, refreshSession, setAuthenticatedSession, clearSession, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
