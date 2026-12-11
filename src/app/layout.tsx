import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import Nav from "@/components/Nav";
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
        <header className="border-b border-black/[0.06] bg-background/75 backdrop-blur-xl sticky top-0 z-20">
          <Suspense fallback={<div className="h-16" />}>
            <Nav />
          </Suspense>
        </header>
        <main className="mx-auto max-w-6xl px-5 py-10">{children}</main>
        <footer className="mx-auto max-w-6xl px-5 py-10 mt-10 border-t border-black/[0.06] text-xs text-black/45 leading-relaxed">
          ASL signs are contributed by the community under CC BY 4.0 and verified by votes. ASL has its own grammar:
          English → ASL results are a gloss in ASL word order, not a full interpretation. Built on Supabase.
        </footer>
      </body>
    </html>
  );
}
