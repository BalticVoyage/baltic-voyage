import { NextResponse, type NextRequest } from "next/server";
import { createClient, currentUserId } from "@/lib/supabase/server";
import { buildNearby } from "@/lib/nearbyData";

/** The same copy as the page, with the forecast around the phone's own position (?lat=&lon=). */
export async function GET(req: NextRequest) {
  if (!(await currentUserId())) return NextResponse.json({ error: "signed out" }, { status: 401 });
  const lat = Number(req.nextUrl.searchParams.get("lat"));
  const lon = Number(req.nextUrl.searchParams.get("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return NextResponse.json({ error: "bad position" }, { status: 400 });
  // Round to about 1 nm, so the forecast store can share answers.
  const data = await buildNearby(await createClient(), { lat: Math.round(lat * 60) / 60, lon: Math.round(lon * 60) / 60 });
  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
