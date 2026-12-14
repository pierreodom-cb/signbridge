import assert from "node:assert/strict";
import { test } from "node:test";
import { applyRegion, augmentRaw, buildModel, classify, decide, features, makeTemplate, rng, type Candidate, type Template } from "../src/lib/engine.ts";
import { bestPerRegion, CANADA_REGIONS, ELSEWHERE, nearness, parseRegion, regionFromCodes, signRank, US_REGIONS } from "../src/lib/regions.ts";
import { SIGNS } from "./synthetic.ts";

test("places are reduced to a state or province", () => {
  for (const t of ["Texas", "texas", "TX", "Austin, TX", " Austin, Texas "]) assert.equal(parseRegion(t), "Texas");
  assert.equal(parseRegion("Toronto, ON"), "Ontario");
  assert.equal(parseRegion(ELSEWHERE), ELSEWHERE);
  for (const t of ["", null, undefined, "Narnia"]) assert.equal(parseRegion(t), null);
  assert.equal(US_REGIONS.length, 52); // 50 states, DC, Puerto Rico
  assert.equal(CANADA_REGIONS.length, 13);
});

test("a network lookup only matches the right country", () => {
  assert.equal(regionFromCodes("US", "TX"), "Texas");
  assert.equal(regionFromCodes("CA", "ON"), "Ontario");
  assert.equal(regionFromCodes("AU", "WA"), null); // Western Australia, not Washington
  assert.equal(regionFromCodes(null, null), null);
});

test("nearness: same state, same part of the country, elsewhere", () => {
  assert.equal(nearness("Austin, TX", "Texas"), 2);
  assert.equal(nearness("Texas", "Oklahoma"), 1);
  assert.equal(nearness("Texas", "New York"), 0);
  assert.equal(nearness(null, "Texas"), 0);
  assert.equal(nearness(ELSEWHERE, ELSEWHERE), 0);
});

const s = (id: string, region: string | null, o: object = {}) => ({ id, region, status: "pending", score: 0, view: "front", ...o });

test("each person sees their own region's version first, with the others still there", () => {
  const nurse = [s("ny", "New York"), s("tx", "Texas"), s("tx-side", "Texas", { view: "side" }), s("none", null)];
  const ids = (r: string | null) => bestPerRegion(nurse, r).map((x) => x.id);
  assert.equal(ids("Texas")[0], "tx");
  assert.equal(ids("New York")[0], "ny");
  assert.deepEqual([...ids("Texas")].sort(), ["none", "ny", "tx"]);
  assert.equal(ids("Oklahoma")[0], "tx"); // nearest neighbour
});

test("disputed signs never come first, and verified wins when nobody local has signed it", () => {
  assert.ok(signRank(s("a", "Texas", { status: "disputed", score: 99 }), "Texas") < signRank(s("b", null), "Texas"));
  assert.ok(signRank(s("a", "Ohio", { status: "verified" }), "Texas") > signRank(s("b", "Oklahoma"), "Texas"));
});

// NURSE is signed two ways (Texas at the chest, New York at the face); DOCTOR the other way round.
const rand = rng(21);
const take = (concept: string, region: string | null, raw: (typeof SIGNS)["OPEN_CHEST"], i: number) =>
  makeTemplate({ id: `${concept}-${region}-${i}`, concept, item: concept, signer: `${region}-${i}`, verified: false, region, raw: augmentRaw(raw, rand, { strength: 0.5 }) })!;
const both = (concept: string, region: string | null, raw: (typeof SIGNS)["OPEN_CHEST"]) => [0, 1].map((i) => take(concept, region, raw, i));
const known = buildModel<string>([
  ...both("NURSE", "Texas", SIGNS.OPEN_CHEST),
  ...both("NURSE", "New York", SIGNS.FIST_CHEST),
  ...both("DOCTOR", "New York", SIGNS.OPEN_CHEST),
  ...both("DOCTOR", "Texas", SIGNS.FIST_CHEST),
] as Template<string>[]);
const chest = features(augmentRaw(SIGNS.OPEN_CHEST, rng(4), { strength: 0.5 }));
const tie = (c: Candidate<string>[], first: string) => [...c].sort((x) => (x.concept === first ? -1 : 1)).map((x) => ({ ...x, score: 0.8 }));

test("the same movement reads as the local sign, and it still asks", () => {
  const c = classify(known, chest, 5);
  for (const first of ["NURSE", "DOCTOR"]) {
    const tx = applyRegion(known, tie(c, first), (r) => nearness(r, "Texas"));
    const ny = applyRegion(known, tie(c, first), (r) => nearness(r, "New York"));
    assert.equal(tx[0].concept, "NURSE");
    assert.equal(ny[0].concept, "DOCTOR");
    if (tx[0].byRegion) assert.equal(decide(tx), false);
  }
});

test("region never overrides a clear match or a personal correction", () => {
  const c = tie(classify(known, chest, 5), "DOCTOR");
  const near = (r: string | null | undefined) => nearness(r, "Texas");
  assert.equal(applyRegion(known, [c[0], { ...c[1], score: 1.2 }], near)[0].concept, "DOCTOR");
  assert.equal(applyRegion(known, [{ ...c[0], personal: true }, c[1]], near)[0].concept, "DOCTOR");
  assert.equal(applyRegion(known, c, () => 0)[0].concept, "DOCTOR");
});

test("a word nobody local has recorded isn't held against it", () => {
  const gap = buildModel<string>([...both("NURSE", "Texas", SIGNS.OPEN_CHEST), ...both("DOCTOR", "New York", SIGNS.OPEN_CHEST)] as Template<string>[]);
  const c = tie(classify(gap, chest, 5), "DOCTOR");
  assert.equal(applyRegion(gap, c, (r) => nearness(r, "Texas"))[0].concept, "DOCTOR");
});
