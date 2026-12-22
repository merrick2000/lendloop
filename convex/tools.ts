import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { requireUser } from "./lib/auth";
import { category, condition } from "./lib/validators";
import { closeOpenRequests } from "./loans";

const fields = { name: v.string(), category, condition, description: v.string() };

function clean<T extends { name: string; description: string }>(input: T): T {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length < 2 || name.length > 80) throw new ConvexError("The name must be 2 to 80 characters long.");
  if (description.length > 500) throw new ConvexError("The description is limited to 500 characters.");
  return { ...input, name, description };
}

/** The tool if it is listed and belongs to the caller. Same error in both cases. */
async function requireOwnTool(ctx: MutationCtx, toolId: Id<"tools">): Promise<Doc<"tools">> {
  const user = await requireUser(ctx);
  const tool = await ctx.db.get(toolId);
  if (!tool || tool.removedAt || tool.ownerId !== user._id) throw new ConvexError("Tool not found.");
  return tool;
}

/** Public page. Returns name and category only: no id, no owner. */
export const listPublic = query({
  args: {},
  returns: v.array(v.object({ name: v.string(), category })),
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_removed", (q) => q.eq("removedAt", undefined))
      .order("desc")
      .take(60);
    return tools.map(({ name, category }) => ({ name, category }));
  },
});

/** `today` comes from the client and only drives the displayed status. */
export const list = query({
  args: { category: v.optional(category), today: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_category", (q) =>
        args.category
          ? q.eq("removedAt", undefined).eq("category", args.category)
          : q.eq("removedAt", undefined),
      )
      .order("desc")
      .take(100);
    return await Promise.all(
      tools.map(async (tool) => {
        const owner = await ctx.db.get(tool.ownerId);
        const approved = await ctx.db
          .query("loans")
          .withIndex("by_tool", (q) => q.eq("toolId", tool._id).eq("status", "approved"))
          .take(100);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          ownerName: owner?.name ?? "Neighbor",
          trustedLender: owner?.trustedLender ?? false,
          isMine: tool.ownerId === user._id,
          // An approved loan that has started holds the tool until it is returned.
          onLoan: approved.some((loan) => loan.startDate <= args.today),
          booked: approved.map(({ startDate, endDate }) => ({ startDate, endDate })),
        };
      }),
    );
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id).eq("removedAt", undefined))
      .order("desc")
      .take(100);
    return tools.map(({ _id, name, category, condition, description }) => ({
      _id,
      name,
      category,
      condition,
      description,
    }));
  },
});

export const create = mutation({
  args: fields,
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    return await ctx.db.insert("tools", { ...clean(args), ownerId: user._id });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...fields },
  returns: v.null(),
  handler: async (ctx, { toolId, ...args }) => {
    await requireOwnTool(ctx, toolId);
    await ctx.db.patch(toolId, clean(args));
    return null;
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, { toolId }) => {
    await requireOwnTool(ctx, toolId);
    const active = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId).eq("status", "approved"))
      .first();
    if (active) throw new ConvexError("This tool has an approved loan. Mark it as returned first.");
    await closeOpenRequests(ctx, toolId);
    await ctx.db.patch(toolId, { removedAt: Date.now() });
    return null;
  },
});
