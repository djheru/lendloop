import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import { publicQuery, userMutation, userQuery } from "./functions";
import { appError } from "./model/errors";
import { requireBoundedPage, requireBoundedResult } from "./model/pagination";
import { consumeRateLimit } from "./model/rateLimits";
import {
  deleteToolAndCloseLoans,
  MAX_LISTINGS_PER_USER,
  normalizeToolInput,
  requireOwnedTool,
  toolViewValidator,
  toToolViews,
} from "./model/tools";
import { toolCategoryValidator, toolConditionValidator } from "./validators";

/** How many tools the public page shows. */
export const PUBLIC_TOOL_LIMIT = 60;

const toolInputFields = {
  name: v.string(),
  category: toolCategoryValidator,
  condition: toolConditionValidator,
  description: v.string(),
};

/**
 * The public page. Anyone on the internet can call this query, so it returns
 * the name and the category of each available tool and nothing else: no ID,
 * no owner, no description. The `returns` validator enforces that shape.
 */
export const listAvailable = publicQuery({
  args: {},
  returns: v.array(v.object({ name: v.string(), category: toolCategoryValidator })),
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_availability", (q) => q.eq("availability", "available"))
      .order("desc")
      .take(PUBLIC_TOOL_LIMIT);
    return tools.map(({ name, category }) => ({ name, category }));
  },
});

/** Every listing with its availability, newest first, for signed-in members. */
export const browse = userQuery({
  args: { paginationOpts: paginationOptsValidator, category: v.optional(toolCategoryValidator) },
  returns: paginationResultValidator(toolViewValidator),
  handler: async (ctx, { paginationOpts, category }) => {
    requireBoundedPage(paginationOpts);
    const result = requireBoundedResult(
      category === undefined
        ? await ctx.db.query("tools").order("desc").paginate(paginationOpts)
        : await ctx.db
            .query("tools")
            .withIndex("by_category", (q) => q.eq("category", category))
            .order("desc")
            .paginate(paginationOpts),
    );
    return { ...result, page: await toToolViews(ctx, result.page, ctx.user) };
  },
});

/** The caller's own listings, newest first. */
export const listMine = userQuery({
  args: {},
  returns: v.array(toolViewValidator),
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_ownerId", (q) => q.eq("ownerId", ctx.user._id))
      .order("desc")
      .take(MAX_LISTINGS_PER_USER);
    return await toToolViews(ctx, tools, ctx.user);
  },
});

/** List a tool. The caller becomes its owner. */
export const create = userMutation({
  args: toolInputFields,
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const input = normalizeToolInput(args);
    if (ctx.user.listingCount >= MAX_LISTINGS_PER_USER) {
      throw appError("LIMIT_REACHED", `You can list ${MAX_LISTINGS_PER_USER} tools at most.`);
    }
    // The cap above counts current listings. This one counts every new
    // listing, so a member cannot list and delete in a loop.
    await consumeRateLimit(ctx, "createTool", ctx.user._id);
    const toolId = await ctx.db.insert("tools", {
      ...input,
      ownerId: ctx.user._id,
      availability: "available",
    });
    await ctx.db.patch("users", ctx.user._id, { listingCount: ctx.user.listingCount + 1 });
    return toolId;
  },
});

/** Change the details of the caller's own listing. */
export const update = userMutation({
  args: { toolId: v.id("tools"), ...toolInputFields },
  returns: v.null(),
  handler: async (ctx, { toolId, ...fields }) => {
    const tool = await requireOwnedTool(ctx, ctx.user, toolId);
    await ctx.db.patch("tools", tool._id, normalizeToolInput(fields));
    return null;
  },
});

/** Delete the caller's own listing. Open requests for it are declined. */
export const remove = userMutation({
  args: { toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, { toolId }) => {
    const tool = await requireOwnedTool(ctx, ctx.user, toolId);
    await deleteToolAndCloseLoans(ctx, tool, { closeActiveLoan: false });
    return null;
  },
});
