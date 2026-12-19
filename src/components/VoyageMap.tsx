"use client";
import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import { Protocol } from "pmtiles";
import { DEPTH, loadChartStyle, SEAMARKS_MINZOOM, SEAMARKS_TILES } from "@/lib/chartStyle";

export type TrackPoint = { t: string; lat: number; lon: number; kn: number | null };
export type MapRoute = {
  id: string;
  color: string;
  active: boolean;
  coords: [number, number][];
  harbours: { name: string; lon: number; lat: number }[];
  /** Drawn fully opaque and a little thicker (a plan of a few days, not the whole voyage). */
  strong?: boolean;
  /** Straight-line legs the router could not do (canals, lakes…): drawn dotted orange on the active route. */
  unrouted?: [number, number][][];
  /** Spots to check on the chart (narrow passages, unrouted legs), with a popup text. */
  warnings?: { lat: number; lon: number; text: string }[];
};

// Free, key-less base map recoloured as a sea chart + OpenSeaMap seamarks (buoys, lights, harbour icons).
const HOME: [number, number] = [12.42, 55.63]; // Brøndby Havn

// Worker file copied to public/ at build time (scripts/copy-maplibre-worker.mjs).
maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
// Depth tiles come from one file read in small ranges (public/depth.pmtiles).
let pmtilesReady = false;
function registerPmtiles() {
  if (pmtilesReady) return;
  maplibregl.addProtocol("pmtiles", new Protocol().tile);
  pmtilesReady = true;
}

/** Labelled markers on the map, e.g. where the boat is expected to be for a fixed date. */
export type MapPin = { lat: number; lon: number; label: string; text: string; tone?: "plum" | "magenta" };

/** Backup harbours: small hollow rings, only from `backupsMinZoom` on so they never crowd the overview. */
export type MapBackup = { lat: number; lon: number; text: string };

export function VoyageMap({
  track,
  routes = [],
  fit = "track",
  pins = [],
  compact = false,
  backups = [],
  backupsMinZoom = 9,
}: {
  track: TrackPoint[];
  routes?: MapRoute[];
  fit?: "track" | "routes";
  pins?: MapPin[];
  compact?: boolean;
  backups?: MapBackup[];
  backupsMinZoom?: number;
}) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = container.current;
    if (!box) return;
    function draw(box: HTMLDivElement, style: maplibregl.StyleSpecification | string) {
      const coords = track.map((p) => [p.lon, p.lat] as [number, number]);
      const map = new maplibregl.Map({
        container: box,
        style,
        center: coords.at(-1) ?? HOME,
        zoom: coords.length ? 9 : 5,
      });
      if (!compact) {
        map.addControl(new maplibregl.NavigationControl(), "top-right");
        map.addControl(new maplibregl.ScaleControl({ unit: "nautical" }), "bottom-right");
      }

      map.on("load", () => {
        map.addSource("seamarks", { type: "raster", tiles: [SEAMARKS_TILES], tileSize: 256, attribution: "© OpenSeaMap" });
        map.addLayer({ id: "seamarks", type: "raster", source: "seamarks", minzoom: SEAMARKS_MINZOOM });

        // Planned routes underneath the track: active solid, alternatives dashed.
        for (const r of [...routes].sort((a, b) => Number(a.active) - Number(b.active))) {
          map.addSource(`route-${r.id}`, { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: r.coords } } });
          map.addLayer({
            id: `route-${r.id}`,
            type: "line",
            source: `route-${r.id}`,
            layout: { "line-join": "round" },
            paint: { "line-color": r.color, "line-width": r.strong ? 3 : r.active ? 2.5 : 1.5, "line-opacity": r.strong ? 1 : r.active ? 0.5 : 0.6, ...(r.active ? {} : { "line-dasharray": [2, 2] }) },
          });
          if (r.unrouted?.length) {
            map.addSource(`unrouted-${r.id}`, {
              type: "geojson",
              data: { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: r.unrouted } },
            });
            map.addLayer({
              id: `unrouted-${r.id}`,
              type: "line",
              source: `unrouted-${r.id}`,
              layout: { "line-cap": "round" },
              paint: { "line-color": "#f59e0b", "line-width": 4, "line-dasharray": [0.5, 1.5] },
            });
          }
          if (r.warnings?.length) {
            map.addSource(`warnings-${r.id}`, {
              type: "geojson",
              data: {
                type: "FeatureCollection",
                features: r.warnings.map((w) => ({ type: "Feature", properties: { text: w.text }, geometry: { type: "Point", coordinates: [w.lon, w.lat] } })),
              },
            });
            map.addLayer({
              id: `warnings-${r.id}`,
              type: "circle",
              source: `warnings-${r.id}`,
              paint: { "circle-radius": 5, "circle-color": "#f59e0b", "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 },
            });
            map.on("click", `warnings-${r.id}`, (e) => {
              const f = e.features?.[0];
              if (f) new maplibregl.Popup({ closeButton: false, maxWidth: "260px" }).setLngLat(e.lngLat).setText(String(f.properties?.text)).addTo(map);
            });
          }
          map.addSource(`harbours-${r.id}`, {
            type: "geojson",
            data: {
              type: "FeatureCollection",
              features: r.harbours.map((h) => ({ type: "Feature", properties: { name: h.name }, geometry: { type: "Point", coordinates: [h.lon, h.lat] } })),
            },
          });
          map.addLayer({
            id: `harbours-${r.id}`,
            type: "circle",
            source: `harbours-${r.id}`,
            paint: { "circle-radius": r.strong ? 4.5 : r.active ? 3.5 : 2.5, "circle-color": "#fff", "circle-stroke-color": r.color, "circle-stroke-width": 1.5 },
          });
          map.on("click", `harbours-${r.id}`, (e) => {
            const f = e.features?.[0];
            if (f) new maplibregl.Popup({ closeButton: false }).setLngLat(e.lngLat).setText(String(f.properties?.name)).addTo(map);
          });
        }

        if (backups.length) {
          map.addSource("backups", {
            type: "geojson",
            data: { type: "FeatureCollection", features: backups.map((b) => ({ type: "Feature", properties: { text: b.text }, geometry: { type: "Point", coordinates: [b.lon, b.lat] } })) },
          });
          map.addLayer({
            id: "backups",
            type: "circle",
            source: "backups",
            minzoom: backupsMinZoom,
            paint: { "circle-radius": 4, "circle-opacity": 0, "circle-stroke-color": "#4a5d78", "circle-stroke-width": 1.5 },
          });
          // A larger invisible target, so a ring is easy to tap.
          map.addLayer({ id: "backups-hit", type: "circle", source: "backups", minzoom: backupsMinZoom, paint: { "circle-radius": 14, "circle-opacity": 0 } });
          map.on("click", "backups-hit", (e) => {
            const f = e.features?.[0];
            if (f) new maplibregl.Popup({ closeButton: false, maxWidth: "260px" }).setLngLat(e.lngLat).setText(String(f.properties?.text)).addTo(map);
          });
        }

        map.addSource("track", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } } });
        map.addLayer({
          id: "track",
          type: "line",
          source: "track",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#a3176b", "line-width": 3.5 },
        });

        const last = coords.at(-1);
        if (last) {
          const el = document.createElement("div");
          el.className = "h-4 w-4 rounded-full border-2 border-white bg-red-600 shadow";
          new maplibregl.Marker({ element: el }).setLngLat(last).addTo(map);
        }
        for (const p of pins) {
          const el = document.createElement("button");
          el.type = "button";
          el.className = `rounded-full border-2 border-white px-2 py-0.5 text-xs font-bold text-white ${p.tone === "magenta" ? "bg-magenta" : "bg-plum"}`;
          el.textContent = p.label;
          el.setAttribute("aria-label", p.text);
          new maplibregl.Marker({ element: el, anchor: "bottom" })
            .setLngLat([p.lon, p.lat])
            .setPopup(new maplibregl.Popup({ closeButton: false, offset: 18, maxWidth: "260px" }).setText(p.text))
            .addTo(map);
        }
        const fitCoords = fit === "routes" && routes.length ? routes.flatMap((r) => r.coords) : coords;
        if (fitCoords.length > 1) {
          const bounds = fitCoords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(fitCoords[0], fitCoords[0]));
          map.fitBounds(bounds, { padding: compact ? 26 : 40, maxZoom: 12, duration: 0 });
        }
      });
      return map;
    }
    let map: maplibregl.Map | null = null;
    let cancelled = false;
    registerPmtiles();
    const depth = { url: `pmtiles://${location.origin}${DEPTH.url}`, locale: document.documentElement.lang || "en" };
    loadChartStyle(depth).then((style) => {
      if (cancelled) return;
      map = draw(box, style);
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [track, routes, fit, pins, compact, backups, backupsMinZoom]);

  // MapLibre's CSS makes its container position:relative, so size it inside a positioned wrapper.
  return (
    <div className="absolute inset-0">
      <div ref={container} className="h-full w-full" />
      {!compact && <DepthKey />}
    </div>
  );
}

/** Depth key: the band colours with their depths in metres (no words, so it needs no translation). */
function DepthKey() {
  const steps = [DEPTH.shallow, ...DEPTH.bands.filter((_, i) => i % 2 === 1)] as string[];
  const marks = DEPTH.bands.filter((_, i) => i % 2 === 0) as number[];
  return (
    <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-white/85 px-1.5 py-1 text-[10px] leading-none text-muted shadow-sm" aria-hidden>
      <div className="flex">
        {steps.map((c) => (
          <span key={c} className="block h-2 w-5 border-y border-hair first:border-l last:border-r" style={{ background: c }} />
        ))}
      </div>
      <div className="relative mt-0.5 h-2.5 w-[100px]">
        {marks.map((m, i) => (
          <span key={m} className="absolute -translate-x-1/2" style={{ left: (i + 1) * 20 }}>
            {m}
          </span>
        ))}
        <span className="absolute right-0 translate-x-[calc(100%+2px)]">m</span>
      </div>
    </div>
  );
}
