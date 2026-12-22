import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { today } from "./lib/dates";

/** A claim older than this belongs to a run that died before reporting. */
const CLAIM_TTL_MS = 15 * 60_000;

/** Overdue loans whose borrower has not been reminded today. */
export const due = internalQuery({
  args: {},
  handler: async (ctx) => {
    const day = today();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", day))
      .take(500);
    const rows = await Promise.all(
      loans.map(async (loan) => {
        const reminder = await ctx.db
          .query("reminders")
          .withIndex("by_loan_day", (q) => q.eq("loanId", loan._id).eq("day", day))
          .unique();
        if (reminder?.status === "sent") return null;
        const borrower = await ctx.db.get(loan.borrowerId);
        const tool = await ctx.db.get(loan.toolId);
        return {
          loanId: loan._id,
          day,
          borrowerName: borrower?.name ?? "Neighbor",
          borrowerEmail: borrower?.email ?? "",
          toolName: tool?.name ?? "a tool",
          endDate: loan.endDate,
        };
      }),
    );
    return rows.filter((row) => row !== null);
  },
});

/**
 * Idempotent on (loan, day). A run must claim a reminder ("sending") before it emails.
 * Mutations are serializable, so overlapping runs cannot both win the claim.
 * "sent" is final. "failed" and abandoned claims can be claimed again.
 */
export const record = internalMutation({
  args: {
    loanId: v.string(),
    day: v.string(),
    status: v.union(v.literal("sending"), v.literal("sent"), v.literal("failed")),
  },
  returns: v.union(v.literal("recorded"), v.literal("duplicate"), v.literal("unknown_loan")),
  handler: async (ctx, { day, status, ...args }) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    const loan = loanId && (await ctx.db.get(loanId));
    if (!loan) return "unknown_loan";
    const existing = await ctx.db
      .query("reminders")
      .withIndex("by_loan_day", (q) => q.eq("loanId", loan._id).eq("day", day))
      .unique();
    const abandoned = existing?.status === "sending" && Date.now() - existing.updatedAt > CLAIM_TTL_MS;
    if (existing?.status === "sent" || (existing?.status === status && !abandoned)) return "duplicate";
    // The loan may have been returned since the list was read.
    if (status === "sending" && loan.status !== "approved") return "duplicate";
    if (existing) await ctx.db.patch(existing._id, { status, updatedAt: Date.now() });
    else await ctx.db.insert("reminders", { loanId: loan._id, day, status, updatedAt: Date.now() });
    return "recorded";
  },
});

/** Idempotent on the n8n execution id. */
export const recordFailure = internalMutation({
  args: { executionId: v.string(), workflow: v.string(), node: v.string(), message: v.string() },
  returns: v.union(v.literal("recorded"), v.literal("duplicate")),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("workflowFailures")
      .withIndex("by_execution", (q) => q.eq("executionId", args.executionId))
      .first();
    if (existing) return "duplicate";
    await ctx.db.insert("workflowFailures", args);
    return "recorded";
  },
});
