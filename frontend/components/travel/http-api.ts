import {
  TravelApiError, unstableConnection,
  type Bubble, type CatalogItem, type Me, type Member, type TravelApi, type TravelSession,
} from './api-types';

// The V2 Spring API behind the same-origin `/api` prefix (Caddy in production, `server.mjs` locally).
const base = '/api';
const timeoutMs = 10_000;

function csrfToken() {
  const match = document.cookie.split('; ').find(part => part.startsWith('XSRF-TOKEN='));
  return match ? decodeURIComponent(match.slice('XSRF-TOKEN='.length)) : undefined;
}

async function send(method: string, path: string, init: {body?: unknown; headers?: Record<string, string>} = {}) {
  const headers: Record<string, string> = {Accept: 'application/json', ...init.headers};
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') {
    // The token can change (login, logout); read it right before each request.
    const token = csrfToken();
    if (token) headers['X-XSRF-TOKEN'] = token;
  }
  let response: Response;
  try {
    response = await fetch(base + path, {
      method, headers, credentials: 'same-origin', cache: 'no-store',
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new TravelApiError(null, undefined, unstableConnection);
  }
  if (response.ok) return response;
  let body: {code?: unknown; message?: unknown} = {};
  try { body = await response.json(); } catch { /* A proxy page or an empty body: no contract code. */ }
  const code = typeof body.code === 'string' ? body.code : undefined;
  const retryAfter = Number(response.headers.get('Retry-After')) || undefined;
  const message = code && typeof body.message === 'string' ? body.message : unstableConnection;
  throw new TravelApiError(response.status, code, message, retryAfter);
}

/** Sends a request; on a missing or stale CSRF token it fetches a new one with `/auth/me` and tries once more. */
async function request(method: string, path: string, init: {body?: unknown; headers?: Record<string, string>} = {}) {
  if (method !== 'GET' && !csrfToken()) await send('GET', '/auth/me');
  try {
    return await send(method, path, init);
  } catch (error) {
    if (!(error instanceof TravelApiError) || error.code !== 'CSRF_INVALID') throw error;
    await send('GET', '/auth/me');
    return send(method, path, init);
  }
}

async function json<T>(method: string, path: string, init?: {body?: unknown; headers?: Record<string, string>}) {
  const response = await request(method, path, init);
  try { return await response.json() as T; } catch { throw new TravelApiError(null, undefined, unstableConnection); }
}

const slugPath = (slug: string) => encodeURIComponent(slug);

const devLoginEnabled = process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_DEV_LOGIN === 'true';

export const httpApi: TravelApi = {
  mode: 'http',
  me: () => json<Me>('GET', '/auth/me'),
  async destinations() {
    return (await json<{items: CatalogItem[]}>('GET', '/destinations')).items;
  },
  roll: ({key, subject}) => json<TravelSession>('POST', '/travel/roll', {
    headers: subject === undefined ? {'Idempotency-Key': key} : {'Idempotency-Key': key, 'X-Roll-Subject': subject},
  }),
  session: id => json<TravelSession>('GET', `/travel/sessions/${encodeURIComponent(id)}`),
  end: id => json<TravelSession>('POST', `/travel/sessions/${encodeURIComponent(id)}/end`),
  async bubbles(slug, limit = 5) {
    return (await json<{items: Bubble[]}>('GET', `/destinations/${slugPath(slug)}/bubbles?limit=${limit}`)).items;
  },
  postBubble: (slug, {content}) => json<Bubble>('POST', `/destinations/${slugPath(slug)}/bubbles`, {body: {content}}),
  async reportBubble(id, {reason}) {
    await request('POST', `/bubbles/${encodeURIComponent(id)}/reports`, {body: {reason}});
  },
  async setNickname(nickname) {
    return (await json<{member: Member}>('PATCH', '/auth/me', {body: {nickname}})).member;
  },
  async logout() {
    await request('POST', '/auth/logout');
  },
  async withdraw(memberId) {
    await request('DELETE', '/auth/me', {headers: {'X-Withdrawal-Member-Id': memberId}});
  },
  loginUrl: provider => `${base}/oauth2/authorization/${encodeURIComponent(provider)}`,
  devLogin: devLoginEnabled
    ? input => json<{member: Member; newMember: boolean}>('POST', '/auth/dev-login', {body: input})
    : undefined,
};
