import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import PassPage from '../components/auth/PassPage';
import PasswordField from '../components/auth/PasswordField';
import FormField from '../components/shared/FormField';
import { DEMO, SAMPLE } from '../lib/demo';
import styles from '../components/auth/PassPage.module.css';

export default function Register() {
  const { register, user, isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [left, setLeft] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (password !== confirmPassword) {
      setLeft(true); // The field says it.
      return;
    }

    try {
      await register(email, password, fullName || undefined);
      navigate('/', { replace: true });
    } catch (err: unknown) {
      const response = (err as { response?: { status?: number; data?: { error?: string; errors?: string[] } } })?.response;
      const resp = response?.data;
      const msg = resp?.error || resp?.errors?.join(', ')
        || (response?.status === 429 ? 'Too many new accounts from your network. Try again in ten minutes.' : 'Registration failed. Please try again.');
      setError(msg);
    }
  }

  if (isAuthenticated && !user?.guest) return <Navigate to="/" replace />;
  if (SAMPLE) return <Navigate to="/login" replace />; // It says why.

  const foot = (
    <>
      {DEMO && <p>This is a public demo. Accounts and data are cleared whenever its server restarts.</p>}
      <p>Already have an account? <Link to="/login">Sign in</Link></p>
    </>
  );

  return (
    <PassPage title="Create an account" text="You get your own copy of the sample data. Nobody else can see or change it." foot={foot}>
      {error && <div role="alert" className={styles.error}>{error}</div>}
      <form onSubmit={handleSubmit}>
        <FormField label="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Optional" autoComplete="name" />
        <FormField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required autoComplete="email" />
        <PasswordField label="Password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="6 characters or more, with a digit" required minLength={6} autoComplete="new-password" />
        <PasswordField
          label="Confirm Password" value={confirmPassword} required minLength={6} autoComplete="new-password"
          error={left && confirmPassword && password !== confirmPassword ? 'Passwords do not match.' : undefined}
          onChange={(e) => setConfirmPassword(e.target.value)} onBlur={() => setLeft(true)}
        />
        <button className={styles.submit} type="submit" disabled={isLoading}>{isLoading ? 'Creating account...' : 'Create account'}</button>
      </form>
    </PassPage>
  );
}
