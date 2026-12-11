import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { isConfigured } from "@/lib/supabase";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "SignBridge — one open source of truth for the world's sign languages",
  description:
    "A community-verified dictionary of ASL, LSQ, LSM, BSL and more. Look up a meaning, see it signed side by side in every sign language, and record missing signs from your webcam.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased min-h-dvh`}>
        <header className="border-b border-black/10 bg-white/70 backdrop-blur sticky top-0 z-10">
          <nav className="mx-auto max-w-6xl flex items-center gap-6 px-5 h-14">
            <Link href="/" className="font-semibold tracking-tight text-lg flex items-center gap-2">
              <span aria-hidden className="text-2xl">🤟</span> SignBridge
            </Link>
            <div className="flex gap-4 text-sm ml-auto items-center overflow-x-auto whitespace-nowrap fade-edges sm:[mask-image:none] px-2">
              <Link href="/" className="hover:text-accent">Translate</Link>
              <Link href="/camera" className="hover:text-accent">Camera</Link>
              <Link href="/coverage" className="hover:text-accent">Coverage</Link>
              <Link href="/learn" className="hover:text-accent">Deaf culture</Link>
              <Link href="/contribute" className="btn rounded-full bg-accent text-white px-4 py-1.5 hover:opacity-90">
                Contribute a sign
              </Link>
            </div>
          </nav>
        </header>
        {!isConfigured && (
          <div className="bg-amber-100 text-amber-900 text-sm px-5 py-2 text-center">
            Supabase is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.
          </div>
        )}
        <main className="mx-auto max-w-6xl px-5 py-8 enter">{children}</main>
        <footer className="mx-auto max-w-6xl px-5 py-10 text-xs text-black/50">
          Signs are contributed by the community under CC BY 4.0 and verified by votes. Sign languages have their own
          grammar: word-by-word results are a gloss, not a full translation. Built on Supabase.
        </footer>
      </body>
    </html>
  );
}
