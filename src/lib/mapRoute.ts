import type { MapRoute } from "@/components/VoyageMap";

// Shared by server pages: turns a plan into what the map draws.
export function toMapRoute(p: { id: string; color: string; isActive: boolean; waypoints: { name: string; lat: number; lon: number; kind: string }[] }, active = p.isActive): MapRoute {
  return {
    id: p.id,
    color: p.color,
    active,
    coords: p.waypoints.map((w) => [w.lon, w.lat]),
    harbours: p.waypoints.filter((w) => w.kind === "harbour").map((w) => ({ name: w.name, lat: w.lat, lon: w.lon })),
  };
}
