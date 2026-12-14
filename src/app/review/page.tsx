import type { Metadata } from "next";
import { DAILY } from "@/lib/review";
import Review from "./Review";

export const metadata: Metadata = {
  title: "Review signs — SignBridge",
  description: "Check three ASL signs a day. A sign is verified only when a Deaf or hard-of-hearing signer approves it.",
};

export default function ReviewPage() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">{DAILY === 3 ? "Three" : DAILY} signs a day</h1>
        <p className="mt-1 text-black/60">
          People sign differently, and different isn&rsquo;t wrong. Tell us how each sign looks to you. No sign is verified
          without approval from a Deaf or hard-of-hearing signer.
        </p>
      </header>
      <Review />
    </div>
  );
}
