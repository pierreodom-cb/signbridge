"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ensureUser, supabase, type Concept } from "@/lib/supabase";
import { useLanguages } from "@/lib/useLanguages";

type Video = {
  id: string; external_id: string; title: string; channel: string | null; language_code: string | null;
  has_captions: boolean; page_url: string; notes: string | null; platform: string;
};
type Translation = {
  id: string; video_id: string; target_lang: "en" | "fr" | "es"; start_seconds: number; end_seconds: number | null;
  text: string; translator_id: string | null; translator_name: string | null; is_deaf_translator: boolean;
  confirmations: number; concept_id: number | null; concepts: Pick<Concept, "slug" | "english"> | null;
};

const LANG_LABEL = { en: "🇺🇸 English", fr: "🇫🇷 Français", es: "🇲🇽 Español" } as const;
const CONFIRMED = 2;
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const parse = (t: string) => {
  const [m, s] = t.includes(":") ? t.split(":").map(Number) : [0, Number(t)];
  return Math.max(0, Math.round((m || 0) * 60 + (s || 0)));
};

export default function DecipherPage() {
  const { byCode } = useLanguages();
  const [videos, setVideos] = useState<Video[]>([]);
  const [active, setActive] = useState<Video | null>(null);
  const [translations, setTranslations] = useState<Translation[]>([]);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [start, setStart] = useState("0:00");
  const [end, setEnd] = useState("");
  const [lang, setLang] = useState<"en" | "fr" | "es">("en");
  const [text, setText] = useState("");
  const [conceptText, setConceptText] = useState("");
  const [name, setName] = useState("");
  const [deaf, setDeaf] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [seek, setSeek] = useState(0);

  useEffect(() => {
    supabase.from("source_videos").select("*").order("created_at").then(({ data }) => {
      setVideos(data ?? []);
      if (data?.length) setActive(data[0]);
    });
    supabase.from("concepts").select("*").order("english").then(({ data }) => setConcepts(data ?? []));
    supabase.auth.getSession().then(({ data }) => setMe(data.session?.user.id ?? null));
    setName(localStorage.getItem("signbridge:name") ?? "");
    setDeaf(localStorage.getItem("signbridge:deaf") === "1");
  }, []);

  const loadTranslations = (videoId: string) =>
    supabase
      .from("video_translations")
      .select("*, concepts(slug, english)")
      .eq("video_id", videoId)
      .order("start_seconds")
      .then(({ data }) => setTranslations((data ?? []) as Translation[]));

  useEffect(() => {
    if (!active) return;
    loadTranslations(active.id);
    setSeek(0);
    const ch = supabase
      .channel(`vt-${active.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "video_translations", filter: `video_id=eq.${active.id}` }, () => loadTranslations(active.id))
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [active]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!active || !text.trim()) return setErr("Write what is signed in this segment.");
    setBusy(true);
    setErr(null);
    try {
      const user = await ensureUser();
      setMe(user.id);
      const concept = concepts.find((c) => c.english === conceptText.trim().toLowerCase());
      const s = parse(start);
      const en = end ? parse(end) : null;
      const { error } = await supabase.from("video_translations").insert({
        video_id: active.id, target_lang: lang, start_seconds: s, end_seconds: en && en > s ? en : null,
        text: text.trim(), translator_name: name || null, is_deaf_translator: deaf, concept_id: concept?.id ?? null,
      });
      if (error) throw error;
      localStorage.setItem("signbridge:name", name);
      setText("");
      setConceptText("");
      setStart(fmt(en ?? s));
      setEnd("");
      loadTranslations(active.id);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(t: Translation) {
    setErr(null);
    try {
      const user = await ensureUser();
      setMe(user.id);
      const { error } = await supabase.from("translation_confirmations").insert({ translation_id: t.id });
      if (error) throw new Error(error.code === "23505" ? "You already confirmed this one." : "You can't confirm your own translation.");
      loadTranslations(t.video_id);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    }
  }

  const input = "rounded-xl border border-black/15 px-3 py-2 bg-white w-full";
  const l = active?.language_code ? byCode[active.language_code] : null;

  return (
    <div className="flex flex-col gap-6">
      <header className="max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight">Help decipher</h1>
        <p className="text-black/60 mt-1">
          Signed videos with <strong>no captions at all</strong>. Fluent signers translate them segment by segment into
          English, French or Spanish. When {CONFIRMED} other people confirm a segment, it becomes a teaching moment: a
          signer re-records that sign, and the camera translator learns it.
        </p>
      </header>

      <ul className="fade-edges flex gap-3 overflow-x-auto snap-x pb-1 px-4 [scrollbar-width:none]">
        {videos.map((v) => (
          <li key={v.id} className="snap-start shrink-0">
            <button
              type="button"
              onClick={() => setActive(v)}
              className={`text-left w-60 rounded-2xl border p-3 ${active?.id === v.id ? "border-accent bg-accent/5" : "border-black/10 bg-surface"}`}
            >
              <span className="text-xs font-semibold text-accent">{v.language_code ? `${byCode[v.language_code]?.flag} ${byCode[v.language_code]?.abbr}` : ""}</span>
              <span className="block text-sm font-medium line-clamp-2">{v.title}</span>
              <span className="block text-xs text-black/50">{v.channel} · {v.has_captions ? "captioned" : "no captions"}</span>
            </button>
          </li>
        ))}
      </ul>

      {active && (
        <div className="grid lg:grid-cols-[1.3fr_1fr] gap-6">
          <div className="flex flex-col gap-3">
            <div className="rounded-3xl overflow-hidden bg-black aspect-video">
              <iframe
                key={`${active.external_id}-${seek}`}
                src={`https://www.youtube-nocookie.com/embed/${active.external_id}?start=${seek}&cc_load_policy=0&rel=0`}
                title={active.title}
                className="w-full h-full"
                allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
                allowFullScreen
              />
            </div>
            <p className="text-xs text-black/50">
              {l?.name} · <a className="underline" href={active.page_url} target="_blank" rel="noreferrer">{active.channel} on YouTube</a> · embedded, not re-hosted. {active.notes}
            </p>

            <form onSubmit={submit} className="rounded-[32px] bg-surface border border-black/10 p-5 flex flex-col gap-3">
              <h2 className="font-semibold">Translate a segment</h2>
              <div className="grid grid-cols-3 gap-3">
                <label className="text-sm font-medium">From<input value={start} onChange={(e) => setStart(e.target.value)} className={input} placeholder="0:12" /></label>
                <label className="text-sm font-medium">To<input value={end} onChange={(e) => setEnd(e.target.value)} className={input} placeholder="0:18" /></label>
                <label className="text-sm font-medium">Into
                  <select value={lang} onChange={(e) => setLang(e.target.value as "en" | "fr" | "es")} className={input}>
                    <option value="en">English</option><option value="fr">Français</option><option value="es">Español</option>
                  </select>
                </label>
              </div>
              <label className="text-sm font-medium">What is signed
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={1000} className={input} />
              </label>
              <label className="text-sm font-medium">
                Single sign in this segment? <span className="text-black/40 font-normal">(optional: makes it teachable)</span>
                <input list="dc-concepts" value={conceptText} onChange={(e) => setConceptText(e.target.value)} className={input} placeholder="e.g. deaf, thank you" />
                <datalist id="dc-concepts">{concepts.map((c) => <option key={c.id} value={c.english} />)}</datalist>
              </label>
              <div className="grid grid-cols-2 gap-3 items-end">
                <label className="text-sm font-medium">Your name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={input} /></label>
                <label className="text-sm flex items-center gap-2 pb-2"><input type="checkbox" checked={deaf} onChange={(e) => setDeaf(e.target.checked)} className="w-4 h-4" /> I am Deaf / fluent</label>
              </div>
              <button disabled={busy} className="rounded-xl bg-accent text-white py-3 font-medium disabled:opacity-50">{busy ? "Saving…" : "Add translation"}</button>
              {err && <p key={err} role="alert" className="shake text-sm text-rose-700 font-medium">{err}</p>}
            </form>
          </div>

          <div className="flex flex-col gap-3">
            <h2 className="font-semibold">Translations so far ({translations.length})</h2>
            {translations.length === 0 && (
              <p className="rounded-2xl border border-dashed border-black/20 p-6 text-sm text-black/60 text-center">
                Nobody has deciphered this video yet. Be the first.
              </p>
            )}
            <ol className="flex flex-col gap-2 enter-stagger">
              {translations.map((t) => {
                const confirmed = t.confirmations >= CONFIRMED;
                return (
                  <li key={t.id} className={`rounded-2xl border p-3 bg-surface ${confirmed ? "border-emerald-300" : "border-black/10"}`}>
                    <div className="flex items-center gap-2 text-xs">
                      <button type="button" onClick={() => setSeek(t.start_seconds)} className="font-mono text-accent underline">
                        {fmt(t.start_seconds)}{t.end_seconds ? `–${fmt(t.end_seconds)}` : ""}
                      </button>
                      <span>{LANG_LABEL[t.target_lang]}</span>
                      {t.is_deaf_translator && <span className="px-1.5 rounded-full bg-violet-100 text-violet-800">Deaf</span>}
                      <span className={`ml-auto px-2 py-0.5 rounded-full ${confirmed ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>
                        {confirmed ? "confirmed" : `${t.confirmations}/${CONFIRMED} confirmations`}
                      </span>
                    </div>
                    <p className="mt-1.5">{t.text}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      {t.translator_name && <span className="text-black/50">by {t.translator_name}</span>}
                      {t.translator_id !== me && !confirmed && (
                        <button type="button" onClick={() => confirm(t)} className="hit min-h-9 px-3 rounded-lg border border-black/10 hover:bg-emerald-50">✓ Confirm</button>
                      )}
                      {confirmed && t.concepts && active.language_code && (
                        <Link
                          href={`/contribute?concept=${t.concepts.slug}&lang=${active.language_code}`}
                          className="btn ml-auto rounded-lg bg-black text-white px-3 py-1.5"
                        >
                          🧠 Teach the camera “{t.concepts.english}”
                        </Link>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
