import type { LayerSpecification, StyleSpecification } from "maplibre-gl";

// The free OpenFreeMap base map, recoloured to look like a paper sea chart:
// sand-coloured land with a coastline, pale blue water, quiet roads, navy lettering.
// OpenSeaMap's overlay (buoys, lights, harbour icons) sits on top of it, see SEAMARKS.

export const BASE_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
export const SEAMARKS_TILES = "https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png";
/** Buoys, lights and the harbour icons appear from this zoom on (approach and harbour scale). */
export const SEAMARKS_MINZOOM = 11;

export const CHART = {
  land: "#EBDCA8",
  landEdge: "#C9B36F",
  sand: "#F3E8C2",
  green: "#E2D196",
  building: "#D9C688",
  sea: "#DCEBF3",
  waterLine: "#8DB7CF",
  road: "#FBF6E6",
  roadCasing: "#D2BF82",
  rail: "#B5A472",
  border: "#9A8550",
  ink: "#13294B",
  muted: "#4A5D78",
  waterText: "#3E6A93",
  halo: "rgba(255,255,255,0.85)",
} as const;

type Layer = LayerSpecification & { "source-layer"?: string; paint?: Record<string, unknown>; layout?: Record<string, unknown> };

function recolour(l: Layer): Layer {
  const id = l.id.toLowerCase();
  const sl = l["source-layer"] ?? "";
  const paint = { ...(l.paint ?? {}) };
  const layout = { ...(l.layout ?? {}) };
  switch (l.type) {
    case "background":
      paint["background-color"] = CHART.land;
      break;
    case "raster":
    case "hillshade":
      layout.visibility = "none";
      break;
    case "fill":
      if (sl === "water") {
        paint["fill-color"] = CHART.sea;
        paint["fill-opacity"] = 1;
        delete paint["fill-pattern"];
      } else if (sl === "building") {
        paint["fill-color"] = CHART.building;
        paint["fill-outline-color"] = CHART.landEdge;
      } else if (id.includes("sand") || id.includes("beach")) {
        paint["fill-color"] = CHART.sand;
        paint["fill-opacity"] = 0.9;
        delete paint["fill-pattern"];
      } else if (sl === "landcover" || sl === "landuse" || sl === "park") {
        paint["fill-color"] = CHART.green;
        paint["fill-opacity"] = 0.35;
        delete paint["fill-pattern"];
        delete paint["fill-outline-color"];
      } else if (sl === "aeroway") {
        paint["fill-color"] = CHART.roadCasing;
      }
      break;
    case "fill-extrusion":
      paint["fill-extrusion-color"] = CHART.building;
      break;
    case "line":
      if (sl === "waterway" || sl === "water") paint["line-color"] = CHART.waterLine;
      else if (sl === "boundary") paint["line-color"] = CHART.border;
      else if (sl === "transportation" || sl === "aeroway")
        paint["line-color"] = id.includes("casing") ? CHART.roadCasing : id.includes("rail") || id.includes("transit") ? CHART.rail : CHART.road;
      else if (sl === "park" || sl === "landuse" || sl === "landcover") paint["line-color"] = CHART.landEdge;
      break;
    case "symbol":
      if (layout["text-field"] !== undefined) {
        paint["text-color"] = sl === "water_name" || sl === "waterway" ? CHART.waterText : sl === "place" ? CHART.ink : CHART.muted;
        paint["text-halo-color"] = CHART.halo;
      }
      break;
  }
  return { ...l, paint, layout } as Layer;
}

/**
 * Depth from EMODnet (supabase/seed/depth_tiles.py): the sea is drawn in the shallow colour and each band
 * at least 2, 5, 10 and 20 m deep lighter on top, as on a paper chart. Anything the data cannot resolve
 * (harbour basins, narrow channels) so stays in the shallow colour: check the real chart there.
 */
export const DEPTH = {
  url: "/depth.pmtiles",
  shallow: "#A9CDE3",
  bands: [2, "#C0DAEB", 5, "#D2E5F1", 10, "#E2EFF6", 20, "#F0F6FA"] as const,
  contour: "#7FA8C5",
  contour2: "#4C7FA6",
  sounding: "#3E6A93",
  attribution: "Depth © EMODnet Bathymetry, not for navigation",
};

function depthLayers(source: string, locale: string, font: unknown): LayerSpecification[] {
  const [, c2, , c5, , c10, , c20] = DEPTH.bands;
  return [
    {
      id: "depth-fill",
      type: "fill",
      source,
      "source-layer": "depth",
      paint: { "fill-color": ["match", ["get", "m"], 2, c2, 5, c5, 10, c10, c20], "fill-antialias": false },
    },
    {
      id: "depth-contour",
      type: "line",
      source,
      "source-layer": "contour",
      minzoom: 8,
      paint: {
        "line-color": ["case", ["==", ["get", "m"], 2], DEPTH.contour2, DEPTH.contour],
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, ["case", ["==", ["get", "m"], 2], 0.6, 0.3], 13, ["case", ["==", ["get", "m"], 2], 1.3, 0.7]],
        "line-opacity": 0.8,
      },
    },
    {
      id: "depth-sounding",
      type: "symbol",
      source,
      "source-layer": "sounding",
      minzoom: 12,
      layout: {
        "text-field": ["number-format", ["get", "d"], { locale, "max-fraction-digits": 1 }],
        ...(font ? { "text-font": font } : {}),
        "text-size": 11,
        "text-padding": 6,
      },
      paint: { "text-color": DEPTH.sounding, "text-halo-color": "rgba(255,255,255,0.7)", "text-halo-width": 1 },
    },
  ] as LayerSpecification[];
}

/** The base style recoloured as a sea chart, with a coastline drawn along every water edge (and depth, if given). */
export function toChartStyle(style: StyleSpecification, depth?: { url: string; locale: string }): StyleSpecification {
  const layers: LayerSpecification[] = [];
  const sources = { ...style.sources };
  if (depth) sources.depth = { type: "vector", url: depth.url, attribution: DEPTH.attribution };
  for (const l of style.layers as Layer[]) {
    const isSea = l.type === "fill" && l["source-layer"] === "water";
    layers.push(depth && isSea ? ({ ...recolour(l), paint: { ...recolour(l).paint, "fill-color": DEPTH.shallow } } as Layer) : recolour(l));
    if (isSea && !layers.some((x) => x.id === "chart-coast")) {
      // Soundings in the base map's water-name font, so its glyphs are sure to exist.
      const font = (style.layers as Layer[]).find((x) => x["source-layer"] === "water_name")?.layout?.["text-font"];
      if (depth) layers.push(...depthLayers("depth", depth.locale, font));
      layers.push({
        id: "chart-coast",
        type: "line",
        source: (l as { source: string }).source,
        "source-layer": "water",
        paint: { "line-color": CHART.landEdge, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.4, 12, 1.2, 16, 2] },
      } as LayerSpecification);
    }
  }
  return { ...style, sources, layers };
}

/** Fetch and recolour the base style; if that fails the map still works with the plain style. */
export async function loadChartStyle(depth?: { url: string; locale: string }): Promise<StyleSpecification | string> {
  try {
    const r = await fetch(BASE_STYLE_URL);
    if (!r.ok) throw new Error(String(r.status));
    return toChartStyle((await r.json()) as StyleSpecification, depth);
  } catch {
    return BASE_STYLE_URL;
  }
}
