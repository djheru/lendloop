import { v } from "convex/values";
import type { Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
  looksLikeLink,
  TOOL_DESCRIPTION_MAX_LENGTH,
  TOOL_NAME_MAX_LENGTH,
  TOOL_NAME_MIN_LENGTH,
} from "../../shared/catalog";
import type { ToolCategory, ToolCondition } from "../../shared/catalog";
import { toolAvailabilityValidator, toolCategoryValidator, toolConditionValidator } from "../validators";
import { isDemoNeighbor } from "./demoNeighbors";
import { appError } from "./errors";
import { enqueueLoanEvent } from "./notifications";

/** A cap on listings for each member. It bounds every owner query. */
export const MAX_LISTINGS_PER_USER = 50;

/** A cap on open requests for each tool. It bounds the loops below. */
export const MAX_PENDING_REQUESTS_PER_TOOL = 20;

export interface ToolInput {
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
}

const collapseWhitespace = (value: string): string => value.trim().replace(/\s+/g, " ");

/** Trims the text fields and rejects a value that is out of range. */
export const normalizeToolInput = (input: ToolInput): ToolInput => {
  const name = collapseWhitespace(input.name);
  if (name.length < TOOL_NAME_MIN_LENGTH || name.length > TOOL_NAME_MAX_LENGTH) {
    throw appError(
      "INVALID_ARGUMENT",
      `Give the tool a name of ${TOOL_NAME_MIN_LENGTH} to ${TOOL_NAME_MAX_LENGTH} characters.`,
      "name",
    );
  }

  // The name goes into the subject of emails to other members.
  if (looksLikeLink(name)) {
    throw appError("INVALID_ARGUMENT", "A tool name cannot contain a link or an email address.", "name");
  }

  const description = input.description.trim();
  if (description.length > TOOL_DESCRIPTION_MAX_LENGTH) {
    throw appError(
      "INVALID_ARGUMENT",
      `Keep the description to ${TOOL_DESCRIPTION_MAX_LENGTH} characters or fewer.`,
      "description",
    );
  }

  return { name, category: input.category, condition: input.condition, description };
};

/**
 * Loads a tool for a change by its owner. Every member can see every listing,
 * so "not yours" is `FORBIDDEN` and not `NOT_FOUND`.
 */
export const requireOwnedTool = async (
  ctx: QueryCtx,
  user: Doc<"users">,
  toolId: Id<"tools">,
): Promise<Doc<"tools">> => {
  const tool = await ctx.db.get("tools", toolId);
  if (tool === null) throw appError("NOT_FOUND", "This listing no longer exists.");
  if (tool.ownerId !== user._id) throw appError("FORBIDDEN", "You can change only your own listings.");
  return tool;
};

export interface DeleteToolOptions {
  /**
   * An owner must take the tool back first, so this is `false` for an owner.
   * An admin removes a listing in any state, so this is `true` for an admin.
   */
  closeActiveLoan: boolean;
}

/**
 * Deletes a listing and closes everything that points at it, in one
 * transaction: open requests become `declined` and their borrowers hear about
 * it. Loan history keeps the tool name.
 */
export const deleteToolAndCloseLoans = async (
  ctx: MutationCtx,
  tool: Doc<"tools">,
  options: DeleteToolOptions,
): Promise<void> => {
  const now = Date.now();

  if (tool.activeLoan !== undefined) {
    if (!options.closeActiveLoan) {
      throw appError(
        "CONFLICT",
        "This tool is on loan. Mark the loan as returned before you delete the listing.",
      );
    }
    await ctx.db.patch("loans", tool.activeLoan.loanId, {
      status: "cancelled",
      closedReason: "listing_removed",
      decidedAt: now,
    });
  }

  const openRequests = await ctx.db
    .query("loans")
    .withIndex("by_toolId_and_status", (q) => q.eq("toolId", tool._id).eq("status", "requested"))
    .take(MAX_PENDING_REQUESTS_PER_TOOL);

  for (const request of openRequests) {
    await ctx.db.patch("loans", request._id, {
      status: "declined",
      closedReason: "listing_removed",
      decidedAt: now,
    });
    await enqueueLoanEvent(ctx, {
      loanId: request._id,
      recipientId: request.borrowerId,
      template: "loan.declined",
    });
  }

  await ctx.db.delete("tools", tool._id);

  const owner = await ctx.db.get("users", tool.ownerId);
  if (owner !== null) {
    await ctx.db.patch("users", owner._id, { listingCount: Math.max(0, owner.listingCount - 1) });
  }
};

/** What a signed-in member sees of a listing. The owner appears by first name only. */
export const toolViewValidator = v.object({
  _id: v.id("tools"),
  name: v.string(),
  category: toolCategoryValidator,
  condition: toolConditionValidator,
  description: v.string(),
  availability: toolAvailabilityValidator,
  onLoan: v.union(
    v.null(),
    v.object({
      /** The day the tool is due back. Not the start date and not the borrower: nobody else needs them. */
      endDate: v.string(),
      /** True if the person who reads this is the borrower. */
      toViewer: v.boolean(),
    }),
  ),
  owner: v.object({
    firstName: v.string(),
    trustedLender: v.boolean(),
    /** True for a demo neighbor of the seed, who answers a request by itself. */
    demo: v.boolean(),
  }),
  isMine: v.boolean(),
});

export type ToolView = Infer<typeof toolViewValidator>;

const FORMER_MEMBER = { firstName: "A former member", trustedLender: false, demo: false } as const;

/** Builds the member view of a page of tools. Reads each owner one time. */
export const toToolViews = async (
  ctx: QueryCtx,
  tools: Doc<"tools">[],
  viewer: Doc<"users">,
): Promise<ToolView[]> => {
  const ownerIds = [...new Set(tools.map((tool) => tool.ownerId))];
  const owners = await Promise.all(ownerIds.map((ownerId) => ctx.db.get("users", ownerId)));
  const ownerById = new Map(ownerIds.map((ownerId, index) => [ownerId, owners[index]]));

  return tools.map((tool) => {
    const owner = ownerById.get(tool.ownerId);
    return {
      _id: tool._id,
      name: tool.name,
      category: tool.category,
      condition: tool.condition,
      description: tool.description,
      availability: tool.availability,
      onLoan:
        tool.activeLoan === undefined
          ? null
          : {
              endDate: tool.activeLoan.endDate,
              toViewer: tool.activeLoan.borrowerId === viewer._id,
            },
      owner: owner
        ? { firstName: owner.firstName, trustedLender: owner.trustedLender, demo: isDemoNeighbor(owner) }
        : FORMER_MEMBER,
      isMine: tool.ownerId === viewer._id,
    };
  });
};
