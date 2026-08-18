import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Strict CSP without 'unsafe-inline': Next.js needs a per-request nonce to be
// allowed to run its own inline hydration scripts, or the browser blocks them
// outright (that's the "Executing inline script violates CSP" error seen in
// dev). The nonce must be freshly generated every request, so this can only
// work with dynamically rendered pages — see app/layout.tsx reading headers().
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const isDev = process.env.NODE_ENV === 'development';

  const cspHeader = `
    default-src 'self';
    script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''};
    style-src 'self' 'unsafe-inline';
    img-src 'self' data:;
    font-src 'self';
    connect-src 'self' ${process.env.NEXT_PUBLIC_API_URL ?? ''};
    object-src 'none';
    base-uri 'none';
    form-action 'self';
    frame-ancestors 'none';
  `
    .replace(/\s{2,}/g, ' ')
    .trim();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', cspHeader);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', cspHeader);

  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
