export const API_URL = process.env.NEXT_PUBLIC_API_URL!;

/**
 * Fetch wrapper for client components. Always sends cookies cross-origin and
 * mirrors Laravel's XSRF-TOKEN cookie into the header Sanctum expects.
 */
export async function apiFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');

  const isWrite = init.method && init.method !== 'GET';
  if (isWrite) {
    headers.set('Content-Type', 'application/json');
    const xsrfToken = readCookie('XSRF-TOKEN');
    if (xsrfToken) headers.set('X-XSRF-TOKEN', decodeURIComponent(xsrfToken));
  }

  return fetch(`${API_URL}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });
}

/**
 * Laravel/Sanctum requires this before any state-changing request (login,
 * passkey registration, etc.) so the browser has a fresh XSRF-TOKEN cookie.
 */
export async function ensureCsrfCookie() {
  await fetch(`${API_URL}/sanctum/csrf-cookie`, { credentials: 'include' });
}

function readCookie(name: string): string | null {
  const match = document.cookie.split('; ').find((row) => row.startsWith(`${name}=`));
  return match ? match.split('=')[1] : null;
}
