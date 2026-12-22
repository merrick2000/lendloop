"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { type FormEvent, useState } from "react";
import { CATEGORIES, CONDITIONS, type Category, formatDay, utcDay } from "@/lib/labels";
import { api } from "../../convex/_generated/api";
import { Badge, Empty, ErrorText, Loading } from "./ui";
import { useAction } from "./use-action";

type Tool = FunctionReturnType<typeof api.tools.list>[number];

export function Browse({ isAdmin }: { isAdmin: boolean }) {
  const [category, setCategory] = useState<Category | "">("");
  const tools = useQuery(api.tools.list, { today: utcDay(), ...(category ? { category } : {}) });
  return (
    <>
      <label className="mb-4 flex items-center gap-3 text-sm font-medium">
        Category
        <select className="field max-w-48" value={category} onChange={(e) => setCategory(e.target.value as Category | "")}>
          <option value="">All</option>
          {Object.entries(CATEGORIES).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      {!tools ? <Loading /> : tools.length === 0 ? (
        <Empty>No tools in this category yet.</Empty>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {tools.map((tool) => <ToolCard key={tool._id} tool={tool} isAdmin={isAdmin} />)}
        </ul>
      )}
    </>
  );
}

function ToolCard({ tool, isAdmin }: { tool: Tool; isAdmin: boolean }) {
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState(false);
  const request = useAction(api.loans.request);
  const remove = useAction(api.admin.removeTool);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const ok = await request.run({
      toolId: tool._id,
      startDate: String(form.get("start")),
      endDate: String(form.get("end")),
    });
    if (ok) {
      setAsking(false);
      setSent(true);
    }
  }

  return (
    <li className="card flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-medium">{tool.name}</h3>
          <p className="text-sm text-muted">{CATEGORIES[tool.category]}, {CONDITIONS[tool.condition].toLowerCase()}</p>
        </div>
        <Badge tone={tool.onLoan ? "plain" : "good"}>{tool.onLoan ? "On loan" : "Available"}</Badge>
      </div>
      {tool.description && <p className="text-sm">{tool.description}</p>}
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
        {tool.isMine ? "Your tool" : `Lent by ${tool.ownerName}`}
        {tool.trustedLender && <Badge tone="good">Trusted Lender</Badge>}
      </p>
      {tool.booked.length > 0 && (
        <p className="text-sm text-muted">
          Booked: {tool.booked.map((b) => `${formatDay(b.startDate)} to ${formatDay(b.endDate)}`).join(", ")}
        </p>
      )}
      <div className="mt-auto">
        {asking ? (
          <form onSubmit={submit} className="grid grid-cols-2 gap-3">
            <label className="text-sm font-medium">From
              <input type="date" name="start" required min={utcDay()} defaultValue={utcDay(1)} className="field mt-1" />
            </label>
            <label className="text-sm font-medium">To
              <input type="date" name="end" required min={utcDay()} defaultValue={utcDay(3)} className="field mt-1" />
            </label>
            <button className="btn btn-primary" disabled={request.pending}>Send request</button>
            <button type="button" className="btn" onClick={() => setAsking(false)}>Cancel</button>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            {!tool.isMine && (
              <button className="btn" disabled={sent} onClick={() => setAsking(true)}>
                {sent ? "Request sent" : "Request to borrow"}
              </button>
            )}
            {isAdmin && (
              <button
                className="btn text-alert"
                disabled={remove.pending}
                onClick={() => confirm(`Remove "${tool.name}" from the board?`) && remove.run({ toolId: tool._id })}
              >
                Remove listing
              </button>
            )}
          </div>
        )}
        <ErrorText>{request.error ?? remove.error}</ErrorText>
      </div>
    </li>
  );
}
