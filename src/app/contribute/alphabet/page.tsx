import type { Metadata } from "next";
import { Suspense } from "react";
import AlphabetRecorder from "./AlphabetRecorder";

export const metadata: Metadata = {
  title: "Record the alphabet | SignBridge",
  description: "Fingerspell A to Z, one letter at a time.",
};

export default function AlphabetPage() {
  return (
    <Suspense fallback={<p className="text-black/65">Loading…</p>}>
      <AlphabetRecorder />
    </Suspense>
  );
}
