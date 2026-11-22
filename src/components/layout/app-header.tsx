import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/brand/wordmark";
import { cx } from "@/lib/cx";

export interface NavItem {
  href: string;
  label: string;
  /** A count next to the label, for example the requests that wait for an answer. */
  count?: number;
}

interface AppHeaderProps {
  items: readonly NavItem[];
  /** The path of the page that is open. */
  currentPath: string;
  /** The account menu. */
  account: ReactNode;
}

const isCurrent = (href: string, currentPath: string): boolean =>
  currentPath === href || currentPath.startsWith(`${href}/`);

/** The bar at the top of every signed-in page: the board continues as a strip. */
export const AppHeader = ({ items, currentPath, account }: AppHeaderProps) => (
  <header className="pegboard on-board text-chalk">
    <div className="mx-auto flex max-w-[76rem] items-center justify-between gap-6 px-5 pt-4 sm:px-10">
      <Link href="/browse" aria-label="LendLoop, the board">
        <Wordmark tone="board" />
      </Link>
      <div className="flex min-h-10 items-center">{account}</div>
    </div>
    <nav aria-label="Main" className="mx-auto max-w-[76rem] overflow-x-auto px-5 sm:px-10">
      <ul className="flex gap-1 pt-3">
        {items.map((item) => {
          const current = isCurrent(item.href, currentPath);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={cx(
                  "flex min-h-11 items-center gap-2 border-b-[3px] px-3 text-[0.95rem] font-semibold whitespace-nowrap",
                  current ? "border-signal text-chalk" : "border-transparent text-chalk/75 hover:text-chalk",
                )}
              >
                {item.label}
                {item.count !== undefined && item.count > 0 && (
                  <>
                    <span
                      aria-hidden="true"
                      className="grid h-5 min-w-5 place-items-center rounded-full bg-signal px-1.5 text-xs font-bold text-ink"
                    >
                      {item.count}
                    </span>
                    <span className="sr-only">, {item.count} waiting</span>
                  </>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  </header>
);

interface PageHeadingProps {
  title: string;
  /** One sentence under the title. */
  children?: ReactNode;
  /** The main action of the page. */
  action?: ReactNode;
}

export const PageHeading = ({ title, children, action }: PageHeadingProps) => (
  <div className="mb-10 flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
    <div>
      <h1 className="font-display text-6xl leading-[0.9] font-extrabold uppercase sm:text-7xl">{title}</h1>
      {children && <p className="mt-3 max-w-prose text-[1.0625rem] text-muted">{children}</p>}
    </div>
    {action}
  </div>
);
