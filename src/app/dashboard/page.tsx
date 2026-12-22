"use client";

import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { Dashboard } from "@/components/dashboard";
import { Loading } from "@/components/ui";
import { api } from "../../../convex/_generated/api";

export default function DashboardPage() {
  const { isAuthenticated } = useConvexAuth();
  const sync = useMutation(api.users.sync);
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const [failed, setFailed] = useState(false);

  // Creates the profile on first sign-in and keeps name and email current.
  useEffect(() => {
    if (isAuthenticated) sync().catch(() => setFailed(true));
  }, [isAuthenticated, sync]);

  if (failed) return <p role="alert">Your profile could not be loaded. Please refresh the page.</p>;
  if (!me) return <Loading />;
  return <Dashboard name={me.name} isAdmin={me.role === "admin"} />;
}
