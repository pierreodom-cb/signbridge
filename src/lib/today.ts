// One sign a day, the same for everyone. Pure logic, so it can be tested.

/** A stable pseudo-random number for a string (FNV-1a with a final mix). */
function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}

/** Today's pick. Each item gets its own score for the day and the highest wins, so adding an item during the day
 *  rarely changes the answer, and two people with the same list always see the same one. */
export function pickForDay<T extends { id: string | number }>(items: T[], day: string): T | null {
  let best: T | null = null;
  let top = -1;
  for (const item of items) {
    const score = hash(`${day}:${item.id}`);
    if (score > top) [best, top] = [item, score];
  }
  return best;
}

export type SeenSign = { approvals: number; status: string };
export type OwnSign = { id: string; gloss: string; status: string; mine: number; valid: number };

/** What happened to a signer's own recordings since they last looked. Good news only: objections are shown with
 *  their notes on the Record page, not as a greeting. */
export function newsFor(signs: OwnSign[], seen: Record<string, SeenSign>) {
  return signs.flatMap((s) => {
    const before = seen[s.id] ?? { approvals: 0, status: "pending" };
    const approvals = s.mine + s.valid - before.approvals;
    const approved = s.status === "verified" && before.status !== "verified";
    return approvals > 0 || approved ? [{ id: s.id, gloss: s.gloss, approvals: Math.max(0, approvals), approved }] : [];
  });
}

export const snapshot = (signs: OwnSign[]): Record<string, SeenSign> =>
  Object.fromEntries(signs.map((s) => [s.id, { approvals: s.mine + s.valid, status: s.status }]));
