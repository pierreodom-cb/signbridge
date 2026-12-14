// The daily review: a few signs a day, answered by people who sign. Pure logic, so it can be tested.
import { nearness } from "./regions.ts";

export type Answer = "mine" | "valid" | "wrong";
/** Signs to review per day: small enough to finish, so the answers stay careful. */
export const DAILY = 3;
export const NOTE_MAX = 500;

export const ANSWERS: { id: Answer; label: string; short: string; tone: string }[] = [
  { id: "mine", label: "I sign it this way", short: "sign it this way", tone: "bg-emerald-100 border-emerald-300 text-emerald-900" },
  { id: "valid", label: "Valid, but I sign it differently", short: "valid, sign it differently", tone: "bg-sky-100 border-sky-300 text-sky-900" },
  { id: "wrong", label: "Not right", short: "not right", tone: "bg-rose-100 border-rose-300 text-rose-900" },
];

/** A regional or personal difference still approves the recording; only "not right" counts against it. */
export const answerValue = (a: Answer): 1 | -1 => (a === "wrong" ? -1 : 1);

/** The reviewer's own calendar day, e.g. "2026-12-14". */
export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export type Reviewable = {
  id: string;
  concept_id: number;
  contributor_id: string | null;
  status: string;
  weighted_score: number;
  view?: string | null;
  region?: string | null;
  created_at: string;
};

/** Which signs to ask about: undecided front takes by other people, one per meaning. Signs from the reviewer's
 *  region come first (they can judge those best), then the ones closest to being verified, then the oldest. */
export function pickReviews<T extends Reviewable>(
  signs: T[],
  { userId, region, exclude, count = DAILY }: { userId: string | null; region: string | null; exclude: Iterable<string>; count?: number },
): T[] {
  const skip = new Set(exclude);
  const open = signs.filter(
    (s) => s.status !== "verified" && s.view !== "side" && !skip.has(s.id) && !(userId && s.contributor_id === userId),
  );
  open.sort(
    (a, b) =>
      nearness(b.region, region) - nearness(a.region, region) ||
      Number(b.weighted_score) - Number(a.weighted_score) ||
      a.created_at.localeCompare(b.created_at),
  );
  const meanings = new Set<number>();
  return open.filter((s) => !meanings.has(s.concept_id) && meanings.add(s.concept_id)).slice(0, count);
}
