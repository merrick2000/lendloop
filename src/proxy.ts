import { clerkMiddleware } from "@clerk/nextjs/server";

// Makes the session available. /dashboard is guarded in its layout, data in Convex.
export default clerkMiddleware();

export const config = {
  matcher: ["/((?!_next|.*\\.(?:ico|svg|png|css|js|woff2?)$).*)", "/(api|trpc)(.*)"],
};
