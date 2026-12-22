"use client";

import { type Preloaded, usePreloadedQuery } from "convex/react";
import { CATEGORIES } from "@/lib/labels";
import type { api } from "../../convex/_generated/api";

export function PublicTools({ preloaded }: { preloaded: Preloaded<typeof api.tools.listPublic> }) {
  const tools = usePreloadedQuery(preloaded);
  if (tools.length === 0) return <p className="text-muted">No tools yet. Yours could be the first.</p>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((tool, index) => (
        <li key={index} className="card">
          <p className="font-medium">{tool.name}</p>
          <p className="text-sm text-muted">{CATEGORIES[tool.category]}</p>
        </li>
      ))}
    </ul>
  );
}
