import type { ReactNode } from "react";
import { Wordmark } from "@/components/brand/wordmark";

/** The frame of a signed-in page while the session and the member load. */
export const ShellSkeleton = () => (
  <div aria-busy="true">
    <div className="pegboard">
      <div className="mx-auto max-w-[76rem] px-5 pt-4 pb-[3.75rem] sm:px-10">
        <Wordmark tone="board" />
      </div>
    </div>
    <p className="sr-only" role="status">
      Loading
    </p>
  </div>
);

interface ShellProblemProps {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}

/** A full-page message for a problem that stops the app, with the way out. */
export const ShellProblem = ({ title, children, action }: ShellProblemProps) => (
  <main id="main" className="mx-auto max-w-[76rem] px-5 py-20 sm:px-10">
    <Wordmark />
    <h1 className="mt-12 font-display text-6xl leading-[0.9] font-extrabold uppercase">{title}</h1>
    <div className="mt-4 max-w-prose text-[1.0625rem] text-muted">{children}</div>
    {action && <div className="mt-8">{action}</div>}
  </main>
);
