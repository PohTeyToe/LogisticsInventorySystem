import { isAxiosError } from 'axios';
import { isUnconfirmed } from '../utils/writeError';

const AGAIN_MS = 700;
/** Not `randomUUID`, which a page without https does not have. */
const newNumber = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');

/**
 * Gives a write a number of its own. When no answer comes, the very same request goes out once more: the server keeps the
 * number with what it did, and answers a known one without doing anything again. So nobody has to guess what became of it.
 */
export async function sendOnce<T>(send: (requestId: string) => Promise<T>): Promise<T> {
  const requestId = newNumber();
  try {
    return await send(requestId);
  } catch (first) {
    if (!isUnconfirmed(first)) throw first;
    await new Promise((next) => setTimeout(next, AGAIN_MS));
    try {
      return await send(requestId);
    } catch (second) {
      // These come before the server has looked at the number, so they say nothing about the first time.
      const unseen = isAxiosError(second) && [401, 429].includes(second.response?.status ?? 0);
      throw unseen ? first : second;
    }
  }
}
