"use client";

import { useState } from "react";
import type { Sign } from "@/lib/supabase";
import { teachFromClip } from "@/lib/teach";

/** For openly licensed clips added by link: reads the hands from the video so the camera can recognize the sign. */
export default function TeachButton({ sign }: { sign: Pick<Sign, "id" | "video_url" | "landmarks"> }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [msg, setMsg] = useState("");
  if (!sign.video_url || sign.landmarks) return null;
  return (
    <div className="flex flex-col gap-1">
      {state !== "done" && (
        <button
          type="button"
          disabled={state === "busy"}
          onClick={async () => {
            setState("busy");
            try {
              const r = await teachFromClip(sign.id, sign.video_url!, (n) => setMsg(`Hands found in ${n} frames`));
              setState("done");
              setMsg(r.saved ? "The camera knows this one now." : "The camera already knew this one.");
            } catch (e) {
              setState("error");
              setMsg(e instanceof Error ? e.message : String(e));
            }
          }}
          className="min-h-11 rounded-lg border-2 border-accent/30 px-3 text-sm font-semibold disabled:opacity-60"
        >
          {state === "busy" ? "Watching the clip…" : "Teach the camera this sign"}
        </button>
      )}
      {msg && <p role="status" className={`text-sm ${state === "error" ? "text-rose-700" : "text-black/65"}`}>{msg}</p>}
    </div>
  );
}
