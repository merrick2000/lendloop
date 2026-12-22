"use client";

import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import { Admin } from "./admin";
import { Browse } from "./browse";
import { Loans } from "./loans";
import { MyListings } from "./my-listings";

const TABS = {
  browse: "All tools",
  listings: "My listings",
  requests: "My requests",
  incoming: "Incoming requests",
  admin: "Admin",
};
type Tab = keyof typeof TABS;

export function Dashboard({ name, isAdmin }: { name: string; isAdmin: boolean }) {
  const [tab, setTab] = useState<Tab>("browse");
  const outgoing = useQuery(api.loans.outgoing);
  const incoming = useQuery(api.loans.incoming);
  const waiting = incoming?.filter((loan) => loan.status === "requested").length ?? 0;
  const tabs = (Object.keys(TABS) as Tab[]).filter((key) => key !== "admin" || isAdmin);

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Hello, {name}</h1>
      <div role="tablist" aria-label="Dashboard" className="my-6 flex flex-wrap gap-x-1 border-b border-line">
        {tabs.map((key) => (
          <button
            key={key}
            role="tab"
            id={`tab-${key}`}
            aria-selected={tab === key}
            aria-controls="panel"
            onClick={() => setTab(key)}
            className={`min-h-11 cursor-pointer border-b-2 px-3 text-sm font-medium ${
              tab === key ? "border-accent" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {TABS[key]}
            {key === "incoming" && waiting > 0 && ` (${waiting})`}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="panel" aria-labelledby={`tab-${tab}`}>
        {tab === "browse" && <Browse isAdmin={isAdmin} />}
        {tab === "listings" && <MyListings />}
        {tab === "requests" && <Loans loans={outgoing} view="outgoing" empty="You have not asked for a tool yet." />}
        {tab === "incoming" && <Loans loans={incoming} view="incoming" empty="No one has asked for your tools yet." />}
        {tab === "admin" && isAdmin && <Admin />}
      </div>
    </>
  );
}
