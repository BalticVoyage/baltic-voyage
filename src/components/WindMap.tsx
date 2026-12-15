"use client";
import { SCALE, windRgb as colour } from "@/lib/windColour";
import { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import { loadChartStyle } from "@/lib/chartStyle";
import { compass, hourlyRows, pointOfSail, windSide, type PointOfSail } from "@/lib/pointOfSail";

// Wind on the map like PredictWind/Windy: colour by speed, animated particles moving with the wind,
// a time slider, and the boat at its simulated position along the planned route.

export type WindGridData = { lats: number[]; lons: number[]; times: number[]; speed: number[]; dir: number[] };
export type TraceData = { t: number; lat: number; lon: number; kn: number; tws: number; twa: number; gust: number; motoring: boolean; course: number; twd: number };
export type WindMapLabels = {
  play: string;
  pause: string;
  boat: string;
  wind: string;
  angle: string;
  gust: string;
  sailing: string;
  motoring: string;
  inHarbour: string;
  arrived: string;
  legend: string;
  hourly: string;
  hourlyHint: string;
  time: string;
  course: string;
  boatSpeed: string;
  from: string;
  motor: string;
  starboard: string;
  port: string;
  points: Record<PointOfSail, string>;
};

const STEP_S = 900; // slider step: 15 min

/** Wind at a place and time: speed (kn) and the direction it blows TOWARDS as east/north components. */
function windAt(g: WindGridData, lat: number, lon: number, t: number): { kn: number; u: number; v: number; from: number } | null {
  const ny = g.lats.length;
  const nx = g.lons.length;
  const n = g.lats[0];
  const s = g.lats[ny - 1];
  const w = g.lons[0];
  const e = g.lons[nx - 1];
  if (lat > n || lat < s || lon < w || lon > e) return null;
  const r = ((n - lat) / (n - s)) * (ny - 1);
  const c = ((lon - w) / (e - w)) * (nx - 1);
  const r0 = Math.min(ny - 2, Math.floor(r));
  const c0 = Math.min(nx - 2, Math.floor(c));
  const fr = r - r0;
  const fc = c - c0;
  const ti = Math.max(0, Math.min(g.times.length - 1, (t - g.times[0]) / 3600));
  const t0 = Math.min(g.times.length - 2, Math.floor(ti));
  const ft = Math.max(0, Math.min(1, ti - t0));
  let u = 0;
  let v = 0;
  let kn = 0;
  const cell = nx * ny;
  for (const [dt, wt] of [
    [0, 1 - ft],
    [1, ft],
  ] as const) {
    for (const [dr, dc, wgt] of [
      [0, 0, (1 - fr) * (1 - fc)],
      [0, 1, (1 - fr) * fc],
      [1, 0, fr * (1 - fc)],
      [1, 1, fr * fc],
    ] as const) {
      const idx = (t0 + dt) * cell + (r0 + dr) * nx + (c0 + dc);
      const sp = g.speed[idx] ?? 0;
      const d = ((g.dir[idx] ?? 0) * Math.PI) / 180;
      const k = wt * wgt;
      kn += sp * k;
      u += -sp * Math.sin(d) * k; // towards
      v += -sp * Math.cos(d) * k;
    }
  }
  const from = ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360;
  return { kn, u, v, from };
}

function boatAt(trace: TraceData[], line: [number, number][], t: number) {
  if (!trace.length || t <= trace[0].t) return { lon: line[0][0], lat: line[0][1], p: null as TraceData | null, i: 0 };
  const last = trace[trace.length - 1];
  if (t >= last.t) return { lon: line[line.length - 1][0], lat: line[line.length - 1][1], p: null, i: trace.length };
  let i = 1;
  while (trace[i].t < t) i++;
  const a = trace[i - 1];
  const b = trace[i];
  const f = (t - a.t) / (b.t - a.t);
  return { lon: a.lon + (b.lon - a.lon) * f, lat: a.lat + (b.lat - a.lat) * f, p: f < 0.5 ? a : b, i };
}

const clock = (unix: number, offset: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(new Date((unix + offset) * 1000));

export function WindMap({
  grid,
  line,
  trace,
  departure,
  arrival,
  offset,
  locale,
  labels,
}: {
  grid: WindGridData;
  line: [number, number][];
  trace: TraceData[];
  departure: number;
  arrival: number;
  offset: number;
  locale: string;
  labels: WindMapLabels;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const boatRef = useRef<maplibregl.Marker | null>(null);
  const timeRef = useRef(departure);
  const [t, setT] = useState(departure);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);

  const start = Math.max(grid.times[0], departure - 2 * 3600);
  const end = Math.min(grid.times[grid.times.length - 1], arrival + 2 * 3600);
  const bounds = useMemo(() => {
    const ny = grid.lats.length;
    const nx = grid.lons.length;
    return { n: grid.lats[0], s: grid.lats[ny - 1], w: grid.lons[0], e: grid.lons[nx - 1] };
  }, [grid]);

  // Map, route, boat.
  useEffect(() => {
    const el0 = box.current;
    if (!el0) return;
    maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
    function setUp(container: HTMLDivElement, style: maplibregl.StyleSpecification | string) {
      const map = new maplibregl.Map({ container, style, center: line[0], zoom: 8, attributionControl: { compact: true } });
      mapRef.current = map;
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      map.addControl(new maplibregl.ScaleControl({ unit: "nautical" }), "bottom-left");
      map.on("load", () => {
        map.addSource("wind-bg", {
          type: "image",
          url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
          coordinates: [
            [bounds.w, bounds.n],
            [bounds.e, bounds.n],
            [bounds.e, bounds.s],
            [bounds.w, bounds.s],
          ],
        });
        map.addLayer({ id: "wind-bg", type: "raster", source: "wind-bg", paint: { "raster-opacity": 0.55, "raster-fade-duration": 0 } });
        map.addSource("route", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } } });
        map.addLayer({ id: "route", type: "line", source: "route", layout: { "line-join": "round" }, paint: { "line-color": "#0f172a", "line-width": 2, "line-dasharray": [2, 1.5] } });
        map.addSource("done", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [] } } });
        map.addLayer({ id: "done", type: "line", source: "done", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#dc2626", "line-width": 3.5 } });
        const lons = line.map((c) => c[0]);
        const lats = line.map((c) => c[1]);
        map.fitBounds(
          [
            [Math.min(...lons), Math.min(...lats)],
            [Math.max(...lons), Math.max(...lats)],
          ],
          { padding: 50, maxZoom: 11, duration: 0 },
        );
        const el = document.createElement("div");
        el.className = "flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-red-600 text-base shadow-lg";
        el.textContent = "⛵";
        boatRef.current = new maplibregl.Marker({ element: el }).setLngLat(line[0]).addTo(map);
        setReady(true);
      });
      return map;
    }
    let map: maplibregl.Map | null = null;
    let cancelled = false;
    loadChartStyle().then((style) => {
      if (cancelled) return;
      map = setUp(el0, style);
    });
    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
    };
  }, [line, bounds]);

  // Colour background for the current time (recomputed when the slider moves).
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const W = 160;
    const H = Math.max(40, Math.round((W * (bounds.n - bounds.s)) / ((bounds.e - bounds.w) * Math.cos((((bounds.n + bounds.s) / 2) * Math.PI) / 180))));
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(W, H);
    for (let y = 0; y < H; y++) {
      const lat = bounds.n - ((y + 0.5) / H) * (bounds.n - bounds.s);
      for (let x = 0; x < W; x++) {
        const lon = bounds.w + ((x + 0.5) / W) * (bounds.e - bounds.w);
        const wx = windAt(grid, lat, lon, t);
        const [r, g, b] = colour(wx?.kn ?? 0);
        const o = (y * W + x) * 4;
        img.data[o] = r;
        img.data[o + 1] = g;
        img.data[o + 2] = b;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    (map.getSource("wind-bg") as maplibregl.ImageSource | undefined)?.updateImage({ url: c.toDataURL() });

    // Boat and the part of the route already sailed.
    const pos = boatAt(trace, line, t);
    boatRef.current?.setLngLat([pos.lon, pos.lat]);
    const done = t <= departure ? [] : [...trace.slice(0, pos.i).map((p) => [p.lon, p.lat] as [number, number]), [pos.lon, pos.lat] as [number, number]];
    (map.getSource("done") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [line[0], ...done] } });
  }, [t, ready, grid, bounds, trace, line, departure]);

  // Particles drawn on a canvas over the map, moving with the wind of the selected time.
  useEffect(() => {
    timeRef.current = t;
  }, [t]);
  useEffect(() => {
    const map = mapRef.current;
    const cv = canvas.current;
    if (!ready || !map || !cv) return;
    const ctx = cv.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    const resize = () => {
      cv.width = cv.clientWidth * dpr;
      cv.height = cv.clientHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    type P = { lon: number; lat: number; age: number; max: number };
    const spawn = (): P => {
      const b = map.getBounds();
      const s = Math.max(bounds.s, b.getSouth());
      const n = Math.min(bounds.n, b.getNorth());
      const w = Math.max(bounds.w, b.getWest());
      const e = Math.min(bounds.e, b.getEast());
      return { lat: s + Math.random() * Math.max(0, n - s), lon: w + Math.random() * Math.max(0, e - w), age: 0, max: 40 + Math.random() * 60 };
    };
    const count = Math.round(Math.min(900, (cv.clientWidth * cv.clientHeight) / 350));
    let parts: P[] = Array.from({ length: count }, spawn);
    let raf = 0;
    const clear = () => ctx.clearRect(0, 0, cv.clientWidth, cv.clientHeight);
    const frame = () => {
      // fade old trails
      ctx.globalCompositeOperation = "destination-in";
      ctx.fillStyle = "rgba(0,0,0,0.9)";
      ctx.fillRect(0, 0, cv.clientWidth, cv.clientHeight);
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      const now = timeRef.current;
      parts = parts.map((p) => {
        const wx = windAt(grid, p.lat, p.lon, now);
        if (!wx || p.age > p.max) return spawn();
        const a = map.project([p.lon, p.lat]);
        const k = 0.08; // px per knot per frame
        const b = { x: a.x + wx.u * k, y: a.y - wx.v * k };
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        const ll = map.unproject([b.x, b.y]);
        return { lon: ll.lng, lat: ll.lat, age: p.age + 1, max: p.max };
      });
      ctx.stroke();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const reset = () => {
      clear();
      parts = Array.from({ length: count }, spawn);
    };
    map.on("move", clear);
    map.on("moveend", reset);
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(raf);
      map.off("move", clear);
      map.off("moveend", reset);
      window.removeEventListener("resize", resize);
    };
  }, [ready, grid, bounds]);

  // Play: 15 minutes every 0.3 s.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setT((x) => {
        if (x + STEP_S > end) {
          setPlaying(false);
          return end;
        }
        return x + STEP_S;
      });
    }, 300);
    return () => clearInterval(id);
  }, [playing, end]);

  const pos = boatAt(trace, line, t);
  const here = windAt(grid, pos.lat, pos.lon, t);
  const status = t < departure ? labels.inHarbour : t >= arrival ? labels.arrived : null;

  return (
    <div className="flex flex-col gap-2">
      <div className="relative h-[60vh] overflow-hidden rounded-xl border border-rule">
        <div className="absolute inset-0">
          <div ref={box} className="h-full w-full" />
        </div>
        <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" />
        <Legend label={labels.legend} />
      </div>

      <div className="rounded-2xl bg-white p-3 border border-rule">
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              if (!playing && t >= end) setT(start);
              setPlaying((p) => !p);
            }}
            aria-label={playing ? labels.pause : labels.play}
            title={playing ? labels.pause : labels.play}
            className="h-9 w-9 shrink-0 rounded-full bg-sky-800 text-white"
          >
            {playing ? "⏸" : "▶"}
          </button>
          <input
            type="range"
            min={start}
            max={end}
            step={STEP_S}
            value={t}
            onChange={(e) => {
              setPlaying(false);
              setT(Number(e.target.value));
            }}
            className="min-w-0 flex-1 accent-sky-800"
            aria-label="time"
          />
        </div>
        <p className="mt-2 text-sm font-semibold text-slate-900">{clock(t, offset, locale)}</p>
        <p className="text-sm text-slate-700">
          {status ? (
            <>
              {status.replace("{time}", clock(t < departure ? departure : arrival, offset, locale))}
              {here && ` · ${labels.wind} ${here.kn.toFixed(0)} kn ${Math.round(here.from)}°`}
            </>
          ) : pos.p ? (
            <>
              ⛵ {labels.boat} {pos.p.kn.toFixed(1)} kn {pos.p.motoring ? `(${labels.motoring})` : `(${labels.sailing})`} · {labels.wind} {pos.p.tws.toFixed(0)} kn,{" "}
              {labels.gust} {pos.p.gust.toFixed(0)} kn · {labels.angle} {Math.round(pos.p.twa)}° ({labels.points[pointOfSail(pos.p.twa)]})
            </>
          ) : null}
        </p>
      </div>
      <HourlyTable
        trace={trace}
        departure={departure}
        arrival={arrival}
        offset={offset}
        locale={locale}
        labels={labels}
        current={t}
        onPick={(x) => {
          setPlaying(false);
          setT(Math.max(start, Math.min(end, Math.round(x / STEP_S) * STEP_S)));
        }}
      />
    </div>
  );
}

/** Boat seen from above, bow up; the arrow shows where the wind comes from relative to the bow. */
function WindGlyph({ course, twd }: { course: number; twd: number }) {
  const rel = ((twd - course) % 360 + 360) % 360;
  return (
    <svg width="30" height="30" viewBox="-15 -15 30 30" aria-hidden className="shrink-0">
      <path d="M0,-8 C4,-4 4,4 3,8 L-3,8 C-4,4 -4,-4 0,-8Z" fill="#e2e8f0" stroke="#475569" strokeWidth="1" />
      <g transform={`rotate(${rel})`}>
        <line x1="0" y1="-14" x2="0" y2="-9.5" stroke="#257de0" strokeWidth="2" />
        <path d="M-2.6,-11 L0,-7.5 L2.6,-11Z" fill="#257de0" />
      </g>
    </svg>
  );
}

function HourlyTable({ trace, departure, arrival, offset, locale, labels, current, onPick }: { trace: TraceData[]; departure: number; arrival: number; offset: number; locale: string; labels: WindMapLabels; current: number; onPick: (t: number) => void }) {
  const rows = hourlyRows(trace, departure, arrival);
  if (!rows.length) return null;
  const hm = (unix: number) => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" }).format(new Date((unix + offset) * 1000));
  const near = rows.reduce((b, r, i) => (Math.abs(r.at - current) < Math.abs(rows[b].at - current) ? i : b), 0);
  return (
    <section className="rounded-2xl bg-white p-3 border border-rule">
      <h2 className="font-semibold text-slate-900">{labels.hourly}</h2>
      <p className="text-xs text-slate-600">{labels.hourlyHint}</p>
      <table className="mt-2 w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th className="py-1 font-normal">{labels.time}</th>
            <th className="font-normal">{labels.course}</th>
            <th className="font-normal">{labels.wind}</th>
            <th className="font-normal">{labels.angle}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const side = windSide(r.course, r.twd);
            const pos = pointOfSail(r.twa);
            return (
              <tr key={r.at} onClick={() => onPick(r.at)} className={`cursor-pointer border-t border-slate-100 align-middle ${i === near && current >= departure && current <= arrival ? "bg-sky-50" : ""}`}>
                <td className="py-1.5 pr-1 font-semibold tabular-nums text-slate-900">{hm(r.at)}</td>
                <td className="pr-1">
                  <span className="flex items-center gap-1">
                    <WindGlyph course={r.course} twd={r.twd} />
                    <span className="tabular-nums">
                      {Math.round(r.course)}° <span className="text-xs text-slate-500">{compass(r.course)}</span>
                    </span>
                  </span>
                </td>
                <td className="pr-1 tabular-nums">
                  {Math.round(r.tws)} kn <span className="text-xs text-slate-500">({Math.round(r.gust)})</span>
                  <span className="block text-xs text-slate-500">
                    {labels.from} {compass(r.twd)} {Math.round(r.twd)}°
                  </span>
                </td>
                <td>
                  <span className="font-semibold text-slate-900">{labels.points[pos]}</span>
                  <span className="block text-xs text-slate-600">
                    {Math.round(r.twa)}°{side ? ` ${side === "starboard" ? labels.starboard : labels.port}` : ""} · {r.motoring ? labels.motor : `${r.kn.toFixed(1)} kn`}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Legend({ label }: { label: string }) {
  const stops = [0, 5, 10, 15, 20, 25, 30, 35];
  const grad = SCALE.map(([k, c]) => `rgb(${c.join(",")}) ${(k / 40) * 100}%`).join(",");
  return (
    <div className="pointer-events-none absolute right-2 bottom-8 rounded bg-white/85 px-2 py-1 text-[10px] text-slate-700 shadow">
      <p className="mb-0.5">{label}</p>
      <div className="h-2 w-40 rounded" style={{ background: `linear-gradient(to right, ${grad})` }} />
      <div className="flex w-40 justify-between">
        {stops.map((s) => (
          <span key={s}>{s}</span>
        ))}
      </div>
    </div>
  );
}
