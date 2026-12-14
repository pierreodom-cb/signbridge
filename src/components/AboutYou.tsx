"use client";

import { RegionSelect } from "@/components/RegionPicker";
import type { Contributor } from "@/lib/publish";
import { SIGNER_TYPES } from "@/lib/signer";

export const inputStyle = "mt-1 min-h-11 w-full rounded-lg border-2 border-accent/30 bg-surface px-3 py-2 font-normal";

/** Credit, background and consent for someone who records signs. */
export default function AboutYou({ value, onChange }: { value: Contributor; onChange: (c: Contributor) => void }) {
  const set = (part: Partial<Contributor>) => onChange({ ...value, ...part });
  return (
    <fieldset className="grid grid-cols-2 gap-3 items-end border-t border-black/15 pt-3">
      <legend className="pr-3 font-bold">About you</legend>
      <label className="text-sm font-medium">
        Your name <span className="text-black/65 font-normal">(credit)</span>
        <input value={value.name} onChange={(e) => set({ name: e.target.value })} className={inputStyle} maxLength={60} />
      </label>
      <label className="text-sm font-medium">
        I am
        <select value={value.type} onChange={(e) => set({ type: e.target.value })} className={inputStyle}>
          <option value="">Prefer not to say</option>
          {SIGNER_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <label className="text-sm font-medium">
        Where you learned to sign
        <RegionSelect value={value.region} onChange={(region) => set({ region })} empty="Choose a state or province" elsewhere className={inputStyle} />
      </label>
      <label className="text-sm flex items-start gap-2 pb-2">
        <input type="checkbox" checked={value.consent} onChange={(e) => set({ consent: e.target.checked })} className="w-4 h-4 mt-0.5" />
        <span>Use my takes to teach SignBridge&rsquo;s camera <span className="block text-xs text-black/65">You can withdraw them any time.</span></span>
      </label>
      <p className="col-span-2 text-xs text-black/65">
        Shown with your signs: your name, where you learned to sign, and whether you&rsquo;re Deaf or hard of hearing. Any other
        answer to &ldquo;I am&rdquo; stays private.
      </p>
      <p className="col-span-2 text-xs text-black/65">
        Other signers approve your signs, not you. Deaf and hard-of-hearing signers&rsquo; approvals count double, and every approved
        sign needs at least one.
      </p>
    </fieldset>
  );
}
