"use client";

import { RedirectToSignIn, useAuth } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api } from "@convex/_generated/api";
import { ShellProblem } from "@/components/layout/shell-states";
import { Button } from "@/components/ui/button";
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
  | { status: "problem"; message: string; retry: () => void }
  | { status: "ready"; user: CurrentUser };

const MemberContext = createContext<MemberState>({ status: "loading" });

export const useMemberState = (): MemberState => useContext(MemberContext);

/** The signed-in member. Only for components inside `<MemberGate>`. */
export const useCurrentUser = (): CurrentUser => {
  const state = useMemberState();
  if (state.status !== "ready") throw new Error("useCurrentUser must be used inside <MemberGate>.");
  return state.user;
};

interface SetupFailure {
  /** The Clerk user whose setup failed. A failure never carries over to another person. */
  userId: string;
  message: string;
}

interface MemberProviderProps {
  children: ReactNode;
}

export const MemberProvider = ({ children }: MemberProviderProps) => {
  const clerk = useAuth();
  const convex = useConvexAuth();
  const ensureCurrent = useMutation(api.users.ensureCurrent);
  const user = useQuery(api.users.current, convex.isAuthenticated ? {} : "skip");
  const [failure, setFailure] = useState<SetupFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const ensuredFor = useRef<string | null>(null);
  const clerkUserId = clerk.userId ?? null;

  // One call for each sign-in creates the user row or refreshes the profile.
  // The marker holds the Clerk user, so a second person who signs in on the
  // same tab gets their own call.
  useEffect(() => {
    if (!convex.isAuthenticated || clerkUserId === null) return;
    const marker = `${clerkUserId}:${attempt}`;
    if (ensuredFor.current === marker) return;
    ensuredFor.current = marker;
    ensureCurrent({}).catch((error: unknown) =>
      setFailure({ userId: clerkUserId, message: messageFromError(error) }),
    );
  }, [convex.isAuthenticated, clerkUserId, attempt, ensureCurrent]);

  const retry = useCallback((): void => {
    setFailure(null);
    setAttempt((current) => current + 1);
  }, []);

  const state = useMemo((): MemberState => {
    if (clerk.isLoaded && !clerk.isSignedIn) return { status: "signed-out" };
    if (failure !== null && failure.userId === clerkUserId) {
      return { status: "problem", message: failure.message, retry };
    }
    if (clerk.isSignedIn && !convex.isLoading && !convex.isAuthenticated) return { status: "unverified" };
    return user ? { status: "ready", user } : { status: "loading" };
  }, [
    clerk.isLoaded,
    clerk.isSignedIn,
    clerkUserId,
    convex.isLoading,
    convex.isAuthenticated,
    failure,
    retry,
    user,
  ]);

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
      return (
        <ShellProblem
          title="Your account is not ready"
          action={<Button onClick={state.retry}>Try again</Button>}
        >
          {state.message}
        </ShellProblem>
      );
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
