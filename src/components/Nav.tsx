"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const MAIN = [
  { href: "/", label: "Today", icon: "M4 5h16v14H4z M10 9l5 3-5 3z" },
  { href: "/coverage", label: "Dictionary", icon: "M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z" },
  { href: "/contribute", label: "Record", icon: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z" },
  { href: "/review", label: "Review", icon: "M4 12l5 5L20 6" },
  { href: "/camera", label: "Camera", icon: "M3 7h4l2-3h6l2 3h4v13H3z M12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" },
];
const MORE = [
  { href: "/learn", label: "Deaf culture", hint: "For hearing people who are new to ASL" },
  { href: "/decipher", label: "Translate a video", hint: "Write down what's signed, together" },
  { href: "/learned", label: "How the camera learns", hint: "Which signs it knows, and who taught it" },
];

export default function Nav() {
  const path = usePathname();
  const isOn = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <>
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-1 px-5 sm:h-16">
        <Link href="/" className="mr-auto flex items-center gap-2 text-lg font-bold">
          {/* Two people's signing spaces, overlapping. */}
          <svg viewBox="0 0 56 44" className="h-6" aria-hidden>
            <rect width="36" height="44" rx="10" fill="var(--wall)" />
            <rect x="20" width="36" height="44" rx="10" fill="var(--mark)" />
            <path d="M20 10A10 10 0 0 1 28 .2 10 10 0 0 1 36 10v24a10 10 0 0 1-8 9.8A10 10 0 0 1 20 34z" fill="var(--foreground)" />
          </svg>
          SignBridge
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-1 sm:flex">
          {MAIN.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={isOn(l.href) ? "page" : undefined}
              className={`border-b-4 px-3 pt-2 pb-1 font-semibold ${isOn(l.href) ? "border-mark" : "border-transparent text-black/70 hover:border-accent/25"}`}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <button type="button" popoverTarget="more" className="min-h-11 px-3 font-semibold text-black/70">More</button>
        {/* A new key on every page closes the menu after a choice. */}
        <div key={path} id="more" popover="auto" className="fixed inset-auto top-14 right-4 m-0 w-72 rounded-xl border border-black/15 bg-surface p-2 text-foreground shadow-lg sm:top-16">
          {MORE.map((l) => (
            <Link key={l.href} href={l.href} aria-current={isOn(l.href) ? "page" : undefined} className="block rounded-lg px-3 py-2.5 font-semibold hover:bg-accent/10 aria-[current]:bg-accent/10">
              {l.label}
              <span className="block text-sm font-normal text-black/65">{l.hint}</span>
            </Link>
          ))}
        </div>
      </div>
      {/* Phones: within reach of one thumb, so the other hand is free to sign. */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-black/15 bg-surface pb-[env(safe-area-inset-bottom)] sm:hidden">
        {MAIN.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={isOn(l.href) ? "page" : undefined}
            className={`flex min-h-14 flex-col items-center justify-center gap-0.5 border-t-4 text-xs font-semibold ${isOn(l.href) ? "border-mark" : "border-transparent text-black/65"}`}
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden><path d={l.icon} /></svg>
            {l.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
