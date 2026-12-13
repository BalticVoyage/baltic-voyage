import type { Messages } from "./i18n";
import type { LegNote, Waypoint } from "./plan";

const fill = (tpl: string, v: Record<string, string | number>) => tpl.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

/** One line per router warning, in the reader's language. */
export function noteText(n: LegNote, t: Messages): string {
  switch (n.kind) {
    case "canal":
      return t.noteCanal;
    case "canal_osm":
      return t.noteCanalOsm;
    case "lake_osm":
      return t.noteLakeOsm;
    case "coast_osm":
      return t.noteCoastOsm;
    case "no_water":
      return t.noteNoWater;
    case "no_connection":
      return t.noteNoConnection;
    case "shallow":
      return t.noteShallow;
    case "narrow":
      return fill(t.noteNarrow, { m: Math.min(...n.spots.map((s) => s.m)) });
    case "detour":
      return fill(t.noteDetour, { routed: Math.round(n.routed), straight: Math.round(n.straight) });
    case "approach":
      return fill(t.noteApproach, { m: n.m });
    case "error":
      return t.noteError;
  }
}

/** Spots on the map worth a look: narrow passages, plus the end of every leg that could not be routed. */
export function warningSpots(wps: Waypoint[], t: Messages): { lat: number; lon: number; text: string }[] {
  const out: { lat: number; lon: number; text: string }[] = [];
  const pts = [...wps].sort((a, b) => a.seq - b.seq);
  pts.forEach((w, i) => {
    for (const n of w.legNote ?? []) {
      if (n.kind === "narrow") for (const s of n.spots) out.push({ lat: s.at[0], lon: s.at[1], text: fill(t.noteNarrow, { m: s.m }) });
      else if (w.source === "manual" && i > 0) {
        const prev = pts[i - 1];
        out.push({ lat: (prev.lat + w.lat) / 2, lon: (prev.lon + w.lon) / 2, text: `${prev.name} → ${w.name}: ${noteText(n, t)}` });
      }
    }
  });
  return out;
}

const APPROACH_SHOW_M = 2500; // most harbours sit 1–2 km from the nearest 3 m cell; only mention unusual ones

/** One note per kind for a stage: the narrowest passage, the longest approach, and so on. */
export function mergeNotes(notes: LegNote[]): LegNote[] {
  const out = new Map<string, LegNote>();
  for (const n of notes) {
    if (n.kind === "approach" && n.m < APPROACH_SHOW_M) continue;
    const prev = out.get(n.kind);
    if (!prev) out.set(n.kind, n.kind === "narrow" ? { kind: "narrow", spots: [...n.spots] } : n);
    else if (prev.kind === "narrow" && n.kind === "narrow") prev.spots.push(...n.spots);
    else if (prev.kind === "approach" && n.kind === "approach" && n.m > prev.m) out.set(n.kind, n);
    else if (prev.kind === "detour" && n.kind === "detour") out.set(n.kind, { kind: "detour", routed: prev.routed + n.routed, straight: prev.straight + n.straight });
  }
  return [...out.values()];
}
