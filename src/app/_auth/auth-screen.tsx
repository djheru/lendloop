import Link from "next/link";
import type { ReactNode } from "react";
import { Pegboard } from "@/components/board/pegboard";
import { Wordmark } from "@/components/brand/wordmark";

interface AuthScreenProps {
  children: ReactNode;
}

/** The frame around Clerk's sign-in and sign-up forms. */
export const AuthScreen = ({ children }: AuthScreenProps) => (
  <Pegboard className="flex min-h-dvh flex-col items-center gap-10 px-5 py-10">
    <Link href="/" aria-label="LendLoop home">
      <Wordmark tone="board" />
    </Link>
    <main id="main" className="flex grow items-start justify-center">
      {children}
    </main>
  </Pegboard>
);
