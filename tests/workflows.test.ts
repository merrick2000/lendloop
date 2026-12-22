import { expect, test } from "vitest";
import errors from "../n8n/workflows/error-handler.json";
import notify from "../n8n/workflows/request-notification.json";
import overdue from "../n8n/workflows/overdue-reminders.json";

type Links = Record<string, { main: { node: string }[][] }>;

test("each trigger starts the reminder run exactly once", () => {
  const links = overdue.connections as Links;
  for (const trigger of ["Every day at 08:00 UTC", "Run now"]) {
    expect(links[trigger].main.flat().map((l) => l.node)).toEqual(["Prepare overdue list"]);
  }
});

test("exported workflows carry credential references, never secrets or hosts", () => {
  for (const workflow of [errors, notify, overdue]) {
    const text = JSON.stringify(workflow);
    expect(text).not.toMatch(/[0-9a-f]{40,}|hmacSecret|password/i);
    expect(text).not.toMatch(/https?:\/\//);
    expect(workflow.active).toBe(false);
  }
});

test("both business workflows report to the error workflow", () => {
  for (const workflow of [notify, overdue]) {
    expect(workflow.settings.errorWorkflow).toBe(errors.id);
  }
});
