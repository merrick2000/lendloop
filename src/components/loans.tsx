"use client";

import type { FunctionReturnType } from "convex/server";
import { ago, formatDay, utcDay } from "@/lib/labels";
import { api } from "../../convex/_generated/api";
import { Badge, Empty, ErrorText, Loading } from "./ui";
import { useAction } from "./use-action";

type Loan = FunctionReturnType<typeof api.loans.incoming>[number];
type View = "incoming" | "outgoing" | "admin";

export function Loans({ loans, view, empty }: { loans: Loan[] | undefined; view: View; empty: string }) {
  if (!loans) return <Loading />;
  if (loans.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="grid gap-3">
      {loans.map((loan) => <LoanCard key={loan._id} loan={loan} view={view} />)}
    </ul>
  );
}

function LoanCard({ loan, view }: { loan: Loan; view: View }) {
  const { run, pending, error } = useAction(api.loans.setStatus);
  const overdue = loan.status === "approved" && loan.endDate < utcDay();
  const button = (status: "approved" | "declined" | "cancelled" | "returned", label: string, primary = false) => (
    <button
      className={`btn ${primary ? "btn-primary" : ""}`}
      disabled={pending}
      onClick={() => run({ loanId: loan._id, status })}
    >
      {label}
    </button>
  );
  const people = {
    incoming: `Requested by ${loan.borrowerName}`,
    outgoing: `From ${loan.ownerName}`,
    admin: `${loan.ownerName} to ${loan.borrowerName}`,
  }[view];

  return (
    <li className="card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-medium">{loan.toolName}</h3>
          <p className="text-sm text-muted">{people}, {formatDay(loan.startDate)} to {formatDay(loan.endDate)}</p>
        </div>
        <Badge tone={overdue ? "alert" : loan.status === "approved" ? "good" : "plain"}>
          {overdue ? "Overdue" : loan.status[0].toUpperCase() + loan.status.slice(1)}
        </Badge>
      </div>
      {loan.activity.length > 0 && (
        <ul aria-label="Automation activity" className="mt-3 border-t border-line pt-3 text-sm text-muted">
          {loan.activity.map((entry, index) => (
            <li key={index} className={entry.status === "failed" ? "text-alert" : ""}>
              {entry.label[0].toUpperCase() + entry.label.slice(1)}: {entry.status} {ago(entry.at)}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex gap-2 empty:hidden">
        {view === "incoming" && loan.status === "requested" && button("approved", "Approve", true)}
        {view === "incoming" && loan.status === "requested" && button("declined", "Decline")}
        {view === "incoming" && loan.status === "approved" && button("returned", "Mark as returned", true)}
        {view === "outgoing" && loan.status === "requested" && button("cancelled", "Cancel request")}
      </div>
      <ErrorText>{error}</ErrorText>
    </li>
  );
}
