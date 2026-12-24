import { isAxiosError } from 'axios';

/**
 * The message for a failed write. A 4xx means the API refused it, usually with the reason as plain text.
 * Otherwise it may still have been saved, so the user must check before repeating it. That includes a 400
 * with an `error` object: the API's handler for unexpected faults, which can strike after the save.
 */
export function describeWriteError(error: unknown, refused: string, unconfirmed: string): string {
  const response = isAxiosError(error) ? error.response : undefined;
  const unexpected = response?.status === 400 && typeof response.data?.error === 'object';
  if (!response || response.status >= 500 || unexpected) return unconfirmed;
  return typeof response.data === 'string' && response.data ? response.data : refused;
}
