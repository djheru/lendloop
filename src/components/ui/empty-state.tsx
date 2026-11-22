import type { ReactNode } from "react";

interface EmptyStateProps {
  title: string;
  children: ReactNode;
  /** The one thing to do next. */
  action?: ReactNode;
}

/** An empty list says what belongs here and how to put it there. */
export const EmptyState = ({ title, children, action }: EmptyStateProps) => (
  <div className="rounded-[4px] border-[1.5px] border-dashed border-line px-6 py-10 text-center">
    <h3 className="font-display text-3xl leading-none font-extrabold uppercase">{title}</h3>
    <p className="mx-auto mt-2 max-w-prose text-muted">{children}</p>
    {action && <div className="mt-5 flex justify-center">{action}</div>}
  </div>
);
