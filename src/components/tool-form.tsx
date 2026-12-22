"use client";

import type { FormEvent } from "react";
import { CATEGORIES, CONDITIONS, type Category, type Condition } from "@/lib/labels";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ErrorText } from "./ui";
import { useAction } from "./use-action";

type Tool = { _id: Id<"tools">; name: string; category: Category; condition: Condition; description: string };

export function ToolForm({ tool, onDone }: { tool?: Tool; onDone: () => void }) {
  const create = useAction(api.tools.create);
  const update = useAction(api.tools.update);
  const { pending, error } = tool ? update : create;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = {
      name: String(form.get("name")),
      category: form.get("category") as Category,
      condition: form.get("condition") as Condition,
      description: String(form.get("description")),
    };
    if (tool ? await update.run({ toolId: tool._id, ...values }) : await create.run(values)) onDone();
  }

  return (
    <form onSubmit={submit} className="card grid gap-4 sm:grid-cols-2">
      <label className="text-sm font-medium sm:col-span-2">
        Name
        <input name="name" required minLength={2} maxLength={80} defaultValue={tool?.name} className="field mt-1" />
      </label>
      <label className="text-sm font-medium">
        Category
        <select name="category" defaultValue={tool?.category} className="field mt-1">
          {Object.entries(CATEGORIES).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <label className="text-sm font-medium">
        Condition
        <select name="condition" defaultValue={tool?.condition ?? "good"} className="field mt-1">
          {Object.entries(CONDITIONS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <label className="text-sm font-medium sm:col-span-2">
        Short description
        <textarea name="description" rows={2} maxLength={500} defaultValue={tool?.description} className="field mt-1" />
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <button className="btn btn-primary" disabled={pending}>{tool ? "Save changes" : "List this tool"}</button>
        <button type="button" className="btn" onClick={onDone}>Cancel</button>
      </div>
      <div className="sm:col-span-2"><ErrorText>{error}</ErrorText></div>
    </form>
  );
}
