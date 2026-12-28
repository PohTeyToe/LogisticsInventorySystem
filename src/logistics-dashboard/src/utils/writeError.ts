import { isAxiosError } from 'axios';

/** Whether nobody knows if a failed write was saved after all. */
export function isUnconfirmed(error: unknown) {
  const response = isAxiosError(error) ? error.response : undefined;
  return !response || response.status >= 500 || (response.status === 400 && typeof response.data?.error === 'object');
}

/**
 * The message for a failed write. A 4xx means the API refused it, usually with the reason as plain text.
 * Otherwise it may still have been saved, so the user must check before repeating it. That includes a 400
 * with an `error` object: the API's handler for unexpected faults, which can strike after the save.
 */
export function describeWriteError(error: unknown, refused: string, unconfirmed: string): string {
  const response = isAxiosError(error) ? error.response : undefined;
  if (!response || isUnconfirmed(error)) return unconfirmed;
  if (typeof response.data === 'string' && response.data) return response.data;
  // The rate limit refuses a request before looking at it, so advice about what was entered would mislead.
  if (response.status === 429) return 'Not accepted. Too many requests. Wait before trying again.';
  return refused;
}
