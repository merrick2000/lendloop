"use client";

import { useQuery } from "convex/react";
import { useState } from "react";
import { CATEGORIES, CONDITIONS } from "@/lib/labels";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ToolForm } from "./tool-form";
import { Empty, ErrorText, Loading } from "./ui";
import { useAction } from "./use-action";

export function MyListings() {
  const tools = useQuery(api.tools.mine);
  const remove = useAction(api.tools.remove);
  const [editing, setEditing] = useState<Id<"tools"> | "new" | null>(null);
  const close = () => setEditing(null);
  if (!tools) return <Loading />;
  return (
    <div className="grid gap-3">
      {editing === "new" ? <ToolForm onDone={close} /> : (
        <button className="btn btn-primary justify-self-start" onClick={() => setEditing("new")}>List a tool</button>
      )}
      <ErrorText>{remove.error}</ErrorText>
      {tools.length === 0 && editing !== "new" && <Empty>You have not listed anything yet.</Empty>}
      {tools.map((tool) =>
        editing === tool._id ? <ToolForm key={tool._id} tool={tool} onDone={close} /> : (
          <div key={tool._id} className="card flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-medium">{tool.name}</h3>
              <p className="text-sm text-muted">{CATEGORIES[tool.category]}, {CONDITIONS[tool.condition].toLowerCase()}</p>
            </div>
            <div className="flex gap-2">
              <button className="btn" onClick={() => setEditing(tool._id)}>Edit</button>
              <button
                className="btn text-alert"
                disabled={remove.pending}
                onClick={() => confirm(`Delete "${tool.name}"?`) && remove.run({ toolId: tool._id })}
              >
                Delete
              </button>
            </div>
          </div>
        ),
      )}
    </div>
  );
}
