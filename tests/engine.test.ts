import assert from "node:assert/strict";
import { test } from "node:test";
import {
  augmentRaw,
  buildModel,
  classify,
  compactRaw,
  decide,
  estimateView,
  FEATURE_LEN,
  features,
  featurize,
  learnContrast,
  makeTemplate,
  rng,
  SEQ_LEN,
  type Template,
} from "../src/lib/engine.ts";
import { sign, SIDE_BODY, SIGNS } from "./synthetic.ts";

const rand = rng(11);
// Three takes per sign, each a little different (size, position, speed, jitter), like three real takes.
const templates = Object.entries(SIGNS).flatMap(([name, raw]) =>
  [0, 1, 2].map((i) => makeTemplate({ id: `${name}-${i}`, concept: name, item: name, signer: `s${i}`, verified: false, raw: augmentRaw(raw, rand) })!),
) as Template<string>[];
const model = buildModel(templates);

test("featurize gives 16 frames × 58 features", () => {
  const f = featurize(SIGNS.OPEN_CHEST, "full");
  assert.equal(f.length, SEQ_LEN);
  for (const row of f) assert.equal(row.length, FEATURE_LEN);
  assert.ok(f.flat().every(Number.isFinite));
});

test("each sign is recognised from a new take", () => {
  const q = rng(99);
  let right = 0;
  let total = 0;
  for (const [name, raw] of Object.entries(SIGNS)) {
    for (let i = 0; i < 5; i++, total++) if (classify(model, features(augmentRaw(raw, q)), 3)[0]?.concept === name) right++;
  }
  assert.ok(right >= total - 1, `${right}/${total} top-1`);
});

test("left-handed (mirrored) signing is recognised", () => {
  const q = rng(5);
  for (const [name, raw] of Object.entries(SIGNS)) assert.equal(classify(model, features(augmentRaw(raw, q, { mirror: true })), 3)[0]?.concept, name);
});

test("a clean take is captioned without asking", () => {
  const c = classify(model, features(augmentRaw(SIGNS.FIST_CHEST, rng(3))), 5);
  assert.equal(c[0].concept, "FIST_CHEST");
  assert.ok(decide(c), `score ${c[0].score.toFixed(2)}, next ${c[1]?.score.toFixed(2)}`);
});

test("a correction learns the parameter that separates two signs", () => {
  const face = learnContrast(model, features(augmentRaw(SIGNS.OPEN_FACE, rng(8))), "OPEN_FACE", "OPEN_CHEST");
  assert.equal(face?.aspect, "location");
  const fist = learnContrast(model, features(augmentRaw(SIGNS.FIST_CHEST, rng(8))), "FIST_CHEST", "OPEN_CHEST");
  assert.equal(fist?.aspect, "handshape");
});

test("camera angle is read from the shoulders", () => {
  assert.equal(estimateView(SIGNS.OPEN_CHEST), "front");
  assert.equal(estimateView(sign([0.45, 0.7], [0.58, 0.7], 0, 20, SIDE_BODY)), "side");
});

test("stored takes are compacted to at most 32 frames", () => {
  assert.ok(compactRaw(sign([0.4, 0.6], [0.6, 0.6], 0, 90)).length <= 32);
});
