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
  courseDeg: string;
  portSide: string;
  starboardSide: string;
  gybeAround: string;
  tackAround: string;
  steadySide: string;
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


export function WindMap({
  grid,
  line,
  trace,
  departure,
  arrival,
  offset,
  locale,
  labels,
  compact = false,
}: {
  compact?: boolean;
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
      if (!compact) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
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
        map.addLayer({ id: "route", type: "line", source: "route", layout: { "line-join": "round" }, paint: { "line-color": "#a3176b", "line-width": 3, "line-dasharray": [2, 1.6] } });
        map.addSource("done", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [] } } });
        map.addLayer({ id: "done", type: "line", source: "done", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#a3176b", "line-width": 3.5 } });
        map.addSource("ends", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: [line[0], line[line.length - 1]].map((c, i) => ({ type: "Feature", properties: { end: i }, geometry: { type: "Point", coordinates: c } })),
          },
        });
        map.addLayer({
          id: "ends",
          type: "circle",
          source: "ends",
          paint: { "circle-radius": 5, "circle-color": ["case", ["==", ["get", "end"], 0], "#a3176b", "#ffffff"], "circle-stroke-color": "#a3176b", "circle-stroke-width": 2.5 },
        });
        const lons = line.map((c) => c[0]);
        const lats = line.map((c) => c[1]);
        map.fitBounds(
          [
            [Math.min(...lons), Math.min(...lats)],
            [Math.max(...lons), Math.max(...lats)],
          ],
          { padding: compact ? 28 : 50, maxZoom: 11, duration: 0 },
        );
        const el = document.createElement("div");
        // The boat from above, bow up, turned to its course.
        el.innerHTML = '<svg width="26" height="26" viewBox="-13 -13 26 26" aria-hidden="true"><path d="M0 -12 C6 -5 6 6 4 11 L-4 11 C-6 6 -6 -5 0 -12Z" fill="#a3176b" stroke="#fff" stroke-width="2"/></svg>';
        boatRef.current = new maplibregl.Marker({ element: el, rotationAlignment: "map" }).setLngLat(line[0]).addTo(map);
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
  }, [line, bounds, compact]);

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
    if (pos.p) boatRef.current?.setRotation(pos.p.course);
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
  const hm = (unix: number) => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" }).format(new Date((unix + offset) * 1000));
  const kn = pos.p ? pos.p.tws : here?.kn;
  const from = pos.p ? pos.p.twd : here?.from;
  const done = Math.max(0, Math.min(100, ((t - start) / Math.max(1, end - start)) * 100));

  return (
    <div className="flex flex-col">
      <div className={`relative overflow-hidden rounded-2xl bg-mist ${compact ? "h-[230px]" : "h-[60vh]"}`}>
        <div className="absolute inset-0">
          <div ref={box} className="h-full w-full" />
        </div>
        <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" />
        <p className="pointer-events-none absolute top-2.5 left-3 rounded-full bg-white px-2.5 py-1.5 text-[13px] font-bold tabular-nums">
          {hm(t)}
          {kn != null && from != null && `, ${compass(from)} ${Math.round(kn)} kn`}
        </p>
        {!compact && <Legend label={labels.legend} />}
      </div>

      <div className="mt-2.5 flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            if (!playing && t >= end) setT(start);
            setPlaying((p) => !p);
          }}
          aria-label={playing ? labels.pause : labels.play}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-white"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            {playing ? <path d="M6 4h4v16H6zM14 4h4v16h-4z" /> : <path d="M7 4 L20 12 L7 20Z" />}
          </svg>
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
          className="wx-range min-w-0 flex-1"
          style={{ background: `linear-gradient(to right, #a3176b ${done}%, #dcebf3 ${done}%)` }}
          aria-label={labels.time}
          aria-valuetext={hm(t)}
        />
        <span className="text-[13px] text-muted tabular-nums">{hm(arrival)}</span>
      </div>

      <HourlyTable
        trace={trace}
        departure={departure}
        arrival={arrival}
        hm={hm}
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

/** Boat seen from above, bow up; the magenta arrow shows where the wind comes from relative to the bow. */
function WindGlyph({ course, twd, label }: { course: number; twd: number; label: string }) {
  const rel = ((twd - course) % 360 + 360) % 360;
  return (
    <svg width="46" height="46" viewBox="-24 -24 48 48" role="img" aria-label={label} className="shrink-0">
      <circle r="22" fill="#f2f7fa" />
      <path d="M0 -12 C6 -6 6 6 4 12 L-4 12 C-6 6 -6 -6 0 -12Z" fill="#fff" stroke="#13294b" strokeWidth="1.5" />
      <g transform={`rotate(${rel})`}>
        <line x1="0" y1="-23" x2="0" y2="-15" stroke="#a3176b" strokeWidth="2.5" />
        <path d="M-4 -18 L0 -12 L4 -18Z" fill="#a3176b" />
      </g>
    </svg>
  );
}

function HourlyTable({ trace, departure, arrival, hm, labels, current, onPick }: { trace: TraceData[]; departure: number; arrival: number; hm: (u: number) => string; labels: WindMapLabels; current: number; onPick: (t: number) => void }) {
  const rows = hourlyRows(trace, departure, arrival);
  if (!rows.length) return null;
  const near = rows.reduce((b, r, i) => (Math.abs(r.at - current) < Math.abs(rows[b].at - current) ? i : b), 0);
  const sideName = (x: "port" | "starboard") => (x === "port" ? labels.portSide : labels.starboardSide);
  // One line on what changes: the first time the wind comes over the other side (tack or gybe).
  const sailed = rows.filter((r) => !r.motoring);
  let note: string | null = null;
  for (let i = 1; i < sailed.length && !note; i++) {
    const a = windSide(sailed[i - 1].course, sailed[i - 1].twd);
    const b = windSide(sailed[i].course, sailed[i].twd);
    if (a && b && a !== b) {
      const at = (sailed[i - 1].at + sailed[i].at) / 2;
      note = (sailed[i].twa > 90 ? labels.gybeAround : labels.tackAround).replace("{side}", sideName(b)).replace("{t}", hm(Math.round(at / 1800) * 1800));
    }
  }
  if (!note) {
    const side = sailed.map((r) => windSide(r.course, r.twd)).find(Boolean);
    note = side ? labels.steadySide.replace("{side}", sideName(side)) : labels.hourlyHint;
  }
  return (
    <section className="mt-6">
      <h2 className="text-[22px] font-semibold">{labels.hourly}</h2>
      <p className="mt-1 text-sm text-muted">{note}</p>
      <ol className="mt-2">
        {rows.map((r, i) => {
          const side = windSide(r.course, r.twd);
          const pos = pointOfSail(r.twa);
          const on = i === near && current >= departure && current <= arrival;
          return (
            <li key={r.at}>
              <button
                type="button"
                onClick={() => onPick(r.at)}
                aria-current={on ? "true" : undefined}
                className={`grid w-full grid-cols-[50px_50px_minmax(0,1fr)_66px] items-center gap-2 border-t border-hair py-2.5 text-left ${on ? "bg-mist" : ""}`}
              >
                <span className="text-[17px] font-bold tabular-nums">{hm(r.at)}</span>
                <WindGlyph course={r.course} twd={r.twd} label={`${labels.wind} ${Math.round(r.twa)}°${side ? `, ${sideName(side)}` : ""}`} />
                <span className="min-w-0">
                  <span className="block text-base font-bold">{r.motoring ? labels.motor.charAt(0).toUpperCase() + labels.motor.slice(1) : labels.points[pos]}</span>
                  <span className="block text-[13px] text-muted">
                    {Math.round(r.twa)}°{side ? ` ${sideName(side)}` : ""}, {labels.courseDeg.replace("{v}", String(Math.round(r.course)))}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block text-[17px] font-bold">
                    {compass(r.twd)} {Math.round(r.tws)}
                  </span>
                  <span className="block text-[13px] text-muted tabular-nums">{r.kn.toFixed(1)} kn</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Legend({ label }: { label: string }) {
  const stops = [0, 5, 10, 15, 20, 25, 30, 35];
  const grad = SCALE.map(([k, c]) => `rgb(${c.join(",")}) ${(k / 40) * 100}%`).join(",");
  return (
    <div className="pointer-events-none absolute right-2 bottom-8 rounded-lg bg-white/90 px-2 py-1 text-[10px] text-muted">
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
