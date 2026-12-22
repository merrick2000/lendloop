import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { day, drill, setup } from "./setup";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => void vi.useRealTimers());

test("the public list exposes the name and category only", async () => {
  const { t } = await setup();
  expect(await t.query(api.tools.listPublic, {})).toEqual([{ name: drill.name, category: drill.category }]);
});

test("signed-out callers are refused", async () => {
  const { t, toolId } = await setup();
  await expect(t.query(api.tools.list, { today: day(0) })).rejects.toThrow("sign in");
  await expect(t.mutation(api.tools.create, drill)).rejects.toThrow("sign in");
  await expect(
    t.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) }),
  ).rejects.toThrow("sign in");
});

test("only the owner can edit or delete a listing, admins included", async () => {
  const { toolId, stranger, admin, owner } = await setup();
  for (const person of [stranger, admin]) {
    await expect(person.mutation(api.tools.update, { toolId, ...drill })).rejects.toThrow("not found");
    await expect(person.mutation(api.tools.remove, { toolId })).rejects.toThrow("not found");
  }
  await owner.mutation(api.tools.update, { toolId, ...drill, name: "Hammer drill" });
  expect((await owner.query(api.tools.mine, {}))[0].name).toBe("Hammer drill");
});

test("only the owner decides, and only the borrower cancels", async () => {
  const { toolId, borrower, stranger, owner } = await setup();
  const loanId = await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(3) });
  for (const person of [borrower, stranger]) {
    await expect(person.mutation(api.loans.setStatus, { loanId, status: "approved" })).rejects.toThrow("not found");
  }
  await expect(owner.mutation(api.loans.setStatus, { loanId, status: "cancelled" })).rejects.toThrow("not found");
  await owner.mutation(api.loans.setStatus, { loanId, status: "approved" });
  await expect(owner.mutation(api.loans.setStatus, { loanId, status: "declined" })).rejects.toThrow("already approved");
  await owner.mutation(api.loans.setStatus, { loanId, status: "returned" });
  expect((await borrower.query(api.loans.outgoing, {}))[0].status).toBe("returned");
  expect(await stranger.query(api.loans.outgoing, {})).toEqual([]);
  expect(await stranger.query(api.loans.incoming, {})).toEqual([]);
});

test("overlapping loans cannot both be approved", async () => {
  const { toolId, borrower, stranger, owner } = await setup();
  const first = await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(5) });
  const second = await stranger.mutation(api.loans.request, { toolId, startDate: day(5), endDate: day(7) });
  await owner.mutation(api.loans.setStatus, { loanId: first, status: "approved" });
  await expect(owner.mutation(api.loans.setStatus, { loanId: second, status: "approved" })).rejects.toThrow("booked");
});

test("invalid ranges and self-borrowing are refused", async () => {
  const { toolId, borrower, owner } = await setup();
  const ask = (startDate: string, endDate: string) =>
    borrower.mutation(api.loans.request, { toolId, startDate, endDate });
  await expect(ask(day(-1), day(1))).rejects.toThrow("past");
  await expect(ask(day(3), day(2))).rejects.toThrow("before");
  await expect(ask(day(1), day(90))).rejects.toThrow("60 days");
  await expect(ask("2099-02-31", "2099-03-01")).rejects.toThrow("Invalid date");
  await expect(
    owner.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) }),
  ).rejects.toThrow("own tool");
});

test("admin functions refuse regular users", async () => {
  const { toolId, owner, t } = await setup();
  const ownerId = (await owner.query(api.users.me, {}))!._id;
  for (const caller of [owner, t]) {
    await expect(caller.query(api.admin.loans, {})).rejects.toThrow();
    await expect(caller.query(api.admin.lenders, {})).rejects.toThrow();
    await expect(caller.query(api.admin.failures, {})).rejects.toThrow();
    await expect(caller.mutation(api.admin.removeTool, { toolId })).rejects.toThrow();
    await expect(caller.mutation(api.admin.setTrusted, { userId: ownerId, trusted: true })).rejects.toThrow();
  }
});

test("an admin removes a listing, trusts a lender, and both are audited", async () => {
  const { t, toolId, owner, admin, borrower } = await setup();
  const ownerId = (await owner.query(api.users.me, {}))!._id;
  await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
  await admin.mutation(api.admin.setTrusted, { userId: ownerId, trusted: true });
  expect((await borrower.query(api.tools.list, { today: day(0) }))[0].trustedLender).toBe(true);
  await admin.mutation(api.admin.removeTool, { toolId });
  expect(await t.query(api.tools.listPublic, {})).toEqual([]);
  expect((await borrower.query(api.loans.outgoing, {}))[0].status).toBe("declined");
  const log = await t.run((ctx) => ctx.db.query("auditLog").collect());
  expect(log.map((row) => row.action)).toEqual(["lender.trust", "tool.remove"]);
});
