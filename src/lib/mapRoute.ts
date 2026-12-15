import type { MapRoute } from "@/components/VoyageMap";
import type { Waypoint } from "./plan";

type PlanLike = { id: string; color: string; isActive: boolean; waypoints: Waypoint[] };

/** Legs the router could not do (straight lines to check on the chart): from the previous stop to the waypoint carrying the note. */
function unroutedLegs(pts: Waypoint[]): [number, number][][] {
  const legs: [number, number][][] = [];
  pts.forEach((w, i) => {
    if (w.source !== "manual" || !w.legNote?.length || i === 0) return;
    let j = i - 1;
    while (j > 0 && pts[j].kind === "turn" && pts[j].source !== "auto") j--;
    legs.push(pts.slice(j, i + 1).map((p) => [p.lon, p.lat]));
  });
  return legs;
}

/** On the chart our course is magenta; another route we could take is a quiet grey-blue. */
export const routeColour = (active: boolean) => (active ? "#a3176b" : "#7a93b0");

// Shared by server pages: turns a plan into what the map draws.
export function toMapRoute(p: PlanLike, active = p.isActive, warnings: MapRoute["warnings"] = []): MapRoute {
  const pts = [...p.waypoints].sort((a, b) => a.seq - b.seq);
  return {
    id: p.id,
    color: routeColour(active),
    active,
    coords: pts.map((w) => [w.lon, w.lat]),
    harbours: pts.filter((w) => w.kind === "harbour").map((w) => ({ name: w.name, lat: w.lat, lon: w.lon })),
    unrouted: active ? unroutedLegs(pts) : [],
    warnings: active ? warnings : [],
  };
}
