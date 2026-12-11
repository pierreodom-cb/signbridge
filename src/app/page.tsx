import Link from "next/link";
import Translator from "@/components/Translator";
import LiveFeed from "@/components/LiveFeed";
import Stats from "@/components/Stats";
import TranslationCarousel from "@/components/TranslationCarousel";

export default function Home() {
  return (
    <div className="flex flex-col gap-10 enter-stagger">
      <section className="max-w-3xl">
        <p className="text-sm font-medium text-accent mb-2">English ↔ American Sign Language</p>
        <h1 className="text-4xl md:text-5xl font-semibold tracking-tight leading-tight">
          A shared, verified source of truth for <span className="text-gradient">ASL</span>.
        </h1>
        <p className="mt-4 text-lg text-black/70">
          There&apos;s no open, community-verified ASL dictionary that a computer can learn from. SignBridge is one:
          type English to see it in ASL, or point your phone at someone signing to read it in English. Deaf signers
          record and verify every sign.
        </p>
        <div className="mt-6 grid sm:grid-cols-2 gap-3 max-w-xl">
          <a href="#translate" className="btn rounded-2xl bg-surface border border-black/10 p-4 hover:border-accent">
            <span className="block text-xs text-accent font-semibold">English → ASL</span>
            <span className="block font-medium">Type a sentence, watch it signed</span>
          </a>
          <Link href="/camera" className="btn rounded-2xl bg-black text-white p-4">
            <span className="block text-xs text-white/70 font-semibold">ASL → English</span>
            <span className="block font-medium">Point your camera at a signer</span>
          </Link>
        </div>
      </section>
      <div id="translate" className="scroll-mt-24">
        <Translator />
      </div>
      <TranslationCarousel />
      <Stats />
      <LiveFeed />
    </div>
  );
}
