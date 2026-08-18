import { cookies, headers as nextHeaders } from 'next/headers';
import { API_URL } from './api';

/**
 * Fetch wrapper for Server Components / Route Handlers. The browser's cookie
 * jar never reaches server-side fetch automatically — Next.js only sees the
 * incoming request's cookies, so they must be forwarded by hand on every
 * server-to-Laravel call, or the request arrives unauthenticated.
 */
export async function serverApiFetch(path: string, init: RequestInit = {}) {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  // Sanctum's EnsureFrontendRequestsAreStateful only trusts the session
  // cookie when the request carries a Referer/Origin matching
  // SANCTUM_STATEFUL_DOMAINS — Node's fetch never sets one automatically
  // (unlike browser fetch), so without this every server-side call falls
  // through to token auth and gets rejected despite a valid cookie.
  const incoming = await nextHeaders();
  const host = incoming.get('host');

  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  headers.set('Cookie', cookieHeader);
  if (host) headers.set('Referer', `${incoming.get('x-forwarded-proto') ?? 'http'}://${host}/`);

  return fetch(`${API_URL}${path}`, { ...init, headers, cache: 'no-store' });
}

export async function getServerUser() {
  const res = await serverApiFetch('/api/user');
  if (!res.ok) return null;
  return res.json();
}
