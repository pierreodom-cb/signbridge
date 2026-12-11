import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000"),
  title: "SignBridge — English ↔ ASL, verified by the Deaf community",
  description:
    "Type English and see it in American Sign Language. Point your phone at someone signing ASL and read it in English. An open, community-verified ASL dictionary built on Supabase.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased min-h-dvh`}>
        <header className="border-b border-black/10 bg-white/70 backdrop-blur sticky top-0 z-10">
          <nav className="mx-auto max-w-6xl flex flex-wrap sm:flex-nowrap items-center gap-x-6 gap-y-1 px-5 py-2 sm:py-0 sm:h-14">
            <Link href="/" className="font-semibold tracking-tight text-lg flex items-center gap-2">
              <span aria-hidden className="text-2xl">🤟</span> SignBridge
            </Link>
            <div className="flex gap-4 text-sm w-full sm:w-auto sm:ml-auto items-center overflow-x-auto whitespace-nowrap fade-edges sm:[mask-image:none] py-1">
              <Link href="/" className="hover:text-accent">English → ASL</Link>
              <Link href="/camera" className="hover:text-accent">ASL → English</Link>
              <Link href="/decipher" className="hover:text-accent">Decipher</Link>
              <Link href="/coverage" className="hover:text-accent">Dictionary</Link>
              <Link href="/learn" className="hover:text-accent">Deaf culture</Link>
              <Link href="/contribute" className="btn rounded-full bg-accent text-white px-4 py-1.5 hover:opacity-90">
                Record a sign
              </Link>
            </div>
          </nav>
        </header>
        <main className="mx-auto max-w-6xl px-5 py-8 enter">{children}</main>
        <footer className="mx-auto max-w-6xl px-5 py-10 text-xs text-black/50">
          ASL signs are contributed by the community under CC BY 4.0 and verified by votes. ASL has its own grammar:
          English → ASL results are a gloss in ASL word order, not a full interpretation. Built on Supabase.
        </footer>
      </body>
    </html>
  );
}
