/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

export const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

export const drill = {
  name: "Cordless drill",
  category: "power_tools" as const,
  condition: "good" as const,
  description: "18V, two batteries",
};

/** Three signed-in neighbors (owner, borrower, stranger) and one admin. */
export async function setup() {
  const t = convexTest(schema, modules);
  const as = (name: string) =>
    t.withIdentity({
      tokenIdentifier: `clerk|${name}`,
      subject: name,
      givenName: name,
      email: `${name}@example.com`,
    });
  const people = { owner: as("owner"), borrower: as("borrower"), stranger: as("stranger"), admin: as("admin") };
  for (const person of Object.values(people)) await person.mutation(api.users.sync, {});
  await t.mutation(internal.users.setRole, { email: "admin@example.com", role: "admin" });
  const toolId = await people.owner.mutation(api.tools.create, drill);
  return { t, toolId, ...people };
}
