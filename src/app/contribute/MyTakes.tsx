"use client";

import { useEffect, useState } from "react";
import { ANSWERS } from "@/lib/review";
import { loadTallies, type Tally } from "@/lib/signer";
import { STATUS_TEXT } from "@/components/SignCard";
import { BUCKET, supabase, type Sign } from "@/lib/supabase";

type Take = { id: string; gloss: string; view: string | null; status: Sign["status"]; consent_training: boolean; video_path: string | null; created_at: string };
type Note = { sign_id: string; note: string };

/** The signer's own takes on this device: withdraw them from training, or delete them. */
export default function MyTakes({ refresh }: { refresh: number }) {
  const [uid, setUid] = useState<string | null>(null);
  const [takes, setTakes] = useState<Take[] | null>(null);
  const [tallies, setTallies] = useState<Record<string, Tally>>({});
  const [notes, setNotes] = useState<Note[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      // Only someone who has recorded here has a session; don't create one just to look.
      const { data } = await supabase.auth.getSession();
      const id = data.session?.user.id ?? null;
      if (!live) return;
      setUid(id);
      if (!id) return setTakes([]);
      const { data: rows, error } = await supabase
        .from("signs")
        .select("id, gloss, view, status, consent_training, video_path, created_at")
        .eq("contributor_id", id)
        .order("created_at", { ascending: false });
      if (!live) return;
      if (error) return setMsg(`Your takes didn\u2019t load: ${error.message}`);
      setTakes((rows ?? []) as Take[]);
      if (!rows?.length) return;
      // What reviewers said: totals, and notes that only this signer can read.
      const [t, n] = await Promise.all([loadTallies(rows.map((r) => r.id)), supabase.rpc("my_sign_notes")]);
      if (!live) return;
      setTallies(t);
      setNotes((n.data ?? []) as Note[]);
    })();
    return () => {
      live = false;
    };
  }, [refresh]);

  if (!uid || !takes?.length) return msg ? <p role="status" className="text-sm text-black/65">{msg}</p> : null;
  const training = takes.some((t) => t.consent_training);

  async function setTraining(on: boolean) {
    setBusy("consent");
    const { error } = await supabase.rpc("set_training_consent", { p_consent: on });
    setBusy(null);
    if (error) return setMsg(`Couldn't change that: ${error.message}`);
    localStorage.setItem("signbridge:consentTraining", on ? "1" : "0");
    setTakes((ts) => ts!.map((t) => ({ ...t, consent_training: on })));
    setMsg(on ? "The camera may learn from your takes again." : "Withdrawn: the camera no longer learns from any of your takes.");
  }

  async function remove(t: Take) {
    if (!confirm(`Delete your ${t.gloss} take? The video and its landmarks are removed for good.`)) return;
    setBusy(t.id);
    const { error } = await supabase.from("signs").delete().eq("id", t.id);
    if (!error && t.video_path) await supabase.storage.from(BUCKET).remove([t.video_path]);
    setBusy(null);
    if (error) return setMsg(`Couldn't delete it: ${error.message}`);
    setTakes((ts) => ts!.filter((x) => x.id !== t.id));
    setMsg(`Deleted your ${t.gloss} take.`);
  }

  return (
    <section className="rounded-xl border border-black/10 bg-white p-4 text-sm" aria-label="Your takes">
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium">Your takes ({takes.length})</p>
        <button
          type="button"
          role="switch"
          aria-checked={training}
          disabled={busy === "consent"}
          onClick={() => setTraining(!training)}
          className={`hit rounded-full border px-3 py-1 text-xs transition-colors ${training ? "bg-accent text-white border-accent" : "bg-white border-black/15 text-black/70"}`}
        >
          {training ? "● Teaching the camera" : "○ Not used for training"}
        </button>
      </div>
      <ul className="mt-2 flex flex-col divide-y divide-black/5">
        {takes.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-x-2 py-1.5">
            <span className="uppercase font-semibold">{t.gloss}</span>
            <span className="text-xs text-black/65">
              {t.view === "side" ? "side" : "front"} · {STATUS_TEXT[t.status]}
            </span>
            <button type="button" onClick={() => remove(t)} disabled={busy === t.id} className="ml-auto text-xs text-rose-700 underline disabled:opacity-50">
              Delete
            </button>
            {tallies[t.id] && (
              <p className="w-full text-xs text-black/65">
                {ANSWERS.filter((a) => tallies[t.id][a.id] > 0).map((a) => `${tallies[t.id][a.id]} ${a.short}`).join(" · ")}
              </p>
            )}
            {notes.filter((n) => n.sign_id === t.id).map((n, i) => (
              <p key={i} className="mt-1 w-full whitespace-pre-line break-words rounded-lg bg-black/5 px-3 py-2">&ldquo;{n.note}&rdquo;</p>
            ))}
          </li>
        ))}
      </ul>
      {msg && <p className="mt-2 text-xs text-black/65" role="status">{msg}</p>}
    </section>
  );
}
