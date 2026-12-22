import { ClerkProvider, Show, SignInButton, UserButton } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Geist } from "next/font/google";
import Link from "next/link";
import { Providers } from "@/components/providers";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "LendLoop",
  description: "Borrow what you need. Lend what you don't.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} antialiased`}>
      <body className="font-sans">
        <ClerkProvider>
          <header className="border-b border-line bg-white">
            <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4">
              <Link href="/" className="text-lg font-semibold tracking-tight">
                LendLoop
              </Link>
              <div className="flex items-center gap-4">
                <Show when="signed-in">
                  <Link href="/dashboard" className="text-sm font-medium">
                    Dashboard
                  </Link>
                  <UserButton />
                </Show>
                <Show when="signed-out">
                  <SignInButton mode="modal" forceRedirectUrl="/dashboard">
                    <button className="btn">Sign in</button>
                  </SignInButton>
                </Show>
              </div>
            </div>
          </header>
          <Providers>
            <main className="mx-auto max-w-5xl px-4 py-10">{children}</main>
          </Providers>
        </ClerkProvider>
      </body>
    </html>
  );
}
