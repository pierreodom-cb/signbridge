import type { Metadata } from "next";
import { Atkinson_Hyperlegible_Mono, Atkinson_Hyperlegible_Next } from "next/font/google";
import { Suspense } from "react";
import Nav from "@/components/Nav";
import "./globals.css";

// Drawn by the Braille Institute so similar letters can't be confused: it helps low-vision and DeafBlind readers.
const sans = Atkinson_Hyperlegible_Next({ variable: "--font-atkinson", subsets: ["latin"], adjustFontFallback: false });
const mono = Atkinson_Hyperlegible_Mono({ variable: "--font-atkinson-mono", subsets: ["latin"], adjustFontFallback: false });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000"),
  title: "SignBridge: ASL signs, approved by Deaf signers",
  description:
    "Watch how people sign a word in ASL, region by region. No sign is approved without a Deaf or hard-of-hearing signer.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${sans.variable} ${mono.variable} antialiased min-h-dvh`}>
        <header className="border-b border-black/10 bg-background sticky top-0 z-20">
          <Suspense fallback={<div className="h-16" />}>
            <Nav />
          </Suspense>
        </header>
        <main className="mx-auto max-w-6xl px-5 py-6 sm:py-10">{children}</main>
        <footer className="mx-auto max-w-6xl px-5 pt-8 pb-28 sm:pb-10 mt-10 border-t border-black/10 text-sm text-black/65">
          The videos belong to the people who signed them and are shared under CC BY 4.0. SignBridge is not an interpreter.
        </footer>
      </body>
    </html>
  );
}
