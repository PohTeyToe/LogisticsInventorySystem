import { useState, useCallback, type ReactNode } from 'react';
import client from '../api/client';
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
    const { data } = await client.post('/api/auth/guest');
    const user: User = { email: '', fullName: 'Guest', tenantId: data.tenantId, guest: true };
    storeAuth(data.token, null, user);
    setState({ user, token: data.token, isAuthenticated: true, isLoading: false });
  }, []);

  return (
    <AuthContext.Provider value={{ ...state, login, register, startGuest, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

