"use client";

import { useMutation, usePaginatedQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { ToolCategory } from "@shared/catalog";
import { Pegboard, TAG_GRID_CLASS, TagGrid } from "@/components/board/pegboard";
import { ToolTag } from "@/components/board/tool-tag";
import { PageHeading } from "@/components/layout/app-header";
import { BorrowForm } from "@/components/tools/borrow-form";
import { describeAvailability, describeTool, ToolSummary } from "@/components/tools/tool-summary";
import { Button, buttonClass } from "@/components/ui/button";
import { CategoryFilter } from "@/components/ui/category-filter";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { TrustedMark } from "@/components/ui/trusted-mark";
import { todayLocal } from "@/lib/dates";
import { useNow } from "@/lib/use-now";
import { ListToolButton } from "../_shell/list-tool-button";

const PAGE_SIZE = 24;
const SKELETON_TAGS = 8;

export const BrowseScreen = () => {
  const now = useNow();
  const { notify } = useToast();
  const [category, setCategory] = useState<ToolCategory | null>(null);
  const [selectedId, setSelectedId] = useState<Id<"tools"> | null>(null);
  const { results, status, loadMore } = usePaginatedQuery(
    api.tools.browse,
    category === null ? {} : { category },
    {
      initialNumItems: PAGE_SIZE,
    },
  );
  const requestLoan = useMutation(api.loans.request);

  const selected = results.find((tool) => tool._id === selectedId) ?? null;
  const isLoading = status === "LoadingFirstPage";

  return (
    <>
      <PageHeading title="The board" action={<ListToolButton />}>
        Every tool your neighbors lend. A paper tag is free to borrow. An outline is out on loan.
      </PageHeading>

      <div className="mb-6">
        <CategoryFilter value={category} onChange={setCategory} />
      </div>

      <Pegboard framed className="min-h-80">
        {isLoading && (
          <ul aria-hidden="true" className={TAG_GRID_CLASS}>
            {Array.from({ length: SKELETON_TAGS }, (_, index) => (
              <li key={index} className="tag-shape tag-shadow relative min-h-[12.25rem] opacity-60" />
            ))}
          </ul>
        )}

        {!isLoading && results.length === 0 && (
          <div className="py-10 text-center">
            <p className="font-display text-4xl leading-none font-extrabold uppercase">No tools here yet</p>
            <p className="mt-2 text-chalk/85">
              {category === null
                ? "Hang up the first tool on the board."
                : "Nobody has listed a tool in this category."}
            </p>
          </div>
        )}

        {results.length > 0 && (
          <TagGrid label="All tools">
            {results.map((tool) => (
              <ToolTag
                key={tool._id}
                name={tool.name}
                category={tool.category}
                state={tool.onLoan === null ? "hanging" : "away"}
                onSelect={() => setSelectedId(tool._id)}
              >
                <span className="font-medium">
                  {tool.isMine ? "Your listing" : `From ${tool.owner.firstName}`}
                </span>
                {tool.owner.trustedLender && !tool.isMine && <TrustedMark />}
                {tool.onLoan !== null && <span className="font-semibold">{describeAvailability(tool)}</span>}
              </ToolTag>
            ))}
          </TagGrid>
        )}

        {status === "CanLoadMore" && (
          <div className="mt-10 flex justify-center">
            <Button onClick={() => loadMore(PAGE_SIZE)}>Show more tools</Button>
          </div>
        )}
      </Pegboard>

      <Dialog
        open={selected !== null}
        onClose={() => setSelectedId(null)}
        title={selected?.name ?? ""}
        description={selected ? describeTool(selected) : undefined}
      >
        {selected && (
          <div className="flex flex-col gap-7">
            <ToolSummary tool={selected} />
            {selected.isMine ? (
              <Link href="/listings" className={buttonClass("secondary", "md", "self-start")}>
                Manage your listings
              </Link>
            ) : (
              now !== null && (
                <div className="border-t border-line pt-6">
                  <h3 className="mb-4 font-display text-3xl leading-none font-extrabold uppercase">
                    Ask to borrow it
                  </h3>
                  <BorrowForm
                    // A new form for each tool, and when the tool's loan changes while the
                    // dialog is open, so the dates never come from an older state.
                    key={`${selected._id}:${selected.onLoan?.endDate ?? "free"}`}
                    today={todayLocal(new Date(now))}
                    onLoanUntil={selected.onLoan?.endDate ?? null}
                    onCancel={() => setSelectedId(null)}
                    onSubmit={async (dates) => {
                      await requestLoan({ toolId: selected._id, ...dates });
                      setSelectedId(null);
                      notify(`Your request is with ${selected.owner.firstName}.`);
                    }}
                  />
                </div>
              )
            )}
          </div>
        )}
      </Dialog>
    </>
  );
};
