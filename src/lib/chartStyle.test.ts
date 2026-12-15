import { describe, expect, it } from "vitest";
import type { StyleSpecification } from "maplibre-gl";
import { CHART, toChartStyle } from "./chartStyle";

const base = {
  version: 8,
  sources: { openmaptiles: { type: "vector", url: "https://example.org/planet" }, ne: { type: "raster", tiles: ["x"] } },
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#f8f4f0" } },
    { id: "natural_earth", type: "raster", source: "ne" },
    { id: "landcover_wood", type: "fill", source: "openmaptiles", "source-layer": "landcover", paint: { "fill-color": "green" } },
    { id: "landcover_sand", type: "fill", source: "openmaptiles", "source-layer": "landcover", paint: { "fill-color": "yellow" } },
    { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water", paint: { "fill-color": "blue" } },
    { id: "road_motorway_casing", type: "line", source: "openmaptiles", "source-layer": "transportation", paint: { "line-color": "red" } },
    { id: "road_motorway", type: "line", source: "openmaptiles", "source-layer": "transportation", paint: { "line-color": "orange" } },
    { id: "water_name", type: "symbol", source: "openmaptiles", "source-layer": "water_name", layout: { "text-field": "{name}" }, paint: { "text-color": "#000" } },
    { id: "place_city", type: "symbol", source: "openmaptiles", "source-layer": "place", layout: { "text-field": "{name}" } },
  ],
} as unknown as StyleSpecification;

describe("toChartStyle", () => {
  const s = toChartStyle(base);
  const byId = Object.fromEntries(s.layers.map((l) => [l.id, l as unknown as { paint?: Record<string, unknown>; layout?: Record<string, unknown> }]));

  it("colours land, sea and sand like a chart", () => {
    expect(byId.background.paint?.["background-color"]).toBe(CHART.land);
    expect(byId.water.paint?.["fill-color"]).toBe(CHART.sea);
    expect(byId.landcover_sand.paint?.["fill-color"]).toBe(CHART.sand);
    expect(byId.landcover_wood.paint?.["fill-opacity"]).toBe(0.35);
  });

  it("hides the shaded relief and quietens roads", () => {
    expect(byId.natural_earth.layout?.visibility).toBe("none");
    expect(byId.road_motorway.paint?.["line-color"]).toBe(CHART.road);
    expect(byId.road_motorway_casing.paint?.["line-color"]).toBe(CHART.roadCasing);
  });

  it("adds one coastline right above the water", () => {
    const ids = s.layers.map((l) => l.id);
    expect(ids.filter((i) => i === "chart-coast")).toHaveLength(1);
    expect(ids.indexOf("chart-coast")).toBe(ids.indexOf("water") + 1);
  });

  it("letters water names in blue and places in navy", () => {
    expect(byId.water_name.paint?.["text-color"]).toBe(CHART.waterText);
    expect(byId.place_city.paint?.["text-color"]).toBe(CHART.ink);
  });

  it("leaves the input untouched", () => {
    expect((base.layers[4] as unknown as { paint: Record<string, unknown> }).paint["fill-color"]).toBe("blue");
  });
});
