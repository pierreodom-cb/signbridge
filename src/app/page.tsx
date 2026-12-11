import Translator from "@/components/Translator";
import LiveFeed from "@/components/LiveFeed";
import Stats from "@/components/Stats";
import TranslationCarousel from "@/components/TranslationCarousel";

export default function Home() {
  return (
    <div className="flex flex-col gap-10 enter-stagger">
      <section className="max-w-3xl">
        <p className="text-sm font-medium text-accent mb-2">ASL · LSQ · LSM · BSL · LSF · Auslan · Libras · and more</p>
        <h1 className="text-4xl md:text-5xl font-semibold tracking-tight leading-tight">
          One open source of truth for the <span className="text-gradient">world&apos;s sign languages</span>.
        </h1>
        <p className="mt-4 text-lg text-black/70">
          There are 300+ sign languages and no shared, verified dictionary across them. SignBridge links every sign to a
          language-neutral meaning, so you can see “hello” in ASL, LSQ and LSM side by side, and the Deaf community fills
          and verifies the gaps.
        </p>
      </section>
      <Translator />
      <TranslationCarousel />
      <Stats />
      <LiveFeed />
    </div>
  );
}
