"use client";

import { useId, useState } from "react";
import { ANSWERS, NOTE_MAX, type Answer } from "@/lib/review";

/** The three answers about a sign. "Not right" opens a note before it's sent, so an objection can say why. */
export default function AnswerButtons({ answer, busy, onAnswer, compact = false }: {
  answer: Answer | null;
  busy: boolean;
  onAnswer: (a: Answer, note: string) => void;
  compact?: boolean;
}) {
  const [objecting, setObjecting] = useState(false);
  const [note, setNote] = useState("");
  const noteId = useId();

  return (
    <div className="flex flex-col gap-2">
      <div className={compact ? "flex flex-wrap gap-2" : "grid sm:grid-cols-3 gap-2"} role="group" aria-label="Your answer">
        {ANSWERS.map((a) => {
          const on = objecting ? a.id === "wrong" : answer === a.id;
          return (
            <button
              key={a.id}
              type="button"
              disabled={busy}
              aria-pressed={on}
              aria-expanded={a.id === "wrong" ? objecting : undefined}
              onClick={() => {
                if (a.id === "wrong") return setObjecting(!objecting);
                setObjecting(false);
                onAnswer(a.id, "");
              }}
              className={`min-h-11 rounded-xl border transition-colors disabled:opacity-50 ${compact ? "px-3 text-sm" : "px-4 py-3 font-medium"} ${on ? a.tone : "border-black/15 bg-white hover:bg-black/5"}`}
            >
              {a.label}
            </button>
          );
        })}
      </div>
      {objecting && (
        <form
          className="enter flex flex-col gap-2 rounded-xl border border-black/10 p-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            setObjecting(false);
            onAnswer("wrong", note);
          }}
        >
          <label htmlFor={noteId} className="font-medium">What&rsquo;s not right? <span className="font-normal text-black/50">(optional)</span></label>
          <textarea
            id={noteId}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={NOTE_MAX}
            autoFocus
            placeholder="e.g. The palm should face in. This looks like a different sign."
            className="rounded-xl border border-black/15 bg-white px-3 py-2 w-full"
          />
          <p className="text-xs text-black/60">Only the person who recorded this sign and the SignBridge team can read your note. The signer isn&rsquo;t told who wrote it.</p>
          <div className="flex gap-2">
            <button disabled={busy} className="min-h-11 rounded-xl bg-accent px-4 font-medium text-white disabled:opacity-50">
              {note.trim() ? "Send with note" : "Send without a note"}
            </button>
            <button type="button" onClick={() => setObjecting(false)} className="min-h-11 rounded-xl px-3 text-black/70 hover:bg-black/5">Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}
