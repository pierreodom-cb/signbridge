"use client";

import { CANADA_REGIONS, ELSEWHERE, US_REGIONS } from "@/lib/regions";

export function RegionSelect({ value, onChange, empty, elsewhere = false, className = "", label }: {
  value: string | null;
  onChange: (region: string | null) => void;
  /** Text for "no region". */
  empty: string;
  elsewhere?: boolean;
  className?: string;
  label?: string;
}) {
  return (
    <select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} className={className} aria-label={label}>
      <option value="">{empty}</option>
      <optgroup label="United States">{US_REGIONS.map((r) => <option key={r}>{r}</option>)}</optgroup>
      <optgroup label="Canada">{CANADA_REGIONS.map((r) => <option key={r}>{r}</option>)}</optgroup>
      {elsewhere && <option>{ELSEWHERE}</option>}
    </select>
  );
}

/** "Show signs from [Texas] first", with a note when the region is only a guess. */
export default function RegionPicker({ region, guessed, choose, label, hint }: {
  region: string | null;
  guessed: boolean;
  choose: (region: string | null) => void;
  label: string;
  hint?: string;
}) {
  return (
    <div className="text-sm flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="text-black/70">{label}</span>
      <RegionSelect value={region} onChange={choose} empty="Any region" label={label} className="rounded-xl border border-black/15 bg-white px-2 py-1.5 max-w-52" />
      {guessed ? <span className="text-xs text-black/65">Guessed from your location. Change it if that&rsquo;s not right.</span> : hint && <span className="text-xs text-black/65">{hint}</span>}
    </div>
  );
}
