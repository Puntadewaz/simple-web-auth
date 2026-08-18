import type { NextConfig } from "next";

// Content-Security-Policy is set per-request in proxy.ts instead, since a
// strict script-src needs a fresh nonce every request — a static header here
// can't provide that. Everything else that doesn't need to vary per-request
// stays here.
const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // Only meaningful once served over HTTPS in production; harmless over
          // local HTTP dev since browsers ignore it there.
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
    ];
  },
};

export default nextConfig;
