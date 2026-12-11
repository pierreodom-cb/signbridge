"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { BUCKET, ensureUser, isConfigured, supabase, type Concept } from "@/lib/supabase";
import { useLanguages } from "@/lib/useLanguages";
import Recorder, { type Recording } from "./Recorder";

const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export default function ContributeForm() {
  const params = useSearchParams();
  const router = useRouter();
  const { languages } = useLanguages();
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [conceptText, setConceptText] = useState("");
  const [lang, setLang] = useState(params.get("lang") ?? "ase");
  const [gloss, setGloss] = useState("");
  const [variant, setVariant] = useState("");
  const [handshape, setHandshape] = useState("");
  const [location, setLocation] = useState("");
  const [movement, setMovement] = useState("");
  const [notes, setNotes] = useState("");
  const [name, setName] = useState("");
  const [deaf, setDeaf] = useState(false);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const [errKey, setErrKey] = useState(0);
  const fail = (msg: string) => { setStatus(msg); setIsError(true); setErrKey((k) => k + 1); };
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);

  useEffect(() => {
    if (!isConfigured) return;
    supabase.from("concepts").select("*").order("english").then(({ data }) => {
      setConcepts(data ?? []);
      const pre = data?.find((c) => c.slug === params.get("concept"));
      if (pre) {
        setConceptText(pre.english);
        setGloss(pre.english.toUpperCase().replace(/\s+/g, "-"));
      }
    });
    const n = localStorage.getItem("signbridge:name");
    if (n) setName(n);
    setDeaf(localStorage.getItem("signbridge:deaf") === "1");
  }, [params]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!recording) return fail("Record the sign first.");
    if (recording.landmarks.length !== 16) return fail("No hands were detected in that take. Keep both hands in frame and record again.");
    if (!conceptText.trim()) return fail("Pick or type a meaning.");
    setIsError(false);
    setBusy(true);
    try {
      const user = await ensureUser();
      setStatus("Saving meaning…");
      let concept = concepts.find((c) => c.english.toLowerCase() === conceptText.trim().toLowerCase());
      if (!concept) {
        const { data, error } = await supabase
          .from("concepts")
          .insert({ slug: slugify(conceptText), english: conceptText.trim().toLowerCase(), category: "community" })
          .select()
          .single();
        if (error?.code === "23505") {
          // Same slug already exists (e.g. "Thank-you" vs "thank you"): reuse it.
          const { data: existing } = await supabase.from("concepts").select("*").eq("slug", slugify(conceptText)).single();
          concept = existing as Concept;
        } else if (error) throw error;
        else concept = data as Concept;
        setConcepts((cs) => [...cs, concept!]);
      }
      setStatus("Uploading video to Supabase Storage…");
      const ext = recording.mime.includes("mp4") ? "mp4" : "webm";
      const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
      const up = await supabase.storage.from(BUCKET).upload(path, recording.blob, { contentType: recording.mime });
      if (up.error) throw up.error;
      setStatus("Saving sign…");
      const { error } = await supabase.from("signs").insert({
        concept_id: concept.id,
        language_code: lang,
        gloss: (gloss || concept.english).toUpperCase(),
        variant: variant || null,
        handshape: handshape || null,
        location: location || null,
        movement: movement || null,
        notes: notes || null,
        video_path: path,
        contributor_name: name || null,
        is_deaf_contributor: deaf,
        landmarks: recording.landmarks.length ? recording.landmarks : null,
      });
      if (error) throw error;
      localStorage.setItem("signbridge:name", name);
      localStorage.setItem("signbridge:deaf", deaf ? "1" : "0");
      setSaved((s) => [`${(gloss || concept!.english).toUpperCase()} (${languages.find((l) => l.code === lang)?.abbr})`, ...s]);
      setStatus(null);
      setRecording(null);
      setConceptText("");
      setGloss("");
      setVariant(""); setHandshape(""); setLocation(""); setMovement(""); setNotes("");
      router.replace("/contribute?lang=" + lang);
    } catch (err) {
      fail(err instanceof Error ? err.message : JSON.stringify(err));
    } finally {
      setBusy(false);
    }
  }

  const input = "rounded-xl border border-black/15 px-3 py-2 bg-white w-full";

  return (
    <form onSubmit={submit} className="grid lg:grid-cols-2 gap-6">
      <div className="flex flex-col gap-4">
        <Recorder onRecorded={setRecording} />
        {saved.length > 0 && (
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-sm">
            <p className="font-medium text-emerald-900">Saved this session (record the next one):</p>
            <p className="font-mono mt-1">{saved.join(" · ")}</p>
            <Link href="/camera" className="underline text-emerald-900 mt-2 inline-block">Test them in the camera translator →</Link>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-3 rounded-[32px] bg-surface border border-black/10 p-5">
        <label className="text-sm font-medium">
          Meaning (English)
          <input list="concepts" value={conceptText} onChange={(e) => { setConceptText(e.target.value); setGloss(e.target.value.toUpperCase().replace(/\s+/g, "-")); }} className={input} placeholder="hello, thank you, doctor…" maxLength={60} />
          <datalist id="concepts">
            {concepts.map((c) => <option key={c.id} value={c.english}>{c.aliases.slice(0, 4).join(", ")}</option>)}
          </datalist>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-medium">
            Sign language
            <select value={lang} onChange={(e) => setLang(e.target.value)} className={input}>
              {languages.map((l) => <option key={l.code} value={l.code}>{l.flag} {l.abbr}: {l.name}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">
            Gloss
            <input value={gloss} onChange={(e) => setGloss(e.target.value)} className={`${input} font-mono uppercase`} placeholder="THANK-YOU" maxLength={60} />
          </label>
        </div>
        <label className="text-sm font-medium">
          Regional variant <span className="text-black/40 font-normal">(optional)</span>
          <input value={variant} onChange={(e) => setVariant(e.target.value)} className={input} placeholder="e.g. Texas, Black ASL, Montréal" maxLength={80} />
        </label>
        <div className="grid grid-cols-3 gap-3">
          <label className="text-sm font-medium">Handshape<input value={handshape} onChange={(e) => setHandshape(e.target.value)} className={input} placeholder="flat B" maxLength={80} /></label>
          <label className="text-sm font-medium">Location<input value={location} onChange={(e) => setLocation(e.target.value)} className={input} placeholder="chin" maxLength={80} /></label>
          <label className="text-sm font-medium">Movement<input value={movement} onChange={(e) => setMovement(e.target.value)} className={input} placeholder="out, down" maxLength={80} /></label>
        </div>
        <label className="text-sm font-medium">
          Notes <span className="text-black/40 font-normal">(facial grammar, usage, cultural context)</span>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={input} maxLength={500} />
        </label>
        <div className="grid grid-cols-2 gap-3 items-end">
          <label className="text-sm font-medium">
            Your name <span className="text-black/40 font-normal">(credit)</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className={input} maxLength={60} />
          </label>
          <label className="text-sm flex items-center gap-2 pb-2">
            <input type="checkbox" checked={deaf} onChange={(e) => setDeaf(e.target.checked)} className="w-4 h-4" />
            I am Deaf / a native signer
          </label>
        </div>
        <button disabled={busy || !recording} className="rounded-xl bg-accent text-white py-3.5 font-medium disabled:opacity-50 mt-2">
          {busy ? "Saving…" : recording ? "Publish sign (CC BY 4.0)" : "Record a sign to publish"}
        </button>
        {status && <p key={errKey} role={isError ? "alert" : "status"} className={`text-sm ${isError ? "shake text-rose-700 font-medium" : "text-black/70"}`}>{status}</p>}
      </div>
    </form>
  );
}
