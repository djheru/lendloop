"use client";

import { RedirectToSignIn, useAuth } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api } from "@convex/_generated/api";
import { ShellProblem } from "@/components/layout/shell-states";
import { messageFromError } from "@/lib/errors";

export type CurrentUser = NonNullable<FunctionReturnType<typeof api.users.current>>;

/**
 * Where the browser is on the way to a usable session. Three things must
 * hold in order: Clerk has a session, Convex accepted its token, and the
 * member's user row exists.
 */
export type MemberState =
  | { status: "loading" }
  | { status: "signed-out" }
  /** Clerk has a session and Convex refused its token: the two are not connected. */
  | { status: "unverified" }
  | { status: "problem"; message: string }
  | { status: "ready"; user: CurrentUser };

const MemberContext = createContext<MemberState>({ status: "loading" });

export const useMemberState = (): MemberState => useContext(MemberContext);

/** The signed-in member. Only for components inside `<MemberGate>`. */
export const useCurrentUser = (): CurrentUser => {
  const state = useMemberState();
  if (state.status !== "ready") throw new Error("useCurrentUser must be used inside <MemberGate>.");
  return state.user;
};

interface MemberProviderProps {
  children: ReactNode;
}

export const MemberProvider = ({ children }: MemberProviderProps) => {
  const clerk = useAuth();
  const convex = useConvexAuth();
  const ensureCurrent = useMutation(api.users.ensureCurrent);
  const user = useQuery(api.users.current, convex.isAuthenticated ? {} : "skip");
  const [setupError, setSetupError] = useState<string | null>(null);
  const hasEnsured = useRef(false);

  // One call after each sign-in creates the user row or refreshes the profile.
  useEffect(() => {
    if (!convex.isAuthenticated || hasEnsured.current) return;
    hasEnsured.current = true;
    ensureCurrent({}).catch((error: unknown) => setSetupError(messageFromError(error)));
  }, [convex.isAuthenticated, ensureCurrent]);

  const state = useMemo((): MemberState => {
    if (clerk.isLoaded && !clerk.isSignedIn) return { status: "signed-out" };
    if (setupError !== null) return { status: "problem", message: setupError };
    if (clerk.isSignedIn && !convex.isLoading && !convex.isAuthenticated) return { status: "unverified" };
    return user ? { status: "ready", user } : { status: "loading" };
  }, [clerk.isLoaded, clerk.isSignedIn, convex.isLoading, convex.isAuthenticated, setupError, user]);

  return <MemberContext value={state}>{children}</MemberContext>;
};

interface MemberGateProps {
  children: ReactNode;
}

/**
 * Renders a signed-in screen only when the member is ready, so the screen can
 * call member-only Convex functions without a guard of its own. Every other
 * state gets a clear message or a redirect.
 */
export const MemberGate = ({ children }: MemberGateProps) => {
  const state = useMemberState();

  switch (state.status) {
    case "ready":
      return children;
    case "signed-out":
      return <RedirectToSignIn />;
    case "problem":
      return <ShellProblem title="Your account is not ready">{state.message}</ShellProblem>;
    case "unverified":
      return (
        <ShellProblem title="Your session could not be verified">
          You are signed in, and the LendLoop backend did not accept the session. If you run LendLoop
          yourself, run <code className="font-semibold text-ink">npm run setup:clerk</code> and reload this
          page.
        </ShellProblem>
      );
    case "loading":
      return (
        <p role="status" className="text-muted">
          Loading
        </p>
      );
  }
};
