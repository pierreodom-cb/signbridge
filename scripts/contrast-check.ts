// Sanity check for contrast learning: for pairs of signs, which parameter does a correction learn?
import { augmentRaw, buildModel, features, learnContrast, makeTemplate, rng, type RawFrame } from "../src/lib/engine.ts";
const URL = "https://riqbixzbeanladzhtuwh.supabase.co", KEY = "sb_publishable_ITnqCTgYnnhlBlHOLaCD3A_3r_GjJvp";
const rows: any[] = await (await fetch(`${URL}/rest/v1/signs?select=id,gloss,raw_landmarks&language_code=eq.ase&consent_training=eq.true&raw_landmarks=not.is.null`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } })).json();
const ts = rows.map((r) => makeTemplate({ id: r.id, concept: r.gloss, item: r.gloss, signer: "a", verified: false, raw: r.raw_landmarks as RawFrame[] })!).filter(Boolean);
const rand = rng(3);
const fmt = (w: Record<string, number>) => Object.entries(w).map(([k, v]) => `${k} ${v.toFixed(1)}`).join("  ");
for (const [right, wrong] of [["NURSE", "DOCTOR"], ["DOCTOR", "NURSE"], ["I-NEED-WATER", "I-NEED"], ["BOOK", "LAPTOP"], ["STRAWBERRY", "CHOCOLATE"]]) {
  const t = ts.find((x) => x.concept === right)!;
  const q = features(augmentRaw(t.raw!, rand, { strength: 1.5 }));
  const first = learnContrast(buildModel(ts.filter((x) => x.id !== t.id)), q, right, wrong); // first take of `right`
  const known = learnContrast(buildModel(ts), q, right, wrong); // `right` already has a take
  console.log(`${right.padEnd(13)} not ${wrong.padEnd(10)} first: ${first?.aspect.padEnd(10)} known: ${known?.aspect.padEnd(10)} ${fmt(known!.weights)}`);
}
