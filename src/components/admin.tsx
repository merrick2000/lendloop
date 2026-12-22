"use client";

import { useQuery } from "convex/react";
import { ago } from "@/lib/labels";
import { api } from "../../convex/_generated/api";
import { Loans } from "./loans";
import { Badge, Empty, ErrorText, Loading } from "./ui";
import { useAction } from "./use-action";

export function Admin() {
  const loans = useQuery(api.admin.loans);
  const lenders = useQuery(api.admin.lenders);
  const failures = useQuery(api.admin.failures);
  const trust = useAction(api.admin.setTrusted);
  const retry = useAction(api.admin.retryEvent);
  return (
    <div className="grid gap-10">
      <section>
        <h2 className="mb-3 font-semibold">Automation failures</h2>
        <ErrorText>{retry.error}</ErrorText>
        {!failures ? <Loading /> : failures.events.length + failures.runs.length === 0 ? (
          <Empty>Everything went through.</Empty>
        ) : (
          <ul className="grid gap-2">
            {failures.events.map((event) => (
              <li key={event._id} className="card flex flex-wrap items-center justify-between gap-3 text-sm">
                <span>{event.kind}: {event.lastError}, {event.attempts} attempts</span>
                <button className="btn" disabled={retry.pending} onClick={() => retry.run({ eventId: event._id })}>Retry</button>
              </li>
            ))}
            {failures.runs.map((run) => (
              <li key={run._id} className="card text-sm">
                {run.workflow}, step &quot;{run.node}&quot;: {run.message} ({ago(run.at)})
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="mb-3 font-semibold">Lenders</h2>
        <ErrorText>{trust.error}</ErrorText>
        {!lenders ? <Loading /> : (
          <ul className="grid gap-2 md:grid-cols-2">
            {lenders.map((user) => (
              <li key={user._id} className="card flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  {user.name} {user.trustedLender && <Badge tone="good">Trusted Lender</Badge>}
                </span>
                <button
                  className="btn"
                  disabled={trust.pending}
                  onClick={() => trust.run({ userId: user._id, trusted: !user.trustedLender })}
                >
                  {user.trustedLender ? "Remove badge" : "Mark as trusted"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="mb-3 font-semibold">All loans</h2>
        <Loans loans={loans} view="admin" empty="No loans yet." />
      </section>
    </div>
  );
}
