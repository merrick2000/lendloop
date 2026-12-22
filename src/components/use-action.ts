"use client";

import { useMutation } from "convex/react";
import type { FunctionArgs, FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { useState } from "react";

/** A mutation with its pending state and a message that is safe to show. */
export function useAction<M extends FunctionReference<"mutation">>(reference: M) {
  const mutate = useMutation(reference) as (args: FunctionArgs<M>) => Promise<unknown>;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(args: FunctionArgs<M>): Promise<boolean> {
    setPending(true);
    setError(null);
    try {
      await mutate(args);
      return true;
    } catch (e) {
      setError(e instanceof ConvexError ? String(e.data) : "Something went wrong. Please try again.");
      return false;
    } finally {
      setPending(false);
    }
  }
  return { run, pending, error };
}
