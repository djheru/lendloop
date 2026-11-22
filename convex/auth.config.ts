import type { AuthConfig } from "convex/server";

/**
 * Convex accepts a token only if Clerk issued it for this application.
 * `npm run setup:clerk` creates the matching Clerk JWT template and sets
 * `CLERK_JWT_ISSUER_DOMAIN` on the deployment.
 */
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
