import type { User } from '../contexts/authContextDef';

/** Set in vercel.json for the public site: visitors look around as guests, and the page waits for the sleeping API. */
export const DEMO = import.meta.env.VITE_DEMO === 'true';

/** A build that never asks a server. See .env.sample. */
export const SAMPLE_BUILD = import.meta.env.VITE_SAMPLE === 'true';

/** Set by a visitor who did not want to wait for the server. */
const IN_BROWSER_KEY = 'logistics-in-browser';

/** The app answers from saved sample data in this browser instead of from the API. See src/sample/adapter.ts. */
export const SAMPLE = SAMPLE_BUILD || (DEMO && localStorage.getItem(IN_BROWSER_KEY) === 'yes');

/** What only the live server can do. */
export const NEEDS_SERVER = 'Signing in and importing a CSV file need the live server.';

/** Leaves the visit that this browser has now, and loads the page for the next one. */
function visitAgain() {
  ['auth_token', 'auth_refresh_token', 'auth_user', 'tenantId'].forEach((key) => localStorage.removeItem(key));
  window.location.assign(import.meta.env.BASE_URL);
}

/** Gives a guest a fresh copy of the sample data, and drops everything they changed. */
export async function startOver() {
  if (SAMPLE) (await import('../sample/adapter')).forgetCopy();
  visitAgain();
}

export function startInBrowser() {
  localStorage.setItem(IN_BROWSER_KEY, 'yes');
  visitAgain();
}

export function goToLiveServer() {
  localStorage.removeItem(IN_BROWSER_KEY);
  visitAgain();
}

/** Set for the next page load when a guest's copy has ended and a new one takes its place. */
export const NEW_COPY_KEY = 'logistics-new-copy';

/** The API counts visits by network address, and starts at most ten new copies in ten minutes for each. */
export const TOO_MANY_VISITS = 'There were too many visits from this network. Please try again in ten minutes.';

/** What to call the data that this user sees. The tenant's number means nothing to anyone. */
export const workspaceName = (user: User | null) => (SAMPLE ? 'Sample data in this browser' : user?.guest ? 'Your demo copy' : 'Your organization');
