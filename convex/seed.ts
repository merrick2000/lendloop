import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { today } from "./lib/dates";
import { enqueue } from "./outbox";

/**
 * Demo data: npx convex run seed:demo
 * Two fictional neighbors, a few tools, one pending request and one overdue loan.
 */
export const demo = internalMutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const token = (name: string) => `seed|${name}`;
    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", token("maya")))
      .unique();
    if (existing) return "Demo data is already there.";

    const person = (name: string, trustedLender: boolean) =>
      ctx.db.insert("users", {
        tokenIdentifier: token(name.toLowerCase()),
        name,
        email: `${name.toLowerCase()}@example.com`,
        role: "user",
        trustedLender,
      });
    const maya = await person("Maya", true);
    const tomas = await person("Tomas", false);

    const tool = (
      name: string,
      category: "power_tools" | "garden" | "kitchen" | "camping",
      description: string,
    ) => ctx.db.insert("tools", { ownerId: maya, name, category, condition: "good", description });
    const drill = await tool("Cordless drill", "power_tools", "18V, two batteries and a charger.");
    const mower = await tool("Push mower", "garden", "Manual reel mower. Blades sharpened in spring.");
    await tool("Stand mixer", "kitchen", "5 L bowl, dough hook included.");
    await tool("Four-person tent", "camping", "Waterproof, all pegs present.");

    const inDays = (n: number) => today(Date.now() + n * 86_400_000);
    await ctx.db.insert("loans", {
      toolId: drill, ownerId: maya, borrowerId: tomas,
      startDate: inDays(-8), endDate: inDays(-2), status: "approved",
    });
    const loanId = await ctx.db.insert("loans", {
      toolId: mower, ownerId: maya, borrowerId: tomas,
      startDate: inDays(1), endDate: inDays(3), status: "requested",
    });
    await enqueue(ctx, { loanId, recipientId: maya, kind: "loan.requested" });
    return "Demo data created.";
  },
});
