// Recognition evaluation harness:  npm run eval
//
// Pulls every ASL recording with landmarks from Supabase (public data) and measures:
//   A. Robustness: each take is re-played as a "different signer" (augmentation: body size / camera distance,
//      placement relative to the body, hand size, speed, sensor jitter, and other handedness).
//   B. Leave-one-out: for meanings with 2+ takes, hold one take out and recognise it from the others.
// It compares the v2 engine (src/lib/engine.ts) with the v1 hackathon matcher (re-implemented below).

import {
  augmentRaw,
  buildModel,
  classify,
  decide,
  features,
  makeTemplate,
  rng,
  type RawFrame,
  type Template,
} from "../src/lib/engine.ts";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://riqbixzbeanladzhtuwh.supabase.co";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "sb_publishable_ITnqCTgYnnhlBlHOLaCD3A_3r_GjJvp";

type Row = {
  id: string;
  gloss: string;
  concept_id: number;
  contributor_id: string | null;
  status: string;
  landmarks: number[][];
  raw_landmarks: RawFrame[] | null;
};

const res = await fetch(
  `${URL}/rest/v1/signs?select=id,gloss,concept_id,contributor_id,status,landmarks,raw_landmarks&language_code=eq.ase&landmarks=not.is.null&consent_training=is.true&status=neq.disputed`,
  { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } },
);
const rows = (await res.json()) as Row[];
type Item = { gloss: string };
const mk = (r: Row) =>
  makeTemplate<Item>({
    id: r.id,
    concept: String(r.concept_id),
    item: { gloss: r.gloss },
    signer: r.contributor_id,
    verified: r.status === "verified",
    raw: r.raw_landmarks,
    legacy: r.raw_landmarks ? null : r.landmarks,
  });
const templates = rows.map(mk).filter(Boolean) as Template<Item>[];
const full = templates.filter((t) => t.feats.full).length;
console.log(`${templates.length} ASL takes · ${new Set(templates.map((t) => t.concept)).size} meanings · ${full} with body-relative (v2) landmarks`);

// ───────────── v1 baseline (hackathon matcher) ─────────────
const PER = 44;
function v1Frame(f: RawFrame): number[] {
  const hands = [...f.h].sort((a, b) => a[0] - b[0]).slice(0, 2);
  const out = new Array(88).fill(0);
  hands.forEach((h, i) => {
    const base = i * PER;
    const scale = Math.hypot(h[27] - h[0], h[28] - h[1]) || 1;
    for (let j = 0; j < 21; j++) {
      out[base + j * 2] = (h[j * 3] - h[0]) / scale;
      out[base + j * 2 + 1] = (h[j * 3 + 1] - h[1]) / scale;
    }
    out[base + 42] = h[0] * 4;
    out[base + 43] = h[1] * 4;
  });
  return out;
}
function resample(seq: number[][], n = 16) {
  return Array.from({ length: n }, (_, i) => {
    const t = (i * (seq.length - 1)) / Math.max(n - 1, 1);
    const lo = Math.floor(t);
    const hi = Math.min(lo + 1, seq.length - 1);
    const f = t - lo;
    return seq[lo].map((v, k) => v * (1 - f) + seq[hi][k] * f);
  });
}
const empty = (fr: number[], s: number) => fr.slice(s * PER, (s + 1) * PER).every((v) => v === 0);
const canon = (s: number[][]) => s.map((fr) => (empty(fr, 0) && !empty(fr, 1) ? [...fr.slice(PER), ...fr.slice(0, PER)] : fr));
const mirror = (s: number[][]) =>
  s.map((fr) => {
    const o = new Array(88).fill(0);
    for (let h = 0; h < 2; h++) {
      for (let j = 0; j < 21; j++) {
        o[(1 - h) * PER + j * 2] = -fr[h * PER + j * 2];
        o[(1 - h) * PER + j * 2 + 1] = fr[h * PER + j * 2 + 1];
      }
      o[(1 - h) * PER + 42] = fr[h * PER + 42] === 0 && fr[h * PER + 43] === 0 ? 0 : 4 - fr[h * PER + 42];
      o[(1 - h) * PER + 43] = fr[h * PER + 43];
    }
    return o;
  });
function dtw88(a: number[][], b: number[][]) {
  const D = Array.from({ length: 17 }, () => new Array(17).fill(Infinity));
  D[0][0] = 0;
  for (let i = 1; i <= 16; i++)
    for (let j = Math.max(1, i - 3); j <= Math.min(16, i + 3); j++) {
      let d = 0;
      for (let k = 0; k < 88; k++) d += (a[i - 1][k] - b[j - 1][k]) ** 2;
      D[i][j] = Math.sqrt(d) + Math.min(D[i - 1][j], D[i][j - 1], D[i - 1][j - 1]);
    }
  return D[16][16] / 16;
}
const v1Seq = (raw: RawFrame[]) => canon(resample(raw.filter((f) => f.h.length).map(v1Frame)));
const v1Templates = templates.map((t) => ({ concept: t.concept, seq: v1Seq(t.raw!) }));
function v1Classify(raw: RawFrame[], pool = v1Templates) {
  const q = v1Seq(raw);
  const qm = canon(mirror(q));
  const ranked = pool.map((t) => ({ concept: t.concept, d: Math.min(dtw88(q, t.seq), dtw88(qm, t.seq)) })).sort((a, b) => a.d - b.d);
  const byConcept: { concept: string; d: number }[] = [];
  for (const r of ranked) if (!byConcept.some((c) => c.concept === r.concept)) byConcept.push(r);
  const [a, b] = byConcept;
  return { ranked: byConcept.map((c) => c.concept), accept: a.d <= 4 && (!b || b.d / a.d > 1.08) };
}

// ───────────── Metrics ─────────────
type Tally = { n: number; top1: number; top5: number; correctAccept: number; wrongAccept: number };
const tally = (): Tally => ({ n: 0, top1: 0, top5: 0, correctAccept: 0, wrongAccept: 0 });
function score(t: Tally, truth: string, ranked: string[], accept: boolean) {
  t.n++;
  if (ranked[0] === truth) t.top1++;
  if (ranked.slice(0, 5).includes(truth)) t.top5++;
  if (accept && ranked[0] === truth) t.correctAccept++;
  if (accept && ranked[0] !== truth) t.wrongAccept++;
}
const pct = (x: number, n: number) => (n ? `${((100 * x) / n).toFixed(0)}%` : "–").padStart(5);
function report(name: string, v1: Tally, v2: Tally) {
  console.log(`\n${name}  (n=${v2.n})`);
  console.log("                         v1 (hackathon)   v2 (variant-aware)");
  console.log(`  top-1                      ${pct(v1.top1, v1.n)}            ${pct(v2.top1, v2.n)}`);
  console.log(`  top-5                      ${pct(v1.top5, v1.n)}            ${pct(v2.top5, v2.n)}`);
  console.log(`  captioned correctly        ${pct(v1.correctAccept, v1.n)}            ${pct(v2.correctAccept, v2.n)}`);
  console.log(`  captioned WRONG            ${pct(v1.wrongAccept, v1.n)}            ${pct(v2.wrongAccept, v2.n)}`);
}

const t0 = performance.now();
const model = buildModel(templates);
console.log(`model: ${model.variants.length} variants, built in ${(performance.now() - t0).toFixed(0)} ms, scale full=${model.scale.full.toFixed(2)} legacy=${model.scale.legacy.toFixed(2)}`);

// A. Robustness, at increasing amounts of variation
for (const strength of [1, 2, 3]) {
  const A1 = tally();
  const A2 = tally();
  const rand = rng(42 + strength);
  for (const t of templates) {
    for (let k = 0; k < 6; k++) {
      const aug = augmentRaw(t.raw!, rand, { mirror: k === 5, strength });
      const c = classify(model, features(aug));
      score(A2, t.concept, c.map((x) => x.concept), decide(c));
      const o = v1Classify(aug);
      score(A1, t.concept, o.ranked, o.accept);
    }
  }
  report(`A${strength}. Same take as a different signer, variation ×${strength} (distance, position in frame, placement, hand size, speed, handedness)`, A1, A2);
}

// C. Live-style clip: the camera cuts the sign wherever the signer paused (no raise/lower), plus signer variation.
for (const strength of [1, 2]) {
  const C1 = tally();
  const C2 = tally();
  const C2loose = tally();
  const rand = rng(99 + strength);
  for (const t of templates) {
    const hands = t.raw!.filter((f) => f.h.length);
    for (let k = 0; k < 6; k++) {
      const a = Math.floor(hands.length * rand() * 0.3);
      const b = Math.ceil(hands.length * (1 - 0.1 - rand() * 0.3));
      const clip = augmentRaw(hands.slice(a, Math.max(a + 6, b)), rand, { mirror: k === 5, strength });
      const c = classify(model, features(clip));
      score(C2, t.concept, c.map((x) => x.concept), decide(c));
      score(C2loose, t.concept, c.map((x) => x.concept), decide(c, 1.6));
      const o = v1Classify(clip);
      score(C1, t.concept, o.ranked, o.accept);
    }
  }
  report(`C${strength}. Live-style clip (cut at pauses) as a different signer, variation ×${strength}`, C1, C2);
  console.log(`  v2 with tolerance 1.6: captioned correctly ${pct(C2loose.correctAccept, C2loose.n)}, wrong ${pct(C2loose.wrongAccept, C2loose.n)}`);
}

// B. Leave-one-out
const B1 = tally();
const B2 = tally();
for (let i = 0; i < templates.length; i++) {
  const t = templates[i];
  const rest = templates.filter((_, j) => j !== i);
  if (!rest.some((r) => r.concept === t.concept)) continue;
  const m = buildModel(rest);
  const c = classify(m, t.feats);
  score(B2, t.concept, c.map((x) => x.concept), decide(c));
  const o = v1Classify(t.raw!, v1Templates.filter((_, j) => j !== i));
  score(B1, t.concept, o.ranked, o.accept);
}
report("B. Held-out take of a meaning with 2+ takes", B1, B2);

// Variant report
console.log("\nLearned variants (meaning → variants: takes / signers / tolerance)");
for (const vs of model.byConcept.values()) {
  if (vs.length > 1 || vs[0].members.length > 1)
    console.log(`  ${vs[0].members[0].item.gloss.padEnd(18)} ${vs.map((v) => `${v.members.length}/${v.signers}/${v.tolerance.toFixed(2)}`).join("  ")}`);
}
