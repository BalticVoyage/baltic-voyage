// Parsing and plausibility checks for positions sent by the Overland app.
// Overland docs: https://github.com/aaronpk/Overland-iOS#api

export type OverlandFeature = {
  type: "Feature";
  geometry: { type: "Point"; coordinates: [number, number] | number[] };
  properties: {
    timestamp: string;
    speed?: number; // m/s, -1 when unknown
    course?: number; // degrees, -1 when unknown
    horizontal_accuracy?: number; // metres
    battery_level?: number; // 0..1
    device_id?: string;
    [key: string]: unknown;
  };
};

export type Fix = {
  deviceId: string;
  recordedAt: Date;
  lat: number;
  lon: number;
  speedKn: number | null;
  courseDeg: number | null;
  accuracyM: number | null;
  battery: number | null;
  /** iPhone motion states, e.g. ["driving", "stationary"]; null when not sent. */
  motion: string[] | null;
};

export const MOTION_STATES = ["walking", "running", "cycling", "driving", "automotive", "stationary"];

export type CheckedFix = Fix & { flagged: boolean; flagReason: string | null };

const MS_TO_KN = 1.943844;
const EARTH_RADIUS_NM = 3440.065;

/** Accuracy worse than this (metres) is treated as a bad fix. */
export const MAX_ACCURACY_M = 150;
/**
 * An Albin Vega does about 6.5 kn at hull speed. Anything implying more than
 * this between two fixes is a GPS error, jamming or spoofing. Generous margin
 * so a fast ferry ride to the shop does not get lost entirely.
 */
export const MAX_PLAUSIBLE_KN = 25;

export function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_NM * Math.asin(Math.sqrt(a));
}

/** Turn an Overland GeoJSON feature into a Fix, or null if it is unusable. */
export function parseFeature(f: unknown, fallbackDevice: string): Fix | null {
  const feat = f as OverlandFeature;
  if (!feat || feat.type !== "Feature" || feat.geometry?.type !== "Point") return null;
  const [lon, lat] = feat.geometry.coordinates as number[];
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const p = feat.properties ?? ({} as OverlandFeature["properties"]);
  const recordedAt = new Date(p.timestamp);
  if (Number.isNaN(recordedAt.getTime())) return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  const speed = num(p.speed);
  return {
    deviceId: (typeof p.device_id === "string" && p.device_id) || fallbackDevice,
    recordedAt,
    lat,
    lon,
    speedKn: speed === null ? null : Math.round(speed * MS_TO_KN * 10) / 10,
    courseDeg: num(p.course),
    accuracyM: num(p.horizontal_accuracy),
    battery: num(p.battery_level),
    motion: Array.isArray(p.motion) ? p.motion.filter((m): m is string => typeof m === "string" && MOTION_STATES.includes(m)) : null,
  };
}

/**
 * Flag implausible fixes. `previous` is the last accepted fix for the device
 * (from the database). Fixes must be for a single device.
 */
export function checkFixes(fixes: Fix[], previous: { recordedAt: Date; lat: number; lon: number } | null): CheckedFix[] {
  const sorted = [...fixes].sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
  let last = previous;
  const out: CheckedFix[] = [];
  for (const fix of sorted) {
    let reason: string | null = null;
    if (fix.accuracyM !== null && fix.accuracyM > MAX_ACCURACY_M) {
      reason = `accuracy ${Math.round(fix.accuracyM)} m`;
    } else if (fix.recordedAt.getTime() > Date.now() + 10 * 60_000) {
      reason = "timestamp in the future";
    } else if (last) {
      const hours = (fix.recordedAt.getTime() - last.recordedAt.getTime()) / 3_600_000;
      const nm = haversineNm(last.lat, last.lon, fix.lat, fix.lon);
      // Ignore tiny moves: GPS noise in harbour over a few seconds can look fast.
      if (nm > 0.05) {
        const kn = hours > 0 ? nm / hours : Infinity;
        if (kn > MAX_PLAUSIBLE_KN) reason = `jump ${nm.toFixed(1)} nm at ${Number.isFinite(kn) ? Math.round(kn) : "∞"} kn`;
      }
    }
    out.push({ ...fix, flagged: reason !== null, flagReason: reason });
    if (reason === null) last = fix;
  }
  return out;
}
