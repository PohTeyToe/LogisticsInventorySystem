import axios, { isAxiosError, type InternalAxiosRequestConfig } from 'axios';
import { NEW_COPY_KEY, SAMPLE, SESSION, forgetSession } from '../lib/demo';
import { keepPreview } from '../components/dock/journal';
import { convertKeysToCamelCase } from '../utils/caseConverter';

// In dev mode, use relative URL so requests go through Vite's proxy (avoids CORS).
// In production builds, use the full API URL from env.
const API_BASE_URL = import.meta.env.DEV
  ? ''
  : (import.meta.env.VITE_API_URL || 'http://localhost:7001');
const DEFAULT_TENANT = import.meta.env.VITE_DEFAULT_TENANT || '1';
const RENEWAL_URL = '/api/auth/refresh';
/** Their 401 is about what was sent, such as a wrong password. It does not mean that the sign-in has expired. */
const AUTH_URLS = ['/api/auth/login', '/api/auth/register', RENEWAL_URL];

const client = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// The saved answers are only in the build that uses them.
if (SAMPLE) client.defaults.adapter = async (config) => (await import('../sample/adapter')).sampleAdapter(config);

client.interceptors.request.use((config) => {
  const token = localStorage.getItem(SESSION.token);
  // The token names the tenant, and the API refuses a header with another one. Another tab can sign in between two reads.
  if (!token) config.headers['X-Tenant-Id'] = localStorage.getItem(SESSION.tenant) || DEFAULT_TENANT;
  if (token) {
    config.headers['Authorization'] = `Bearer ${token}`;
    visitsAsGuest = isGuest();
  }

  return config;
});

client.interceptors.response.use(
  (response) => {
    if (response.data) {
      response.data = convertKeysToCamelCase(response.data);
    }
    return response;
  },
  async (error: unknown) => {
    if (!isAxiosError(error) || error.response?.status !== 401 || !error.config) throw error;
    const request: InternalAxiosRequestConfig & { repeated?: boolean } = error.config;
    if (request.repeated || AUTH_URLS.includes(request.url ?? '')) throw error;

    renewal ??= renew(String(request.headers.Authorization)).finally(() => { renewal = undefined; });
    // Only a read is sent again. A write is for the user to repeat.
    if (!await renewal || request.method !== 'get') throw error;
    return client.request({ ...request, repeated: true } as InternalAxiosRequestConfig);
  }
);

/** Whose sign-in this tab sent last. Kept here, because another tab may have cleared the stored one. */
let visitsAsGuest = false;

/** Shared by all requests that are refused at the same time, because the API takes a refresh token once. */
let renewal: Promise<boolean> | undefined;

/** Gets a new token for an expired one. Without one, it ends the sign-in, unless the API could not be reached. */
async function renew(refused: string): Promise<boolean> {
  const token = localStorage.getItem(SESSION.token);
  // Dealt with since, perhaps in another tab: renewed, or cleared, and then the page is about to change.
  if (refused !== (token ? `Bearer ${token}` : 'undefined')) return token !== null;
  const refreshToken = localStorage.getItem(SESSION.refreshToken);
  if (!refreshToken) return signInAgain();
  try {
    const { data } = await client.post(RENEWAL_URL, { token, refreshToken });
    if (localStorage.getItem(SESSION.token) !== token) return false; // Signed out, or someone else signed in, meanwhile.
    localStorage.setItem(SESSION.token, data.token);
    localStorage.setItem(SESSION.refreshToken, data.refreshToken);
    window.dispatchEvent(new Event('login-renewed'));
    return true;
  } catch (error) {
    if (!isAxiosError(error) || error.response?.status !== 401) return false; // No answer. The next request may try again.
    return localStorage.getItem(SESSION.token) !== token || signInAgain(); // Another tab may have been first.
  }
}

function signInAgain() {
  if (visitsAsGuest && isGuest()) keepPreview(JSON.parse(localStorage.getItem(SESSION.user)!));
  forgetSession();
  // A guest has nothing to sign in with. Loading the page again starts a new visit.
  if (visitsAsGuest) {
    sessionStorage.setItem(NEW_COPY_KEY, 'yes');
    window.location.reload();
  } else window.location.href = '/login?ended';
  return false;
}

function isGuest(): boolean {
  try {
    return JSON.parse(localStorage.getItem(SESSION.user) ?? '{}').guest === true;
  } catch {
    return false;
  }
}

export default client;
