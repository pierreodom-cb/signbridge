import { Suspense } from "react";
import ContributeForm from "./ContributeForm";

export default function ContributePage() {
  return (
    <div className="flex flex-col gap-6">
      <header className="max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight">Contribute a sign</h1>
        <p className="text-black/60 mt-1">
          Record a sign from your webcam. The video goes to Supabase Storage; its hand-landmark fingerprint teaches the
          camera translator to recognize it. Other signers verify it with votes.
        </p>
      </header>
      <Suspense>
        <ContributeForm />
      </Suspense>
    </div>
  );
}
