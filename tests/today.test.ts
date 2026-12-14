import assert from "node:assert/strict";
import { test } from "node:test";
import { newsFor, pickForDay, snapshot, type OwnSign } from "../src/lib/today.ts";

const items = Array.from({ length: 12 }, (_, i) => ({ id: `sign-${i}` }));

test("everyone sees the same sign on the same day, whatever order the list arrives in", () => {
  assert.equal(pickForDay(items, "2026-12-14")!.id, pickForDay([...items].reverse(), "2026-12-14")!.id);
  assert.equal(pickForDay([], "2026-12-14"), null);
});

test("the sign changes from day to day and most signs get a turn", () => {
  const days = Array.from({ length: 120 }, (_, i) => pickForDay(items, `day-${i}`)!.id);
  assert.ok(new Set(days).size >= 11);
});

test("a sign added during the day either becomes today's sign or leaves it alone", () => {
  const before = pickForDay(items, "2026-12-14")!.id;
  const after = pickForDay([...items, { id: "new" }], "2026-12-14")!.id;
  assert.ok(after === before || after === "new");
});

const own = (o: Partial<OwnSign>): OwnSign => ({ id: "a", gloss: "HELP", status: "pending", mine: 0, valid: 0, ...o });

test("a signer hears about new approvals once", () => {
  const now = [own({ mine: 1, valid: 2 })];
  assert.deepEqual(newsFor(now, {}), [{ id: "a", gloss: "HELP", approvals: 3, approved: false }]);
  assert.deepEqual(newsFor(now, snapshot(now)), []);
});

test("approval is news; objections and withdrawn answers are not", () => {
  const seen = snapshot([own({ mine: 2 })]);
  assert.equal(newsFor([own({ mine: 2, status: "verified" })], seen)[0].approved, true);
  assert.deepEqual(newsFor([own({ mine: 1, status: "disputed" })], seen), []);
});
