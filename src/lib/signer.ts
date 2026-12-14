import { LEARNED_KEY } from "./useRegion";
import { ensureUser, supabase } from "./supabase";
import { parseRegion } from "./regions";
import { answerValue, type Answer } from "./review";

export const SIGNER_TYPES = [
  ["deaf", "Deaf"],
  ["hard_of_hearing", "Hard of hearing"],
  ["coda", "CODA (child of Deaf adults)"],
  ["interpreter", "Interpreter"],
  ["fluent_hearing", "Fluent hearing signer"],
  ["learner", "Learning ASL"],
] as const;

const TYPE_KEY = "signbridge:signerType";

/** What this device knows about the person. `type` is null until they've been asked, "" for "prefer not to say". */
export function savedSigner(): { type: string | null; region: string | null } {
  return {
    type: localStorage.getItem(TYPE_KEY) ?? (localStorage.getItem("signbridge:deaf") === "1" ? "deaf" : null),
    region: parseRegion(localStorage.getItem(LEARNED_KEY)),
  };
}

/** Saves who the reviewer is (private). Their answers are weighted by this, so it has to be saved before they answer.
 *  Leaves recording consent alone. */
export async function saveSigner(type: string, region: string | null) {
  const user = await ensureUser();
  const { error } = await supabase.from("profiles").upsert({
    user_id: user.id,
    signer_type: type || null,
    region,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
  localStorage.setItem(TYPE_KEY, type);
  localStorage.setItem(LEARNED_KEY, region ?? "");
}

/** Saves or changes this person's answer for a sign. Notes belong to objections only. */
export async function sendAnswer(signId: string, answer: Answer, note = "") {
  const user = await ensureUser();
  const { error } = await supabase.from("sign_votes").upsert(
    { sign_id: signId, user_id: user.id, value: answerValue(answer), answer, note: (answer === "wrong" && note.trim()) || null },
    { onConflict: "sign_id,user_id" },
  );
  if (error) throw error;
}

export type Tally = { mine: number; valid: number; wrong: number };

/** How people answered, per sign. Totals only. */
export async function loadTallies(signIds: string[]): Promise<Record<string, Tally>> {
  if (!signIds.length) return {};
  const { data } = await supabase.rpc("sign_answers", { p_sign_ids: signIds });
  return Object.fromEntries(((data ?? []) as (Tally & { sign_id: string })[]).map(({ sign_id, ...t }) => [sign_id, t]));
}
