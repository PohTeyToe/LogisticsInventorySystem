import { useCallback, useRef } from 'react';

/**
 * Lets each write through one time. A second tap can come before the page shows that the first one is on its way, or after
 * it was saved but before the list says so. A write that fails may be tried again.
 */
export function useOnce() {
  const sent = useRef(new Set<string | number>());
  return useCallback(async <T,>(key: string | number, send: () => Promise<T>): Promise<T | undefined> => {
    if (sent.current.has(key)) return undefined;
    sent.current.add(key);
    try {
      return await send();
    } catch (error) {
      sent.current.delete(key);
      throw error;
    }
  }, []);
}
