import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, onAuthProblem } from '@/lib/api';
import type { User } from '@/lib/types';

interface AuthValue {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  setUser: (u: User | null) => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  // Drop all cached hotel data but keep the 'me' query (its observer must stay attached).
  const clearData = () => qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return (await api.get<{ user: User }>('/auth/me')).user;
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
        throw e;
      }
    },
    staleTime: Infinity,
    retry: 1,
  });

  useEffect(
    () =>
      onAuthProblem((code) => {
        if (code === 'UNAUTHENTICATED') {
          qc.setQueryData(['me'], null);
          clearData();
        } else {
          qc.invalidateQueries({ queryKey: ['me'] });
        }
      }),
    [qc],
  );

  const value: AuthValue = {
    user: me.data ?? null,
    loading: me.isLoading,
    setUser: (u) => qc.setQueryData(['me'], u),
    login: async (username, password) => {
      const { user } = await api.post<{ user: User }>('/auth/login', { username, password });
      clearData();
      qc.setQueryData(['me'], user);
      return user;
    },
    logout: async () => {
      await api.post('/auth/logout').catch(() => undefined);
      clearData();
      qc.setQueryData(['me'], null);
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export const homePath = (u: User) => (u.role === 'Administrator' ? '/admin' : '/reception');

/** Route prefix for the signed-in user's dashboard area. */
export function useBase() {
  const { user } = useAuth();
  return user?.role === 'Administrator' ? '/admin' : '/reception';
}

export function useIsAdmin() {
  return useAuth().user?.role === 'Administrator';
}
