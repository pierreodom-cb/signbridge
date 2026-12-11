"use client";

import { useState } from "react";
import { ensureUser, signVideoSrc, supabase, type Sign, type SignLanguage } from "@/lib/supabase";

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

export default function SignCard({ sign, language }: { sign: Sign; language?: SignLanguage }) {
  const [score, setScore] = useState(sign.score);
  const [status, setStatus] = useState(sign.status);
  const [busy, setBusy] = useState(false);
  const [voted, setVoted] = useState<1 | -1 | 0>(0);
  const [err, setErr] = useState<string | null>(null);

  async function vote(value: 1 | -1) {
    setBusy(true);
    setErr(null);
    // Optimistic: respond instantly (Doherty threshold), reconcile with the server after.
    setScore((s) => s + value);
    setVoted(value);
    try {
      const user = await ensureUser();
      const { error } = await supabase
        .from("sign_votes")
        .upsert({ sign_id: sign.id, user_id: user.id, value }, { onConflict: "sign_id,user_id" });
      if (error) throw error;
      const { data } = await supabase.from("signs").select("score,status").eq("id", sign.id).single();
      if (data) {
        setScore(data.score);
        setStatus(data.status);
      }
    } catch (e) {
      setScore((s) => s - value);
      setVoted(0);
      setErr(e instanceof Error ? e.message : String(e));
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
        <div className="mt-auto pt-2 flex items-center gap-2 text-sm">
          <button disabled={busy} onClick={() => vote(1)} className={`hit min-h-11 px-3 rounded-xl border transition-colors disabled:opacity-50 ${voted === 1 ? "bg-emerald-100 border-emerald-300 text-emerald-900" : "border-black/10 hover:bg-emerald-50"}`} aria-pressed={voted === 1} aria-label="Vote this sign correct">
            ✓ Correct
          </button>
          <button disabled={busy} onClick={() => vote(-1)} className={`hit min-h-11 px-3 rounded-xl border transition-colors disabled:opacity-50 ${voted === -1 ? "bg-rose-100 border-rose-300 text-rose-900" : "border-black/10 hover:bg-rose-50"}`} aria-pressed={voted === -1} aria-label="Vote this sign wrong">
            ✗ Wrong
          </button>
          <span key={score} className="pop ml-auto font-mono text-black/60" title="Community score">{score > 0 ? `+${score}` : score}</span>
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
