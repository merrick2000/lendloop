import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction, type ActionCtx } from "./_generated/server";
import { SIGNATURE_HEADER, verify } from "./lib/hmac";

const http = httpRouter();
const MAX_BODY = 10_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

/** Nothing runs before the signature over method, path and raw body is verified. */
const signed = (handler: (ctx: ActionCtx, body: Record<string, unknown>) => Promise<Response>) =>
  httpAction(async (ctx, request) => {
    const secret = process.env.N8N_TO_CONVEX_SECRET;
    if (!secret) return json({ error: "not configured" }, 503);
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ error: "too large" }, 413);
    const message = `${request.method}.${new URL(request.url).pathname}.${raw}`;
    if (!(await verify(secret, message, request.headers.get(SIGNATURE_HEADER)))) {
      return json({ error: "invalid signature" }, 401);
    }
    let body: unknown = {};
    try {
      if (raw) body = JSON.parse(raw);
    } catch {
      return json({ error: "invalid json" }, 400);
    }
    if (typeof body !== "object" || body === null) return json({ error: "invalid body" }, 400);
    return await handler(ctx, body as Record<string, unknown>);
  });

const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

http.route({
  path: "/n8n/overdue",
  method: "GET",
  handler: signed(async (ctx) => json({ loans: await ctx.runQuery(internal.reminders.due, {}) })),
});

http.route({
  path: "/n8n/reminders",
  method: "POST",
  handler: signed(async (ctx, body) => {
    const { loanId, day, status } = body;
    if (
      typeof loanId !== "string" ||
      typeof day !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      (status !== "sending" && status !== "sent" && status !== "failed")
    ) {
      return json({ error: "invalid body" }, 400);
    }
    const result = await ctx.runMutation(internal.reminders.record, { loanId, day, status });
    return json({ result }, result === "unknown_loan" ? 404 : 200);
  }),
});

http.route({
  path: "/n8n/failures",
  method: "POST",
  handler: signed(async (ctx, body) => {
    const executionId = text(body.executionId, 100);
    if (!executionId) return json({ error: "invalid body" }, 400);
    const result = await ctx.runMutation(internal.reminders.recordFailure, {
      executionId,
      workflow: text(body.workflow, 200),
      node: text(body.node, 200),
      message: text(body.message, 500),
    });
    return json({ result });
  }),
});

export default http;
