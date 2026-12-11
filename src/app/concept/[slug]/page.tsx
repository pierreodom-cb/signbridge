import { Suspense } from "react";
import ConceptView from "./ConceptView";

async function Concept({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ConceptView slug={slug} />;
}

export default function ConceptPage(props: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense fallback={<p className="text-black/50">Loading…</p>}>
      <Concept {...props} />
    </Suspense>
  );
}
