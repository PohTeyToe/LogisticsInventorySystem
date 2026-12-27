import styles from './EmptySpot.module.css';

/** The place of a stack that is not there, on the floor that every page shares. */
export default function EmptySpot() {
  return (
    <svg className={styles.spot} viewBox="0 0 240 130" aria-hidden="true">
      <rect className={styles.zone} y="74" width="240" height="56" />
      <path className={styles.ground} d="M0 112H240" />
      <path className={styles.gone} d="M96 112V22H144V112" />
      {[0, 1, 2, 3].map((i) => <rect key={i} className={styles.carton} x={i % 2 ? 24 : 26} y={95 - i * 17} width="46" height="17" />)}
      {[0, 1].map((i) => <rect key={i} className={styles.carton} x={i % 2 ? 172 : 170} y={95 - i * 17} width="46" height="17" />)}
    </svg>
  );
}
