"use client";

import { SignInButton } from "@clerk/nextjs";
import { useConvexAuth } from "convex/react";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";

const HERO_BUTTON = "min-h-14 px-7 text-[1.0625rem]";
const HEADER_LINK =
  "inline-flex min-h-11 items-center rounded-[3px] border-[1.5px] border-chalk/70 px-4 text-[0.95rem] font-semibold text-chalk hover:border-chalk hover:bg-chalk hover:text-board";

/**
 * The call to action of the public page. A visitor signs in with Clerk.
 * A member who is already signed in goes straight to the board.
 * The sign-in version renders first, so the button never shifts for visitors.
 */
export const HeroAction = () => {
  const { isAuthenticated } = useConvexAuth();

  if (isAuthenticated) {
    return (
      <Link href="/browse" className={buttonClass("primary", "md", HERO_BUTTON)}>
        Go to the board
      </Link>
    );
  }
  return (
    <SignInButton>
      <button type="button" className={buttonClass("primary", "md", HERO_BUTTON)}>
        Sign in to lend or borrow
      </button>
    </SignInButton>
  );
};

export const HeaderAction = () => {
  const { isAuthenticated } = useConvexAuth();

  if (isAuthenticated) {
    return (
      <Link href="/browse" className={HEADER_LINK}>
        Open the board
      </Link>
    );
  }
  return (
    <SignInButton>
      <button type="button" className={HEADER_LINK}>
        Sign in
      </button>
    </SignInButton>
  );
};
