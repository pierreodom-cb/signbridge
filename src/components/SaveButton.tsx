"use client";

import { buzz } from "@/lib/buzz";
import { useSaved } from "@/lib/saved";

export default function SaveButton({ slug }: { slug: string }) {
  const { saved, toggle } = useSaved();
  const on = saved.includes(slug);
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => { toggle(slug); if (!on) buzz("done"); }}
      className={`min-h-11 rounded-lg border-2 px-4 font-semibold ${on ? "border-accent bg-accent text-white" : "border-accent/30 bg-surface"}`}
    >
      {on ? "Saved" : "Save"}
    </button>
  );
}
