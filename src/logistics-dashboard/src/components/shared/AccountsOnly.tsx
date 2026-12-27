import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import Header from '../layout/Header';
import { NEEDS_SERVER, SAMPLE } from '../../lib/demo';
import EmptySpot from './EmptySpot';
import styles from './AccountsOnly.module.css';

/** The API refuses guests on such a page, so it says how to get in instead of trying. */
export default function AccountsOnly({ title, reason, children }: { title: string; reason: string; children: ReactNode }) {
  const { user } = useAuth();
  if (!user?.guest) return <>{children}</>;
  return (
    <>
      <Header title={title} />
      <main className={styles.content}>
        <EmptySpot />
        <p>{reason}</p>
        {SAMPLE ? <p>{NEEDS_SERVER}</p> : <p><Link to="/login">Sign in</Link> or <Link to="/register">create an account</Link> to open it.</p>}
      </main>
    </>
  );
}
