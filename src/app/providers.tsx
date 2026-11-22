"use client";

import { useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import type { ReactNode } from "react";
import { ToastProvider } from "@/components/ui/toast";

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;

if (!convexUrl) {
  throw new Error("NEXT_PUBLIC_CONVEX_URL is not set. Run `npx convex dev` to create .env.local.");
}

const convex = new ConvexReactClient(convexUrl);

interface ProvidersProps {
  children: ReactNode;
}

/** Convex with the Clerk session, and the toast region. `ClerkProvider` wraps this in the root layout. */
export const Providers = ({ children }: ProvidersProps) => (
  <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
    <ToastProvider>{children}</ToastProvider>
  </ConvexProviderWithClerk>
);
