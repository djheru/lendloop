import type { ReactNode } from "react";

interface LoanSectionProps {
  title: string;
  /** How many rows the section has. */
  count: number;
  /** What to say when the section has no rows. */
  empty: string;
  /** The rows, as `<li>` elements. */
  children: ReactNode;
}

/** A titled group of loan rows. An empty group says so in one line. */
export const LoanSection = ({ title, count, empty, children }: LoanSectionProps) => (
  <section className="mb-14">
    <h2 className="flex items-baseline gap-3 border-b-[1.5px] border-ink pb-2 font-display text-4xl leading-none font-extrabold uppercase">
      {title}
      {count > 0 && (
        <>
          <span aria-hidden="true" className="text-muted">
            {count}
          </span>
          <span className="sr-only">, {count} in total</span>
        </>
      )}
    </h2>
    {count === 0 ? <p className="py-5 text-muted">{empty}</p> : <ul>{children}</ul>}
  </section>
);
