import { headers } from "next/headers";
import { regionFromCodes } from "@/lib/regions";

/** A guess at the visitor's state or province from the network headers Vercel adds. Nothing is stored or logged,
 *  and the answer is only a default the visitor can change. Null when running locally. */
export async function GET() {
  const h = await headers();
  return Response.json(
    { region: regionFromCodes(h.get("x-vercel-ip-country"), h.get("x-vercel-ip-country-region")) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
