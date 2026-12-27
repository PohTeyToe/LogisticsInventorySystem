import type { ReactNode } from 'react';
import Piece from '../floor/Piece';
import styles from './PassPage.module.css';

/** What stands on the floor behind the pass, from left to right: which product and how many of it. */
const STACKS: [sku: string, pieces: number][] = [['SAF-KIT-044', 5], ['PPE-HLM-040', 7], ['STL-BLT-010', 8], ['WRE-ROM-003', 6], ['LBL-SHP-024', 3], ['CPR-WRE-002', 1]];

/** Signing in is showing a pass at the gate, so the form is printed on one. */
export default function PassPage({ title, text, notice, children, foot }: { title: string; text: string; notice?: boolean; children: ReactNode; foot: ReactNode }) {
  return (
    <main className={styles.page}>
      <div className={styles.brand}>LogisticsPulse</div>
      <div className={styles.floor} aria-hidden="true">
        {STACKS.map(([sku, pieces]) => <div key={sku}>{Array.from({ length: pieces }, (_, i) => <Piece key={i} sku={sku} width={92} />)}</div>)}
      </div>
      <div className={styles.pass}>
        <h1>{title}</h1>
        <p className={styles.text} role={notice ? 'status' : undefined}>{text}</p>
        {children}
        <div className={styles.foot}>{foot}</div>
      </div>
    </main>
  );
}
