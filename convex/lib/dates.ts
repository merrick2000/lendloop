import { ConvexError } from "convex/values";

const DAY_MS = 86_400_000;
export const MAX_LOAN_DAYS = 60;

export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

function parseDay(day: string): number {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  // The round trip rejects dates such as 2026-02-31.
  if (Number.isNaN(ms) || today(ms) !== day) throw new ConvexError("Invalid date.");
  return ms;
}

export function assertLoanRange(startDate: string, endDate: string) {
  const start = parseDay(startDate);
  const end = parseDay(endDate);
  if (startDate < today()) throw new ConvexError("The start date is in the past.");
  if (end < start) throw new ConvexError("The end date is before the start date.");
  if ((end - start) / DAY_MS >= MAX_LOAN_DAYS) {
    throw new ConvexError(`A loan can last ${MAX_LOAN_DAYS} days at most.`);
  }
}
