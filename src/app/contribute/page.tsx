import Link from "next/link";
import { Suspense } from "react";
import ContributeForm from "./ContributeForm";

export default function ContributePage() {
  return (
    <div className="flex flex-col gap-6">
      <header className="max-w-2xl">
        <h1 className="text-4xl font-bold">Show your sign</h1>
        <p className="mt-2 text-lg text-black/75">
          Your way counts, even if other people sign it differently. You can delete your videos any time.
        </p>
        <p className="mt-3"><Link href="/contribute/alphabet" className="font-semibold text-accent underline">Record the fingerspelled alphabet</Link></p>
      </header>
      <Suspense>
        <ContributeForm />
      </Suspense>
    </div>
  );
}
