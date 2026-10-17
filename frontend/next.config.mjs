/** @type {import('next').NextConfig} */

// Defensive HTTP response headers applied to every route. We intentionally do
// NOT set a restrictive Content-Security-Policy here: this app is a full
// browsing context that loads Clerk and relies on Next.js hydration/inline
// scripts, so a mis-scoped CSP silently breaks the whole site. Clickjacking —
// the main thing a CSP `frame-ancestors` would buy us — is already covered by
// X-Frame-Options below. A tuned CSP (with a nonce + Clerk's domains) is a
// good follow-up once it can be validated against the live app.
const securityHeaders = [
  // HSTS: force HTTPS for 2 years incl. subdomains. Harmless on http://localhost
  // (browsers ignore HSTS on non-secure origins).
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains',
  },
  // Block MIME-type sniffing.
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Clickjacking protection. SAMEORIGIN (not DENY) so any first-party embedded
  // views — e.g. the agreement signing surface — keep working.
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  // Don't leak full URLs (which can carry tokens/ids) to third parties.
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Drop access to powerful browser features the portal never uses.
  {
    key: 'Permissions-Policy',
    value: 'geolocation=(), microphone=(), camera=(), payment=()',
  },
]

// Path-prefix deployment: this portal is served under provelis.ai/vendor, NOT
// at a host root. basePath makes Next emit /vendor-prefixed routes, assets, and
// API routes; it is re-exported as NEXT_PUBLIC_BASE_PATH so lib/base-path.ts's
// withBasePath() (which Next does NOT auto-apply to raw fetch/WebSocket/
// window.location) stays in lock-step. Override via NEXT_PUBLIC_BASE_PATH (set
// it to "" to serve at root again).
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? '/vendor').replace(/\/+$/, '');

const nextConfig = {
  output: 'standalone',
  ...(basePath ? { basePath } : {}),
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
  },
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ]
  },
}

export default nextConfig
