import type { User } from '../contexts/authContextDef';

/** Set in vercel.json for the public site: visitors look around as guests, and the page waits for the sleeping API. */
export const DEMO = import.meta.env.VITE_DEMO === 'true';

/** A build without a server: it answers from what a guest got from the real one. See src/sample/adapter.ts. */
export const SAMPLE = import.meta.env.VITE_SAMPLE === 'true';

/** Gives a guest a fresh copy of the sample data, and drops everything they changed. */
export async function startOver() {
  if (SAMPLE) (await import('../sample/adapter')).forgetCopy();
  ['auth_token', 'auth_user', 'tenantId'].forEach((key) => localStorage.removeItem(key));
  window.location.assign(import.meta.env.BASE_URL);
}

/** Set for the next page load when a guest's copy has ended and a new one takes its place. */
export const NEW_COPY_KEY = 'logistics-new-copy';

/** The API counts visits by network address, and starts at most ten new copies in ten minutes for each. */
export const TOO_MANY_VISITS = 'There were too many visits from this network. Please try again in ten minutes.';

/** What to call the data that this user sees. The tenant's number means nothing to anyone. */
export const workspaceName = (user: User | null) => (user?.guest ? 'Your demo copy' : 'Your organization');
