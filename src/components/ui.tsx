import type { ReactNode } from "react";

export const ErrorText = ({ children }: { children: string | null }) =>
  children ? (
    <p role="alert" className="mt-2 text-sm text-alert">
      {children}
    </p>
  ) : null;

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">{children}</p>
);

export const Loading = () => <p className="text-sm text-muted">Loading...</p>;

export const Badge = ({ tone = "plain", children }: { tone?: "plain" | "good" | "alert"; children: ReactNode }) => (
  <span
    className={`inline-block rounded border px-2 py-0.5 text-xs font-medium ${
      { plain: "border-line text-muted", good: "border-accent text-accent", alert: "border-alert text-alert" }[tone]
    }`}
  >
    {children}
  </span>
);
