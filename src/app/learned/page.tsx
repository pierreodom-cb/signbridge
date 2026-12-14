"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { buildModel, SPLIT, type Template } from "@/lib/engine";
import { parseRegion } from "@/lib/regions";
import { isConfigured, supabase } from "@/lib/supabase";
import { loadAslTemplates, type Item } from "@/lib/templates";

const SIGNER_GOAL = 5;
const regionsOf = (ts: Template<Item>[]) => [...new Set(ts.map((t) => parseRegion(t.region)).filter(Boolean))];

export default function LearnedPage() {
  const [templates, setTemplates] = useState<Template<Item>[] | null>(null);
  const [stats, setStats] = useState<{ total: number; top1: number | null; top5: number | null } | null>(null);

  useEffect(() => {
    if (!isConfigured) return;
    loadAslTemplates().then(setTemplates).catch(() => setTemplates([]));
    supabase.rpc("recognition_stats").then(({ data }) => data?.[0] && setStats(data[0]));
  }, []);

  const model = useMemo(() => (templates ? buildModel(templates) : null), [templates]);
  const rows = useMemo(
    () =>
      model
        ? [...model.byConcept.values()]
            .map((vs) => ({ vs, takes: vs.reduce((n, v) => n + v.members.length, 0), signers: new Set(vs.flatMap((v) => v.members.map((m) => m.signer ?? m.id))).size }))
            .sort((a, b) => b.signers - a.signers || b.takes - a.takes)
        : [],
    [model],
  );
  const signers = model ? new Set(model.templates.map((t) => t.signer ?? t.id)).size : 0;
  const bodyRelative = model ? model.templates.filter((t) => t.feats.full).length : 0;
  const sideTakes = model ? model.templates.filter((t) => t.view === "side").length : 0;

  return (
    <div className="flex flex-col gap-8 max-w-4xl mx-auto">
      <header className="enter">
        <h1 className="text-3xl font-semibold tracking-tight">How the camera learns</h1>
        <p className="text-black/60 mt-2 max-w-2xl">
          People sign the same word differently: taller or shorter, closer to the camera, a little higher or faster,
          left- or right-handed, or a different regional form altogether. SignBridge learns that variation from the
          community instead of expecting everyone to sign like one recording.
        </p>
      </header>

      <section className="grid sm:grid-cols-3 gap-3">
        {[
          ["1 · Measure against the body", "Hand position is measured from the signer's shoulders, in shoulder widths, and handshape from finger joint angles. Height, build and where you stand in the frame stop mattering."],
          ["2 · Group takes into forms", `Takes of the same meaning that look alike become one form; its learned tolerance grows with the variation between them. Takes that differ by more than ${Math.round(SPLIT * 100)}% of the gap between different signs become a separate form, so a word can have several correct signs.`],
          ["3 · Deaf-led approval", "Votes from Deaf and hard-of-hearing signers count double, and a sign is verified only with at least one. Verified forms get more tolerance; your own corrections teach the camera how you sign, on your device."],
        ].map(([t, d]) => (
          <div key={t} className="lift rounded-3xl border border-black/10 bg-surface p-4">
            <p className="font-medium">{t}</p>
            <p className="text-sm text-black/60 mt-1">{d}</p>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-center">
        {(
          [
            ["takes", model?.templates.length],
            ["meanings", model?.byConcept.size],
            ["forms learned", model?.variants.length],
            ["side-view takes", model ? sideTakes : undefined],
            ["signers", signers],
            ["tap-to-correct top-5", stats?.total ? `${Math.round((stats.top5 ?? 0) * 100)}%` : "–"],
          ] as const
        ).map(([l, v]) => (
          <div key={l} className="rounded-2xl border border-black/10 bg-white p-3">
            <p className="text-2xl font-semibold tabular-nums">{v ?? <span className="skeleton inline-block w-10 h-6" />}</p>
            <p className="text-xs text-black/50">{l}</p>
          </div>
        ))}
      </section>

      <section>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-xl font-semibold">What it knows</h2>
          <p className="text-xs text-black/50">{bodyRelative} of {model?.templates.length ?? 0} takes have body tracking · goal: {SIGNER_GOAL} signers per sign</p>
        </div>
        {!model ? (
          <div className="mt-3 flex flex-col gap-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-14 rounded-2xl" />)}</div>
        ) : rows.length === 0 ? (
          <p className="mt-3 text-black/60">Nothing yet. <Link href="/contribute" className="underline">Record the first sign</Link>.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2 enter-stagger">
            {rows.map(({ vs, takes, signers }) => {
              const first = vs[0].members[0].item;
              return (
                <li key={vs[0].concept} className="rounded-2xl border border-black/10 bg-white p-3 flex flex-wrap items-center gap-3">
                  <div className="min-w-40">
                    <p className="font-mono uppercase text-sm">{first.gloss}</p>
                    <p className="text-xs text-black/50">{first.english}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 flex-1">
                    {vs.map((v, i) => (
                      <span key={i} className={`rounded-full px-2.5 py-1 text-xs border ${v.verified ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-slate-50 border-black/10 text-black/70"}`}>
                        {v.view === "side" ? "↻ side · " : ""}
                        {vs.length > 1 ? `Form ${i + 1}` : "1 form"} · {v.members.length} take{v.members.length > 1 ? "s" : ""} · {v.signers} signer{v.signers > 1 ? "s" : ""}
                        {v.verified ? " · ✓" : ""}
                        {regionsOf(v.members).map((r) => ` · 📍 ${r}`).join("")}
                      </span>
                    ))}
                  </div>
                  <div className="w-full sm:w-44">
                    <div className="h-1.5 rounded-full bg-black/5 overflow-hidden">
                      <div className="h-full bg-accent rounded-full" style={{ width: `${Math.min(100, (signers / SIGNER_GOAL) * 100)}%` }} />
                    </div>
                    <p className="text-[11px] text-black/50 mt-1">
                      {signers >= SIGNER_GOAL ? "camera-ready" : `${SIGNER_GOAL - signers} more signer${SIGNER_GOAL - signers > 1 ? "s" : ""} needed`} · {takes} take{takes > 1 ? "s" : ""}
                      {!vs.some((v) => v.view === "side") && " · no side view yet"}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <p className="text-sm text-black/60">
        Every recording is consented, credited and tied to who made it and where they learned to sign. That verified,
        Deaf-approved record is what the camera learns from.{" "}
        <Link href="/contribute" className="underline">Add a take →</Link>
      </p>
    </div>
  );
}
