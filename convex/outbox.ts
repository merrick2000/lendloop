import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { SIGNATURE_HEADER, sign } from "./lib/hmac";

/** Waits before attempts 2 to 5. After that the event is marked as failed. */
const RETRY_DELAYS_MS = [30_000, 120_000, 600_000, 3_600_000];

/**
 * Records the event in the caller's transaction, then schedules the delivery.
 * If the mutation rolls back, neither the row nor the job exists.
 */
export async function enqueue(
  ctx: MutationCtx,
  event: { loanId: Id<"loans">; recipientId: Id<"users">; kind: Doc<"outbox">["kind"] },
) {
  const eventId = await ctx.db.insert("outbox", { ...event, status: "pending", attempts: 0 });
  await ctx.scheduler.runAfter(0, internal.outbox.deliver, { eventId });
}

/** The only fields that leave for n8n. The other party is never named. */
export const payload = internalQuery({
  args: { eventId: v.id("outbox") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status !== "pending") return null;
    const loan = await ctx.db.get(event.loanId);
    const recipient = await ctx.db.get(event.recipientId);
    const tool = loan && (await ctx.db.get(loan.toolId));
    return {
      eventId,
      kind: event.kind,
      recipientName: recipient?.name ?? "Neighbor",
      recipientEmail: recipient?.email ?? null,
      toolName: tool?.name ?? "your tool",
      startDate: loan?.startDate ?? "",
      endDate: loan?.endDate ?? "",
    };
  },
});

export const deliver = internalAction({
  args: { eventId: v.id("outbox") },
  returns: v.null(),
  handler: async (ctx, { eventId }) => {
    const data = await ctx.runQuery(internal.outbox.payload, { eventId });
    if (!data) return null;
    let error: string | undefined;
    try {
      const url = process.env.N8N_WEBHOOK_URL;
      const secret = process.env.CONVEX_TO_N8N_SECRET;
      if (!url || !secret) throw new Error("n8n is not configured");
      if (!data.recipientEmail) throw new Error("recipient has no email");
      const body = JSON.stringify(data);
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", [SIGNATURE_HEADER]: await sign(secret, body) },
        body,
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error(`n8n answered ${response.status}`);
    } catch (e) {
      error = e instanceof Error ? e.message : "unknown error";
    }
    await ctx.runMutation(internal.outbox.settle, { eventId, error });
    return null;
  },
});

export const settle = internalMutation({
  args: { eventId: v.id("outbox"), error: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { eventId, error }) => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status !== "pending") return null;
    const attempts = event.attempts + 1;
    if (error === undefined) {
      await ctx.db.patch(eventId, {
        status: "delivered",
        attempts,
        lastError: undefined,
        settledAt: Date.now(),
      });
      return null;
    }
    const delay = RETRY_DELAYS_MS[attempts - 1];
    if (delay === undefined) {
      await ctx.db.patch(eventId, { status: "failed", attempts, lastError: error, settledAt: Date.now() });
    } else {
      await ctx.db.patch(eventId, { attempts, lastError: error });
      await ctx.scheduler.runAfter(delay, internal.outbox.deliver, { eventId });
    }
    return null;
  },
});

/** Puts a failed event back in the queue. Called by the admin screen. */
export async function requeue(ctx: MutationCtx, eventId: Id<"outbox">) {
  await ctx.db.patch(eventId, { status: "pending", attempts: 0, settledAt: undefined });
  await ctx.scheduler.runAfter(0, internal.outbox.deliver, { eventId });
}
