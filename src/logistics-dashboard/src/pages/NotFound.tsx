import { Link } from 'react-router-dom';
import EmptySpot from '../components/shared/EmptySpot';
import Header from '../components/layout/Header';
import styles from './NotFound.module.css';

export default function NotFound() {
  return (
    <>
      <Header title="Page not found" />
      <main className={styles.content}>
        <EmptySpot />
        <p>Nothing is stored at this address. It may have been moved, or the link has a typing error.</p>
        <Link to="/">Back to Dashboard</Link>
      </main>
    </>
  );
}
