import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { firebaseClient } from '../integrations/firebaseClient';
import { authService } from '../services/authService';
import type { AuthUser } from '../types/auth';
import { AuthContext, type AuthContextValue } from './authContextObject';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [csrfToken, setCsrfToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshSession = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const result = await authService.getMe();
      setUser(result.user);
      setCsrfToken(result.csrfToken);
      return result.user;
    } catch {
      setUser(null);
      setCsrfToken(null);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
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
    } finally {
      await firebaseClient.signOut();
      setUser(null);
      setCsrfToken(null);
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
