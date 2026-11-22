import { clerkMiddleware } from "@clerk/nextjs/server";

/**
 * Makes the Clerk session available to every request. It protects nothing by
 * itself, by design: path matching in a proxy can drift from the real routes.
 *
 * - Each page under `src/app/(app)` calls `auth.protect()`.
 * - Each Convex function checks the caller again. That check is the one that
 *   guards the data. See `convex/functions.ts`.
 */
export default clerkMiddleware();

export const config = {
  matcher: [
    // Skip Next.js internals and static files, unless found in search params.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes.
    "/(api|trpc)(.*)",
  ],
};
