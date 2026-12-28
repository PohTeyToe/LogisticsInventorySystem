import { SAMPLE, SAMPLE_BUILD, goToLiveServer, startOver } from '../../lib/demo';
import { useLiveServer } from '../../hooks/useLiveServer';
import styles from './Layout.module.css';

/** The strip above every page for a visitor without an account: whose data this is, and how to begin again. */
export default function Notes({ replacesCopy }: { replacesCopy: boolean }) {
  const awake = useLiveServer();
  return (
    <aside className={styles.guestNote} aria-label="Sample data">
      <p>
        {SAMPLE
          ? <span title="It stays in this browser.">Saved sample data.</span>
          : replacesCopy
            ? <><strong>Your earlier copy has ended.</strong> This is a new one.</>
            : <span title="This is your own copy. Nobody else sees what you change.">Sample data, only yours.</span>}
      </p>
      {SAMPLE && !SAMPLE_BUILD && (awake
        ? <button type="button" onClick={goToLiveServer}><span className={styles.wide}>The live server is ready. Go there</span><span className={styles.short}>Go to the live server</span></button>
        : <span className={styles.asleep}>The live server is still waking up.</span>)}
      <button type="button" onClick={() => void startOver()}>Start over</button>
    </aside>
  );
}
