// Where signers learned ASL. Signs vary by region, so the app shows your region's version first and can use
// region to settle a close call. Only a state or province is kept, never a town or an exact location.

type Area = "Northeast" | "South" | "Midwest" | "Southwest" | "West" | "Canada";

const US: Record<Exclude<Area, "Canada">, string> = {
  Northeast: "CT Connecticut|DE Delaware|DC Washington DC|ME Maine|MD Maryland|MA Massachusetts|NH New Hampshire|NJ New Jersey|NY New York|PA Pennsylvania|RI Rhode Island|VT Vermont",
  South: "AL Alabama|AR Arkansas|FL Florida|GA Georgia|KY Kentucky|LA Louisiana|MS Mississippi|NC North Carolina|PR Puerto Rico|SC South Carolina|TN Tennessee|VA Virginia|WV West Virginia",
  Midwest: "IL Illinois|IN Indiana|IA Iowa|KS Kansas|MI Michigan|MN Minnesota|MO Missouri|NE Nebraska|ND North Dakota|OH Ohio|SD South Dakota|WI Wisconsin",
  Southwest: "AZ Arizona|NM New Mexico|OK Oklahoma|TX Texas",
  West: "AK Alaska|CA California|CO Colorado|HI Hawaii|ID Idaho|MT Montana|NV Nevada|OR Oregon|UT Utah|WA Washington|WY Wyoming",
};
const CANADA =
  "AB Alberta|BC British Columbia|MB Manitoba|NB New Brunswick|NL Newfoundland and Labrador|NS Nova Scotia|NT Northwest Territories|NU Nunavut|ON Ontario|PE Prince Edward Island|QC Quebec|SK Saskatchewan|YT Yukon";

type Region = { code: string; name: string; area: Area };
const REGIONS: Region[] = (Object.entries({ ...US, Canada: CANADA }) as [Area, string][]).flatMap(([area, list]) =>
  list.split("|").map((r) => ({ code: r.slice(0, 2), name: r.slice(3), area })),
);
const byName = new Map(REGIONS.map((r) => [r.name.toLowerCase(), r]));
const byCode = new Map(REGIONS.map((r) => [r.code, r]));

/** For someone who learned ASL in another country. */
export const ELSEWHERE = "Outside the US and Canada";
const names = (inCanada: boolean) => REGIONS.filter((r) => (r.area === "Canada") === inCanada).map((r) => r.name).sort();
export const US_REGIONS = names(false);
export const CANADA_REGIONS = names(true);

/** "Texas", "TX" or "Austin, TX" → "Texas". Null when it isn't a place we know. */
export function parseRegion(text: string | null | undefined): string | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  if (t === ELSEWHERE) return t;
  const last = t.split(",").pop()!.trim();
  for (const s of [t, last]) {
    const hit = byName.get(s.toLowerCase()) ?? (s.length === 2 ? byCode.get(s.toUpperCase()) : undefined);
    if (hit) return hit.name;
  }
  return null;
}

/** Country + state code from a network lookup ("US", "TX") → "Texas". */
export function regionFromCodes(country: string | null, code: string | null): string | null {
  const hit = byCode.get((code ?? "").toUpperCase());
  return hit && country === (hit.area === "Canada" ? "CA" : hit.code === "PR" ? hit.code : "US") ? hit.name : null;
}

/** 2 = same state or province, 1 = same part of the country, 0 = elsewhere or unknown. */
export function nearness(a: string | null | undefined, b: string | null | undefined): 0 | 1 | 2 {
  const [x, y] = [parseRegion(a), parseRegion(b)];
  if (!x || !y || x === ELSEWHERE || y === ELSEWHERE) return 0;
  if (x === y) return 2;
  return byName.get(x.toLowerCase())!.area === byName.get(y.toLowerCase())!.area ? 1 : 0;
}

type Rankable = { status: string; score: number; view?: string; region?: string | null };

/** Order for showing a sign: your state first, then verified, then nearby. Disputed takes always come last,
 *  and a front take beats a side (90°) take from the same place. */
export function signRank(s: Rankable, region: string | null): number {
  const near = nearness(s.region, region);
  return (
    (s.status === "disputed" ? -10000 : s.status === "verified" ? 300 : 0) +
    (near === 2 ? 400 : near === 1 ? 150 : 0) +
    (s.view === "side" ? -100 : 0) +
    Math.max(-40, Math.min(40, s.score))
  );
}

/** The best take from each region, best first. Takes with no region share one entry. */
export function bestPerRegion<T extends Rankable>(signs: T[], region: string | null): T[] {
  const best = new Map<string, T>();
  for (const s of [...signs].sort((a, b) => signRank(b, region) - signRank(a, region))) {
    const key = parseRegion(s.region) ?? "";
    if (!best.has(key)) best.set(key, s);
  }
  return [...best.values()];
}
