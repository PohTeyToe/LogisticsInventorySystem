import type { User } from '../contexts/authContextDef';

/** Set in vercel.json for the public site: visitors look around as guests, and the page waits for the sleeping API. */
export const DEMO = import.meta.env.VITE_DEMO === 'true';

/** Set for the next page load when a guest's copy has ended and a new one takes its place. */
export const NEW_COPY_KEY = 'logistics-new-copy';

/** The API counts visits by network address, and starts at most ten new copies in ten minutes for each. */
export const TOO_MANY_VISITS = 'There were too many visits from this network. Please try again in ten minutes.';

/** What to call the data that this user sees. The tenant's number means nothing to anyone. */
export const workspaceName = (user: User | null) => (user?.guest ? 'Your demo copy' : 'Your organization');
