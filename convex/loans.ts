import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireUser } from "./lib/auth";
import { assertLoanRange } from "./lib/dates";
import { enqueue } from "./outbox";

type Status = Doc<"loans">["status"];
type Party = "owner" | "borrower";

/** Every allowed status change, and who may make it. Anything else is refused. */
const TRANSITIONS: Record<
  "approved" | "declined" | "cancelled" | "returned",
  { from: Status; by: Party; notify: Party }
> = {
  approved: { from: "requested", by: "owner", notify: "borrower" },
  declined: { from: "requested", by: "owner", notify: "borrower" },
  cancelled: { from: "requested", by: "borrower", notify: "owner" },
  returned: { from: "approved", by: "owner", notify: "borrower" },
};

const partyId = (loan: Doc<"loans">, party: Party) =>
  party === "owner" ? loan.ownerId : loan.borrowerId;

/** Serializable mutations make this check safe against concurrent approvals. */
async function assertFree(ctx: QueryCtx, toolId: Id<"tools">, startDate: string, endDate: string) {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
  if (approved.some((loan) => loan.startDate <= endDate && startDate <= loan.endDate)) {
    throw new ConvexError("The tool is already booked for these dates.");
  }
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  returns: v.id("loans"),
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removedAt) throw new ConvexError("Tool not found.");
    if (tool.ownerId === user._id) throw new ConvexError("This is your own tool.");
    assertLoanRange(startDate, endDate);
    await assertFree(ctx, toolId, startDate, endDate);

    const open = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId).eq("status", "requested"))
      .collect();
    if (open.some((loan) => loan.borrowerId === user._id)) {
      throw new ConvexError("You already have an open request for this tool.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: user._id,
      startDate,
      endDate,
      status: "requested",
    });
    await enqueue(ctx, { loanId, recipientId: tool.ownerId, kind: "loan.requested" });
    return loanId;
  },
});

export const setStatus = mutation({
  args: {
    loanId: v.id("loans"),
    status: v.union(
      v.literal("approved"),
      v.literal("declined"),
      v.literal("cancelled"),
      v.literal("returned"),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { loanId, status }) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    const rule = TRANSITIONS[status];
    // Same answer for "missing" and "not yours", so ids cannot be probed.
    if (!loan || partyId(loan, rule.by) !== user._id) throw new ConvexError("Request not found.");
    if (loan.status !== rule.from) throw new ConvexError(`This request is already ${loan.status}.`);
    if (status === "approved") await assertFree(ctx, loan.toolId, loan.startDate, loan.endDate);

    await ctx.db.patch(loanId, {
      status,
      ...(status === "returned" ? { returnedAt: Date.now() } : {}),
    });
    await enqueue(ctx, {
      loanId,
      recipientId: partyId(loan, rule.notify),
      kind: `loan.${status}`,
    });
    return null;
  },
});

/** Declines pending requests when their tool leaves the board. */
export async function closeOpenRequests(ctx: MutationCtx, toolId: Id<"tools">) {
  const open = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId).eq("status", "requested"))
    .collect();
  for (const loan of open) {
    await ctx.db.patch(loan._id, { status: "declined" });
    await enqueue(ctx, { loanId: loan._id, recipientId: loan.borrowerId, kind: "loan.declined" });
  }
}

/** What the loan cards show, including recent automation activity. */
export async function describeLoan(ctx: QueryCtx, loan: Doc<"loans">) {
  const [tool, owner, borrower, events, reminders] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.ownerId),
    ctx.db.get(loan.borrowerId),
    ctx.db.query("outbox").withIndex("by_loan", (q) => q.eq("loanId", loan._id)).order("desc").take(3),
    ctx.db.query("reminders").withIndex("by_loan_day", (q) => q.eq("loanId", loan._id)).order("desc").take(3),
  ]);
  const activity = [
    ...events.map((e) => ({
      label: `${e.kind.replace("loan.", "")} notification`,
      status: e.status as string,
      at: e.settledAt ?? e._creationTime,
    })),
    ...reminders.map((r) => ({ label: "overdue reminder", status: r.status as string, at: r.updatedAt })),
  ];
  return {
    _id: loan._id,
    toolName: tool?.name ?? "Removed tool",
    ownerName: owner?.name ?? "Neighbor",
    borrowerName: borrower?.name ?? "Neighbor",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    activity: activity.sort((a, b) => b.at - a.at).slice(0, 3),
  };
}

export const outgoing = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .take(50);
    return await Promise.all(loans.map((loan) => describeLoan(ctx, loan)));
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(50);
    return await Promise.all(loans.map((loan) => describeLoan(ctx, loan)));
  },
});
