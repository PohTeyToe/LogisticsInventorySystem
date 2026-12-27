import type { User } from '../contexts/authContextDef';

/** Set in vercel.json for the public site: visitors look around as guests, and the page waits for the sleeping API. */
export const DEMO = import.meta.env.VITE_DEMO === 'true';

/** A build that never asks a server. See .env.sample. */
export const SAMPLE_BUILD = import.meta.env.VITE_SAMPLE === 'true';

/** Set by a visitor who did not want to wait for the server. */
const IN_BROWSER_KEY = 'logistics-in-browser';

/** The app answers from saved sample data in this browser instead of from the API. See src/sample/adapter.ts. */
export const SAMPLE = SAMPLE_BUILD || (DEMO && localStorage.getItem(IN_BROWSER_KEY) === 'yes');

/**
 * Where this tab keeps its sign-in. The browser copy has places of its own, so that a guest there never gets the name of
 * someone who signs in to the live server in another tab, and nobody's account is lost by looking at the copy.
 */
const place = (name: string) => (SAMPLE ? `logistics-sample-${name}` : name);
export const SESSION = { token: place('auth_token'), refreshToken: place('auth_refresh_token'), user: place('auth_user'), tenant: place('tenantId') };
export const forgetSession = () => Object.values(SESSION).forEach((key) => localStorage.removeItem(key));

/** Someone signed in to the live server here, so that is what this browser shows from now on. */
export const stayOnLiveServer = () => { if (!SAMPLE) localStorage.removeItem(IN_BROWSER_KEY); };

/** Tells when another tab has gone to the browser copy or back, so that this one can follow. */
export function onOtherMode(handler: () => void) {
  if (SAMPLE_BUILD || !DEMO) return () => {};
  const listen = ({ key }: StorageEvent) => {
    if ((key === IN_BROWSER_KEY || key === null) && (localStorage.getItem(IN_BROWSER_KEY) === 'yes') !== SAMPLE) handler();
  };
  window.addEventListener('storage', listen);
  return () => window.removeEventListener('storage', listen);
}

/** What only the live server can do. */
export const NEEDS_SERVER = 'Signing in and importing a CSV file need the live server.';

const openAgain = () => window.location.assign(import.meta.env.BASE_URL);

/** Gives a guest a fresh copy of the sample data, and drops everything they changed. */
export async function startOver() {
  if (SAMPLE) (await import('../sample/adapter')).forgetCopy();
  forgetSession();
  openAgain();
}

export function startInBrowser() {
  localStorage.setItem(IN_BROWSER_KEY, 'yes');
  openAgain();
}

export function goToLiveServer() {
  localStorage.removeItem(IN_BROWSER_KEY);
  openAgain();
}

/** Set for the next page load when a guest's copy has ended and a new one takes its place. */
export const NEW_COPY_KEY = 'logistics-new-copy';

/** The API counts visits by network address, and starts at most ten new copies in ten minutes for each. */
export const TOO_MANY_VISITS = 'There were too many visits from this network. Please try again in ten minutes.';

/** What to call the data that this user sees. The tenant's number means nothing to anyone. */
export const workspaceName = (user: User | null) => (SAMPLE ? 'Sample data in this browser' : user?.guest ? 'Your demo copy' : 'Your organization');
