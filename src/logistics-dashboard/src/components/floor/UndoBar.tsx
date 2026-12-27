import { useEffect, useRef } from 'react';
import styles from './UndoBar.module.css';

const STAYS_MS = 10_000;

/** What a drag has just done, and the way back. It waits while someone is on it. */
export default function UndoBar({ text, onUndo, onDone }: { text: string; onUndo?: () => void; onDone: () => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => { timer = setTimeout(() => (bar.current?.matches(':hover, :focus-within') ? wait() : done.current()), STAYS_MS); };
    wait();
    return () => clearTimeout(timer);
  }, []);
  return (
    <div ref={bar} className={styles.bar}>
      <p>{text}</p>
      {onUndo && <button type="button" onClick={onUndo}>Undo</button>}
    </div>
  );
}
