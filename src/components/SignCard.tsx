"use client";

import Link from "next/link";
import { useState } from "react";
import AnswerButtons from "@/components/AnswerButtons";
import SignPlayer from "@/components/SignPlayer";
import TeachButton from "@/components/TeachButton";
import { parseRegion } from "@/lib/regions";
import { ANSWERS, type Answer } from "@/lib/review";
import { loadTallies, savedSigner, saveSigner, sendAnswer, type Tally } from "@/lib/signer";
import { errorText, signVideoSrc, supabase, type Sign } from "@/lib/supabase";

export const STATUS_TEXT: Record<Sign["status"], string> = {
  verified: "✓ Approved",
  pending: "Not approved yet",
  disputed: "Signers disagree about this one",
};
const STATUS_STYLE: Record<Sign["status"], string> = { verified: "text-emerald-800", pending: "text-black/65", disputed: "text-rose-800" };

export function StatusBadge({ status }: { status: Sign["status"] }) {
  return <span className={`text-sm font-semibold ${STATUS_STYLE[status]}`}>{STATUS_TEXT[status]}</span>;
}

/** A sign's video with its controls. */
export function SignVideo({ sign }: { sign: Sign }) {
  const src = signVideoSrc(sign);
  return src ? <SignPlayer src={src} label={`Video of the sign ${sign.gloss}`} /> : <p className="sign-frame grid aspect-[4/3] place-items-center text-white">No video</p>;
}

export default function SignCard({ sign, tally, own, given }: {
  sign: Sign;
  tally?: Tally;
  /** This person recorded it, so other signers decide about it. */
  own: boolean;
  /** What this person already answered. */
  given: Answer | null;
}) {
  const [status, setStatus] = useState(sign.status);
  const [counts, setCounts] = useState<Tally | undefined>();
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(given);
  const [unknown, setUnknown] = useState(false); // answered without saying who they are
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
      setUnknown(me.type === null);
      const [{ data }, fresh] = await Promise.all([
        supabase.from("signs").select("status").eq("id", sign.id).single(),
        loadTallies([sign.id]),
      ]);
      if (data) setStatus(data.status);
      setCounts(fresh[sign.id]);
    } catch (e) {
      setErr(`That didn't save: ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  }

  const from = [
    parseRegion(sign.region) && `Learned in ${parseRegion(sign.region)}`,
    sign.is_deaf_contributor && "Deaf or hard of hearing",
  ].filter(Boolean).join(" · ");

  return (
    <article className="flex flex-col gap-3">
      <SignVideo sign={sign} />
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-2xl font-bold">{sign.contributor_name || sign.attribution || "A SignBridge signer"}</h2>
        <StatusBadge status={status} />
      </div>
      {(from || sign.variant) && <p className="text-black/75">{[from, sign.variant].filter(Boolean).join(" · ")}</p>}
      {sign.notes && <p>{sign.notes}</p>}
      {shown && <p className="text-black/75">{ANSWERS.filter((a) => shown[a.id] > 0).map((a) => `${shown[a.id]} ${a.short}`).join(" · ")}</p>}
      {own
        ? <p className="border-l-8 border-mark pl-4">This one is yours, so other signers decide if it&rsquo;s right.</p>
        : <AnswerButtons compact answer={answer} busy={busy} onAnswer={reply} />}
      {unknown && (
        <p role="status">Are you Deaf or hard of hearing? <Link href="/review" className="font-semibold text-accent underline">Tell us about you</Link> so your answer counts fully.</p>
      )}
      {err && <p key={err} role="alert" className="text-rose-700">{err}</p>}
      <details className="text-sm text-black/75">
        <summary className="cursor-pointer py-2 font-semibold">How it&rsquo;s made, and credit</summary>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 pb-2">
          <dt>Gloss</dt><dd>{sign.gloss}</dd>
          {sign.handshape && (<><dt>Handshape</dt><dd>{sign.handshape}</dd></>)}
          {sign.location && (<><dt>Location</dt><dd>{sign.location}</dd></>)}
          {sign.movement && (<><dt>Movement</dt><dd>{sign.movement}</dd></>)}
          <dt>License</dt><dd>{sign.license}{sign.source_url && (<>, <a href={sign.source_url} className="underline" target="_blank" rel="noreferrer">source</a></>)}</dd>
          {sign.attribution && (<><dt>Credit</dt><dd>{sign.attribution}</dd></>)}
        </dl>
        <TeachButton sign={sign} />
      </details>
    </article>
  );
}
