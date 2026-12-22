import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { findCurrentUser } from "./lib/auth";
import { role } from "./lib/validators";

/** Creates or refreshes the caller's row from the verified Clerk token. */
export const sync = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("You need to sign in.");
    const profile = {
      name: identity.givenName ?? identity.name?.split(" ")[0] ?? "Neighbor",
      email: identity.email,
    };
    const user = await findCurrentUser(ctx);
    if (!user) {
      await ctx.db.insert("users", {
        ...profile,
        tokenIdentifier: identity.tokenIdentifier,
        role: "user",
        trustedLender: false,
      });
    } else if (user.name !== profile.name || user.email !== profile.email) {
      await ctx.db.patch(user._id, profile);
    }
    return null;
  },
});

export const me = query({
  args: {},
  returns: v.union(v.null(), v.object({ _id: v.id("users"), name: v.string(), role })),
  handler: async (ctx) => {
    const user = await findCurrentUser(ctx);
    return user && { _id: user._id, name: user.name, role: user.role };
  },
});

/** Internal on purpose: roles change from the Convex CLI, never from the browser. */
export const setRole = internalMutation({
  args: { email: v.string(), role },
  returns: v.null(),
  handler: async (ctx, { email, role }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();
    if (!user) throw new ConvexError("No user with this email.");
    await ctx.db.patch(user._id, { role });
    return null;
  },
});
