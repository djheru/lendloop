import { preloadQuery } from "convex/nextjs";
import { connection } from "next/server";
import { Suspense } from "react";
import { api } from "@convex/_generated/api";
import { AvailableBoard } from "@/components/board/available-board";
import { Pegboard } from "@/components/board/pegboard";
import { ToolTag } from "@/components/board/tool-tag";
import { Wordmark } from "@/components/brand/wordmark";
import { HeaderAction, HeroAction } from "./_home/auth-actions";
import { ClientBoard, PreloadedBoard } from "./_home/live-board";

type PreloadedTools = Awaited<ReturnType<typeof preloadQuery<typeof api.tools.listAvailable>>>;

/** Returns `null` if the server cannot reach Convex. The browser then fetches the list itself. */
const preloadTools = async (): Promise<PreloadedTools | null> => {
  try {
    return await preloadQuery(api.tools.listAvailable);
  } catch (error) {
    console.error("The server could not preload the public board. The browser will fetch it.", { error });
    return null;
  }
};

/**
 * Fetches the public list on the server, so the first paint already shows
 * the tools. `connection()` marks this component as request-time work. It
 * sits inside `<Suspense>`, so it streams into the static page.
 */
const BoardLoader = async () => {
  await connection();
  const preloaded = await preloadTools();
  return preloaded === null ? <ClientBoard /> : <PreloadedBoard preloaded={preloaded} />;
};

const STEPS = [
  {
    title: "Ask",
    text: "Pick a tool on the board and ask for the days you need. The lender gets a message.",
    tag: { state: "hanging", note: "Free to borrow" },
  },
  {
    title: "Borrow",
    text: "The lender approves. The tag leaves the board, and its outline shows when the tool is due back.",
    tag: { state: "away", note: "Back Sunday" },
  },
  {
    title: "Return",
    text: "Bring it back. The lender marks it returned and the tag hangs on its peg again. If a tool is late, LendLoop reminds the borrower.",
    tag: { state: "hanging", note: "Free again" },
  },
] as const;

const HomePage = () => (
  <>
    <Pegboard>
      <header className="mx-auto flex max-w-[76rem] items-center justify-between gap-6 px-5 pt-6 sm:px-10">
        <Wordmark tone="board" />
        <HeaderAction />
      </header>

      <main id="main">
        <div className="@container mx-auto max-w-[76rem] px-5 pt-14 pb-16 sm:px-10 sm:pt-20 sm:pb-24">
          {/* The size follows the container, so each sentence keeps one line from tablet width up. */}
          <h1 className="font-display text-[clamp(3.25rem,9.1cqi,6.5rem)] leading-[0.86] font-black uppercase">
            Borrow what you need.
            <br />
            Lend what you don&rsquo;t.
          </h1>
          <div className="mt-9 flex flex-col gap-8 sm:mt-12 lg:flex-row lg:items-end lg:justify-between">
            <p className="max-w-prose text-[1.1875rem] leading-[1.5] text-chalk/90">
              Your street already owns a drill, a ladder, and a tent. LendLoop is the board where neighbors
              hang up the tools they can lend and ask for the ones they need.
            </p>
            <HeroAction />
          </div>
        </div>

        <div className="mx-auto max-w-[76rem] px-5 pb-20 sm:px-10 sm:pb-28">
          <Suspense fallback={<AvailableBoard tools={undefined} />}>
            <BoardLoader />
          </Suspense>
        </div>
      </main>
    </Pegboard>

    <section aria-labelledby="how-heading" className="mx-auto max-w-[76rem] px-5 py-20 sm:px-10 sm:py-28">
      <h2
        id="how-heading"
        className="font-display text-6xl leading-[0.9] font-extrabold uppercase sm:text-7xl"
      >
        How a loan goes
      </h2>
      <ol className="mt-12 grid gap-x-10 gap-y-14 md:grid-cols-3">
        {STEPS.map((step, index) => (
          <li key={step.title}>
            <Pegboard framed className="py-9!">
              <ul className="mx-auto w-44">
                <ToolTag name="Cordless drill" category="power-tools" state={step.tag.state}>
                  {step.tag.note}
                </ToolTag>
              </ul>
            </Pegboard>
            <h3 className="mt-6 flex items-baseline gap-3 font-display text-4xl leading-none font-extrabold uppercase">
              <span className="text-muted">{index + 1}</span>
              {step.title}
            </h3>
            <p className="mt-2 max-w-prose text-[1.0625rem] text-muted">{step.text}</p>
          </li>
        ))}
      </ol>
    </section>

    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-[76rem] flex-wrap items-center justify-between gap-4 px-5 py-8 sm:px-10">
        <Wordmark />
        <p className="text-sm text-muted">A tool-lending board for your neighborhood.</p>
      </div>
    </footer>
  </>
);

export default HomePage;
