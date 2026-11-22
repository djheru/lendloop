import Link from "next/link";
import { ShellProblem } from "@/components/layout/shell-states";
import { buttonClass } from "@/components/ui/button";

const NotFoundPage = () => (
  <ShellProblem
    title="Nothing hangs here"
    action={
      <Link href="/" className={buttonClass("primary")}>
        Back to LendLoop
      </Link>
    }
  >
    This page does not exist. The link may be old, or the address may have a typo.
  </ShellProblem>
);

export default NotFoundPage;
