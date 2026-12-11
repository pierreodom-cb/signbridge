"use client";

import { useEffect, useState } from "react";
import { BUCKET, supabase } from "@/lib/supabase";

type Take = { id: string; gloss: string; view: string | null; status: string; consent_training: boolean; video_path: string | null; created_at: string };

/** The signer's own takes on this device: withdraw them from training, or delete them. */
export default function MyTakes({ refresh }: { refresh: number }) {
  const [uid, setUid] = useState<string | null>(null);
  const [takes, setTakes] = useState<Take[] | null>(null);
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
      const { data: rows } = await supabase
        .from("signs")
        .select("id, gloss, view, status, consent_training, video_path, created_at")
        .eq("contributor_id", id)
        .order("created_at", { ascending: false });
      if (live) setTakes((rows ?? []) as Take[]);
    })();
    return () => {
      live = false;
    };
  }, [refresh]);

  if (!uid || !takes?.length) return null;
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
    <section className="rounded-2xl border border-black/10 bg-white p-4 text-sm" aria-label="Your takes">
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
          <li key={t.id} className="flex items-center gap-2 py-1.5">
            <span className="font-mono uppercase">{t.gloss}</span>
            <span className="text-xs text-black/50">
              {t.view === "side" ? "side" : "front"} · {t.status}
            </span>
            <button type="button" onClick={() => remove(t)} disabled={busy === t.id} className="ml-auto text-xs text-rose-700 underline disabled:opacity-50">
              Delete
            </button>
          </li>
        ))}
      </ul>
      {msg && <p className="mt-2 text-xs text-black/60" role="status">{msg}</p>}
    </section>
  );
}
