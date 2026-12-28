import { createContext } from 'react';

export interface User {
  email: string;
  fullName?: string;
  tenantId: number;
  /** A visitor without an account, in a private copy of the sample data. */
  guest?: boolean;
  /** A replacement guest workspace can reuse an old tenant number. */
  visit?: string;
}

interface AuthState {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

export interface AuthContextType extends AuthState {
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, fullName?: string) => Promise<void>;
  startGuest: () => Promise<void>;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextType | null>(null);
