import type { Metadata } from "next";
import {
  CULTURE_TIPS,
  GRAMMAR_FEATURES,
  NON_MANUAL_MARKERS,
  SOURCES,
} from "@/lib/asl";

export const metadata: Metadata = {
  title: "Communicating with Deaf people in the US | SignBridge",
  description:
    "A short guide to ASL grammar, facial grammar and US Deaf culture etiquette.",
};

const TOC = [
  { id: "before-you-start", label: "Before you start" },
  { id: "asl-grammar", label: "How ASL grammar works" },
  { id: "facial-grammar", label: "Facial grammar" },
  { id: "deaf-culture", label: "Deaf culture" },
  { id: "sources", label: "Sources" },
];

const QUICK_RULES: { kind: "Do" | "Don't"; text: string }[] = [
  {
    kind: "Do",
    text: "Get attention visually: a light tap on the shoulder, a wave, or flicking the lights.",
  },
  {
    kind: "Do",
    text: "Keep eye contact, and talk to the Deaf person, not the interpreter.",
  },
  {
    kind: "Do",
    text: "Ask how the person prefers to communicate: ASL, writing, an interpreter, captions.",
  },
  {
    kind: "Don't",
    text: "Say \"hearing impaired\", \"deaf-mute\" or \"deaf and dumb\".",
  },
  {
    kind: "Don't",
    text: "Cover your mouth, shout, or exaggerate your lip movements.",
  },
  {
    kind: "Don't",
    text: "Pretend to understand. Ask again, or write it down.",
  },
];

const card = "rounded-2xl bg-white border border-black/10 p-5";
const h2 = "text-2xl font-semibold tracking-tight";
const h3 = "font-semibold tracking-tight";

export default function LearnPage() {
  return (
    <article className="py-8 sm:py-12">
      <header className="mb-8">
        <p className="text-sm font-semibold uppercase tracking-wide text-accent">
          Guide
        </p>
        <h1 className="mt-2 text-3xl sm:text-4xl font-semibold tracking-tight">
          Communicating with Deaf people in the US
        </h1>
        <p className="mt-3 max-w-2xl text-black/70">
          American Sign Language (ASL) is a full natural language with its own
          grammar, used by Deaf communities in the United States and parts of
          Canada. This guide covers the basics of how ASL works and how to
          communicate respectfully. It is a starting point, not a replacement
          for learning from Deaf teachers.
        </p>
      </header>

      <nav aria-label="On this page" className={`${card} mb-12`}>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-black/60">
          On this page
        </h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {TOC.map((t) => (
            <li key={t.id}>
              <a
                href={`#${t.id}`}
                className="inline-block rounded-full border border-black/10 px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent hover:text-white"
              >
                {t.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <section
        id="before-you-start"
        aria-labelledby="before-you-start-h"
        className="mb-14 scroll-mt-20"
      >
        <h2 id="before-you-start-h" className={h2}>
          Before you start
        </h2>
        <p className="mt-2 text-black/70">
          Six things that matter most when you meet a Deaf person.
        </p>
        <ul className="mt-5 grid gap-4 sm:grid-cols-2">
          {QUICK_RULES.map((r) => (
            <li key={r.text} className={card}>
              <span
                className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  r.kind === "Do"
                    ? "bg-accent text-white"
                    : "bg-black/10 text-black/80"
                }`}
              >
                {r.kind}
              </span>
              <p className="mt-3 text-black/70">{r.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section
        id="asl-grammar"
        aria-labelledby="asl-grammar-h"
        className="mb-14 scroll-mt-20"
      >
        <h2 id="asl-grammar-h" className={h2}>
          How ASL grammar works
        </h2>
        <p className="mt-2 max-w-2xl text-black/70">
          ASL is not English on the hands. Examples below use{" "}
          <em>glosses</em>: English labels in capitals that name each sign.
          They are a teaching tool and do not show the facial expression,
          movement or use of space.
        </p>
        <ul className="mt-5 grid gap-4 sm:grid-cols-2">
          {GRAMMAR_FEATURES.map((f) => (
            <li key={f.title} className={card}>
              <h3 className={h3}>{f.title}</h3>
              <p className="mt-2 text-sm text-black/70">{f.summary}</p>
              <p className="mt-3 rounded-lg bg-black/5 px-3 py-2 font-mono text-sm uppercase text-black/80">
                {f.example}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section
        id="facial-grammar"
        aria-labelledby="facial-grammar-h"
        className="mb-14 scroll-mt-20"
      >
        <h2 id="facial-grammar-h" className={h2}>
          Facial grammar (non-manual markers)
        </h2>
        <p className="mt-2 max-w-2xl text-black/70">
          The face, head and body are part of the grammar. Changing them can
          change a statement into a question, or a positive into a negative.
        </p>
        <div className="mt-5 overflow-x-auto rounded-2xl bg-white border border-black/10">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <caption className="sr-only">
              Non-manual markers in ASL, what they look like, and when they are
              used
            </caption>
            <thead>
              <tr className="border-b border-black/10 text-black/60">
                <th scope="col" className="px-4 py-3 font-semibold">
                  Marker
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  What it looks like
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  When it is used
                </th>
              </tr>
            </thead>
            <tbody>
              {NON_MANUAL_MARKERS.map((m) => (
                <tr key={m.name} className="border-b border-black/5 align-top last:border-0">
                  <th
                    scope="row"
                    className="px-4 py-3 font-semibold tracking-tight"
                  >
                    {m.name}
                  </th>
                  <td className="px-4 py-3 text-black/70">{m.what}</td>
                  <td className="px-4 py-3 text-black/70">{m.when}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section
        id="deaf-culture"
        aria-labelledby="deaf-culture-h"
        className="mb-14 scroll-mt-20"
      >
        <h2 id="deaf-culture-h" className={h2}>
          Deaf culture
        </h2>
        <p className="mt-2 max-w-2xl text-black/70">
          Many Deaf people see themselves as a cultural and linguistic
          community, not as people with a disability. These tips reflect
          common norms. Individuals differ, so follow the person&apos;s lead.
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {CULTURE_TIPS.map((group, i) => (
            <details key={group.category} className={`${card} group`} open={i < 2}>
              <summary className="cursor-pointer list-none flex items-center gap-2">
                <h3 className={h3}>
                  <span className="text-accent">{group.category}</span>
                </h3>
                <span aria-hidden className="ml-auto text-black/40 transition-[rotate] duration-200 group-open:rotate-45">＋</span>
              </summary>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-black/70">
                {group.tips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </section>

      <section
        id="sources"
        aria-labelledby="sources-h"
        className="mb-6 scroll-mt-20"
      >
        <h2 id="sources-h" className={h2}>
          Sources
        </h2>
        <p className="mt-2 text-black/70">
          If anything here conflicts with what a Deaf person tells you, trust
          the person.
        </p>
        <ul className={`${card} mt-5 space-y-2 text-sm`}>
          {SOURCES.map((s) => (
            <li key={s.url}>
              <a
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-accent underline underline-offset-2"
              >
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}
