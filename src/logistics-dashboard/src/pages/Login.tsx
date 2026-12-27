import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { isAxiosError } from 'axios';
import PassPage from '../components/auth/PassPage';
import PasswordField from '../components/auth/PasswordField';
import FormField from '../components/shared/FormField';
import { DEMO, NEEDS_SERVER, SAMPLE, SAMPLE_BUILD, TOO_MANY_VISITS, goToLiveServer } from '../lib/demo';
import styles from '../components/auth/PassPage.module.css';

export default function Login() {
  const { login, startGuest, user, isAuthenticated, isLoading } = useAuth();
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

  // Someone with an account is in already. A guest may be here to sign in.
  if (isAuthenticated && !user?.guest) return <Navigate to={from} replace />;

  const foot = (
    <>
      {!SAMPLE && <p>Don&apos;t have an account? <Link to="/register">Create one</Link></p>}
      {DEMO && (
        <>
          <button type="button" className={styles.guest} onClick={lookAround}>Look around as a guest</button>
          <p>This is a public demo. Accounts and data are cleared whenever its server restarts.</p>
        </>
      )}
    </>
  );

  if (SAMPLE) {
    return (
      <PassPage title="Not in this browser" text={`${NEEDS_SERVER} You are looking at saved sample data.`} foot={foot}>
        {!SAMPLE_BUILD && <button type="button" className={styles.submit} onClick={goToLiveServer}>Go to the live server</button>}
      </PassPage>
    );
  }

  return (
    <PassPage title="Welcome back" text={ended ? 'Your sign-in has run out. Please sign in again.' : 'Sign in to your account'} notice={ended} foot={foot}>
      {error && <div role="alert" className={styles.error}>{error}</div>}
      <form onSubmit={handleSubmit}>
        <FormField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required autoComplete="email" />
        <PasswordField label="Password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        <button className={styles.submit} type="submit" disabled={isLoading}>{isLoading ? 'Signing in...' : 'Sign in'}</button>
      </form>
    </PassPage>
  );
}
