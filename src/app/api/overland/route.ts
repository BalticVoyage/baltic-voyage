// Receives location batches from the Overland iPhone app.
// Overland setup: Receiver Endpoint = https://<site>/api/overland, Access Token = OVERLAND_TOKEN.
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkFixes, parseFeature, type Fix } from "@/lib/track";

function authorized(req: NextRequest): boolean {
  const expected = process.env.OVERLAND_TOKEN;
  if (!expected) return false;
  const header = req.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : (req.nextUrl.searchParams.get("token") ?? "");
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: { locations?: unknown[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const fallbackDevice = req.nextUrl.searchParams.get("device") ?? "phone";
  const fixes = (body.locations ?? []).map((f) => parseFeature(f, fallbackDevice)).filter((f): f is Fix => f !== null);

  const byDevice = new Map<string, Fix[]>();
  for (const f of fixes) byDevice.set(f.deviceId, [...(byDevice.get(f.deviceId) ?? []), f]);

  const db = createAdminClient();
  for (const [deviceId, deviceFixes] of byDevice) {
    const earliest = deviceFixes.reduce((a, f) => (f.recordedAt < a ? f.recordedAt : a), deviceFixes[0].recordedAt);
    const { data: prevRows, error: prevError } = await db.rpc("last_good_position", {
      p_device: deviceId,
      p_before: earliest.toISOString(),
    });
    if (prevError) return NextResponse.json({ error: prevError.message }, { status: 500 });
    const prev = prevRows?.[0] ? { recordedAt: new Date(prevRows[0].recorded_at), lat: prevRows[0].lat, lon: prevRows[0].lon } : null;

    const rows = checkFixes(deviceFixes, prev).map((f) => ({
      device_id: f.deviceId,
      recorded_at: f.recordedAt.toISOString(),
      geom: `SRID=4326;POINT(${f.lon} ${f.lat})`,
      speed_kn: f.speedKn,
      course_deg: f.courseDeg,
      accuracy_m: f.accuracyM,
      battery: f.battery,
      motion: f.motion,
      flagged: f.flagged,
      flag_reason: f.flagReason,
    }));
    const { error } = await db.from("positions").upsert(rows, { onConflict: "device_id,recorded_at", ignoreDuplicates: true });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Overland only deletes the batch from the phone when it sees exactly this.
  return NextResponse.json({ result: "ok" });
}
