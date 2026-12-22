import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { closeOpenRequests, describeLoan } from "./loans";
import { requeue } from "./outbox";

export const loans = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.db.query("loans").order("desc").take(100);
    return await Promise.all(rows.map((loan) => describeLoan(ctx, loan)));
  },
});

/** Emails are left out: moderation does not need them. */
export const lenders = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").order("desc").take(200);
    return users.map(({ _id, name, trustedLender }) => ({ _id, name, trustedLender }));
  },
});

export const failures = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const events = await ctx.db
      .query("outbox")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .order("desc")
      .take(20);
    const runs = await ctx.db.query("workflowFailures").order("desc").take(20);
    return {
      events: events.map(({ _id, kind, lastError, attempts }) => ({ _id, kind, lastError, attempts })),
      runs: runs.map(({ _id, _creationTime, workflow, node, message }) => ({
        _id,
        at: _creationTime,
        workflow,
        node,
        message,
      })),
    };
  },
});

export const removeTool = mutation({
  args: { toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, { toolId }) => {
    const admin = await requireAdmin(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removedAt) throw new ConvexError("Tool not found.");
    await closeOpenRequests(ctx, toolId);
    await ctx.db.patch(toolId, { removedAt: Date.now() });
    await ctx.db.insert("auditLog", { actorId: admin._id, action: "tool.remove", targetId: toolId });
    return null;
  },
});

export const setTrusted = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { userId, trusted }) => {
    const admin = await requireAdmin(ctx);
    if (!(await ctx.db.get(userId))) throw new ConvexError("User not found.");
    await ctx.db.patch(userId, { trustedLender: trusted });
    await ctx.db.insert("auditLog", {
      actorId: admin._id,
      action: trusted ? "lender.trust" : "lender.untrust",
      targetId: userId,
    });
    return null;
  },
});

export const retryEvent = mutation({
  args: { eventId: v.id("outbox") },
  returns: v.null(),
  handler: async (ctx, { eventId }) => {
    const admin = await requireAdmin(ctx);
    const event = await ctx.db.get(eventId);
    if (event?.status !== "failed") throw new ConvexError("Only failed events can be retried.");
    await requeue(ctx, eventId);
    await ctx.db.insert("auditLog", { actorId: admin._id, action: "event.retry", targetId: eventId });
    return null;
  },
});
