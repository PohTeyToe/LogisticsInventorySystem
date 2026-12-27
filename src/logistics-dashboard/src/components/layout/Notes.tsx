import { SAMPLE, SAMPLE_BUILD, goToLiveServer, startOver } from '../../lib/demo';
import { useLiveServer } from '../../hooks/useLiveServer';
import styles from './Layout.module.css';

/** The strip above every page for a visitor without an account: whose data this is, and how to begin again. */
export default function Notes({ replacesCopy }: { replacesCopy: boolean }) {
  const awake = useLiveServer();
  return (
    <div className={styles.guestNote}>
      <p>
        {SAMPLE
          ? <><strong>Saved sample data.</strong><span className={styles.wide}> It stays in this browser.</span></>
          : replacesCopy
            ? <><strong>Your earlier demo copy has ended.</strong> This is a new one, without your changes.</>
            : <><strong>Try anything.</strong> This is your own copy of the sample data.</>}
      </p>
      {SAMPLE && !SAMPLE_BUILD && (awake
        ? <button type="button" onClick={goToLiveServer}><span className={styles.wide}>The live server is ready. Go there</span><span className={styles.short}>Go to the live server</span></button>
        : <span className={styles.asleep}>The live server is still waking up.</span>)}
      <button type="button" onClick={() => void startOver()}>Start over</button>
    </div>
  );
}
