import { auth } from "@clerk/nextjs/server";

// A convenience redirect only. Convex functions enforce the real access rules.
export default async function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  await auth.protect();
  return children;
}
