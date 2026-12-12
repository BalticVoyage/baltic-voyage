"use client";
import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";

export type TrackPoint = { t: string; lat: number; lon: number; kn: number | null };

// Free, key-less base map + OpenSeaMap seamarks (buoys, lights, harbours).
const BASE_STYLE = "https://tiles.openfreemap.org/styles/liberty";
const SEAMARKS = "https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png";
const HOME: [number, number] = [12.42, 55.63]; // Brøndby Havn

export function VoyageMap({ track }: { track: TrackPoint[] }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;
    const coords = track.map((p) => [p.lon, p.lat] as [number, number]);
    const map = new maplibregl.Map({
      container: container.current,
      style: BASE_STYLE,
      center: coords.at(-1) ?? HOME,
      zoom: coords.length ? 9 : 6,
    });
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "nautical" }), "bottom-right");

    map.on("load", () => {
      map.addSource("seamarks", { type: "raster", tiles: [SEAMARKS], tileSize: 256, attribution: "© OpenSeaMap" });
      map.addLayer({ id: "seamarks", type: "raster", source: "seamarks", minzoom: 9 });

      map.addSource("track", {
        type: "geojson",
        data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } },
      });
      map.addLayer({
        id: "track",
        type: "line",
        source: "track",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#dc2626", "line-width": 3 },
      });

      const last = coords.at(-1);
      if (last) {
        const el = document.createElement("div");
        el.className = "h-4 w-4 rounded-full border-2 border-white bg-red-600 shadow";
        new maplibregl.Marker({ element: el }).setLngLat(last).addTo(map);
      }
      if (coords.length > 1) {
        const bounds = coords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
        map.fitBounds(bounds, { padding: 60, maxZoom: 12, duration: 0 });
      }
    });
    return () => map.remove();
  }, [track]);

  return <div ref={container} className="absolute inset-0" />;
}
