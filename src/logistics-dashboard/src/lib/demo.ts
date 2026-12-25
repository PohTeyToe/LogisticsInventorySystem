import type { User } from '../contexts/authContextDef';

/** Set in vercel.json for the public site: visitors look around as guests, and the page waits for the sleeping API. */
export const DEMO = import.meta.env.VITE_DEMO === 'true';

/** Set for the next page load when a guest's copy has ended and a new one takes its place. */
export const NEW_COPY_KEY = 'logistics-new-copy';

/** What to call the data that this user sees. The tenant's number means nothing to anyone. */
export const workspaceName = (user: User | null) => (user?.guest ? 'Your demo copy' : 'Your organization');
