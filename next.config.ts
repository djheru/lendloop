import type { NextConfig } from "next";

/**
 * Sent with every response. They cost nothing and close three old holes:
 * another site that shows this one in a frame (clickjacking), a browser that
 * guesses a content type, and a full address that leaks to another site.
 *
 * A content security policy for scripts is not here. Clerk and Next.js need a
 * nonce for each request, which turns off the prerendered pages. See
 * docs/production.md.
 */
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  // For browsers that do not read `frame-ancestors`.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // The header names the framework to anyone who asks. Nobody needs it.
  poweredByHeader: false,
  headers: async () => [{ source: "/:path*", headers: SECURITY_HEADERS }],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
