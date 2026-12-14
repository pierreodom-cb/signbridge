"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "English → ASL" },
  { href: "/camera", label: "ASL → English" },
  { href: "/decipher", label: "Decipher" },
  { href: "/coverage", label: "Dictionary" },
  { href: "/review", label: "Review signs" },
  { href: "/learned", label: "How it learns" },
  { href: "/learn", label: "Deaf culture" },
];

export default function Nav() {
  const path = usePathname();
  return (
    <nav className="mx-auto max-w-6xl flex flex-wrap sm:flex-nowrap items-center gap-x-6 gap-y-1 px-5 py-2 sm:py-0 sm:h-16">
      <Link href="/" className="font-semibold tracking-tight text-lg flex items-center gap-2 group">
        <span aria-hidden className="text-2xl inline-block transition-transform duration-200 group-hover:rotate-12">🤟</span>
        SignBridge
      </Link>
      <div className="flex gap-1 text-sm w-full sm:w-auto sm:ml-auto items-center overflow-x-auto whitespace-nowrap fade-edges xl:[mask-image:none]! py-1">
        {LINKS.map((l) => {
          const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
          return (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active ? "page" : undefined}
              className={`nav-link relative rounded-full px-3 py-1.5 transition-colors duration-150 ${
                active ? "bg-accent/10 text-accent font-medium" : "text-black/70 hover:text-black hover:bg-black/5"
              }`}
            >
              {l.label}
            </Link>
          );
        })}
        <Link
          href="/contribute"
          aria-current={path.startsWith("/contribute") ? "page" : undefined}
          className="btn ml-1 rounded-full bg-accent text-white px-4 py-1.5 font-medium shadow-sm shadow-accent/30 hover:shadow-md hover:shadow-accent/30 transition-shadow"
        >
          ● Record a sign
        </Link>
      </div>
    </nav>
  );
}
