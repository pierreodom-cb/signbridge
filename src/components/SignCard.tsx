"use client";

import { useState } from "react";
import AnswerButtons from "@/components/AnswerButtons";
import { parseRegion } from "@/lib/regions";
import { ANSWERS, type Answer } from "@/lib/review";
import { loadTallies, savedSigner, saveSigner, sendAnswer, type Tally } from "@/lib/signer";
import { signVideoSrc, supabase, type Sign, type SignLanguage } from "@/lib/supabase";

const STATUS_STYLE: Record<Sign["status"], string> = {
  verified: "bg-emerald-100 text-emerald-800",
  pending: "bg-slate-100 text-slate-700",
  disputed: "bg-rose-100 text-rose-800",
};

export function StatusBadge({ status }: { status: Sign["status"] }) {
  return (
    <span className={`text-[11px] uppercase tracking-wide font-medium px-2 py-0.5 rounded-full ${STATUS_STYLE[status]}`}>
      {status}
    </span>
  );
}

export function SignVideo({ sign, className = "" }: { sign: Sign; className?: string }) {
  const src = signVideoSrc(sign);
  if (!src) {
    return (
      <div className={`aspect-video bg-slate-200 grid place-items-center text-slate-500 text-sm ${className}`}>
        No video
      </div>
    );
  }
  return (
    <video
      src={src}
      className={`aspect-video w-full bg-black object-contain ${className}`}
      autoPlay
      muted
      loop
      playsInline
      aria-label={`Video of the sign ${sign.gloss}`}
    />
  );
}

export default function SignCard({ sign, language, tally }: { sign: Sign; language?: SignLanguage; tally?: Tally }) {
  const [status, setStatus] = useState(sign.status);
  const [counts, setCounts] = useState<Tally | undefined>();
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const shown = counts ?? tally;

  async function reply(a: Answer, note: string) {
    setBusy(true);
    setErr(null);
    try {
      const me = savedSigner();
      // Answers are weighted by who gives them, so make sure that's saved first.
      if (me.type !== null) await saveSigner(me.type, me.region);
      await sendAnswer(sign.id, a, note);
      setAnswer(a);
      const [{ data }, fresh] = await Promise.all([
        supabase.from("signs").select("status").eq("id", sign.id).single(),
        loadTallies([sign.id]),
      ]);
      if (data) setStatus(data.status);
      setCounts(fresh[sign.id]);
    } catch (e) {
      setErr(`That didn't save: ${(e as { message?: string })?.message ?? e}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="enter lift rounded-2xl bg-surface border border-black/10 overflow-hidden shadow-sm flex flex-col">
      <SignVideo sign={sign} />
      <div className="p-4 flex flex-col gap-2 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          {language && (
            <span className="text-xs font-semibold bg-accent/10 text-accent px-2 py-0.5 rounded-full">
              {language.flag} {language.abbr}
            </span>
          )}
          <StatusBadge status={status} />
          {parseRegion(sign.region) && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-sky-100 text-sky-900">📍 {parseRegion(sign.region)}</span>
          )}
          {sign.is_deaf_contributor && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-violet-100 text-violet-800">
              Deaf contributor
            </span>
          )}
        </div>
        <h3 className="font-mono text-lg tracking-wide uppercase">{sign.gloss}</h3>
        {sign.variant && <p className="text-xs text-black/60">Variant: {sign.variant}</p>}
        <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-black/70">
          {sign.handshape && (<><dt className="font-medium">Handshape</dt><dd>{sign.handshape}</dd></>)}
          {sign.location && (<><dt className="font-medium">Location</dt><dd>{sign.location}</dd></>)}
          {sign.movement && (<><dt className="font-medium">Movement</dt><dd>{sign.movement}</dd></>)}
        </dl>
        {sign.notes && <p className="text-sm text-black/70">{sign.notes}</p>}
        <div className="mt-auto pt-2 flex flex-col gap-2">
          {shown && (
            <p className="text-xs text-black/60">{ANSWERS.filter((a) => shown[a.id] > 0).map((a) => `${shown[a.id]} ${a.short}`).join(" · ")}</p>
          )}
          <AnswerButtons compact answer={answer} busy={busy} onAnswer={reply} />
        </div>
        {err && <p key={err} className="shake text-xs text-rose-700">{err}</p>}
        <p className="text-[11px] text-black/40">
          {sign.attribution ? `${sign.attribution} · ` : sign.contributor_name ? `by ${sign.contributor_name} · ` : ""}
          {sign.license}
          {sign.source_url && (<> · <a href={sign.source_url} className="underline" target="_blank" rel="noreferrer">source</a></>)}
        </p>
      </div>
    </article>
  );
}
