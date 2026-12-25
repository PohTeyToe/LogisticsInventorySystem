import { useState, useCallback, useEffect, type ReactNode } from 'react';
import client from '../api/client';
import { NEW_COPY_KEY } from '../lib/demo';
import { AuthContext, type AuthContextType, type User } from './authContextDef';

export type { AuthContextType };

interface AuthState {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

const TOKEN_KEY = 'auth_token';
const REFRESH_TOKEN_KEY = 'auth_refresh_token';
const USER_KEY = 'auth_user';
const TENANT_KEY = 'tenantId';

function getStoredAuth(): { token: string | null; user: User | null } {
  const token = localStorage.getItem(TOKEN_KEY);
  const userJson = localStorage.getItem(USER_KEY);
  let user: User | null = null;
  if (userJson) {
    try {
      user = JSON.parse(userJson);
    } catch {
      user = null;
    }
  }
  return { token, user };
}

function storeAuth(token: string, refreshToken: string | null, user: User) {
  localStorage.setItem(TOKEN_KEY, token);
  if (refreshToken) localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  else localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  localStorage.setItem(TENANT_KEY, String(user.tenantId)); // The API refuses requests that name another tenant.
}

function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(TENANT_KEY);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(() => {
    const { token, user } = getStoredAuth();
    return {
      user,
      token,
      isAuthenticated: !!token,
      isLoading: false,
    };
  });

  const logout = useCallback(() => {
    clearAuth();
    setState({ user: null, token: null, isAuthenticated: false, isLoading: false });
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    setState((s) => ({ ...s, isLoading: true }));
    try {
      const res = await client.post('/api/auth/login', { email, password });
      const data = res.data;
      const user: User = { email: data.email, fullName: data.fullName, tenantId: data.tenantId };
      storeAuth(data.token, data.refreshToken, user);
      setState({ user, token: data.token, isAuthenticated: true, isLoading: false });
    } catch (err) {
      setState((s) => ({ ...s, isLoading: false }));
      throw err;
    }
  }, []);

  const register = useCallback(async (email: string, password: string, fullName?: string) => {
    setState((s) => ({ ...s, isLoading: true }));
    try {
      const res = await client.post('/api/auth/register', { email, password, fullName });
      const data = res.data;
      const user: User = { email: data.email, fullName: data.fullName, tenantId: data.tenantId };
      storeAuth(data.token, data.refreshToken, user);
      setState({ user, token: data.token, isAuthenticated: true, isLoading: false });
    } catch (err) {
      setState((s) => ({ ...s, isLoading: false }));
      throw err;
    }
  }, []);

  const startGuest = useCallback(async () => {
    // Another tab may be faster. Both then use its copy.
    const joinOtherTab = () => {
      const { token, user } = getStoredAuth();
      if (token && user) setState({ user, token, isAuthenticated: true, isLoading: false });
      return !!token && !!user;
    };
    if (joinOtherTab()) return;
    const { data } = await client.post('/api/auth/guest');
    if (joinOtherTab()) return;
    const user: User = { email: '', fullName: 'Guest', tenantId: data.tenantId, guest: true };
    storeAuth(data.token, null, user);
    setState({ user, token: data.token, isAuthenticated: true, isLoading: false });
  }, []);

  // When another tab signs in as someone else, or starts a new copy, this page still shows the old data.
  const { user } = state;
  useEffect(() => {
    if (!user) return;
    const onStorage = ({ key, newValue }: StorageEvent) => {
      // A new copy can have the number of an old one, so a guest's entry says nothing by being the same.
      if (key !== USER_KEY || !newValue || (!user.guest && newValue === JSON.stringify(user))) return;
      if (user.guest && getStoredAuth().user?.guest) sessionStorage.setItem(NEW_COPY_KEY, 'yes');
      window.location.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [user]);

  return (
    <AuthContext.Provider value={{ ...state, login, register, startGuest, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

