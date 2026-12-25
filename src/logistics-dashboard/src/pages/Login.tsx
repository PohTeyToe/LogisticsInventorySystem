import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { isAxiosError } from 'axios';
import { DEMO, TOO_MANY_VISITS } from '../lib/demo';
import styles from './Login.module.css';

export default function Login() {
  const { login, startGuest, user, isLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/';

  const ended = new URLSearchParams(location.search).has('ended'); // Set by the API client.

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await login(email, password);
      navigate(from, { replace: true });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Login failed. Please try again.';
      setError(msg);
    }
  }

  async function lookAround() {
    setError('');
    try {
      if (!user?.guest) await startGuest();
      navigate('/', { replace: true });
    } catch (err: unknown) {
      setError(isAxiosError(err) && err.response?.status === 429
        ? TOO_MANY_VISITS
        : 'The guest demo did not start. Please try again in a moment.');
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <div className={styles.brand}>
          <div className={styles.brandIcon}>LP</div>
          <div className={styles.brandText}>
            Logistics<span>Pulse</span>
          </div>
        </div>

        <h1 className={styles.title}>Welcome back</h1>
        <p className={styles.subtitle} role={ended ? 'status' : undefined}>
          {ended ? 'Your sign-in has run out. Please sign in again.' : 'Sign in to your account'}
        </p>

        {error && <div className={styles.error}>{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="email">Email</label>
            <input
              id="email"
              className={styles.input}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
              autoComplete="email"
            />
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="password">Password</label>
            <input
              id="password"
              className={styles.input}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              required
              autoComplete="current-password"
            />
          </div>

          <button className={styles.submit} type="submit" disabled={isLoading}>
            {isLoading ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <div className={styles.footer}>
          Don&apos;t have an account? <Link to="/register">Create one</Link>
        </div>

        {DEMO && (
          <div className={styles.footer}>
            <button type="button" className={styles.guest} onClick={lookAround}>Look around as a guest</button>
            <p className={styles.note}>This is a public demo. Accounts and data are cleared whenever its server restarts.</p>
          </div>
        )}
      </div>
    </div>
  );
}
