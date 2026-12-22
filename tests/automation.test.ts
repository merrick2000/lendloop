import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { SIGNATURE_HEADER, sign, verify } from "../convex/lib/hmac";
import { day, setup } from "./setup";

const OUT = "convex-to-n8n-test-secret";
const IN = "n8n-to-convex-test-secret";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubEnv("N8N_WEBHOOK_URL", "http://n8n.test/webhook/lendloop-events");
  vi.stubEnv("CONVEX_TO_N8N_SECRET", OUT);
  vi.stubEnv("N8N_TO_CONVEX_SECRET", IN);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Harness = Awaited<ReturnType<typeof setup>>;

async function call(t: Harness["t"], method: string, path: string, body?: unknown, secret = IN, now?: number) {
  const raw = body === undefined ? "" : JSON.stringify(body);
  return await t.fetch(path, {
    method,
    headers: { [SIGNATURE_HEADER]: await sign(secret, `${method}.${path}.${raw}`, now) },
    ...(raw ? { body: raw } : {}),
  });
}

/** An approved loan that ended yesterday. */
const overdue = ({ t, toolId }: Harness) =>
  t.run(async (ctx): Promise<Id<"loans">> => {
    const users = await ctx.db.query("users").collect();
    const id = (name: string) => users.find((u) => u.name === name)!._id;
    return await ctx.db.insert("loans", {
      toolId,
      ownerId: id("owner"),
      borrowerId: id("borrower"),
      startDate: day(-5),
      endDate: day(-1),
      status: "approved",
    });
  });

test("signatures reject tampering, wrong secrets, stale timestamps and junk", async () => {
  const header = await sign(OUT, "body");
  expect(await verify(OUT, "body", header)).toBe(true);
  expect(await verify(OUT, "body2", header)).toBe(false);
  expect(await verify(IN, "body", header)).toBe(false);
  expect(await verify(OUT, "body", header, Date.now() + 301_000)).toBe(false);
  expect(await verify(OUT, "body", null)).toBe(false);
  expect(await verify(OUT, "body", "t=1,v1=zz")).toBe(false);
});

test("a request sends one signed, minimal webhook", async () => {
  const h = await setup();
  const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response("ok"));
  vi.stubGlobal("fetch", fetchMock);
  await h.borrower.mutation(api.loans.request, { toolId: h.toolId, startDate: day(1), endDate: day(2) });
  await h.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const init = fetchMock.mock.calls[0][1];
  const body = init.body as string;
  expect(await verify(OUT, body, new Headers(init.headers).get(SIGNATURE_HEADER))).toBe(true);
  expect(Object.keys(JSON.parse(body)).sort()).toEqual(
    ["endDate", "eventId", "kind", "recipientEmail", "recipientName", "startDate", "toolName"],
  );
  expect(body).toContain("owner@example.com");
  expect(body).not.toContain("borrower");
  expect((await h.owner.query(api.loans.incoming, {}))[0].activity[0].status).toBe("delivered");
});

test("delivery retries, then fails visibly, and an admin can retry it", async () => {
  const h = await setup();
  const fetchMock = vi.fn(async () => new Response("down", { status: 500 }));
  vi.stubGlobal("fetch", fetchMock);
  await h.borrower.mutation(api.loans.request, { toolId: h.toolId, startDate: day(1), endDate: day(2) });
  await h.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(fetchMock).toHaveBeenCalledTimes(5);
  const { events } = await h.admin.query(api.admin.failures, {});
  expect(events).toMatchObject([{ attempts: 5, lastError: "n8n answered 500" }]);

  fetchMock.mockImplementation(async () => new Response("ok"));
  await h.admin.mutation(api.admin.retryEvent, { eventId: events[0]._id });
  await h.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await h.admin.query(api.admin.failures, {})).events).toEqual([]);
});

test("n8n endpoints refuse unsigned, mis-signed and replayed-late calls", async () => {
  const { t } = await setup();
  expect((await t.fetch("/n8n/overdue", { method: "GET" })).status).toBe(401);
  expect((await call(t, "GET", "/n8n/overdue", undefined, OUT)).status).toBe(401);
  expect((await call(t, "GET", "/n8n/overdue", undefined, IN, Date.now() - 600_000)).status).toBe(401);
  expect((await call(t, "GET", "/n8n/overdue")).status).toBe(200);
});

test("reminder write-back is idempotent and stops further reminders that day", async () => {
  const h = await setup();
  const loanId = await overdue(h);
  const due = async () => (await (await call(h.t, "GET", "/n8n/overdue")).json()).loans;
  const write = async (status: string) =>
    (await (await call(h.t, "POST", "/n8n/reminders", { loanId, day: day(0), status })).json()).result;

  expect(await due()).toHaveLength(1);
  expect(await write("sending")).toBe("recorded");
  expect(await write("sending")).toBe("duplicate"); // an overlapping run loses the claim
  expect(await write("failed")).toBe("recorded");
  expect(await due()).toHaveLength(1); // a failed reminder stays due
  expect(await write("sending")).toBe("recorded"); // and can be claimed again
  expect(await write("sent")).toBe("recorded");
  expect(await write("sent")).toBe("duplicate");
  expect(await write("failed")).toBe("duplicate"); // "sent" is final
  expect(await due()).toHaveLength(0);
  expect(await h.t.run((ctx) => ctx.db.query("reminders").collect())).toHaveLength(1);
});

test("write-back validates its input", async () => {
  const { t } = await setup();
  const post = async (body: unknown) => (await call(t, "POST", "/n8n/reminders", body)).status;
  expect(await post({ loanId: "nope", day: day(0), status: "sent" })).toBe(404);
  expect(await post({ loanId: "nope", day: "today", status: "sent" })).toBe(400);
  expect(await post({ loanId: "nope", day: day(0), status: "maybe" })).toBe(400);
});

test("a failed run is stored once", async () => {
  const h = await setup();
  const failure = { executionId: "42", workflow: "Overdue reminders", node: "Send", message: "SMTP down" };
  await call(h.t, "POST", "/n8n/failures", failure);
  await call(h.t, "POST", "/n8n/failures", failure);
  expect((await h.admin.query(api.admin.failures, {})).runs).toHaveLength(1);
  await h.t.mutation(internal.users.setRole, { email: "admin@example.com", role: "user" });
  await expect(h.admin.query(api.admin.failures, {})).rejects.toThrow("Admins only");
});
