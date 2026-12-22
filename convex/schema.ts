import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { category, condition, eventKind, loanStatus, role } from "./lib/validators";

export default defineSchema({
  // Only what the product needs: a name to show, an email to notify.
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    role,
    trustedLender: v.boolean(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    // Soft delete: loan history keeps pointing at a real row.
    removedAt: v.optional(v.number()),
  })
    .index("by_removed", ["removedAt"])
    .index("by_owner", ["ownerId", "removedAt"])
    .index("by_category", ["removedAt", "category"]),

  // Dates are UTC calendar days (YYYY-MM-DD), so they compare as strings.
  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatus,
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool", ["toolId", "status"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  // Outbox: written in the same transaction as the loan change it announces.
  outbox: defineTable({
    loanId: v.id("loans"),
    recipientId: v.id("users"),
    kind: eventKind,
    status: v.union(v.literal("pending"), v.literal("delivered"), v.literal("failed")),
    attempts: v.number(),
    lastError: v.optional(v.string()),
    settledAt: v.optional(v.number()),
  })
    .index("by_loan", ["loanId"])
    .index("by_status", ["status"]),

  // At most one row per loan and per day. This is the idempotency key.
  reminders: defineTable({
    loanId: v.id("loans"),
    day: v.string(),
    status: v.union(v.literal("sending"), v.literal("sent"), v.literal("failed")),
    updatedAt: v.number(),
  }).index("by_loan_day", ["loanId", "day"]),

  // Failed n8n runs, reported by the error workflow.
  workflowFailures: defineTable({
    executionId: v.string(),
    workflow: v.string(),
    node: v.string(),
    message: v.string(),
  }).index("by_execution", ["executionId"]),

  auditLog: defineTable({
    actorId: v.id("users"),
    action: v.string(),
    targetId: v.string(),
  }),
});
