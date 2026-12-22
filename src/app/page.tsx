import { Show, SignInButton } from "@clerk/nextjs";
import { preloadQuery } from "convex/nextjs";
import Link from "next/link";
import { PublicTools } from "@/components/public-tools";
import { api } from "../../convex/_generated/api";

export const dynamic = "force-dynamic";

export default async function Home() {
  const tools = await preloadQuery(api.tools.listPublic, {});
  return (
    <>
      <section className="max-w-xl pb-12 pt-6">
        <h1 className="text-4xl font-semibold tracking-tight text-balance">
          Borrow what you need. Lend what you don&apos;t.
        </h1>
        <p className="mt-4 text-muted">
          LendLoop is a tool board for neighbors. List what sits in your garage, ask for what you are
          missing, and get a reminder when it is time to give it back.
        </p>
        <div className="mt-6">
          <Show when="signed-out">
            <SignInButton mode="modal" forceRedirectUrl="/dashboard">
              <button className="btn btn-primary">Sign in to lend or borrow</button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <Link href="/dashboard" className="btn btn-primary">
              Open your dashboard
            </Link>
          </Show>
        </div>
      </section>
      <h2 className="mb-4 text-lg font-semibold">On the board now</h2>
      <PublicTools preloaded={tools} />
    </>
  );
}
