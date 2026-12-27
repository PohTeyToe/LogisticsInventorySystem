import { useEffect, useState } from 'react';
import { SAMPLE, SAMPLE_BUILD } from '../lib/demo';

const EVERY_MS = 20_000;

/** For a visitor who started in the browser: whether the live server has woken up meanwhile. */
export function useLiveServer() {
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    if (!SAMPLE || SAMPLE_BUILD || awake) return;
    const base = import.meta.env.DEV ? '' : import.meta.env.VITE_API_URL || '';
    let left = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () => {
      fetch(`${base}/api/health`, { signal: AbortSignal.timeout(EVERY_MS) })
        .then((reply) => reply.ok, () => false)
        .then((ok) => {
          if (left) return;
          if (ok) setAwake(true);
          else timer = setTimeout(ask, EVERY_MS);
        });
    };
    ask();
    return () => { left = true; clearTimeout(timer); };
  }, [awake]);
  return awake;
}
