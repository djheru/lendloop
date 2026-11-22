"use client";

import { useEffect } from "react";
import { ShellProblem } from "@/components/layout/shell-states";
import { Button } from "@/components/ui/button";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/** The last line of defense: a page that broke says so and offers a retry. */
const ErrorPage = ({ error, reset }: ErrorPageProps) => {
  useEffect(() => {
    console.error("A page failed to render", { message: error.message, digest: error.digest });
  }, [error]);

  return (
    <ShellProblem title="This page did not load" action={<Button onClick={reset}>Try again</Button>}>
      Something went wrong on our side. Your data is safe. Try again, and if it keeps happening, come back in
      a few minutes.
    </ShellProblem>
  );
};

export default ErrorPage;
